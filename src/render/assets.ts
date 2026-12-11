import * as THREE from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';

export type TexMap = 'color' | 'normal' | 'arm';
export interface TexInfo { sizeM: [number, number]; maps: string[]; px: number[] }
export interface ModelInfo {
  file: string; category: string; bytes: number; alphaMask?: boolean;
  /** Smaller file for phones and the Low tier: no LOD0, textures at most 512 px. */
  lite?: { file: string; bytes: number };
  bbox: { min: [number, number, number]; max: [number, number, number] };
  tris: Record<string, number>;
  parts?: { name: string; bboxMin: [number, number, number]; bboxMax: [number, number, number] }[];
}
export interface Manifest {
  textureFormat: 'webp' | 'ktx2';
  textures: Record<string, TexInfo>;
  hdris: Record<string, { file: string }>;
  sky?: Record<string, { file: string }>;
  models: Record<string, ModelInfo>;
}

/** One level of detail of a loaded model: meshes with geometry already in model space (origin on the ground). */
export interface ModelLod { meshes: { geo: THREE.BufferGeometry; mat: THREE.Material; name: string }[]; triangles: number }
export interface ModelAsset { id: string; info: ModelInfo; lods: ModelLod[]; size: THREE.Vector3; min: THREE.Vector3; max: THREE.Vector3 }

export interface AssetProgress { total: number; done: number; failed: number }

/**
 * Loads the art library (tiling PBR texture sets, GLB models with three LODs, HDR environments) on demand.
 * Nothing here blocks the simulation: callers get promises, and the view swaps content in when it arrives.
 */
export class AssetStore {
  manifest: Manifest | null = null;
  readonly progress: AssetProgress = { total: 0, done: 0, failed: 0 };
  onProgress: () => void = () => {};
  /** Called for every material created by a model so the view can register portal stencil state. */
  onMaterial: (m: THREE.Material, foliage: boolean) => void = () => {};
  /** '' for full-size textures, '_512' for the reduced set (Low quality and phones). */
  texSuffix: '' | '_512' = '';
  /** Load the lite model files where they exist (set together with the reduced texture set). */
  lite = false;

  private readonly base: string;
  private readonly ktx2: KTX2Loader;
  private readonly gltf: GLTFLoader;
  private readonly plain = new THREE.TextureLoader();
  private readonly texCache = new Map<string, Promise<THREE.Texture | null>>();
  private readonly modelCache = new Map<string, Promise<ModelAsset | null>>();
  private queue: (() => Promise<void>)[] = [];
  private active = 0;
  private idleWaiters: (() => void)[] = [];

  constructor(renderer: THREE.WebGLRenderer, base: string) {
    this.base = base.endsWith('/') ? base : base + '/';
    this.ktx2 = new KTX2Loader().setTranscoderPath(this.base + 'basis/').detectSupport(renderer);
    this.ktx2.setWorkerLimit(2);
    this.gltf = new GLTFLoader().setKTX2Loader(this.ktx2).setMeshoptDecoder(MeshoptDecoder);
  }

  async init(): Promise<boolean> {
    try {
      const r = await fetch(this.base + 'manifest.json');
      if (!r.ok) throw new Error('manifest ' + r.status);
      this.manifest = (await r.json()) as Manifest;
      return true;
    } catch (e) { console.warn('[assets] manifest unavailable', e); return false; }
  }

  get busy(): number { return this.progress.total - this.progress.done - this.progress.failed; }

  /** Resolves when every request made so far has finished (successfully or not). */
  idle(): Promise<void> { return this.busy === 0 ? Promise.resolve() : new Promise((res) => this.idleWaiters.push(res)); }

  /** Limit concurrency so a slow connection is not asked for forty files at once. */
  private run<T>(job: () => Promise<T>): Promise<T | null> {
    this.progress.total++;
    return new Promise<T | null>((resolve) => {
      const start = async () => {
        this.active++;
        let out: T | null = null;
        try { out = await job(); this.progress.done++; } catch (e) { this.progress.failed++; console.warn('[assets]', e); }
        this.active--;
        resolve(out);
        this.onProgress();
        const next = this.queue.shift();
        if (next) void next();
        else if (this.busy === 0) { const w = this.idleWaiters; this.idleWaiters = []; for (const f of w) f(); }
      };
      if (this.active < 4) void start(); else this.queue.push(start);
    });
  }

  has(kind: 'textures' | 'models', id: string): boolean { return !!this.manifest && id in this.manifest[kind]; }

  texture(id: string, map: TexMap): Promise<THREE.Texture | null> {
    const key = id + '/' + map;
    let p = this.texCache.get(key);
    if (p) return p;
    const m = this.manifest;
    if (!m || !m.textures[id]) return Promise.resolve(null);
    const ext = m.textureFormat === 'ktx2' ? 'ktx2' : 'webp';
    const url = `${this.base}tex/${id}/${map}${this.texSuffix}.${ext}`;
    p = this.run(async () => {
      const t = ext === 'ktx2' ? await this.ktx2.loadAsync(url) : await this.plain.loadAsync(url);
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.colorSpace = map === 'color' ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      t.anisotropy = 4;
      if (ext !== 'ktx2') { t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; }
      t.needsUpdate = true;
      return t;
    });
    this.texCache.set(key, p);
    return p;
  }

  hdr(id: string): Promise<THREE.DataTexture | null> {
    const f = this.manifest?.hdris[id]?.file;
    if (!f) return Promise.resolve(null);
    return this.run(async () => {
      const t = await new HDRLoader().loadAsync(this.base + f);
      t.mapping = THREE.EquirectangularReflectionMapping;
      return t;
    });
  }

  image(file: string): Promise<THREE.Texture | null> {
    return this.run(async () => { const t = await this.plain.loadAsync(this.base + file); t.colorSpace = THREE.SRGBColorSpace; return t; });
  }

  model(id: string): Promise<ModelAsset | null> {
    let p = this.modelCache.get(id);
    if (p) return p;
    const info = this.manifest?.models[id];
    if (!info) return Promise.resolve(null);
    p = this.run(async () => {
      const g = await this.gltf.loadAsync(this.base + (this.lite && info.lite ? info.lite.file : info.file));
      g.scene.updateMatrixWorld(true);
      const lods: ModelLod[] = [];
      const seen = new Map<THREE.Material, THREE.Material>();
      for (const name of ['LOD0', 'LOD1', 'LOD2']) {
        const root = g.scene.getObjectByName(name);
        if (!root) continue;
        const inv = new THREE.Matrix4().copy(root.matrixWorld).invert(), lod: ModelLod = { meshes: [], triangles: 0 };
        root.traverse((o) => {
          const mesh = o as THREE.Mesh;
          if (!mesh.isMesh) return;
          const geo = mesh.geometry;
          geo.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, mesh.matrixWorld));
          geo.computeBoundingBox(); geo.computeBoundingSphere();
          for (const k of Object.keys(geo.attributes)) if (!['position', 'normal', 'uv', 'tangent'].includes(k)) geo.deleteAttribute(k);
          let mat = mesh.material as THREE.MeshStandardMaterial;
          const known = seen.get(mat);
          if (known) mat = known as THREE.MeshStandardMaterial;
          else { seen.set(mat, mat); this.prepareMaterial(mat); }
          lod.meshes.push({ geo, mat, name: mesh.name || mesh.parent?.name || '' });
          lod.triangles += (geo.index ? geo.index.count : geo.getAttribute('position').count) / 3;
        });
        if (lod.meshes.length) lods.push(lod);
      }
      if (!lods.length) throw new Error('model ' + id + ' has no LOD nodes');
      // A lite file starts at LOD1; it stands in for LOD0 too, so level indices mean the same everywhere.
      if (lods.length === 2 && !g.scene.getObjectByName('LOD0')) lods.unshift(lods[0]!);
      const min = new THREE.Vector3(...info.bbox.min), max = new THREE.Vector3(...info.bbox.max);
      return { id, info, lods, min, max, size: max.clone().sub(min) };
    });
    this.modelCache.set(id, p);
    return p;
  }

  private prepareMaterial(mat: THREE.MeshStandardMaterial): void {
    const foliage = mat.alphaTest > 0;
    for (const t of [mat.map, mat.normalMap, mat.roughnessMap, mat.aoMap]) if (t) t.anisotropy = 4;
    if (foliage) {
      mat.side = THREE.DoubleSide;
      mat.shadowSide = THREE.DoubleSide;
      mat.alphaTest = Math.min(mat.alphaTest, 0.42);
      mat.transparent = false;
    }
    this.onMaterial(mat, foliage);
  }

  dispose(): void { this.ktx2.dispose(); }
}

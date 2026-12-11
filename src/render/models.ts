import * as THREE from 'three';
import type { ModelPrim, ScatterPrim } from '../core/types';
import type { AssetStore, ModelAsset, ModelLod } from './assets';
import { LAYER_OPAQUE } from './roomMesh';

interface Placed { lod: THREE.LOD; d1: number; d2: number; bias: number; heavy: boolean }
interface Scattered { hi: THREE.InstancedMesh[]; lo: THREE.InstancedMesh[]; thin: boolean }

/**
 * Puts library models into rooms. Each placement is a THREE.LOD with up to three levels that share
 * materials; repeated dressing (hedges, grass, balusters) is drawn as instanced meshes.
 * Visual only: collision for everything placed here lives in the level data and is unaffected.
 */
export class ModelPlacer {
  /** Fired when all models of a room are in, so its static shadow map can be re-rendered. */
  onRoomReady: (roomId: string) => void = () => {};
  triangles = 0;
  private readonly placed: Placed[] = [];
  private readonly scattered: Scattered[] = [];
  private bias = 1;
  private minLod = 0;
  private readonly roots = new Map<string, THREE.Group>();

  constructor(private readonly assets: AssetStore, groups: Map<string, THREE.Group>) {
    for (const [id, g] of groups) { const r = new THREE.Group(); r.name = id + ':models'; g.add(r); this.roots.set(id, r); }
  }

  private async resolve(ids: string[]): Promise<ModelAsset | null> {
    for (const id of ids) if (this.assets.has('models', id)) { const a = await this.assets.model(id); if (a) return a; }
    return null;
  }

  private static meshesOf(lod: ModelLod, part?: string): ModelLod['meshes'] {
    if (!part) return lod.meshes;
    const m = lod.meshes.filter((x) => x.name === part || x.name.startsWith(part));
    if (!m.length) console.warn('[art] no meshes for part', part, lod.meshes.map((x) => x.name).slice(0, 6));
    return m.length ? m : lod.meshes;
  }

  /** Assets that are sets of variants (a row of shrubs, a tray of grass tufts) are used one variant at a time. */
  private static pickPart(a: ModelAsset, x: number, z: number, minRel = 0): string | undefined {
    const parts = a.info.parts;
    if (!parts?.length) return undefined;
    const hOf = (q: { bboxMin: number[]; bboxMax: number[] }) => q.bboxMax[1]! - q.bboxMin[1]!;
    const top = Math.max(...parts.map(hOf)), ok = parts.filter((q) => hOf(q) >= top * minRel);
    const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453, r = s - Math.floor(s);
    return ok[Math.floor(r * ok.length) % ok.length]!.name;
  }

  /** Scale and footprint offset that make an asset (or one part of it) stand on the requested spot. */
  private static fit(a: ModelAsset, p: { scale?: number; fitH?: number; fitW?: number; part?: string }): { s: number; off: THREE.Vector3; size: THREE.Vector3 } {
    let min = a.min, max = a.max;
    const part = p.part ? a.info.parts?.find((q) => q.name === p.part || q.name.startsWith(p.part!)) : undefined;
    if (part) { min = new THREE.Vector3(...part.bboxMin); max = new THREE.Vector3(...part.bboxMax); }
    const size = max.clone().sub(min);
    let s = p.scale ?? 1;
    if (p.fitH !== undefined) s = p.fitH / Math.max(size.y, 1e-3);
    if (p.fitW !== undefined) s = Math.min(p.fitH !== undefined ? s : Infinity, p.fitW / Math.max(size.x, size.z, 1e-3));
    return { s, off: new THREE.Vector3(-(min.x + max.x) / 2, -min.y, -(min.z + max.z) / 2), size };
  }

  /** Stream a room's models in. Resolves once they are all placed (or skipped because the library lacks them). */
  async place(roomId: string, models: ModelPrim[], scatters: ScatterPrim[]): Promise<void> {
    const root = this.roots.get(roomId);
    if (!root) return;
    const jobs: Promise<void>[] = [];
    for (const p of models) jobs.push(this.resolve([p.id, ...(p.alt ?? [])]).then((a) => { if (a) this.addOne(root, a, p); }));
    for (const s of scatters) jobs.push(this.resolve([s.id]).then((a) => { if (a) this.addScatter(root, a, s); }));
    await Promise.all(jobs);
    root.updateMatrixWorld(true);
    this.onRoomReady(roomId);
  }

  private addOne(root: THREE.Group, a: ModelAsset, pIn: ModelPrim): void {
    const p = pIn.part ? pIn : { ...pIn, part: ModelPlacer.pickPart(a, pIn.pos.x, pIn.pos.z, 0.6) };
    const { s, off, size } = ModelPlacer.fit(a, p);
    const st = p.stretch ?? { x: 1, y: 1, z: 1 };
    if (p.flat) off.z += size.z / 2 + 0.002 / Math.max(s, 1e-3);
    const lod = new THREE.LOD();
    lod.position.set(p.pos.x, p.pos.y, p.pos.z);
    lod.rotation.y = p.yaw ?? 0;
    lod.scale.set(s * st.x, s * st.y, s * st.z);
    const diag = Math.hypot(size.x, size.y, size.z) * s;
    // Full detail within arm's reach of the object's own size; the middle level across a room; the coarse one beyond.
    const d1 = Math.max(3, 1.2 * diag + 1), d2 = Math.max(7.5, 3.2 * diag + 3);
    a.lods.forEach((l, i) => {
      const g = new THREE.Group();
      for (const m of ModelPlacer.meshesOf(l, p.part)) {
        const mesh = new THREE.Mesh(m.geo, m.mat);
        mesh.position.copy(off);
        mesh.castShadow = p.shadow !== false; mesh.receiveShadow = true;
        mesh.layers.set(LAYER_OPAQUE);
        g.add(mesh);
      }
      lod.addLevel(g, i === 0 ? 0 : i === 1 ? d1 : d2, 0);
    });
    this.triangles += a.lods[0]!.triangles;
    const rec: Placed = { lod, d1, d2, bias: p.lodBias ?? 1, heavy: (a.info.tris.LOD0 ?? a.lods[0]!.triangles) > 30000 };
    this.placed.push(rec);
    this.apply(rec);
    root.add(lod);
  }

  private addScatter(root: THREE.Group, a: ModelAsset, sc: ScatterPrim): void {
    const want = Math.min(a.lods.length - 1, sc.lod ?? 1), coarse = a.lods.length - 1;
    const rec: Scattered = { hi: this.scatterLevel(root, a, sc, want, true), lo: coarse > want ? this.scatterLevel(root, a, sc, coarse, false) : [], thin: sc.thin === true };
    this.scattered.push(rec);
    this.applyScatter(rec);
  }

  /** One instanced batch per variant; every variant keeps its natural size relative to the tallest one. */
  private scatterLevel(root: THREE.Group, a: ModelAsset, sc: ScatterPrim, level: number, count: boolean): THREE.InstancedMesh[] {
    const lod = a.lods[level]!, out: THREE.InstancedMesh[] = [];
    const groups = new Map<string, typeof sc.items>();
    for (const it of sc.items) {
      const part = sc.part ?? ModelPlacer.pickPart(a, it.pos.x, it.pos.z, 0.45) ?? '';
      let g = groups.get(part); if (!g) { g = []; groups.set(part, g); }
      g.push(it);
    }
    const parts = a.info.parts;
    const tallest = parts?.length && !sc.part ? Math.max(...parts.map((q) => q.bboxMax[1] - q.bboxMin[1])) : ModelPlacer.fit(a, { part: sc.part }).size.y;
    const unit = sc.fitH !== undefined ? sc.fitH / Math.max(tallest, 1e-3) : 1;
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), pos = new THREE.Vector3(), scl = new THREE.Vector3();
    for (const [part, items] of groups) {
      const { off } = ModelPlacer.fit(a, { part: part || undefined });
      const base = new THREE.Matrix4().makeTranslation(off.x, off.y, off.z);
      for (const m of ModelPlacer.meshesOf(lod, part || undefined)) {
        const inst = new THREE.InstancedMesh(m.geo, m.mat, items.length);
        items.forEach((it, i) => {
          q.setFromAxisAngle(up, it.yaw); pos.set(it.pos.x, it.pos.y, it.pos.z); scl.setScalar(it.scale * unit);
          inst.setMatrixAt(i, m4.compose(pos, q, scl).multiply(base));
        });
        inst.instanceMatrix.needsUpdate = true;
        inst.computeBoundingSphere(); inst.computeBoundingBox();
        inst.castShadow = sc.shadow !== false; inst.receiveShadow = true;
        inst.layers.set(LAYER_OPAQUE);
        inst.matrixAutoUpdate = false;
        root.add(inst); out.push(inst);
        if (count) this.triangles += ((m.geo.index ? m.geo.index.count : m.geo.getAttribute('position').count) / 3) * items.length;
      }
    }
    return out;
  }

  private applyScatter(sc: Scattered): void {
    const reduced = this.minLod >= 1, low = reduced && sc.lo.length > 0;
    for (const o of sc.hi) o.visible = !low;
    for (const o of sc.lo) o.visible = low;
    for (const o of [...sc.hi, ...sc.lo]) {
      const full = o.instanceMatrix.count;
      o.count = reduced && sc.thin ? Math.ceil(full / 2) : full;
    }
  }

  private apply(r: Placed): void {
    const L = r.lod.levels, k = this.bias * r.bias;
    // On the reduced tiers the heaviest models (trees) go straight to their coarse level.
    const min = this.minLod >= 1 && r.heavy ? 2 : this.minLod;
    if (L[1]) L[1].distance = min >= 1 ? 0 : r.d1 * k;
    if (L[2]) L[2].distance = min >= 2 ? 0 : Math.max(r.d2 * k, L[1]!.distance + 0.01);
  }

  /** `bias` scales switch distances; `minLod` 1 drops the highest-detail meshes altogether. */
  setQuality(bias: number, minLod: number): void {
    this.bias = bias; this.minLod = minLod;
    for (const r of this.placed) this.apply(r);
    for (const sc of this.scattered) this.applyScatter(sc);
  }

  /** Shadow maps are rendered from the middle level of detail regardless of the viewer. */
  freeze(on: boolean): void {
    for (const r of this.placed) {
      r.lod.autoUpdate = !on;
      if (on) { const want = Math.min(1, r.lod.levels.length - 1); r.lod.levels.forEach((l, i) => { l.object.visible = i === want; }); }
    }
  }
}

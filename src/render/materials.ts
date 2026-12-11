import * as THREE from 'three';
import type { MatId } from '../core/types';
import type { AssetStore } from './assets';

/**
 * A surface is a scanned, tiling PBR texture set (base colour, normal, and a packed
 * AO / roughness / metalness map) plus the few numbers that adapt it to this house.
 * `tex` lists candidates in order of preference; the first one present in the library is used.
 */
export interface SurfaceDef {
  tex?: string[];
  /** World metres per repeat; defaults to the scan's real-world size. */
  tile?: number;
  /** Linear multiplier on base colour (may exceed 1 to lift a dark scan). */
  tint?: [number, number, number];
  /** Shown until the textures arrive, and as the whole look when there is no texture. */
  color: number;
  rough?: number;
  metal?: number;
  normal?: number;
  ao?: number;
  env?: number;
  /** Ignore the scan's roughness map and use this constant (for scans of varnished or wet-looking surfaces). */
  flatRough?: number;
  /** Large-scale tonal variation (0..1) that breaks up visible texture repeats on big surfaces. */
  macro?: number;
  /** Weathering that follows the building: damp and splash-back darkening toward the ground, with faint run-off streaks. */
  grime?: number;
}

export const SURFACES: Record<Exclude<MatId, 'glass' | 'skyGlow' | 'contact' | 'contactLine' | 'shaft' | 'lampGlass'>, SurfaceDef> = {
  // Lime plaster, three limewash tones.
  plaster: { tex: ['plastered_wall'], tile: 2.2, tint: [1.7, 1.72, 1.7], color: 0xf1ebdf, rough: 1, normal: 0.9 , macro: 0.035 },
  plasterWarm: { tex: ['plastered_wall'], tile: 2.2, tint: [1.7, 1.56, 1.3], color: 0xecdcc4, rough: 1, normal: 0.9 , macro: 0.035 },
  plasterSage: { tex: ['plastered_wall'], tile: 2.2, tint: [1.22, 1.5, 1.28], color: 0xcdd6c2, rough: 1, normal: 0.9, macro: 0.035 },
  white: { tex: ['white_stucco'], tile: 2.0, tint: [1.2, 1.2, 1.17], color: 0xf7f4ee, rough: 1, normal: 0.7 },
  // Weathered exterior render on the little house.
  plasterExt: { tex: ['plastered_wall_02'], tile: 2.6, tint: [1.62, 1.64, 1.62], color: 0xece4d4, rough: 1, normal: 1.0 , macro: 0.05, grime: 0.26 },
  // Rubble garden wall.
  gardenWall: { tex: ['old_stone_wall'], tile: 2.2, tint: [1.5, 1.5, 1.5], color: 0xb9ad98, normal: 1.2 , macro: 0.14, grime: 0.34 },
  // Joinery.
  wood: { tex: ['oak_veneer_01'], tile: 1.4, tint: [1.0, 0.94, 0.86], color: 0xc9a476, rough: 0.92, normal: 0.9 },
  woodDark: { tex: ['walnut_veneer', 'dark_wooden_planks'], tile: 1.4, tint: [0.95, 0.9, 0.86], color: 0x6f4f36, rough: 0.9 },
  beam: { tex: ['dark_wooden_planks'], tile: 2.0, tint: [1.25, 1.12, 1.0], color: 0x5a4636, rough: 1 },
  weathered: { tex: ['brown_planks_09'], tile: 1.2, tint: [0.9, 0.86, 0.8], color: 0x9c8466, rough: 1 },
  // Floors.
  terrazzo: { tex: ['marble_01', 'terrazzo_tiles'], tint: [1.05, 1.03, 0.98], color: 0xe9e2d4, rough: 0.9 },
  parquet: { tex: ['herringbone_parquet'], tile: 2.6, tint: [1.08, 1.0, 0.92], color: 0xb48a5c, flatRough: 0.72, normal: 0.8 },
  stoneFloor: { tex: ['large_floor_tiles_02'], tile: 2.4, tint: [2.0, 1.9, 1.7], color: 0xd9d2c3, rough: 0.95 },
  tileFloor: { tex: ['floor_tiles_08'], tile: 2.4, tint: [1.45, 1.3, 1.15], color: 0x9c5a44, rough: 1 },
  // Dressed stone for sills, copings, plinths and columns.
  checker: { tex: ['floor_tiles_06'], tile: 2.4, tint: [1.75, 1.72, 1.62], color: 0xcfc8bc, rough: 0.9 },
  planks: { tex: ['oak_wood_planks', 'wood_floor'], tile: 2.6, tint: [0.98, 1.06, 1.1], color: 0xb48a5c, rough: 0.92 },
  limestone: { tex: ['plastered_wall'], tile: 1.3, tint: [1.62, 1.6, 1.52], color: 0xe6dfd0, rough: 0.82, normal: 1.3 },
  soil: { tex: ['forrest_ground_01', 'grass_path_2'], tile: 1.4, tint: [0.42, 0.36, 0.4], color: 0x4a3a2c, rough: 1 },
  stone: { tex: ['white_sandstone_blocks_02', 'sandstone_blocks_08'], tile: 3.0, tint: [1.3, 1.36, 1.44], color: 0xd9d2c3, rough: 1 },
  stoneDark: { tex: ['white_sandstone_blocks_02', 'sandstone_blocks_08'], tile: 3.0, tint: [0.95, 0.98, 1.02], color: 0xaaa293, rough: 1 },
  // Outdoors.
  grass: { tex: ['leafy_grass'], tile: 3.4, tint: [0.5, 0.9, 0.55], color: 0x7f9a62, rough: 1, normal: 1.2 , macro: 0.22 },
  paving: { tex: ['floor_pavement'], tile: 2.0, tint: [1.7, 1.66, 1.56], color: 0xcfc6b4, rough: 1 , macro: 0.1 },
  cobble: { tex: ['cobblestone_floor_08'], tile: 2.0, tint: [1.15, 1.1, 1.02], color: 0xb9b2a4, rough: 1, normal: 1.3 , macro: 0.1 },
  gravel: { tex: ['grass_path_2'], tile: 2.2, tint: [1.2, 1.15, 1.1], color: 0xcfc6b4, rough: 1 },
  roof: { tex: ['clay_roof_tiles_02'], tile: 2.0, tint: [1.0, 0.95, 0.9], color: 0xb4674a, rough: 1, normal: 1.4 , macro: 0.14 },
  // Metals (no scan: clean physically based metal lit by the HDR environment).
  brass: { color: 0xc8a052, rough: 0.34, metal: 1, env: 1.25 },
  bronze: { color: 0x6f5a3c, rough: 0.5, metal: 1, env: 1.1 },
  iron: { color: 0x2b2a2a, rough: 0.62, metal: 1, env: 0.9 },
  green: { color: 0x5f8a72, rough: 0.6, metal: 0.55 },
  // Leftovers used by a few simple, genuinely plain objects.
  foliage: { color: 0x6f8f52, rough: 0.9 },
  foliageDark: { color: 0x4f6c42, rough: 0.9 },
  trunk: { color: 0x7a6248, rough: 0.9 },
  fabric: { color: 0xb9a48a, rough: 0.98 },
  water: { color: 0x8fb3b8, rough: 0.15, metal: 0.2 },
};

/** World-space tonal variation and ground-level weathering layered over a scanned surface. */
function weather(m: THREE.MeshStandardMaterial, macro: number, grime: number): void {
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vWPos;
        float wHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float wNoise(vec2 p) {
          vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(wHash(i), wHash(i + vec2(1.0, 0.0)), f.x), mix(wHash(i + vec2(0.0, 1.0)), wHash(i + vec2(1.0, 1.0)), f.x), f.y);
        }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        {
          vec2 q = vWPos.xz + vWPos.y * vec2(0.37, 0.61);
          float mv = wNoise(q * 0.42) * 0.55 + wNoise(q * 1.37 + 11.3) * 0.3 + wNoise(q * 4.1 + 3.7) * 0.15;
          diffuseColor.rgb *= 1.0 + (mv - 0.5) * ${(macro * 2).toFixed(3)};
          float streak = wNoise(vec2(dot(vWPos.xz, vec2(2.3, 1.9)), vWPos.y * 0.3));
          float low = 1.0 - smoothstep(0.0, 0.55 + streak * 0.7, vWPos.y);
          diffuseColor.rgb *= 1.0 - ${grime.toFixed(3)} * low * (0.55 + 0.45 * mv);
        }`);
  };
  m.customProgramCacheKey = () => `weather:${macro}:${grime}`;
}

function gradientTex(draw: (ctx: CanvasRenderingContext2D, s: number) => void, size = 64): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = c.height = size;
  draw(c.getContext('2d')!, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  return t;
}

/** One material per id, shared by every room, so stencil state can be driven centrally. */
export class MaterialLib {
  readonly mats = new Map<MatId, THREE.Material>();
  /** Every material that takes part in room passes and must obey the portal stencil test. */
  readonly stencilled: THREE.Material[] = [];
  /** World metres covered by one texture tile, per material. */
  readonly tile = new Map<MatId, number>();
  /** Shared clock for wind on foliage. */
  readonly time = { value: 0 };
  private anisotropy = 4;
  private msaa = true;
  private readonly foliage: THREE.Material[] = [];
  private readonly variants: { id: MatId; m: THREE.MeshStandardMaterial }[] = [];
  private detail = true;
  private readonly detailed = new Map<THREE.MeshStandardMaterial, { n: THREE.Texture | null; r: THREE.Texture | null; a: THREE.Texture | null; rough: number }>();

  constructor() {
    for (const [id, d] of Object.entries(SURFACES) as [MatId, SurfaceDef][]) {
      const m = new THREE.MeshStandardMaterial({ color: d.color, roughness: d.rough ?? 0.9, metalness: d.metal ?? 0 });
      if (d.env !== undefined) m.envMapIntensity = d.env;
      if (d.macro || d.grime) weather(m, d.macro ?? 0, d.grime ?? 0);
      this.mats.set(id, m); this.tile.set(id, d.tile ?? 1); this.register(m);
    }
    const glass = new THREE.MeshStandardMaterial({ color: 0xdfeee9, roughness: 0.04, metalness: 0, transparent: true, opacity: 0.1, depthWrite: false, side: THREE.DoubleSide, envMapIntensity: 1.1 });
    this.mats.set('glass', glass); this.tile.set('glass', 0); this.register(glass);
    const glow = new THREE.MeshBasicMaterial({ color: 0xfff4d8 });
    this.mats.set('skyGlow', glow); this.tile.set('skyGlow', 0); this.register(glow);
    const lamp = new THREE.MeshStandardMaterial({ color: 0xfff1d0, emissive: 0xffd9a0, emissiveIntensity: 2.4, roughness: 0.4 });
    this.mats.set('lampGlass', lamp); this.tile.set('lampGlass', 0); this.register(lamp);

    // Grounding: soft dark decals where objects meet the floor and where walls meet floors.
    const blob = gradientTex((ctx, s) => {
      const g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
      g.addColorStop(0, '#fff'); g.addColorStop(0.55, '#8a8a8a'); g.addColorStop(1, '#000');
      ctx.fillStyle = g; ctx.fillRect(0, 0, s, s);
    });
    const line = gradientTex((ctx, s) => {
      const g = ctx.createLinearGradient(0, 0, 0, s);
      g.addColorStop(0, '#000'); g.addColorStop(0.35, '#3a3a3a'); g.addColorStop(1, '#fff');
      ctx.fillStyle = g; ctx.fillRect(0, 0, s, s);
    });
    const decal = (id: MatId, alphaMap: THREE.Texture, opacity: number) => {
      const m = new THREE.MeshBasicMaterial({ color: 0x1a140e, alphaMap, transparent: true, opacity, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, toneMapped: true });
      this.mats.set(id, m); this.tile.set(id, 0); this.register(m);
    };
    decal('contact', blob, 0.5);
    decal('contactLine', line, 0.34);
    // Sun shafts through tall windows: additive cards that fade toward the floor.
    const shaftTex = gradientTex((ctx, s) => {
      const g = ctx.createLinearGradient(0, 0, 0, s);
      g.addColorStop(0, '#fff'); g.addColorStop(1, '#000');
      ctx.fillStyle = g; ctx.fillRect(0, 0, s, s);
      const h = ctx.createLinearGradient(0, 0, s, 0);
      h.addColorStop(0, 'rgba(0,0,0,1)'); h.addColorStop(0.3, 'rgba(0,0,0,0)'); h.addColorStop(0.7, 'rgba(0,0,0,0)'); h.addColorStop(1, 'rgba(0,0,0,1)');
      ctx.fillStyle = h; ctx.fillRect(0, 0, s, s);
    });
    const shaft = new THREE.MeshBasicMaterial({ color: 0xffe2b0, alphaMap: shaftTex, transparent: true, opacity: 0.045, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false });
    this.mats.set('shaft', shaft); this.tile.set('shaft', 0); this.register(shaft);
  }

  /** Start streaming the scanned texture sets. Returns the loads that matter for a first good frame. */
  attach(assets: AssetStore, wanted?: Set<MatId>): Promise<unknown>[] {
    const jobs: Promise<unknown>[] = [];
    for (const [id, d] of Object.entries(SURFACES) as [MatId, SurfaceDef][]) {
      const tex = d.tex?.find((t) => assets.has('textures', t));
      if (!tex) continue;
      const m = this.mats.get(id) as THREE.MeshStandardMaterial;
      const info = assets.manifest!.textures[tex]!;
      if (d.tile === undefined) this.tile.set(id, info.sizeM[0]);
      const job = Promise.all([assets.texture(tex, 'color'), assets.texture(tex, 'normal'), assets.texture(tex, 'arm')]).then(([c, n, a]) => {
        if (!c) return;
        m.map = c;
        const t = d.tint ?? [1, 1, 1];
        m.color.setRGB(t[0], t[1], t[2]);
        if (n) { m.normalMap = n; m.normalScale.setScalar(d.normal ?? 1); }
        if (a) {
          if (d.flatRough !== undefined) m.roughness = d.flatRough;
          else { m.roughnessMap = a; m.roughness = d.rough ?? 1; }
          m.aoMap = a; m.aoMapIntensity = d.ao ?? 1;
          if ((d.metal ?? 0) > 0) { m.metalnessMap = a; m.metalness = 1; }
        }
        for (const x of [c, n, a]) if (x) x.anisotropy = this.anisotropy;
        m.needsUpdate = true;
        for (const v of this.variants) if (v.id === id) {
          v.m.map = m.map; v.m.color.copy(m.color); v.m.normalMap = m.normalMap; v.m.normalScale.copy(m.normalScale);
          v.m.roughnessMap = m.roughnessMap; v.m.roughness = m.roughness; v.m.aoMap = m.aoMap; v.m.aoMapIntensity = m.aoMapIntensity;
          v.m.needsUpdate = true;
          this.trackDetail(v.m);
        }
        this.trackDetail(m);
      });
      if (!wanted || wanted.has(id)) jobs.push(job);
    }
    return jobs;
  }

  /** A private copy of a library material (own emissive, clipping planes...) that still gets the scanned maps. */
  variant(id: MatId, o: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
    const m = (this.get(id) as THREE.MeshStandardMaterial).clone();
    m.setValues(o);
    this.variants.push({ id, m });
    return this.register(m);
  }

  /** World metres per texture repeat for geometry built against this material. */
  tileOf(id: MatId): number { return this.tile.get(id) ?? 1; }

  get(id: MatId): THREE.Material {
    const m = this.mats.get(id);
    if (!m) throw new Error('unknown material ' + id);
    return m;
  }

  register<T extends THREE.Material>(m: T): T {
    m.stencilWrite = true;
    m.stencilFunc = THREE.EqualStencilFunc;
    m.stencilFail = m.stencilZFail = m.stencilZPass = THREE.KeepStencilOp;
    m.stencilRef = 0;
    this.stencilled.push(m);
    return m;
  }

  /**
   * Leaves and grass: alpha-tested cards that sway a little and let some sunlight through.
   * The sway is driven by height above the model's base, so trunks stay planted.
   */
  registerFoliage(m: THREE.MeshStandardMaterial): void {
    this.register(m);
    this.foliage.push(m);
    m.alphaToCoverage = this.msaa;
    const time = this.time;
    m.onBeforeCompile = (shader) => {
      shader.uniforms.uWind = time;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uWind;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          {
            vec4 wp = modelMatrix * vec4(position, 1.0);
            float h = clamp(position.y * 0.45, 0.0, 1.6);
            float ph = wp.x * 0.61 + wp.z * 0.47;
            transformed.x += (sin(uWind * 1.1 + ph) * 0.012 + sin(uWind * 2.7 + ph * 2.3 + position.y * 1.7) * 0.004) * h;
            transformed.z += (cos(uWind * 0.9 + ph * 1.3) * 0.010 + sin(uWind * 3.1 + ph * 1.9 + position.x * 2.1) * 0.004) * h;
          }`);
      shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
          #if NUM_DIR_LIGHTS > 0
          {
            // Thin-leaf transmission: sunlight arriving on the far side of the leaf tints it from within.
            float back = max(dot(-normal, directionalLights[0].direction), 0.0);
            reflectedLight.directDiffuse += directionalLights[0].color * back * material.diffuseColor * vec3(0.30, 0.36, 0.12);
          }
          #endif`);
    };
    m.customProgramCacheKey = () => 'foliage';
  }

  /** Restrict every room material to pixels whose stencil value equals the recursion level. */
  setStencilLevel(level: number): void {
    for (const m of this.stencilled) m.stencilRef = level;
  }

  /**
   * Remember a material's full set of maps so the reduced tier can run on base colour alone.
   * Call again whenever its maps change (textures stream in after the material exists).
   */
  trackDetail(m: THREE.MeshStandardMaterial): void {
    if (!this.detail) this.restoreDetail(m);
    this.detailed.set(m, { n: m.normalMap, r: m.metalness > 0 ? null : m.roughnessMap, a: m.aoMap, rough: m.roughness });
    if (!this.detail) this.stripDetail(m);
  }

  private stripDetail(m: THREE.MeshStandardMaterial): void {
    const d = this.detailed.get(m);
    if (!d) return;
    m.normalMap = null; m.aoMap = null;
    if (d.r) { m.roughnessMap = null; m.roughness = Math.min(d.rough, 0.86); }
    m.needsUpdate = true;
  }

  private restoreDetail(m: THREE.MeshStandardMaterial): void {
    const d = this.detailed.get(m);
    if (!d) return;
    m.normalMap = d.n; m.aoMap = d.a;
    if (d.r) { m.roughnessMap = d.r; m.roughness = d.rough; }
    m.needsUpdate = true;
  }

  /** Full PBR map set, or base colour only (the Low tier: one texture fetch per pixel instead of three). */
  setDetail(on: boolean): void {
    if (on === this.detail) return;
    this.detail = on;
    for (const m of this.detailed.keys()) if (on) this.restoreDetail(m); else this.stripDetail(m);
  }

  setMsaa(on: boolean): void {
    this.msaa = on;
    for (const m of this.foliage) if (m.alphaToCoverage !== on) { m.alphaToCoverage = on; m.needsUpdate = true; }
  }

  setAnisotropy(n: number): void {
    this.anisotropy = n;
    for (const m of this.stencilled) {
      const s = m as THREE.MeshStandardMaterial;
      for (const t of [s.map, s.normalMap, s.roughnessMap]) if (t && t.anisotropy !== n && !(t as THREE.CanvasTexture).isCanvasTexture) { t.anisotropy = n; t.needsUpdate = true; }
    }
  }
}

import * as THREE from 'three';
import type { MatId } from '../core/types';

/** Deterministic PRNG so procedural textures are identical on every load. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

function canvasTex(size: number, draw: (ctx: CanvasRenderingContext2D, s: number) => void, repeat = true): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d')!, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

const speckle = (ctx: CanvasRenderingContext2D, s: number, r: () => number, n: number, cols: string[], min: number, max: number, alpha = 1) => {
  for (let i = 0; i < n; i++) {
    ctx.globalAlpha = alpha * (0.5 + r() * 0.5);
    ctx.fillStyle = cols[Math.floor(r() * cols.length)]!;
    const x = r() * s, y = r() * s, w = min + r() * (max - min), h = w * (0.6 + r() * 0.6), a = r() * Math.PI;
    for (const [ox, oy] of [[0, 0], [s, 0], [-s, 0], [0, s], [0, -s]]) {       // wrap so the tile is seamless
      ctx.beginPath(); ctx.ellipse(x + ox!, y + oy!, w, h, a, 0, Math.PI * 2); ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
};

function plasterTex(base: string, seed: number): THREE.CanvasTexture {
  return canvasTex(256, (ctx, s) => {
    const r = rng(seed);
    ctx.fillStyle = base; ctx.fillRect(0, 0, s, s);
    speckle(ctx, s, r, 160, ['#ffffff', '#8a7a62'], 6, 26, 0.012);
    speckle(ctx, s, r, 2600, ['#ffffff', '#6b5d4a'], 0.5, 1.6, 0.045);
  });
}

function terrazzoTex(): THREE.CanvasTexture {
  return canvasTex(512, (ctx, s) => {
    const r = rng(7);
    ctx.fillStyle = '#e9e2d4'; ctx.fillRect(0, 0, s, s);
    speckle(ctx, s, r, 520, ['#c9b79b', '#a8b3a0', '#d9c9ad', '#b98f6a', '#8d968a', '#f6f1e6'], 2.5, 8, 0.85);
    speckle(ctx, s, r, 1400, ['#7f786c', '#f8f4ea', '#b7a88f'], 0.7, 2.2, 0.7);
  });
}

function stoneTex(base: string, seed: number): THREE.CanvasTexture {
  return canvasTex(512, (ctx, s) => {
    const r = rng(seed);
    ctx.fillStyle = base; ctx.fillRect(0, 0, s, s);
    speckle(ctx, s, r, 220, ['#ffffff', '#6e6557'], 6, 40, 0.014);
    speckle(ctx, s, r, 2200, ['#ffffff', '#4a443a'], 0.6, 1.8, 0.07);
    // Large-format slab joints: 2 x 2 per tile.
    ctx.strokeStyle = 'rgba(70,62,50,0.42)'; ctx.lineWidth = 2;
    for (const p of [0, s / 2]) { ctx.beginPath(); ctx.moveTo(p + 1, 0); ctx.lineTo(p + 1, s); ctx.stroke(); ctx.beginPath(); ctx.moveTo(0, p + 1); ctx.lineTo(s, p + 1); ctx.stroke(); }
  });
}

function woodTex(base: string, dark: string, seed: number): THREE.CanvasTexture {
  return canvasTex(512, (ctx, s) => {
    const r = rng(seed);
    ctx.fillStyle = base; ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 150; i++) {
      ctx.globalAlpha = 0.05 + r() * 0.1;
      ctx.strokeStyle = r() > 0.4 ? dark : '#ffffff';
      ctx.lineWidth = 0.6 + r() * 2;
      const y = r() * s, wob = 2 + r() * 5;
      ctx.beginPath(); ctx.moveTo(0, y);
      for (let x = 0; x <= s; x += 32) ctx.lineTo(x, y + Math.sin((x / s) * Math.PI * 2 * Math.round(1 + r() * 2)) * wob);
      ctx.stroke();
    }
    ctx.globalAlpha = 0.38; ctx.strokeStyle = dark; ctx.lineWidth = 2;
    for (let i = 0; i < 4; i++) { const y = (i * s) / 4 + 1; ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(s, y); ctx.stroke(); }   // board joints
    ctx.globalAlpha = 1;
  });
}

function grassTex(): THREE.CanvasTexture {
  return canvasTex(256, (ctx, s) => {
    const r = rng(21);
    ctx.fillStyle = '#7f9a62'; ctx.fillRect(0, 0, s, s);
    speckle(ctx, s, r, 700, ['#93ad70', '#6d8a55', '#88a468', '#a3b878'], 1.2, 5, 0.55);
    speckle(ctx, s, r, 1500, ['#5f7c4a', '#b3c487'], 0.4, 1.3, 0.5);
  });
}

function roofTex(): THREE.CanvasTexture {
  return canvasTex(256, (ctx, s) => {
    const r = rng(33);
    ctx.fillStyle = '#b4674a'; ctx.fillRect(0, 0, s, s);
    for (let row = 0; row < 8; row++) for (let col = 0; col < 8; col++) {
      ctx.fillStyle = ['#b86a4c', '#a95f44', '#c07352', '#9f5a41'][Math.floor(r() * 4)]!;
      ctx.fillRect(col * 32 + (row % 2) * 16 - 16, row * 32, 31, 30);
      ctx.fillRect(col * 32 + (row % 2) * 16 - 16 + s, row * 32, 31, 30);
    }
    ctx.fillStyle = 'rgba(60,30,20,0.25)';
    for (let row = 0; row < 8; row++) ctx.fillRect(0, row * 32 + 28, s, 4);
  });
}

function gravelTex(): THREE.CanvasTexture {
  return canvasTex(256, (ctx, s) => {
    const r = rng(41);
    ctx.fillStyle = '#cfc6b4'; ctx.fillRect(0, 0, s, s);
    speckle(ctx, s, r, 2400, ['#b9ae99', '#e2dccd', '#a59a86', '#d7cdb9'], 1, 3.2, 0.9);
  });
}

/** One material per id, shared by every room, so stencil state can be driven centrally. */
export class MaterialLib {
  readonly mats = new Map<MatId, THREE.Material>();
  /** Every material that takes part in room passes and must obey the portal stencil test. */
  readonly stencilled: THREE.Material[] = [];
  /** World metres covered by one texture tile, per material. */
  readonly tile = new Map<MatId, number>();

  constructor() {
    const std = (id: MatId, o: THREE.MeshStandardMaterialParameters, tile = 0) => {
      const m = new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0, ...o });
      this.mats.set(id, m); this.tile.set(id, tile); this.register(m);
      return m;
    };
    std('plaster', { map: plasterTex('#f1ebdf', 1), roughness: 0.95 }, 2.4);
    std('plasterWarm', { map: plasterTex('#ecdcc4', 2), roughness: 0.95 }, 2.4);
    std('plasterSage', { map: plasterTex('#cdd6c2', 3), roughness: 0.95 }, 2.4);
    std('white', { color: 0xf7f4ee, roughness: 0.96 });
    std('wood', { map: woodTex('#c9a476', '#7d5a38', 4), roughness: 0.62 }, 1.6);
    std('woodDark', { map: woodTex('#8f6b48', '#4a3320', 5), roughness: 0.6 }, 1.6);
    std('terrazzo', { map: terrazzoTex(), roughness: 0.42 }, 2.0);
    std('stone', { map: stoneTex('#d9d2c3', 6), roughness: 0.7 }, 2.4);
    std('stoneDark', { map: stoneTex('#aaa293', 8), roughness: 0.7 }, 2.4);
    std('brass', { color: 0xc49a4a, roughness: 0.36, metalness: 0.9 });
    std('green', { color: 0x6f8f72, roughness: 0.75 });
    std('foliage', { color: 0x7c9a5c, roughness: 0.9 });
    std('foliageDark', { color: 0x58764a, roughness: 0.9 });
    std('grass', { map: grassTex(), roughness: 0.98 }, 3.0);
    std('roof', { map: roofTex(), roughness: 0.8 }, 1.4);
    std('gravel', { map: gravelTex(), roughness: 0.98 }, 1.6);
    std('trunk', { color: 0x7a6248, roughness: 0.9 });
    std('fabric', { color: 0xb9a48a, roughness: 0.98 });
    std('water', { color: 0x8fb3b8, roughness: 0.15, metalness: 0.2 });
    std('glass', { color: 0xcfe6df, roughness: 0.08, metalness: 0, transparent: true, opacity: 0.2, depthWrite: false, side: THREE.DoubleSide });
    const glow = new THREE.MeshBasicMaterial({ color: 0xfff4d8 });
    this.mats.set('skyGlow', glow); this.tile.set('skyGlow', 0); this.register(glow);
  }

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

  /** Restrict every room material to pixels whose stencil value equals the recursion level. */
  setStencilLevel(level: number): void {
    for (const m of this.stencilled) m.stencilRef = level;
  }

  setAnisotropy(n: number): void {
    for (const m of this.mats.values()) {
      const map = (m as THREE.MeshStandardMaterial).map;
      if (map) { map.anisotropy = n; map.needsUpdate = true; }
    }
  }
}

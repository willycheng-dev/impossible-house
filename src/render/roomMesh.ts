import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { DOOR_H, DOOR_W, HALF_PI, WALL_T, toWorld, v3 } from '../core/math';
import type { EndpointDef, MatId, ModelPrim, Prim, RoomDef, ScatterPrim } from '../core/types';
import { Soup, bevelBox, lathe, prism, sweep, tube } from './geo';
import type { MaterialLib } from './materials';
import { SYMBOLS, type PathSink } from './symbols';

export const LAYER_OPAQUE = 0;
export const LAYER_TRANSPARENT = 1;

/** Non-indexed box with UVs in world metres so textures keep a constant scale on every surface. */
function boxGeo(min: { x: number; y: number; z: number }, max: { x: number; y: number; z: number }, tile: number): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], uv: number[] = [];
  const t = tile > 0 ? 1 / tile : 0;
  const quad = (a: number[], b: number[], c: number[], d: number[], n: number[], uvOf: (p: number[]) => [number, number]) => {
    for (const p of [a, b, c, a, c, d]) { pos.push(p[0]!, p[1]!, p[2]!); nor.push(n[0]!, n[1]!, n[2]!); const [u, v] = uvOf(p); uv.push(u * t, v * t); }
  };
  const { x: x0, y: y0, z: z0 } = min, { x: x1, y: y1, z: z1 } = max;
  quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0], (p) => [-p[2]!, p[1]!]);
  quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], (p) => [p[2]!, p[1]!]);
  quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0], (p) => [p[0]!, -p[2]!]);
  quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0], (p) => [p[0]!, p[2]!]);
  quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], (p) => [p[0]!, p[1]!]);
  quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1], (p) => [-p[0]!, p[1]!]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return g;
}

/** Strip a three.js geometry down to position / normal and give it world-metre box-projected UVs. */
const plain = (g: THREE.BufferGeometry, tile: number): THREE.BufferGeometry => {
  const n = g.index ? g.toNonIndexed() : g;
  const s = new Soup();
  s.pos = Array.from(n.getAttribute('position').array as Float32Array);
  s.nor = Array.from(n.getAttribute('normal').array as Float32Array);
  if (n !== g) n.dispose();
  g.dispose();
  return s.build(tile);
};

export function symbolShapes(id: keyof typeof SYMBOLS): THREE.Shape[] {
  const mk = <T extends THREE.Path>(p: T, o: (s: PathSink) => void): T => {
    o({
      moveTo: (x, y) => p.moveTo(x, y), lineTo: (x, y) => p.lineTo(x, y),
      quadTo: (cx, cy, x, y) => p.quadraticCurveTo(cx, cy, x, y),
      arc: (cx, cy, r, a0, a1, ccw) => p.absarc(cx, cy, r, a0, a1, !ccw),
      close: () => p.closePath(),
    });
    return p;
  };
  const s = SYMBOLS[id];
  const shapes = s.solids.map((o) => mk(new THREE.Shape(), o));
  for (const h of s.holes ?? []) shapes[0]!.holes.push(mk(new THREE.Path(), h));
  return shapes;
}

/** Decal and card geometry keeps explicit 0..1 UVs. */
function quadUv(p: { x: number; y: number; z: number }[], uv: number[][]): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], uvs: number[] = [];
  const n = new THREE.Vector3().subVectors(p[1] as THREE.Vector3Like, p[0] as THREE.Vector3Like).cross(new THREE.Vector3().subVectors(p[3] as THREE.Vector3Like, p[0] as THREE.Vector3Like)).normalize();
  for (const i of [0, 1, 2, 0, 2, 3]) { pos.push(p[i]!.x, p[i]!.y, p[i]!.z); nor.push(n.x, n.y, n.z); uvs.push(uv[i]![0]!, uv[i]![1]!); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  return g;
}

function primGeo(p: Exclude<Prim, { kind: 'model' } | { kind: 'scatter' }>, tile: number): THREE.BufferGeometry {
  switch (p.kind) {
    case 'box': return boxGeo(p.min, p.max, tile);
    case 'cyl': { const g = new THREE.CylinderGeometry(p.rTop ?? p.r, p.r, p.h, p.segs ?? 24); g.translate(p.pos.x, p.pos.y + p.h / 2, p.pos.z); return plain(g, tile); }
    case 'sphere': { const g = new THREE.SphereGeometry(p.r, 24, 16); if (p.scale) g.scale(p.scale.x, p.scale.y, p.scale.z); g.translate(p.pos.x, p.pos.y, p.pos.z); return plain(g, tile); }
    case 'cone': { const g = new THREE.ConeGeometry(p.r, p.h, 24); g.translate(p.pos.x, p.pos.y + p.h / 2, p.pos.z); return plain(g, tile); }
    case 'pyramid': {
      const g = new THREE.ConeGeometry(Math.SQRT1_2, 1, 4, 1);
      g.rotateY(Math.PI / 4); g.scale(p.w, p.h, p.d); g.translate(p.pos.x, p.pos.y + p.h / 2, p.pos.z);
      const n = g.toNonIndexed(); n.computeVertexNormals(); g.dispose();
      return plain(n, tile);
    }
    case 'torus': {
      const g = new THREE.TorusGeometry(p.R, p.r, 12, 64);
      if (p.axis === 'y') g.rotateX(Math.PI / 2); else if (p.axis === 'x') g.rotateY(Math.PI / 2);
      g.translate(p.pos.x, p.pos.y, p.pos.z); return plain(g, tile);
    }
    case 'arch': {
      const R = p.R;
      const l = new THREE.Shape(); l.moveTo(-R, 0); l.lineTo(0, 0); l.absarc(0, -R, R, Math.PI / 2, Math.PI, false); l.closePath();
      const r = new THREE.Shape(); r.moveTo(R, 0); r.lineTo(R, -R); r.absarc(0, -R, R, 0, Math.PI / 2, false); r.closePath();
      const g = new THREE.ExtrudeGeometry([l, r], { depth: p.n1 - p.n0, bevelEnabled: false, curveSegments: 24 });
      if (p.normal === 'z') g.translate(p.uc, p.vTop, p.n0);
      else { g.rotateY(-Math.PI / 2); g.translate(p.n1, p.vTop, p.uc); }
      return plain(g, tile);
    }
    case 'emblem': {
      // A cast plaque: the symbol stands proud with a small rounded bevel.
      const bevel = Math.min(0.012, p.depth * 0.35) / p.size;
      const g = new THREE.ExtrudeGeometry(symbolShapes(p.symbol), { depth: p.depth / p.size - bevel, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3, curveSegments: 20 });
      g.scale(p.size, p.size, p.size); g.rotateY((p.q * Math.PI) / 2); g.translate(p.pos.x, p.pos.y, p.pos.z);
      return plain(g, tile);
    }
    case 'inlay': {
      const g = new THREE.ShapeGeometry(symbolShapes(p.symbol), 20);
      g.scale(p.size, p.size, p.size); g.rotateX(-Math.PI / 2); g.translate(p.pos.x, p.pos.y + 0.004, p.pos.z);
      return plain(g, tile);
    }
    case 'bbox': { const s = new Soup(); bevelBox(s, p.min, p.max, p.bevel); return s.build(tile); }
    case 'sweep': { const s = new Soup(); sweep(s, p.path, p.n, p.profile, { closed: p.closed, caps: p.caps }); return s.build(tile); }
    case 'lathe': { const s = new Soup(); lathe(s, p.pos, p.profile, p.segs ?? 24, { capTop: p.capTop }); return s.build(tile, { cyl: p.pos, r: Math.max(...p.profile.map((q) => q[0])) }); }
    case 'tube': { const s = new Soup(); tube(s, p.path, p.r, p.segs ?? 8, p.closed); return s.build(tile); }
    case 'prism': { const s = new Soup(); prism(s, p.pts, p.n, p.depth); return s.build(tile); }
    case 'blob': {
      const { x, y, z } = p.pos, w = p.w / 2, d = p.d / 2;
      return quadUv([v3(x - w, y, z + d), v3(x + w, y, z + d), v3(x + w, y, z - d), v3(x - w, y, z - d)], [[0, 0], [1, 0], [1, 1], [0, 1]]);
    }
    case 'strip': {
      // Darkest along a→b, fading over w toward cross(up, direction).
      const dx = p.b.x - p.a.x, dz = p.b.z - p.a.z, l = Math.hypot(dx, dz) || 1, ox = (dz / l) * p.w, oz = (-dx / l) * p.w;
      return quadUv([p.a, p.b, v3(p.b.x + ox, p.b.y, p.b.z + oz), v3(p.a.x + ox, p.a.y, p.a.z + oz)], [[0, 1], [1, 1], [1, 0], [0, 0]]);
    }
    case 'card': return quadUv(p.pts, [[0, 0], [1, 0], [1, 1], [0, 1]]);
  }
}

// ----------------------------------------------------------------------------- door dressing
/** Architrave: inner bead, fascia and a raised back band. Listed so the face is to the left of travel. */
const ARCHITRAVE: [number, number][] = [[0, 0], [0, 0.015], [0.005, 0.021], [0.011, 0.021], [0.015, 0.016], [0.068, 0.019], [0.073, 0.027], [0.082, 0.035], [0.104, 0.035], [0.113, 0.028], [0.116, 0]];
const HEAD_CORNICE: [number, number][] = [[0, 0.062], [0.064, 0.062], [0.064, 0.05], [0.058, 0.044], [0.05, 0.04], [0.038, 0.026], [0.022, 0.016], [0.016, 0.01], [0.016, 0], [0, 0]];

/** Static door dressing generated from the endpoint itself: lining, moulded architrave, plinth blocks, frieze and cornice. */
export function endpointPrims(e: EndpointDef): Prim[] {
  const out: Prim[] = [];
  const W = (x: number, y: number, z: number) => toWorld(e, v3(x, y, z));
  const dirOf = (x: number, z: number) => { const a = toWorld(e, v3(0, 0, 0)), b = toWorld(e, v3(x, 0, z)); return v3(b.x - a.x, 0, b.z - a.z); };
  const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, mat: MatId, bevel = 0.004) => {
    const a = W(x0, y0, z0), b = W(x1, y1, z1);
    out.push({ kind: 'bbox', min: v3(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.min(a.z, b.z)), max: v3(Math.max(a.x, b.x), Math.max(a.y, b.y), Math.max(a.z, b.z)), bevel, mat, shadow: false });
  };
  const w = DOOR_W / 2, h = DOOR_H, f = WALL_T;
  // Lining inside the wall thickness.
  box(-w, -w + 0.02, 0, h, 0.004, f, 'woodDark', 0.002); box(w - 0.02, w, 0, h, 0.004, f, 'woodDark', 0.002); box(-w, w, h - 0.02, h, 0.004, f, 'woodDark', 0.002);
  // Moulded architrave up one jamb, across the head and down the other, standing on plinth blocks.
  const pb = 0.17;
  out.push({ kind: 'sweep', path: [W(-w, pb, f), W(-w, h, f), W(w, h, f), W(w, pb, f)], n: dirOf(0, 1), profile: ARCHITRAVE, mat: 'wood', shadow: false });
  box(-w - 0.124, -w + 0.002, 0, pb, f, f + 0.042, 'wood', 0.006); box(w - 0.002, w + 0.124, 0, pb, f, f + 0.042, 'wood', 0.006);
  // Frieze board carrying the sign, capped by a small cornice.
  box(-w - 0.116, w + 0.116, h + 0.116, h + 0.5, f, f + 0.014, 'wood', 0.003);
  out.push({ kind: 'sweep', path: [W(w + 0.13, h + 0.5, f), W(-w - 0.13, h + 0.5, f)], n: v3(0, 1, 0), profile: HEAD_CORNICE, mat: 'wood', shadow: false });
  box(-0.37, 0.37, h + 0.19, h + 0.49, f + 0.014, f + 0.02, 'brass', 0.003);
  for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
    const c = W(sx * 0.35, h + 0.34 + sy * 0.132, f + 0.02), n = dirOf(0, 1);
    out.push({ kind: 'prism', pts: [0, 1, 2, 3, 4, 5].map((i) => { const a = (i / 6) * Math.PI * 2, r = 0.008, t = dirOf(1, 0); return v3(c.x + t.x * Math.cos(a) * r, c.y + Math.sin(a) * r, c.z + t.z * Math.cos(a) * r); }), n, depth: -0.004, mat: 'bronze', shadow: false });
  }
  // Threshold.
  box(-w, w, -0.001, 0.007, 0.004, f + 0.034, 'brass', 0.003);
  return out;
}

export interface RoomMeshes { group: THREE.Group; triangles: number; models: ModelPrim[]; scatters: ScatterPrim[] }

const NO_SHADOW = new Set<MatId>(['glass', 'skyGlow', 'lampGlass', 'contact', 'contactLine', 'shaft']);
const TRANSPARENT = new Set<MatId>(['glass', 'contact', 'contactLine', 'shaft']);

/** Build one THREE.Group for a room: a handful of merged meshes, one per material. Models are returned for streaming. */
export function buildRoomMeshes(room: RoomDef, endpoints: EndpointDef[], lib: MaterialLib): RoomMeshes {
  const group = new THREE.Group();
  group.name = room.id;
  const buckets = new Map<string, { mat: MatId; shadow: boolean; geos: THREE.BufferGeometry[] }>();
  const models: ModelPrim[] = [], scatters: RoomMeshes['scatters'] = [];
  const prims = [...room.prims, ...endpoints.flatMap(endpointPrims)];
  for (const p of prims) {
    if (p.kind === 'model') { models.push(p); continue; }
    if (p.kind === 'scatter') { scatters.push(p); continue; }
    const shadow = ('shadow' in p ? p.shadow !== false : true) && !NO_SHADOW.has(p.mat) && p.kind !== 'inlay' && p.kind !== 'blob' && p.kind !== 'strip' && p.kind !== 'card';
    const key = p.mat + (shadow ? ':s' : ':n');
    let b = buckets.get(key);
    if (!b) { b = { mat: p.mat, shadow, geos: [] }; buckets.set(key, b); }
    b.geos.push(primGeo(p, lib.tile.get(p.mat) ?? 0));
  }
  let triangles = 0;
  for (const b of buckets.values()) {
    const geo = mergeGeometries(b.geos, false);
    for (const g of b.geos) g.dispose();
    if (!geo) continue;
    triangles += geo.getAttribute('position').count / 3;
    const mesh = new THREE.Mesh(geo, lib.get(b.mat));
    mesh.castShadow = b.shadow;
    mesh.receiveShadow = !NO_SHADOW.has(b.mat);
    mesh.matrixAutoUpdate = false;
    mesh.layers.set(TRANSPARENT.has(b.mat) ? LAYER_TRANSPARENT : LAYER_OPAQUE);
    if (b.mat === 'shaft') mesh.renderOrder = 5;
    group.add(mesh);
  }
  return { group, triangles, models, scatters };
}

void HALF_PI;

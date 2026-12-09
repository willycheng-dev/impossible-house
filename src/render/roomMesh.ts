import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { DOOR_H, DOOR_W, WALL_T, v3 } from '../core/math';
import type { EndpointDef, MatId, Prim, RoomDef } from '../core/types';
import { localBox } from '../core/world';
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

const plain = (g: THREE.BufferGeometry): THREE.BufferGeometry => {
  const n = g.index ? g.toNonIndexed() : g;
  for (const k of Object.keys(n.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') n.deleteAttribute(k);
  return n;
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

function primGeo(p: Prim, tile: number): THREE.BufferGeometry {
  switch (p.kind) {
    case 'box': return boxGeo(p.min, p.max, tile);
    case 'cyl': { const g = new THREE.CylinderGeometry(p.rTop ?? p.r, p.r, p.h, p.segs ?? 16); g.translate(p.pos.x, p.pos.y + p.h / 2, p.pos.z); return plain(g); }
    case 'sphere': { const g = new THREE.SphereGeometry(p.r, 18, 12); if (p.scale) g.scale(p.scale.x, p.scale.y, p.scale.z); g.translate(p.pos.x, p.pos.y, p.pos.z); return plain(g); }
    case 'cone': { const g = new THREE.ConeGeometry(p.r, p.h, 16); g.translate(p.pos.x, p.pos.y + p.h / 2, p.pos.z); return plain(g); }
    case 'pyramid': {
      const g = new THREE.ConeGeometry(Math.SQRT1_2, 1, 4, 1);
      g.rotateY(Math.PI / 4); g.scale(p.w, p.h, p.d); g.translate(p.pos.x, p.pos.y + p.h / 2, p.pos.z);
      const n = plain(g); n.computeVertexNormals(); return n;
    }
    case 'torus': {
      const g = new THREE.TorusGeometry(p.R, p.r, 8, 40);
      if (p.axis === 'y') g.rotateX(Math.PI / 2); else if (p.axis === 'x') g.rotateY(Math.PI / 2);
      g.translate(p.pos.x, p.pos.y, p.pos.z); return plain(g);
    }
    case 'arch': {
      const R = p.R;
      const l = new THREE.Shape(); l.moveTo(-R, 0); l.lineTo(0, 0); l.absarc(0, -R, R, Math.PI / 2, Math.PI, false); l.closePath();
      const r = new THREE.Shape(); r.moveTo(R, 0); r.lineTo(R, -R); r.absarc(0, -R, R, 0, Math.PI / 2, false); r.closePath();
      const g = new THREE.ExtrudeGeometry([l, r], { depth: p.n1 - p.n0, bevelEnabled: false, curveSegments: 14 });
      if (p.normal === 'z') g.translate(p.uc, p.vTop, p.n0);
      else { g.rotateY(-Math.PI / 2); g.translate(p.n1, p.vTop, p.uc); }
      return plain(g);
    }
    case 'emblem': {
      const g = new THREE.ExtrudeGeometry(symbolShapes(p.symbol), { depth: p.depth / p.size, bevelEnabled: false, curveSegments: 10 });
      g.scale(p.size, p.size, p.size); g.rotateY((p.q * Math.PI) / 2); g.translate(p.pos.x, p.pos.y, p.pos.z);
      return plain(g);
    }
    case 'inlay': {
      const g = new THREE.ShapeGeometry(symbolShapes(p.symbol), 10);
      g.scale(p.size, p.size, p.size); g.rotateX(-Math.PI / 2); g.translate(p.pos.x, p.pos.y + 0.004, p.pos.z);
      return plain(g);
    }
  }
}

/** Static door dressing generated from the endpoint itself: reveal lining, casing and sign backing. */
export function endpointPrims(e: EndpointDef): Prim[] {
  const out: Prim[] = [];
  const add = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, mat: MatId) => {
    const b = localBox(e, x0, x1, y0, y1, z0, z1);
    out.push({ kind: 'box', min: v3(b.min.x, e.pos.y + y0, b.min.z), max: v3(b.max.x, e.pos.y + y1, b.max.z), mat, shadow: false });
  };
  const w = DOOR_W / 2, h = DOOR_H, f = WALL_T;
  // Reveal lining (inside the wall thickness) and a casing proud of the wall face.
  add(-w, -w + 0.02, 0, h, 0.004, f, 'woodDark'); add(w - 0.02, w, 0, h, 0.004, f, 'woodDark'); add(-w, w, h - 0.02, h, 0.004, f, 'woodDark');
  add(-w - 0.11, -w, 0, h + 0.11, f, f + 0.028, 'wood'); add(w, w + 0.11, 0, h + 0.11, f, f + 0.028, 'wood'); add(-w, w, h, h + 0.11, f, f + 0.028, 'wood');
  add(-w, w, -0.001, 0.006, 0.004, f + 0.03, 'brass');                               // threshold strip
  add(-0.36, 0.36, h + 0.2, h + 0.48, f, f + 0.02, 'brass');                          // sign backing
  return out;
}

export interface RoomMeshes { group: THREE.Group; triangles: number }

/** Build one THREE.Group for a room: a handful of merged meshes, one per material. */
export function buildRoomMeshes(room: RoomDef, endpoints: EndpointDef[], lib: MaterialLib): RoomMeshes {
  const group = new THREE.Group();
  group.name = room.id;
  const buckets = new Map<string, { mat: MatId; shadow: boolean; geos: THREE.BufferGeometry[] }>();
  const prims = [...room.prims, ...endpoints.flatMap(endpointPrims)];
  for (const p of prims) {
    const shadow = ('shadow' in p ? p.shadow !== false : true) && p.mat !== 'glass' && p.mat !== 'skyGlow' && p.kind !== 'inlay';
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
    mesh.receiveShadow = b.mat !== 'skyGlow' && b.mat !== 'glass';
    mesh.matrixAutoUpdate = false;
    mesh.layers.set(b.mat === 'glass' ? LAYER_TRANSPARENT : LAYER_OPAQUE);
    group.add(mesh);
  }
  if (room.outdoor) group.add(skyDome(lib));
  return { group, triangles };
}

function skyDome(lib: MaterialLib): THREE.Object3D {
  const g = new THREE.SphereGeometry(180, 24, 16);
  const pos = g.getAttribute('position'), col = new Float32Array(pos.count * 3);
  const top = new THREE.Color(0x7fb0dc), mid = new THREE.Color(0xc4def0), low = new THREE.Color(0xeef1ea), c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const t = pos.getY(i) / 180;
    if (t > 0) c.copy(mid).lerp(top, Math.min(1, t * 1.5)); else c.copy(mid).lerp(low, Math.min(1, -t * 6));
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const dome = new THREE.Mesh(g, lib.register(new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, depthWrite: false, toneMapped: false })));
  dome.renderOrder = -10;
  const root = new THREE.Group();
  root.add(dome);
  // A few soft clouds.
  const cloud = lib.register(new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, depthWrite: false, toneMapped: false }));
  const spots: [number, number, number, number][] = [[-70, 70, -120, 26], [40, 85, -130, 32], [110, 60, -60, 22], [-120, 75, 30, 28], [60, 95, 110, 30], [-30, 100, 130, 24]];
  for (const [x, y, z, s] of spots) {
    for (let k = 0; k < 3; k++) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8), cloud);
      m.position.set(x + k * s * 0.7 - s * 0.7, y + (k === 1 ? s * 0.12 : 0), z);
      m.scale.set(s * (k === 1 ? 1 : 0.7), s * 0.22, s * 0.5);
      m.renderOrder = -9;
      root.add(m);
    }
  }
  root.traverse((o) => { o.matrixAutoUpdate = false; o.updateMatrix(); (o as THREE.Mesh).frustumCulled = false; });
  return root;
}

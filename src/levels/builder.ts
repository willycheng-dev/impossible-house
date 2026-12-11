import { type Box3, DOOR_H, DOOR_W, type V3, WALL_T, v3 } from '../core/math';
import type { Collider, EndpointDef, L10n, MatId, ModelSpot, Prim, RoomDef, RoomLight, Surface, SymbolId } from '../core/types';

export type Side = 'N' | 'S' | 'E' | 'W';
export interface Hole { u0: number; u1: number; v0: number; v1: number }
export interface BoxOpts { collide?: boolean; kind?: 'solid' | 'glass'; surface?: Surface; shadow?: boolean; occluder?: boolean }
export interface DoorSpec { id: string; side: Side; coord: number; at: number; y?: number; symbol: SymbolId; label: L10n; controlled?: boolean }

const T = WALL_T;

/** Collects render primitives, colliders and endpoints for one room. Pure data — no rendering. */
export class RoomBuilder {
  prims: Prim[] = [];
  colliders: Collider[] = [];
  endpoints: EndpointDef[] = [];

  /** Lighting preset, known up front so daylight shafts can follow the room's sun. */
  constructor(readonly id: string, readonly light?: RoomLight) {}

  /** Chamfered visual with exactly the collision semantics of box(). */
  bbox(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, mat: MatId, bevel = 0.006, o: BoxOpts = {}): void {
    const min = v3(Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1));
    const max = v3(Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1));
    this.prims.push({ kind: 'bbox', min, max, bevel, mat, shadow: o.shadow });
    if (o.collide !== false) this.colliders.push({ min, max, kind: o.kind ?? 'solid', surface: o.surface, occluder: o.occluder });
  }

  /** The collider box() would have produced, for objects whose visual is built from richer parts. */
  solid(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, o: BoxOpts = {}): void {
    const min = v3(Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1));
    const max = v3(Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1));
    this.colliders.push({ min, max, kind: o.kind ?? 'solid', surface: o.surface, occluder: o.occluder });
  }

  /** Visual-only chamfered box (no collider). */
  vb(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, mat: MatId, bevel = 0.006, shadow = true): void {
    this.bbox(x0, y0, z0, x1, y1, z1, mat, bevel, { collide: false, shadow });
  }

  box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, mat: MatId, o: BoxOpts = {}): void {
    const min = v3(Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1));
    const max = v3(Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1));
    this.prims.push({ kind: 'box', min, max, mat, shadow: o.shadow });
    if (o.collide !== false) this.colliders.push({ min, max, kind: o.kind ?? 'solid', surface: o.surface, occluder: o.occluder });
  }

  col(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, kind: 'solid' | 'glass' = 'solid'): void {
    this.colliders.push({ min: v3(Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1)), max: v3(Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1)), kind });
  }

  add(p: Prim): void { this.prims.push(p); }

  /** A slab perpendicular to `normal`, spanning [n0,n1], with rectangular holes in (u,v). */
  slab(normal: 'x' | 'y' | 'z', n0: number, n1: number, u0: number, u1: number, v0: number, v1: number, holes: Hole[], mat: MatId, o: BoxOpts = {}): void {
    const put = (a0: number, a1: number, b0: number, b1: number) => {
      if (a1 - a0 < 1e-6 || b1 - b0 < 1e-6) return;
      if (normal === 'z') this.box(a0, b0, n0, a1, b1, n1, mat, o);
      else if (normal === 'x') this.box(n0, b0, a0, n1, b1, a1, mat, o);
      else this.box(a0, n0, b0, a1, n1, b1, mat, o);
    };
    let cur = u0;
    for (const h of [...holes].sort((a, b) => a.u0 - b.u0)) {
      if (h.u0 < cur - 1e-6) throw new Error(`room ${this.id}: overlapping holes in slab`);
      put(cur, h.u0, v0, v1);
      put(h.u0, h.u1, v0, h.v0);
      put(h.u0, h.u1, h.v1, v1);
      cur = h.u1;
    }
    put(cur, u1, v0, v1);
  }

  /** Wall on a given side of an interior edge. `coord` is the interior face; the slab lies outside it. */
  wall(side: Side, coord: number, from: number, to: number, y0: number, y1: number, holes: Hole[], mat: MatId): void {
    const o = { occluder: true };
    if (side === 'N') this.slab('z', coord - T, coord, from, to, y0, y1, holes, mat, o);
    else if (side === 'S') this.slab('z', coord, coord + T, from, to, y0, y1, holes, mat, o);
    else if (side === 'W') this.slab('x', coord - T, coord, from, to, y0, y1, holes, mat, o);
    else this.slab('x', coord, coord + T, from, to, y0, y1, holes, mat, o);
  }

  /** Register a portal endpoint on a wall and return the hole to cut for it. */
  door(d: DoorSpec): Hole {
    const y = d.y ?? 0;
    let pos: V3, q: number;
    if (d.side === 'N') { pos = v3(d.at, y, d.coord - T); q = 0; }
    else if (d.side === 'S') { pos = v3(d.at, y, d.coord + T); q = 2; }
    else if (d.side === 'W') { pos = v3(d.coord - T, y, d.at); q = 1; }
    else { pos = v3(d.coord + T, y, d.at); q = 3; }
    this.endpoints.push({ id: d.id, room: this.id, pos, q, symbol: d.symbol, label: d.label, controlled: d.controlled });
    return { u0: d.at - DOOR_W / 2, u1: d.at + DOOR_W / 2, v0: y, v1: y + DOOR_H };
  }

  finish(o: { chapter: number; name: L10n; bounds: Box3; spawn: { pos: V3; yaw: number }; light: RoomLight; outdoor?: boolean }): RoomDef {
    return { id: this.id, prims: this.prims, colliders: this.colliders, ...o };
  }
}

// ------------------------------------------------------------ mouldings
/** Deterministic 0..1 hash so dressing is varied but identical on every load. */
export function hash(a: number, b: number, c = 0): number {
  const s = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453;
  return s - Math.floor(s);
}
type Profile = [number, number][];
const scaleP = (p: Profile, k: number): Profile => p.map(([a, n]) => [a * k, n * k]);
/** Skirting board: flat with a stepped, rounded top. (out from wall, up) */
export const SKIRT: Profile = [[0, 0.16], [0.011, 0.16], [0.016, 0.153], [0.016, 0.132], [0.022, 0.124], [0.024, 0.012], [0.024, 0]];
/** Plaster cornice: fillet, cove, bead. (out from wall, down from ceiling) */
export const CORNICE: Profile = [[0.13, 0], [0.13, -0.016], [0.12, -0.024], [0.106, -0.03], [0.086, -0.044], [0.062, -0.068], [0.042, -0.098], [0.03, -0.118], [0.016, -0.124], [0.016, -0.15], [0, -0.15]];

/** Interior perimeter in the winding that makes mouldings face into the room. */
export const loopIn = (x0: number, x1: number, z0: number, z1: number): [number, number][] => [[x1, z0], [x0, z0], [x0, z1], [x1, z1]];
/** Perimeter of a solid in the winding that makes mouldings face outward. */
export const loopOut = (x0: number, x1: number, z0: number, z1: number): [number, number][] => [[x1, z1], [x0, z1], [x0, z0], [x1, z0]];

/**
 * Skirting (broken at doorways), a mitred cornice and a soft floor shadow along a wall loop.
 * Purely visual: nothing here has a collider.
 */
export function trim(b: RoomBuilder, loop: [number, number][], h: number, o: { skirt?: MatId | null; cornice?: MatId | null; scale?: number; y?: number; ao?: boolean } = {}): void {
  const y = o.y ?? 0, n = loop.length, k = o.scale ?? 1;
  if (o.cornice !== null) b.add({ kind: 'sweep', path: loop.map(([x, z]) => v3(x, h, z)), n: v3(0, 1, 0), profile: scaleP(CORNICE, k), closed: true, mat: o.cornice ?? 'white', shadow: false });
  for (let i = 0; i < n; i++) {
    const [ax, az] = loop[i]!, [bx, bz] = loop[(i + 1) % n]!;
    const len = Math.hypot(bx - ax, bz - az), dx = (bx - ax) / len, dz = (bz - az) / len;
    const gaps: [number, number][] = [];
    for (const e of b.endpoints) {
      if (Math.abs(e.pos.y - y) > 0.01) continue;
      const px = e.pos.x - ax, pz = e.pos.z - az, t = px * dx + pz * dz, perp = Math.abs(px * dz - pz * dx);
      if (perp < 0.2 && t > 0 && t < len) gaps.push([t - DOOR_W / 2 - 0.124, t + DOOR_W / 2 + 0.124]);
    }
    gaps.sort((p, q) => p[0] - q[0]);
    const at = (t: number, yy: number) => v3(ax + dx * t, yy, az + dz * t);
    if (o.skirt !== null) {
      let cur = 0;
      const run = (t0: number, t1: number) => { if (t1 - t0 > 0.05) b.add({ kind: 'sweep', path: [at(t0, y), at(t1, y)], n: v3(0, 1, 0), profile: SKIRT, mat: o.skirt ?? 'wood', shadow: false }); };
      for (const [g0, g1] of gaps) { run(cur, g0); cur = g1; }
      run(cur, len);
    }
    if (o.ao !== false) b.add({ kind: 'strip', a: at(0, y + 0.003), b: at(len, y + 0.003), w: 0.55, mat: 'contactLine' });
  }
}

/** Soft contact shadow under a piece of furniture or a pot. */
export function ground(b: RoomBuilder, x: number, z: number, w: number, d: number, y = 0): void {
  b.add({ kind: 'blob', pos: v3(x, y + 0.004, z), w, d, mat: 'contact' });
}

/** Evenly spaced, slightly irregular instances along a line (hedges, borders). */
export function row(x0: number, z0: number, x1: number, z1: number, step: number, o: { y?: number; scale?: number; jitter?: number; vary?: number } = {}): ModelSpot[] {
  const len = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.round(len / step)), out: ModelSpot[] = [];
  const j = o.jitter ?? 0.08, vary = o.vary ?? 0.18;
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n, x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t;
    out.push({ pos: v3(x + (hash(x, z, 1) - 0.5) * j * 2, o.y ?? 0, z + (hash(x, z, 2) - 0.5) * j * 2), yaw: hash(x, z, 3) * Math.PI * 2, scale: (o.scale ?? 1) * (1 - vary / 2 + hash(x, z, 4) * vary) });
  }
  return out;
}

export interface ShellOpts {
  x0: number; x1: number; z0: number; z1: number; h: number;
  floor: MatId; wall: MatId; ceil?: MatId; surface?: Surface;
  doors?: Omit<DoorSpec, 'coord'>[];
  windows?: { side: Side; at: number; w: number; y0: number; y1: number; arch?: boolean }[];
  skylights?: { x0: number; x1: number; z0: number; z1: number }[];
  base?: MatId | null;
}

/** A plain rectangular room: floor, four walls with door/window holes, ceiling with skylights, baseboards. */
export function shell(b: RoomBuilder, o: ShellOpts): void {
  const { x0, x1, z0, z1, h } = o;
  b.box(x0 - T, -0.4, z0 - T, x1 + T, 0, z1 + T, o.floor, { surface: o.surface ?? 'stone' });
  const coordOf = (s: Side) => (s === 'N' ? z0 : s === 'S' ? z1 : s === 'W' ? x0 : x1);
  const holes: Record<Side, Hole[]> = { N: [], S: [], E: [], W: [] };
  const doorSpans: Record<Side, [number, number][]> = { N: [], S: [], E: [], W: [] };
  for (const d of o.doors ?? []) {
    const hole = b.door({ ...d, coord: coordOf(d.side) });
    holes[d.side].push(hole);
    if ((d.y ?? 0) === 0) doorSpans[d.side].push([hole.u0 - 0.1, hole.u1 + 0.1]);
  }
  for (const w of o.windows ?? []) {
    holes[w.side].push({ u0: w.at - w.w / 2, u1: w.at + w.w / 2, v0: w.y0, v1: w.y1 });
    const c = coordOf(w.side);
    const n: [number, number] = w.side === 'N' ? [c - T, c] : w.side === 'S' ? [c, c + T] : w.side === 'W' ? [c - T, c] : [c, c + T];
    if (w.arch) b.add({ kind: 'arch', normal: w.side === 'N' || w.side === 'S' ? 'z' : 'x', n0: n[0], n1: n[1], uc: w.at, vTop: w.y1, R: w.w / 2, mat: o.wall });
  }
  b.wall('N', z0, x0 - T, x1 + T, 0, h, holes.N, o.wall);
  b.wall('S', z1, x0 - T, x1 + T, 0, h, holes.S, o.wall);
  b.wall('W', x0, z0, z1, 0, h, holes.W, o.wall);
  b.wall('E', x1, z0, z1, 0, h, holes.E, o.wall);
  const sky = (o.skylights ?? []).map((s) => ({ u0: s.x0, u1: s.x1, v0: s.z0, v1: s.z1 }));
  b.slab('y', h, h + 0.16, x0 - T, x1 + T, z0 - T, z1 + T, sky, o.ceil ?? 'white', { collide: false });
  for (const s of o.skylights ?? []) lightWell(b, s.x0, s.x1, s.z0, s.z1, h);
  trim(b, loopIn(x0, x1, z0, z1), h, { skirt: o.base === undefined ? 'wood' : o.base, scale: h > 5 ? 1.7 : 1 });
}

/** A short shaft above a ceiling opening: plastered well, timber lining at the ceiling, glazing bars and glass on top. */
export function lightWell(b: RoomBuilder, x0: number, x1: number, z0: number, z1: number, h: number): void {
  const t = 0.1, top = h + 1.1, o = { collide: false } as const;
  b.box(x0 - t, h, z0 - t, x1 + t, top, z0, 'white', o);
  b.box(x0 - t, h, z1, x1 + t, top, z1 + t, 'white', o);
  b.box(x0 - t, h, z0, x0, top, z1, 'white', o);
  b.box(x1, h, z0, x1 + t, top, z1, 'white', o);
  // Timber lining proud of the ceiling.
  const f = 0.075, d = 0.028;
  b.vb(x0 - f, h - d, z0 - f, x1 + f, h + 0.004, z0, 'wood', 0.006, false); b.vb(x0 - f, h - d, z1, x1 + f, h + 0.004, z1 + f, 'wood', 0.006, false);
  b.vb(x0 - f, h - d, z0, x0, h + 0.004, z1, 'wood', 0.006, false); b.vb(x1, h - d, z0, x1 + f, h + 0.004, z1, 'wood', 0.006, false);
  // Rooflight: glazing bars and a pane.
  const gy = top - 0.06, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  b.vb(cx - 0.015, gy - 0.02, z0, cx + 0.015, gy + 0.02, z1, 'bronze', 0.004, false);
  b.vb(x0, gy - 0.02, cz - 0.015, x1, gy + 0.02, cz + 0.015, 'bronze', 0.004, false);
  b.add({ kind: 'card', pts: [v3(x0, gy, z1), v3(x1, gy, z1), v3(x1, gy, z0), v3(x0, gy, z0)], mat: 'glass' });
  // Daylight shaft: the sunlit column from the rooflight to the floor, following the room's sun.
  const sun = b.light?.sun;
  if (sun && sun.y > 0.2) {
    const ox = -sun.x / sun.y, oz = -sun.z / sun.y;
    const ax0 = Math.max(x0, x0 + ox * 1.1), ax1 = Math.min(x1, x1 + ox * 1.1), az0 = Math.max(z0, z0 + oz * 1.1), az1 = Math.min(z1, z1 + oz * 1.1);
    if (ax1 - ax0 > 0.15 && az1 - az0 > 0.15) {
      const fl = (x: number, z: number) => v3(x + ox * h, 0.02, z + oz * h), ce = (x: number, z: number) => v3(x, h, z);
      const side = (xa: number, za: number, xb: number, zb: number) => b.add({ kind: 'card', pts: [fl(xa, za), fl(xb, zb), ce(xb, zb), ce(xa, za)], mat: 'shaft' });
      side(ax0, az0, ax1, az0); side(ax0, az1, ax1, az1); side(ax0, az0, ax0, az1); side(ax1, az0, ax1, az1);
    }
  }
}

// ------------------------------------------------------------ furniture
const POTTED = ['potted_plant_01', 'potted_plant_02', 'potted_plant_04', 'pachira_aquatica_01', 'calathea_orbifolia_01'];
const TREES = ['island_tree_02', 'tree_small_02', 'jacaranda_tree'];

/** A potted plant from the scanned library, sized to the footprint the collider already reserves. */
export function planter(b: RoomBuilder, x: number, z: number, o: { r?: number; h?: number; bush?: number; y?: number; mat?: MatId; pick?: number } = {}): void {
  const r = o.r ?? 0.32, h = o.h ?? 0.55, y = o.y ?? 0, bush = o.bush ?? 0.5;
  const k = o.pick ?? Math.floor(hash(x, z, b.id.length) * POTTED.length);
  const id = POTTED[k % POTTED.length]!;
  b.add({ kind: 'model', id, alt: POTTED.filter((p) => p !== id), pos: v3(x, y, z), yaw: hash(x, z, 7) * Math.PI * 2, fitH: h + bush * 1.75, fitW: r * 3.4, lodBias: 1.3 });
  ground(b, x, z, r * 3.6, r * 3.6, y);
  b.col(x - r, y, z - r, x + r, y + h + bush, z + r);
}

export function tree(b: RoomBuilder, x: number, z: number, h = 3.2, crown = 1.3, pick?: number): void {
  const k = pick ?? Math.floor(hash(x, z, 11) * TREES.length);
  const id = TREES[k % TREES.length]!;
  // Tall enough that the lowest boughs clear head height on the paths.
  b.add({ kind: 'model', id, alt: TREES.filter((p) => p !== id), pos: v3(x, -0.04, z), yaw: hash(x, z, 5) * Math.PI * 2, fitH: h + crown * 2.1 });
  ground(b, x, z, 2.2, 2.2);
  b.col(x - 0.16, 0, z - 0.16, x + 0.16, h, z + 0.16);
}

/** Turned leg: foot, taper, collar. */
const leg = (h: number, r: number): [number, number][] => [[r * 0.62, 0], [r * 0.7, 0.012], [r * 0.6, 0.03], [r * 0.72, h * 0.3], [r * 0.95, h * 0.62], [r * 0.8, h * 0.68], [r * 1.05, h * 0.74], [r * 1.05, h]];

/** Low set-down table ("drop stand"): oak top with a brass edge inlay on a walnut frame with turned legs. */
export function table(b: RoomBuilder, x0: number, z0: number, x1: number, z1: number, h = 0.5): void {
  const top = 0.04, ap = 0.075, inset = 0.07, lr = 0.032;
  b.vb(x0, h - top, z0, x1, h, z1, 'wood', 0.009);
  // Brass stringing let into the top, 4 cm in from the edge.
  const s = 0.04, t = 0.008, e = 0.0012;
  b.vb(x0 + s, h - 0.002, z0 + s, x1 - s, h + e, z0 + s + t, 'brass', 0.0006, false); b.vb(x0 + s, h - 0.002, z1 - s - t, x1 - s, h + e, z1 - s, 'brass', 0.0006, false);
  b.vb(x0 + s, h - 0.002, z0 + s, x0 + s + t, h + e, z1 - s, 'brass', 0.0006, false); b.vb(x1 - s - t, h - 0.002, z0 + s, x1 - s, h + e, z1 - s, 'brass', 0.0006, false);
  // Apron rails and a lower shelf.
  const ax0 = x0 + inset, ax1 = x1 - inset, az0 = z0 + inset, az1 = z1 - inset, ay0 = h - top - ap, ay1 = h - top;
  b.vb(ax0, ay0, az0, ax1, ay1, az0 + 0.022, 'woodDark', 0.004); b.vb(ax0, ay0, az1 - 0.022, ax1, ay1, az1, 'woodDark', 0.004);
  b.vb(ax0, ay0, az0, ax0 + 0.022, ay1, az1, 'woodDark', 0.004); b.vb(ax1 - 0.022, ay0, az0, ax1, ay1, az1, 'woodDark', 0.004);
  b.vb(ax0 + 0.03, 0.11, az0 + 0.03, ax1 - 0.03, 0.128, az1 - 0.03, 'wood', 0.005);
  for (const [lx, lz] of [[ax0 + lr * 0.4, az0 + lr * 0.4], [ax1 - lr * 0.4, az0 + lr * 0.4], [ax1 - lr * 0.4, az1 - lr * 0.4], [ax0 + lr * 0.4, az1 - lr * 0.4]] as const) {
    b.add({ kind: 'lathe', pos: v3(lx, 0, lz), profile: leg(h - top, lr), segs: 14, mat: 'woodDark' });
  }
  ground(b, (x0 + x1) / 2, (z0 + z1) / 2, (x1 - x0) * 1.35, (z1 - z0) * 1.35);
  b.col(x0, 0, z0, x1, h, z1);
  b.colliders[b.colliders.length - 1]!.surface = 'wood';
}

/** Dressed stone plinth: moulded base, die and a projecting cap. */
export function plinth(b: RoomBuilder, x: number, z: number, h = 0.45, half = 0.36): void {
  const cap = half + 0.03;
  b.vb(x - half, 0, z - half, x + half, h - 0.035, z + half, 'limestone', 0.004);
  const ring = loopOut(x - half, x + half, z - half, z + half);
  b.add({ kind: 'sweep', path: ring.map(([px, pz]) => v3(px, 0, pz)), n: v3(0, 1, 0), closed: true, mat: 'limestone', profile: [[0, 0.1], [0.008, 0.098], [0.016, 0.086], [0.02, 0.07], [0.03, 0.06], [0.032, 0.012], [0.03, 0]] });
  b.add({ kind: 'sweep', path: ring.map(([px, pz]) => v3(px, h, pz)), n: v3(0, 1, 0), closed: true, mat: 'limestone', profile: [[0.03, -0.032], [0.024, -0.042], [0.012, -0.05], [0.006, -0.062], [0, -0.066]] });
  b.vb(x - cap, h - 0.034, z - cap, x + cap, h, z + cap, 'limestone', 0.006);
  ground(b, x, z, half * 3.4, half * 3.4);
  b.col(x - half - 0.03, 0, z - half - 0.03, x + half + 0.03, h, z + half + 0.03);
}

/** Backless oak bench: three seat boards on two pegged trestle frames with a long stretcher. */
export function bench(b: RoomBuilder, x0: number, z0: number, x1: number, z1: number): void {
  const along = x1 - x0 > z1 - z0;
  // Work in (u along the length, w across) and map back to x/z.
  const u0 = along ? x0 : z0, u1 = along ? x1 : z1, w0 = along ? z0 : x0, w1 = along ? z1 : x1;
  const put = (ua: number, ya: number, wa: number, ub: number, yb: number, wb: number, mat: MatId, bevel: number) => {
    if (along) b.vb(ua, ya, wa, ub, yb, wb, mat, bevel); else b.vb(wa, ya, ua, wb, yb, ub, mat, bevel);
  };
  const gap = 0.008, bw = (w1 - w0 - gap * 2) / 3;
  for (let i = 0; i < 3; i++) put(u0, 0.418, w0 + i * (bw + gap), u1, 0.46, w0 + i * (bw + gap) + bw, 'wood', 0.007);
  for (const uc of [u0 + 0.2, u1 - 0.2]) {
    put(uc - 0.03, 0, w0 + 0.035, uc + 0.03, 0.378, w0 + 0.095, 'woodDark', 0.006);
    put(uc - 0.03, 0, w1 - 0.095, uc + 0.03, 0.378, w1 - 0.035, 'woodDark', 0.006);
    put(uc - 0.035, 0.378, w0 + 0.02, uc + 0.035, 0.418, w1 - 0.02, 'woodDark', 0.006);
    put(uc - 0.02, 0.1, w0 + 0.095, uc + 0.02, 0.15, w1 - 0.095, 'woodDark', 0.005);
    // Peg ends where the stretcher tenons come through.
    put(uc - 0.052, 0.112, (w0 + w1) / 2 - 0.012, uc + 0.052, 0.138, (w0 + w1) / 2 + 0.012, 'wood', 0.004);
  }
  put(u0 + 0.2, 0.105, (w0 + w1) / 2 - 0.022, u1 - 0.2, 0.145, (w0 + w1) / 2 + 0.022, 'woodDark', 0.005);
  ground(b, (x0 + x1) / 2, (z0 + z1) / 2, (x1 - x0) + 0.35, (z1 - z0) + 0.35);
  b.col(x0, 0, z0, x1, 0.46, z1);
}

/** Vertical timber slat screen with a sole plate and a capping rail. */
export function slats(b: RoomBuilder, x0: number, z0: number, x1: number, z1: number, h: number): void {
  const along = Math.abs(x1 - x0) > Math.abs(z1 - z0);
  const len = along ? x1 - x0 : z1 - z0, n = Math.max(2, Math.round(len / 0.16));
  for (let i = 0; i <= n; i++) {
    const t = (i / n) * len;
    if (along) b.vb(x0 + t - 0.025, 0.06, z0, x0 + t + 0.025, h, z1, 'wood', 0.005);
    else b.vb(x0, 0.06, z0 + t - 0.025, x1, h, z0 + t + 0.025, 'wood', 0.005);
  }
  if (along) { b.vb(x0 - 0.03, h, z0 - 0.012, x1 + 0.03, h + 0.07, z1 + 0.012, 'woodDark', 0.008); b.vb(x0 - 0.03, 0, z0 - 0.012, x1 + 0.03, 0.06, z1 + 0.012, 'woodDark', 0.008); }
  else { b.vb(x0 - 0.012, h, z0 - 0.03, x1 + 0.012, h + 0.07, z1 + 0.03, 'woodDark', 0.008); b.vb(x0 - 0.012, 0, z0 - 0.03, x1 + 0.012, 0.06, z1 + 0.03, 'woodDark', 0.008); }
  b.col(x0, 0, z0, x1, h, z1);
}

/** Glass partition across a room at constant x, in a slim bronze frame with a timber sole. */
export function glassWall(b: RoomBuilder, x: number, z0: number, z1: number, h: number): void {
  b.box(x - 0.02, 0.08, z0, x + 0.02, h - 0.08, z1, 'glass', { kind: 'glass', shadow: false });
  b.vb(x - 0.045, 0, z0, x + 0.045, 0.08, z1, 'bronze', 0.008);
  b.vb(x - 0.045, h - 0.08, z0, x + 0.045, h, z1, 'bronze', 0.008);
  const n = Math.round((z1 - z0) / 1.5);
  for (let i = 0; i <= n; i++) {
    const z = z0 + ((z1 - z0) * i) / n;
    b.vb(x - 0.035, 0.08, z - 0.025, x + 0.035, h - 0.08, z + 0.025, 'bronze', 0.006);
  }
  b.vb(x - 0.03, 1.02, z0, x + 0.03, 1.06, z1, 'bronze', 0.005);
  b.add({ kind: 'strip', a: v3(x + 0.045, 0.003, z0), b: v3(x + 0.045, 0.003, z1), w: -0.3, mat: 'contactLine' });
  b.add({ kind: 'strip', a: v3(x - 0.045, 0.003, z0), b: v3(x - 0.045, 0.003, z1), w: 0.3, mat: 'contactLine' });
}

/** A vestibule in front of a north-wall exit door: two fins plus a header; the gate itself is a dynamic entity. */
export function vestibuleN(b: RoomBuilder, at: number, zWall: number, h: number): Box3 {
  const x0 = at - 0.8, x1 = at + 0.8, zf = zWall + 0.95;
  b.box(x0 - 0.1, 0, zWall, x0, h, zf, 'plaster');
  b.box(x1, 0, zWall, x1 + 0.1, h, zf, 'plaster');
  b.box(x0, 2.5, zf - 0.1, x1, h, zf, 'plaster', { collide: false });
  // Oak lining on the reveals, corner posts to the room and a moulded head over the gate.
  for (const xs of [x0 - 0.1, x1]) {
    b.vb(xs - 0.012, 0, zf - 0.012, xs + 0.112, 0.14, zf + 0.012, 'wood', 0.004, false);
    b.vb(xs - 0.006, 2.5, zf - 0.006, xs + 0.106, 2.56, zf + 0.022, 'wood', 0.006, false);
  }
  b.vb(x0 - 0.1, 2.5, zf, x1 + 0.1, 2.56, zf + 0.022, 'wood', 0.006, false);
  b.vb(x0 - 0.13, 2.56, zf, x1 + 0.13, 2.6, zf + 0.04, 'wood', 0.008, false);
  b.vb(x0 - 0.004, 0, zf - 0.1, x0 + 0.02, 2.5, zf, 'woodDark', 0.004, false); b.vb(x1 - 0.02, 0, zf - 0.1, x1 + 0.004, 2.5, zf, 'woodDark', 0.004, false);
  return { min: v3(x0, 0, zf - 0.1), max: v3(x1, 2.5, zf) };
}

export const L = (en: string, zh: string): L10n => ({ en, zh });

import { type Box3, DOOR_H, DOOR_W, type V3, WALL_T, v3 } from '../core/math';
import type { Collider, EndpointDef, L10n, MatId, Prim, RoomDef, RoomLight, Surface, SymbolId } from '../core/types';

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

  constructor(readonly id: string) {}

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
  const base = o.base === undefined ? 'wood' : o.base;
  if (base) {
    const run = (side: Side, from: number, to: number) => {
      let cur = from;
      const seg = (a: number, c: number) => {
        if (c - a < 0.05) return;
        if (side === 'N') b.box(a, 0, z0, c, 0.09, z0 + 0.018, base, { collide: false, shadow: false });
        else if (side === 'S') b.box(a, 0, z1 - 0.018, c, 0.09, z1, base, { collide: false, shadow: false });
        else if (side === 'W') b.box(x0, 0, a, x0 + 0.018, 0.09, c, base, { collide: false, shadow: false });
        else b.box(x1 - 0.018, 0, a, x1, 0.09, c, base, { collide: false, shadow: false });
      };
      for (const [a, c] of doorSpans[side].sort((p, q2) => p[0] - q2[0])) { seg(cur, a); cur = c; }
      seg(cur, to);
    };
    run('N', x0, x1); run('S', x0, x1); run('W', z0, z1); run('E', z0, z1);
  }
}

/** A short shaft above a ceiling opening so daylight has somewhere to come from. */
export function lightWell(b: RoomBuilder, x0: number, x1: number, z0: number, z1: number, h: number): void {
  const t = 0.1, top = h + 1.1, o = { collide: false } as const;
  b.box(x0 - t, h, z0 - t, x1 + t, top, z0, 'white', o);
  b.box(x0 - t, h, z1, x1 + t, top, z1 + t, 'white', o);
  b.box(x0 - t, h, z0, x0, top, z1, 'white', o);
  b.box(x1, h, z0, x1 + t, top, z1, 'white', o);
}

// ------------------------------------------------------------ furniture
export function planter(b: RoomBuilder, x: number, z: number, o: { r?: number; h?: number; bush?: number; y?: number; mat?: MatId } = {}): void {
  const r = o.r ?? 0.32, h = o.h ?? 0.55, y = o.y ?? 0, bush = o.bush ?? 0.5;
  b.add({ kind: 'cyl', pos: v3(x, y, z), r: r * 0.85, rTop: r, h, mat: o.mat ?? 'stone', segs: 20 });
  b.add({ kind: 'sphere', pos: v3(x, y + h + bush * 0.62, z), r: bush, mat: 'foliage', scale: v3(1, 0.9, 1) });
  b.add({ kind: 'sphere', pos: v3(x + bush * 0.45, y + h + bush * 0.4, z + bush * 0.2), r: bush * 0.62, mat: 'foliageDark' });
  b.add({ kind: 'sphere', pos: v3(x - bush * 0.4, y + h + bush * 0.5, z - bush * 0.3), r: bush * 0.55, mat: 'foliage' });
  b.col(x - r, y, z - r, x + r, y + h + bush, z + r);
}

export function tree(b: RoomBuilder, x: number, z: number, h = 3.2, crown = 1.3): void {
  b.add({ kind: 'cyl', pos: v3(x, 0, z), r: 0.13, rTop: 0.09, h, mat: 'trunk', segs: 10 });
  b.add({ kind: 'sphere', pos: v3(x, h + crown * 0.45, z), r: crown, mat: 'foliage', scale: v3(1, 0.82, 1) });
  b.add({ kind: 'sphere', pos: v3(x + crown * 0.6, h + crown * 0.1, z + crown * 0.3), r: crown * 0.66, mat: 'foliageDark' });
  b.add({ kind: 'sphere', pos: v3(x - crown * 0.55, h + crown * 0.2, z - crown * 0.4), r: crown * 0.7, mat: 'foliage' });
  b.add({ kind: 'sphere', pos: v3(x + crown * 0.1, h + crown * 0.05, z - crown * 0.65), r: crown * 0.55, mat: 'foliageDark' });
  b.col(x - 0.16, 0, z - 0.16, x + 0.16, h, z + 0.16);
}

/** Low wooden set-down table ("drop stand"). */
export function table(b: RoomBuilder, x0: number, z0: number, x1: number, z1: number, h = 0.5): void {
  b.box(x0, h - 0.06, z0, x1, h, z1, 'wood', { collide: false });
  b.box(x0 + 0.06, 0, z0 + 0.06, x1 - 0.06, h - 0.06, z1 - 0.06, 'woodDark', { collide: false });
  b.box(x0 + 0.02, h, z0 + 0.02, x1 - 0.02, h + 0.006, z1 - 0.02, 'brass', { collide: false, shadow: false });
  b.col(x0, 0, z0, x1, h, z1);
  b.colliders[b.colliders.length - 1]!.surface = 'wood';
}

export function plinth(b: RoomBuilder, x: number, z: number, h = 0.45, half = 0.36): void {
  b.box(x - half, 0, z - half, x + half, h - 0.04, z + half, 'stone', { collide: false });
  b.box(x - half - 0.03, h - 0.04, z - half - 0.03, x + half + 0.03, h, z + half + 0.03, 'stoneDark', { collide: false });
  b.col(x - half - 0.03, 0, z - half - 0.03, x + half + 0.03, h, z + half + 0.03);
}

export function bench(b: RoomBuilder, x0: number, z0: number, x1: number, z1: number): void {
  b.box(x0, 0.38, z0, x1, 0.46, z1, 'wood', { collide: false });
  const along = x1 - x0 > z1 - z0;
  if (along) { b.box(x0 + 0.1, 0, z0 + 0.05, x0 + 0.18, 0.38, z1 - 0.05, 'woodDark', { collide: false }); b.box(x1 - 0.18, 0, z0 + 0.05, x1 - 0.1, 0.38, z1 - 0.05, 'woodDark', { collide: false }); }
  else { b.box(x0 + 0.05, 0, z0 + 0.1, x1 - 0.05, 0.38, z0 + 0.18, 'woodDark', { collide: false }); b.box(x0 + 0.05, 0, z1 - 0.18, x1 - 0.05, 0.38, z1 - 0.1, 'woodDark', { collide: false }); }
  b.col(x0, 0, z0, x1, 0.46, z1);
}

/** Vertical timber slat screen. */
export function slats(b: RoomBuilder, x0: number, z0: number, x1: number, z1: number, h: number): void {
  const along = Math.abs(x1 - x0) > Math.abs(z1 - z0);
  const len = along ? x1 - x0 : z1 - z0, n = Math.max(2, Math.round(len / 0.16));
  for (let i = 0; i <= n; i++) {
    const t = (i / n) * len;
    if (along) b.box(x0 + t - 0.025, 0, z0, x0 + t + 0.025, h, z1, 'wood', { collide: false });
    else b.box(x0, 0, z0 + t - 0.025, x1, h, z0 + t + 0.025, 'wood', { collide: false });
  }
  if (along) { b.box(x0 - 0.03, h, z0 - 0.01, x1 + 0.03, h + 0.07, z1 + 0.01, 'woodDark', { collide: false }); b.box(x0 - 0.03, 0, z0 - 0.01, x1 + 0.03, 0.06, z1 + 0.01, 'woodDark', { collide: false }); }
  else { b.box(x0 - 0.01, h, z0 - 0.03, x1 + 0.01, h + 0.07, z1 + 0.03, 'woodDark', { collide: false }); b.box(x0 - 0.01, 0, z0 - 0.03, x1 + 0.01, 0.06, z1 + 0.03, 'woodDark', { collide: false }); }
  b.col(x0, 0, z0, x1, h, z1);
}

/** Glass partition across a room at constant x, with slim brass framing. */
export function glassWall(b: RoomBuilder, x: number, z0: number, z1: number, h: number): void {
  b.box(x - 0.02, 0.08, z0, x + 0.02, h - 0.08, z1, 'glass', { kind: 'glass', shadow: false });
  b.box(x - 0.04, 0, z0, x + 0.04, 0.08, z1, 'brass', { collide: false });
  b.box(x - 0.04, h - 0.08, z0, x + 0.04, h, z1, 'brass', { collide: false });
  const n = Math.round((z1 - z0) / 1.5);
  for (let i = 0; i <= n; i++) {
    const z = z0 + ((z1 - z0) * i) / n;
    b.box(x - 0.035, 0.08, z - 0.025, x + 0.035, h - 0.08, z + 0.025, 'brass', { collide: false });
  }
}

/** A vestibule in front of a north-wall exit door: two fins plus a header; the gate itself is a dynamic entity. */
export function vestibuleN(b: RoomBuilder, at: number, zWall: number, h: number): Box3 {
  const x0 = at - 0.8, x1 = at + 0.8, zf = zWall + 0.95;
  b.box(x0 - 0.1, 0, zWall, x0, h, zf, 'plaster');
  b.box(x1, 0, zWall, x1 + 0.1, h, zf, 'plaster');
  b.box(x0, 2.5, zf - 0.1, x1, h, zf, 'plaster', { collide: false });
  return { min: v3(x0, 0, zf - 0.1), max: v3(x1, 2.5, zf) };
}

export const L = (en: string, zh: string): L10n => ({ en, zh });

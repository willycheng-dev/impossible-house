/**
 * Portal math — the single source of spatial truth.
 *
 * Conventions (see docs/DECISIONS.md):
 *  - Y is up everywhere. Rooms live in their own local frames.
 *  - A portal endpoint has a position (bottom-centre of the opening) and a
 *    quarter-turn index q (0..3) about +Y. Local +Z is the door normal and
 *    points INTO the room that owns the endpoint; local +X is "door right".
 *      q=0 → normal +Z, q=1 → normal +X, q=2 → normal −Z, q=3 → normal −X.
 *  - Signed distance d = localZ. d > 0 is the room side. A traversal is a
 *    change from d >= 0 to d < 0 inside the opening.
 *  - T(A→B) = B · Ry(π) · A⁻¹. Because every endpoint is a quarter turn,
 *    the rotation part is itself an exact quarter turn (no trig error).
 */
export interface V3 { x: number; y: number; z: number }
export interface Box3 { min: V3; max: V3 }

export const DOOR_W = 1.2;
export const DOOR_H = 2.2;
export const WALL_T = 0.12;
export const HALF_PI = Math.PI / 2;

export const v3 = (x = 0, y = 0, z = 0): V3 => ({ x, y, z });
export const vcopy = (a: V3): V3 => ({ x: a.x, y: a.y, z: a.z });
export const vadd = (a: V3, b: V3): V3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
export const vsub = (a: V3, b: V3): V3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
export const vscale = (a: V3, s: number): V3 => ({ x: a.x * s, y: a.y * s, z: a.z * s });
export const vdot = (a: V3, b: V3): number => a.x * b.x + a.y * b.y + a.z * b.z;
export const vlen = (a: V3): number => Math.hypot(a.x, a.y, a.z);
export const vdist = (a: V3, b: V3): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
export const vlerp = (a: V3, b: V3, t: number): V3 => ({
  x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t,
});
export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
export const normQ = (q: number): number => ((q % 4) + 4) % 4;

/** Exact rotation by q quarter turns about +Y (q=1 maps +Z onto +X). */
export function rotQ(v: V3, q: number): V3 {
  switch (normQ(q)) {
    case 1: return { x: v.z, y: v.y, z: -v.x };
    case 2: return { x: -v.x, y: v.y, z: -v.z };
    case 3: return { x: -v.z, y: v.y, z: v.x };
    default: return { x: v.x, y: v.y, z: v.z };
  }
}

/** A portal endpoint frame. */
export interface Frame { pos: V3; q: number }

export const frameNormal = (f: Frame): V3 => rotQ({ x: 0, y: 0, z: 1 }, f.q);
export const frameRight = (f: Frame): V3 => rotQ({ x: 1, y: 0, z: 0 }, f.q);
export const toLocal = (f: Frame, p: V3): V3 => rotQ(vsub(p, f.pos), -f.q);
export const toWorld = (f: Frame, l: V3): V3 => vadd(rotQ(l, f.q), f.pos);
/** Signed distance from the door plane; positive on the owning room's side. */
export function signedDist(f: Frame, p: V3): number {
  const dx = p.x - f.pos.x, dz = p.z - f.pos.z;
  switch (normQ(f.q)) {
    case 0: return dz;
    case 1: return dx;
    case 2: return -dz;
    default: return -dx;
  }
}

/** Rigid portal transform: p' = rotQ(p, q) + t. Positions and directions use different functions on purpose. */
export interface Xf { q: number; t: V3 }

export function xfBetween(a: Frame, b: Frame): Xf {
  const q = normQ(b.q + 2 - a.q);
  return { q, t: vsub(b.pos, rotQ(a.pos, q)) };
}
export const xfPoint = (x: Xf, p: V3): V3 => vadd(rotQ(p, x.q), x.t);
/** Directions and velocities rotate only — never translate. */
export const xfDir = (x: Xf, d: V3): V3 => rotQ(d, x.q);
export const xfYaw = (x: Xf, yaw: number): number => yaw + x.q * HALF_PI;
export const xfInverse = (x: Xf): Xf => {
  const q = normQ(-x.q);
  return { q, t: vscale(rotQ(x.t, q), -1) };
};
export function xfBox(x: Xf, b: Box3): Box3 {
  const a = xfPoint(x, b.min), c = xfPoint(x, b.max);
  return {
    min: { x: Math.min(a.x, c.x), y: Math.min(a.y, c.y), z: Math.min(a.z, c.z) },
    max: { x: Math.max(a.x, c.x), y: Math.max(a.y, c.y), z: Math.max(a.z, c.z) },
  };
}

export const boxOverlap = (a: Box3, b: Box3, eps = 0): boolean =>
  a.min.x < b.max.x - eps && a.max.x > b.min.x + eps &&
  a.min.y < b.max.y - eps && a.max.y > b.min.y + eps &&
  a.min.z < b.max.z - eps && a.max.z > b.min.z + eps;

export const boxContains = (b: Box3, p: V3): boolean =>
  p.x >= b.min.x && p.x <= b.max.x && p.y >= b.min.y && p.y <= b.max.y && p.z >= b.min.z && p.z <= b.max.z;

export const boxAround = (c: V3, hx: number, hy: number, hz: number): Box3 => ({
  min: { x: c.x - hx, y: c.y - hy, z: c.z - hz }, max: { x: c.x + hx, y: c.y + hy, z: c.z + hz },
});

/** Keep the part of a box on the far (negative) side of an endpoint plane. Returns null if nothing remains. */
export function clipBoxBehind(f: Frame, b: Box3): Box3 | null {
  const r: Box3 = { min: vcopy(b.min), max: vcopy(b.max) };
  switch (normQ(f.q)) {
    case 0: r.max.z = Math.min(r.max.z, f.pos.z); if (r.max.z <= r.min.z) return null; break;
    case 1: r.max.x = Math.min(r.max.x, f.pos.x); if (r.max.x <= r.min.x) return null; break;
    case 2: r.min.z = Math.max(r.min.z, f.pos.z); if (r.max.z <= r.min.z) return null; break;
    default: r.min.x = Math.max(r.min.x, f.pos.x); if (r.max.x <= r.min.x) return null; break;
  }
  return r;
}

/** Segment vs AABB (slab test). Returns entry parameter t in [0,1] or -1. */
export function segBox(a: V3, b: V3, box: Box3): number {
  let t0 = 0, t1 = 1;
  const d = vsub(b, a);
  for (const k of ['x', 'y', 'z'] as const) {
    const o = a[k], dk = d[k], lo = box.min[k], hi = box.max[k];
    if (Math.abs(dk) < 1e-12) { if (o < lo || o > hi) return -1; continue; }
    let ta = (lo - o) / dk, tb = (hi - o) / dk;
    if (ta > tb) { const s = ta; ta = tb; tb = s; }
    if (ta > t0) t0 = ta;
    if (tb < t1) t1 = tb;
    if (t0 > t1) return -1;
  }
  return t0;
}

/** Does the segment a→b cross the endpoint's opening from front to back? Returns crossing parameter or -1. */
export function crossesOpening(f: Frame, a: V3, b: V3, marginX = 0, marginTop = 0): number {
  const d0 = signedDist(f, a), d1 = signedDist(f, b);
  if (!(d0 >= 0 && d1 < 0)) return -1;
  const t = d0 / (d0 - d1);
  const l = toLocal(f, vlerp(a, b, t));
  if (Math.abs(l.x) > DOOR_W / 2 - marginX) return -1;
  if (l.y < -0.05 || l.y > DOOR_H - marginTop) return -1;
  return t;
}

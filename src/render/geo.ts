import * as THREE from 'three';

/**
 * Procedural geometry kit for architecture and joinery: chamfered solids, mouldings swept along a path
 * with mitred corners, and turned (lathed) profiles. Everything is non-indexed with explicit normals and
 * UVs in world metres, so merged meshes share one tiling PBR material at a constant texel density.
 */
export interface P3 { x: number; y: number; z: number }
export type Pt2 = readonly [number, number];

const V = (x: number, y: number, z: number): P3 => ({ x, y, z });
const sub = (a: P3, b: P3): P3 => V(a.x - b.x, a.y - b.y, a.z - b.z);
const add = (a: P3, b: P3): P3 => V(a.x + b.x, a.y + b.y, a.z + b.z);
const mul = (a: P3, s: number): P3 => V(a.x * s, a.y * s, a.z * s);
const dot = (a: P3, b: P3): number => a.x * b.x + a.y * b.y + a.z * b.z;
const cross = (a: P3, b: P3): P3 => V(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
const norm = (a: P3): P3 => { const l = Math.hypot(a.x, a.y, a.z) || 1; return V(a.x / l, a.y / l, a.z / l); };

export type UvMode = 'box' | { cyl: P3; r: number } | { planar: 'x' | 'y' | 'z' };

/** Triangle soup with normals; UVs are generated at build time. */
export class Soup {
  pos: number[] = [];
  nor: number[] = [];
  uv: number[] = [];
  private custom = false;

  /** Add a triangle. The winding is corrected so the face points along the supplied normals. */
  tri(a: P3, b: P3, c: P3, na: P3, nb: P3, nc: P3): void {
    const g = cross(sub(b, a), sub(c, a));
    const flip = dot(g, add(add(na, nb), nc)) < 0;
    const order: [P3, P3][] = flip ? [[a, na], [c, nc], [b, nb]] : [[a, na], [b, nb], [c, nc]];
    for (const [p, n] of order) { this.pos.push(p.x, p.y, p.z); this.nor.push(n.x, n.y, n.z); }
  }

  quad(a: P3, b: P3, c: P3, d: P3, na: P3, nb: P3 = na, nc: P3 = na, nd: P3 = na): void {
    this.tri(a, b, c, na, nb, nc); this.tri(a, c, d, na, nc, nd);
  }

  /** Explicit UVs for the last `count` vertices (used by cylindrical and card geometry). */
  setUv(uvs: number[]): void { this.custom = true; while (this.uv.length < (this.pos.length / 3 - uvs.length / 2) * 2) this.uv.push(0); this.uv.push(...uvs); }

  get triangles(): number { return this.pos.length / 9; }

  /** `tile` = world metres covered by one texture repeat (0 keeps UVs at zero). */
  build(tile: number, mode: UvMode = 'box'): THREE.BufferGeometry {
    const n = this.pos.length / 3, uv = new Float32Array(n * 2), t = tile > 0 ? 1 / tile : 0;
    if (this.custom && this.uv.length === n * 2) uv.set(this.uv);
    else if (mode === 'box' || 'planar' in mode) {
      for (let i = 0; i < n; i += 3) {
        // Dominant axis of the geometric face normal, so a whole triangle uses one projection.
        const p = (k: number) => V(this.pos[(i + k) * 3]!, this.pos[(i + k) * 3 + 1]!, this.pos[(i + k) * 3 + 2]!);
        const a = p(0), b = p(1), c = p(2), g = cross(sub(b, a), sub(c, a));
        const ax = Math.abs(g.x), ay = Math.abs(g.y), az = Math.abs(g.z);
        const axis = mode !== 'box' ? mode.planar : ax >= ay && ax >= az ? 'x' : ay >= az ? 'y' : 'z';
        for (let k = 0; k < 3; k++) {
          const q = p(k); let u: number, v: number;
          if (axis === 'x') { u = g.x >= 0 ? -q.z : q.z; v = q.y; }
          else if (axis === 'y') { u = q.x; v = g.y >= 0 ? -q.z : q.z; }
          else { u = g.z >= 0 ? q.x : -q.x; v = q.y; }
          uv[(i + k) * 2] = u * t; uv[(i + k) * 2 + 1] = v * t;
        }
      }
    } else {
      const { cyl, r } = mode;
      for (let i = 0; i < n; i += 3) {
        const th: number[] = [];
        for (let k = 0; k < 3; k++) th.push(Math.atan2(this.pos[(i + k) * 3 + 2]! - cyl.z, this.pos[(i + k) * 3]! - cyl.x));
        // Keep a triangle on one side of the seam.
        const mx = Math.max(...th);
        for (let k = 0; k < 3; k++) {
          let a = th[k]!; if (mx - a > Math.PI) a += Math.PI * 2;
          uv[(i + k) * 2] = a * r * t; uv[(i + k) * 2 + 1] = this.pos[(i + k) * 3 + 1]! * t;
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    return g;
  }
}

/** Box with chamfered, smooth-shaded edges (reads as a small rounded arris and catches highlights). */
export function bevelBox(s: Soup, min: P3, max: P3, bevel: number): void {
  const dx = max.x - min.x, dy = max.y - min.y, dz = max.z - min.z;
  const b = Math.max(0, Math.min(bevel, dx * 0.45, dy * 0.45, dz * 0.45));
  const sg = [-1, 1] as const;
  // Per corner: one vertex on each of its three faces.
  const vx = (sx: number, sy: number, sz: number) => V(sx < 0 ? min.x : max.x, (sy < 0 ? min.y : max.y) - sy * b, (sz < 0 ? min.z : max.z) - sz * b);
  const vy = (sx: number, sy: number, sz: number) => V((sx < 0 ? min.x : max.x) - sx * b, sy < 0 ? min.y : max.y, (sz < 0 ? min.z : max.z) - sz * b);
  const vz = (sx: number, sy: number, sz: number) => V((sx < 0 ? min.x : max.x) - sx * b, (sy < 0 ? min.y : max.y) - sy * b, sz < 0 ? min.z : max.z);
  for (const sx of sg) { const n = V(sx, 0, 0); s.quad(vx(sx, -1, -1), vx(sx, 1, -1), vx(sx, 1, 1), vx(sx, -1, 1), n); }
  for (const sy of sg) { const n = V(0, sy, 0); s.quad(vy(-1, sy, -1), vy(1, sy, -1), vy(1, sy, 1), vy(-1, sy, 1), n); }
  for (const sz of sg) { const n = V(0, 0, sz); s.quad(vz(-1, -1, sz), vz(1, -1, sz), vz(1, 1, sz), vz(-1, 1, sz), n); }
  if (b <= 0) return;
  for (const s1 of sg) for (const s2 of sg) {
    // Edges parallel to z (between x and y faces), x (between y and z) and y (between x and z).
    s.quad(vx(s1, s2, -1), vx(s1, s2, 1), vy(s1, s2, 1), vy(s1, s2, -1), V(s1, 0, 0), V(s1, 0, 0), V(0, s2, 0), V(0, s2, 0));
    s.quad(vy(-1, s1, s2), vy(1, s1, s2), vz(1, s1, s2), vz(-1, s1, s2), V(0, s1, 0), V(0, s1, 0), V(0, 0, s2), V(0, 0, s2));
    s.quad(vx(s1, -1, s2), vx(s1, 1, s2), vz(s1, 1, s2), vz(s1, -1, s2), V(s1, 0, 0), V(s1, 0, 0), V(0, 0, s2), V(0, 0, s2));
    for (const s3 of sg) s.tri(vx(s1, s2, s3), vy(s1, s2, s3), vz(s1, s2, s3), V(s1, 0, 0), V(0, s2, 0), V(0, 0, s3));
  }
}

/** Per-vertex 2D normals of an open profile; `side` +1 = outward is left of travel, -1 = right. */
function profileNormals(profile: readonly Pt2[], side: number, smoothDeg: number): { a: [number, number]; b: [number, number] }[] {
  const en: [number, number][] = [];
  for (let k = 0; k + 1 < profile.length; k++) {
    const da = profile[k + 1]![0] - profile[k]![0], dn = profile[k + 1]![1] - profile[k]![1], l = Math.hypot(da, dn) || 1;
    en.push([(-dn / l) * side, (da / l) * side]);
  }
  const cosT = Math.cos((smoothDeg * Math.PI) / 180);
  // For each edge, the normals to use at its start and end vertex.
  return en.map((n, k) => {
    const blend = (o: [number, number] | undefined): [number, number] => {
      if (!o || n[0] * o[0] + n[1] * o[1] < cosT) return n;
      const x = n[0] + o[0], y = n[1] + o[1], l = Math.hypot(x, y) || 1;
      return [x / l, y / l];
    };
    return { a: blend(en[k - 1]), b: blend(en[k + 1]) };
  });
}

export interface SweepOpts { closed?: boolean; caps?: boolean; smooth?: number }

/**
 * Sweep a moulding profile along a polyline that lies in a plane perpendicular to `n`.
 * Profile coordinates are (a, h): `a` across the path (a = cross(n, direction)), `h` along `n`.
 * List the profile so that the visible side is to the LEFT of travel. Corners are mitred.
 */
export function sweep(s: Soup, path: readonly P3[], nIn: P3, profile: readonly Pt2[], o: SweepOpts = {}): void {
  const n = norm(nIn), m = path.length, closed = o.closed === true;
  if (m < 2) return;
  const segs = closed ? m : m - 1;
  const dir: P3[] = [], across: P3[] = [];
  for (let i = 0; i < segs; i++) { const d = norm(sub(path[(i + 1) % m]!, path[i]!)); dir.push(d); across.push(norm(cross(n, d))); }
  const mitre: P3[] = [];
  for (let i = 0; i < m; i++) {
    const prev = closed ? across[(i - 1 + segs) % segs]! : across[Math.max(0, i - 1)]!;
    const next = closed ? across[i % segs]! : across[Math.min(segs - 1, i)]!;
    const sum = add(prev, next), k = 1 + dot(prev, next);
    mitre.push(k > 1e-4 ? mul(sum, 1 / k) : next);
  }
  const at = (i: number, p: Pt2): P3 => add(add(path[i % m]!, mul(mitre[i % m]!, p[0])), mul(n, p[1]));
  const pn = profileNormals(profile, 1, o.smooth ?? 50);
  for (let i = 0; i < segs; i++) {
    const A = across[i]!;
    for (let k = 0; k + 1 < profile.length; k++) {
      const p0 = profile[k]!, p1 = profile[k + 1]!, nn = pn[k]!;
      const na = norm(add(mul(A, nn.a[0]), mul(n, nn.a[1]))), nb = norm(add(mul(A, nn.b[0]), mul(n, nn.b[1])));
      s.quad(at(i, p0), at(i + 1, p0), at(i + 1, p1), at(i, p1), na, na, nb, nb);
    }
  }
  if (!closed && o.caps !== false && profile.length >= 3) {
    const tris = THREE.ShapeUtils.triangulateShape(profile.map((p) => new THREE.Vector2(p[0], p[1])), []);
    for (const [end, d] of [[0, mul(dir[0]!, -1)], [m - 1, dir[segs - 1]!]] as const) {
      for (const t of tris) s.tri(at(end, profile[t[0]!]!), at(end, profile[t[1]!]!), at(end, profile[t[2]!]!), d, d, d);
    }
  }
}

/** Turned solid about the vertical axis through `c`. Profile is [radius, height] listed bottom to top. */
export function lathe(s: Soup, c: P3, profile: readonly Pt2[], segs = 24, o: { smooth?: number; capTop?: boolean; capBottom?: boolean; arc?: [number, number] } = {}): void {
  const pn = profileNormals(profile, -1, o.smooth ?? 50);
  const [a0, a1] = o.arc ?? [0, Math.PI * 2];
  const ring = (j: number, p: Pt2): P3 => { const a = a0 + ((a1 - a0) * j) / segs; return V(c.x + Math.cos(a) * p[0], c.y + p[1], c.z + Math.sin(a) * p[0]); };
  const nrm = (j: number, q: [number, number]): P3 => { const a = a0 + ((a1 - a0) * j) / segs; return norm(V(Math.cos(a) * q[0], q[1], Math.sin(a) * q[0])); };
  for (let j = 0; j < segs; j++) {
    for (let k = 0; k + 1 < profile.length; k++) {
      const p0 = profile[k]!, p1 = profile[k + 1]!, nn = pn[k]!;
      if (p0[0] < 1e-6 && p1[0] < 1e-6) continue;
      s.quad(ring(j, p0), ring(j + 1, p0), ring(j + 1, p1), ring(j, p1), nrm(j, nn.a), nrm(j + 1, nn.a), nrm(j + 1, nn.b), nrm(j, nn.b));
    }
  }
  const cap = (p: Pt2, up: number) => {
    if (p[0] < 1e-6) return;
    const n = V(0, up, 0), centre = V(c.x, c.y + p[1], c.z);
    for (let j = 0; j < segs; j++) s.tri(centre, ring(j, p), ring(j + 1, p), n, n, n);
  };
  if (o.capTop) cap(profile[profile.length - 1]!, 1);
  if (o.capBottom) cap(profile[0]!, -1);
}

/** Round bar along a polyline (rails, lamp arms, handles). */
export function tube(s: Soup, path: readonly P3[], r: number, segs = 8, closed = false): void {
  const m = path.length; if (m < 2) return;
  const frames: { p: P3; u: P3; v: P3 }[] = [];
  let u: P3 | null = null;
  for (let i = 0; i < m; i++) {
    const a = path[closed ? (i - 1 + m) % m : Math.max(0, i - 1)]!, b = path[closed ? (i + 1) % m : Math.min(m - 1, i + 1)]!;
    const t = norm(sub(b, a));
    if (!u) { const ref = Math.abs(t.y) < 0.9 ? V(0, 1, 0) : V(1, 0, 0); u = norm(cross(t, ref)); }
    else u = norm(sub(u, mul(t, dot(u, t))));
    frames.push({ p: path[i]!, u, v: norm(cross(t, u)) });
  }
  const pt = (f: { p: P3; u: P3; v: P3 }, j: number): [P3, P3] => {
    const a = (j / segs) * Math.PI * 2, n = add(mul(f.u, Math.cos(a)), mul(f.v, Math.sin(a)));
    return [add(f.p, mul(n, r)), n];
  };
  const count = closed ? m : m - 1;
  for (let i = 0; i < count; i++) {
    const f0 = frames[i]!, f1 = frames[(i + 1) % m]!;
    for (let j = 0; j < segs; j++) {
      const [a, na] = pt(f0, j), [b, nb] = pt(f1, j), [c, nc] = pt(f1, j + 1), [d, nd] = pt(f0, j + 1);
      s.quad(a, b, c, d, na, nb, nc, nd);
    }
  }
  if (!closed) for (const [f, sign] of [[frames[0]!, -1], [frames[m - 1]!, 1]] as const) {
    const t = mul(norm(cross(f.u, f.v)), sign);
    for (let j = 0; j < segs; j++) s.tri(f.p, pt(f, j)[0], pt(f, j + 1)[0], t, t, t);
  }
}

/** Flat polygon extruded along `n` (panels, brackets, voussoirs). `pts` are 3D points of the front face. */
export function prism(s: Soup, pts: readonly P3[], nIn: P3, depth: number): void {
  const n = norm(nIn), back = pts.map((p) => sub(p, mul(n, depth)));
  // Project to 2D for triangulation.
  const ux = norm(cross(Math.abs(n.y) < 0.9 ? V(0, 1, 0) : V(1, 0, 0), n)), uy = cross(n, ux);
  const tris = THREE.ShapeUtils.triangulateShape(pts.map((p) => new THREE.Vector2(dot(p, ux), dot(p, uy))), []);
  const nb = mul(n, -1);
  for (const t of tris) {
    s.tri(pts[t[0]!]!, pts[t[1]!]!, pts[t[2]!]!, n, n, n);
    s.tri(back[t[0]!]!, back[t[1]!]!, back[t[2]!]!, nb, nb, nb);
  }
  let cx = 0, cy = 0, cz = 0;
  for (const p of pts) { cx += p.x; cy += p.y; cz += p.z; }
  const centre = V(cx / pts.length, cy / pts.length, cz / pts.length);
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]!, b = pts[(i + 1) % pts.length]!;
    let e = norm(cross(sub(b, a), n));
    if (dot(e, sub(a, centre)) < 0) e = mul(e, -1);
    s.quad(a, b, back[(i + 1) % pts.length]!, back[i]!, e);
  }
}

/** Points along a circular arc in the plane spanned by unit vectors `ux`, `uy` around `c`. */
export function arc(c: P3, ux: P3, uy: P3, r: number, a0: number, a1: number, steps: number): P3[] {
  const out: P3[] = [];
  for (let i = 0; i <= steps; i++) { const a = a0 + ((a1 - a0) * i) / steps; out.push(add(c, add(mul(ux, Math.cos(a) * r), mul(uy, Math.sin(a) * r)))); }
  return out;
}

/** A quarter-round / ogee helper: sample a 2D arc as profile points. */
export function arc2(cx: number, cy: number, r: number, a0: number, a1: number, steps: number): Pt2[] {
  const out: Pt2[] = [];
  for (let i = 0; i <= steps; i++) { const a = a0 + ((a1 - a0) * i) / steps; out.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]); }
  return out;
}

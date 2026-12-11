import { type V3, v3 } from '../core/math';
import type { EndpointDef, MatId, ModelSpot, RoomDef, RoomLight } from '../core/types';
import { L, RoomBuilder, bench, ground, hash, lightWell, loopIn, loopOut, planter, row, shell, slats, tree, trim } from './builder';

export interface Built { room: RoomDef; endpoints: EndpointDef[] }
const done = (b: RoomBuilder, o: Omit<Parameters<RoomBuilder['finish']>[0], 'light'>): Built => ({ room: b.finish({ ...o, light: b.light! }), endpoints: b.endpoints });

const SKY = 0xbfd9ee;
export const indoor = (o: Partial<RoomLight> = {}): RoomLight => ({
  sun: v3(0.28, 0.9, 0.34), sunColor: 0xfff1d6, sunIntensity: 3.4, fillIntensity: 0.6, ambient: 0.5, env: 1.5, bg: SKY, ...o,
});
const UP = v3(0, 1, 0);

// ------------------------------------------------------------ shared dressing
/** Small things that sit on furniture the player cannot walk through anyway. */
export function still(b: RoomBuilder, id: string, x: number, y: number, z: number, o: { h?: number; w?: number; yaw?: number; part?: string; alt?: string[] } = {}): void {
  b.add({ kind: 'model', id, alt: o.alt, part: o.part, pos: v3(x, y, z), yaw: o.yaw ?? hash(x, z, 9) * 6.28, fitH: o.h, fitW: o.w, lodBias: 1.6, shadow: false });
}

/** A framed picture or mirror flat against a wall. `q` is the quarter turn of the wall's inward normal (0 = +Z). */
export function picture(b: RoomBuilder, id: string, x: number, y: number, z: number, q: number, h: number): void {
  b.add({ kind: 'model', id, alt: ['hanging_picture_frame_02', 'fancy_picture_frame_01'], pos: v3(x, y - h / 2, z), yaw: (q * Math.PI) / 2, fitH: h, flat: true, lodBias: 1.4, shadow: false });
}

/** Iron ring handle, strap or stud: tiny chamfered pieces. */
const stud = (b: RoomBuilder, x: number, y: number, z: number, r: number, axis: 'x' | 'z', dir: number, mat: MatId = 'iron') => {
  if (axis === 'z') b.vb(x - r, y - r, z, x + r, y + r, z + dir * r * 0.7, mat, r * 0.45, false);
  else b.vb(x, y - r, z - r, x + dir * r * 0.7, y + r, z + r, mat, r * 0.45, false);
};

// --------------------------------------------------------------- courtyard
export function buildCourt(): Built {
  const b = new RoomBuilder('court', { sun: v3(-0.5, 0.72, 0.62), sunColor: 0xfff0d2, sunIntensity: 4.4, fillIntensity: 0.3, ambient: 0.3, env: 1.3, bg: 0xc9e2f2 });
  b.box(-9.5, -0.4, -9.5, 9.5, 0, 9.5, 'grass', { surface: 'grass' });

  // Rubble-stone garden walls under a saddleback coping, stiffened by dressed piers.
  const wallH = 2.7;
  for (const [x0, z0, x1, z1] of [[-9.5, -9.5, 9.5, -9], [-9.5, 9, 9.5, 9.5], [-9.5, -9, -9, 9], [9, -9, 9.5, 9]] as const) {
    b.box(x0, 0, z0, x1, wallH, z1, 'gardenWall');
  }
  b.add({ kind: 'sweep', path: loopIn(-9, 9, -9, 9).map(([x, z]) => v3(x, wallH, z)), n: UP, closed: true, mat: 'limestone', profile: [[-0.25, 0.16], [0.07, 0.06], [0.07, 0.02], [0.05, 0], [0, 0]] });
  const pier = (x: number, z: number, nx: number, nz: number) => {
    const w = 0.3, d = 0.11;
    const x0 = nx ? x : x - w, x1 = nx ? x + nx * d : x + w, z0 = nz ? z : z - w, z1 = nz ? z + nz * d : z + w;
    b.vb(x0, 0, z0, x1, wallH + 0.02, z1, 'stone', 0.015);
    b.vb(x0 - (nx ? 0 : 0.03), 0, z0 - (nz ? 0 : 0.03), x1 + (nx ? nx * 0.03 : 0.03), 0.22, z1 + (nz ? nz * 0.03 : 0.03), 'stoneDark', 0.02);
  };
  for (const t of [-5.4, -1.8, 1.8, 5.4]) { pier(t, -9, 0, 1); pier(-9, t, 1, 0); pier(9, t, -1, 0); }
  for (const t of [-5.4, 5.4]) pier(t, 9, 0, -1);
  for (const [ax, az, bx, bz] of [[9, -9, -9, -9], [-9, -9, -9, 9], [-9, 9, 9, 9], [9, 9, 9, -9]] as const) b.add({ kind: 'strip', a: v3(ax, 0.004, az), b: v3(bx, 0.004, bz), w: 0.7, mat: 'contactLine' });

  // Paving: a cobbled path from the gate to the front door, a flagged terrace round the house, a gravel corner.
  const pave = { surface: 'stone' as const, shadow: false };
  b.box(-0.9, 0, -2.0, 0.9, 0.012, 8.2, 'cobble', pave);
  b.box(-3.0, 0, -6.3, 5.6, 0.012, -2.0, 'paving', pave);
  b.box(5.6, 0, -5.6, 8.2, 0.012, -2.6, 'gravel', { surface: 'gravel', shadow: false });
  for (const sx of [-1, 1]) b.vb(sx * 0.9, 0, -2.0, sx * 1.0, 0.03, 8.2, 'stone', 0.012, false);
  b.vb(-3.08, 0, -6.38, 5.68, 0.026, -6.3, 'stone', 0.01, false); b.vb(-3.08, 0, -6.3, -3.0, 0.026, -2.0, 'stone', 0.01, false);
  b.vb(-3.08, 0, -2.0, -1.0, 0.026, -1.92, 'stone', 0.01, false); b.vb(1.0, 0, -2.0, 5.68, 0.026, -1.92, 'stone', 0.01, false);

  // ------------------------------------------------------------------ the small house (3.4 m x 3.1 m outside)
  const hx0 = -1.7, hx1 = 1.7, hz0 = -5.1, hz1 = -2.0, hh = 2.9, cz = (hz0 + hz1) / 2;
  const entry = b.door({ id: 'court.entry', side: 'N', coord: hz1, at: 0, symbol: 'arch', label: L('Great Hall', '主廳') });
  b.slab('z', hz1 - 0.12, hz1, hx0, hx1, 0, hh, [entry], 'plasterExt', { occluder: true });
  b.box(hx0, 0, hz0, hx1, hh, hz0 + 0.12, 'plasterExt', { occluder: true });
  b.box(hx0, 0, hz0 + 0.12, hx0 + 0.12, hh, hz1 - 0.12, 'plasterExt', { occluder: true });
  const home = b.door({ id: 'court.home', side: 'W', coord: hx1, at: -3.55, symbol: 'arch', label: L('Great Hall', '主廳'), controlled: true });
  b.slab('x', hx1 - 0.12, hx1, hz0 + 0.12, hz1 - 0.12, 0, hh, [home], 'plasterExt', { occluder: true });

  // Stone plinth course (broken at the two doors) and long-and-short quoins at the corners.
  const PLINTH: [number, number][] = [[0, 0.38], [0.022, 0.365], [0.036, 0.34], [0.04, 0.3], [0.04, 0]];
  const course = (ax: number, az: number, bx: number, bz: number) => b.add({ kind: 'sweep', path: [v3(ax, 0, az), v3(bx, 0, bz)], n: UP, profile: PLINTH, mat: 'limestone', shadow: false });
  const dj = 0.6 + 0.124;
  course(hx1, hz1, dj, hz1); course(-dj, hz1, hx0, hz1);            // front, either side of the door (travelling -X)
  course(hx0, hz1, hx0, hz0); course(hx0, hz0, hx1, hz0);           // west, back
  course(hx1, hz0, hx1, -3.55 - dj); course(hx1, -3.55 + dj, hx1, hz1);
  for (const [qx, qz, sx, sz] of [[hx0, hz1, -1, 1], [hx1, hz1, 1, 1], [hx0, hz0, -1, -1], [hx1, hz0, 1, -1]] as const) {
    for (let i = 0; i < 8; i++) {
      const y0 = 0.4 + i * 0.305, long = i % 2 === 0, lx = long ? 0.44 : 0.27, lz = long ? 0.27 : 0.44, p = 0.018;
      b.vb(qx + sx * p, y0, qz + sz * p, qx - sx * lx, y0 + 0.285, qz - sz * 0.02, 'stone', 0.012, false);
      b.vb(qx + sx * p, y0, qz + sz * p, qx - sx * 0.02, y0 + 0.285, qz - sz * lz, 'stone', 0.012, false);
    }
  }
  // Eaves: a moulded stone cornice, timber soffit and fascia, a half-round gutter and a downpipe.
  const eave = loopOut(hx0, hx1, hz0, hz1).map(([x, z]) => v3(x, hh, z));
  b.add({ kind: 'sweep', path: eave, n: UP, closed: true, mat: 'limestone', profile: [[0.24, 0.13], [0.24, 0.105], [0.225, 0.09], [0.19, 0.075], [0.14, 0.055], [0.08, 0.03], [0.05, 0.022], [0.05, 0], [0, 0]] });
  const ov = 0.42, ry = hh + 0.13;
  b.vb(hx0 - ov, ry - 0.02, hz0 - ov, hx1 + ov, ry + 0.004, hz1 + ov, 'weathered', 0.004);
  b.add({ kind: 'sweep', path: loopOut(hx0 - ov, hx1 + ov, hz0 - ov, hz1 + ov).map(([x, z]) => v3(x, ry, z)), n: UP, closed: true, mat: 'weathered', profile: [[0, 0.05], [0.022, 0.05], [0.022, -0.07], [0, -0.07]] });
  const gut = loopOut(hx0 - ov - 0.07, hx1 + ov + 0.07, hz0 - ov - 0.07, hz1 + ov + 0.07).map(([x, z]) => v3(x, ry - 0.03, z));
  b.add({ kind: 'tube', path: gut, r: 0.05, segs: 10, closed: true, mat: 'bronze' });
  const dpx = hx0 - 0.07, dpz = hz1 + 0.07;
  b.add({ kind: 'tube', path: [v3(hx0 - ov - 0.07, ry - 0.06, hz1 + ov + 0.07), v3(hx0 - ov + 0.02, ry - 0.2, hz1 + ov - 0.02), v3(dpx, hh - 0.25, dpz), v3(dpx, 0.22, dpz), v3(dpx - 0.1, 0.1, dpz + 0.1)], r: 0.034, segs: 10, mat: 'bronze' });
  for (const y of [0.7, 1.7, 2.5]) b.vb(dpx - 0.045, y, dpz - 0.045, dpx + 0.07, y + 0.035, dpz + 0.045, 'iron', 0.006, false);
  // Hipped clay-tile roof with ridge tiles and a finial.
  const apex = v3(0, ry + 1.36, cz);
  b.add({ kind: 'pyramid', pos: v3(0, ry, cz), w: hx1 - hx0 + ov * 2, d: hz1 - hz0 + ov * 2, h: 1.36, mat: 'roof' });
  for (const [ex, ez] of [[hx0 - ov, hz0 - ov], [hx1 + ov, hz0 - ov], [hx1 + ov, hz1 + ov], [hx0 - ov, hz1 + ov]] as const) {
    b.add({ kind: 'tube', path: [v3(ex, ry + 0.02, ez), v3(apex.x, apex.y + 0.02, apex.z)], r: 0.075, segs: 10, mat: 'roof' });
  }
  b.add({ kind: 'lathe', pos: v3(apex.x, apex.y - 0.02, apex.z), profile: [[0.12, 0], [0.13, 0.05], [0.07, 0.1], [0.05, 0.18], [0.085, 0.24], [0.06, 0.3], [0.02, 0.38], [0, 0.4]], segs: 16, mat: 'roof' });
  // Chimney: rendered stack, stone cap, two clay pots.
  b.vb(0.75, ry + 0.3, -4.62, 1.17, hh + 1.62, -4.18, 'plasterExt', 0.01);
  b.add({ kind: 'sweep', path: loopOut(0.75, 1.17, -4.62, -4.18).map(([x, z]) => v3(x, hh + 1.62, z)), n: UP, closed: true, mat: 'limestone', profile: [[0.06, 0.09], [0.06, 0.06], [0.045, 0.045], [0.02, 0.03], [0.012, 0], [0, 0]] });
  b.vb(0.69, hh + 1.71, -4.68, 1.23, hh + 1.735, -4.12, 'stone', 0.008);
  for (const pz of [-4.5, -4.3]) b.add({ kind: 'lathe', pos: v3(0.96, hh + 1.73, pz), profile: [[0.085, 0], [0.09, 0.03], [0.07, 0.06], [0.062, 0.2], [0.075, 0.23], [0.075, 0.26], [0.055, 0.26]], segs: 14, mat: 'roof' });

  // Front: a bull's-eye window, a wall lantern on an iron bracket, a stone step.
  const wx = -1.08, wy = 1.78;
  b.add({ kind: 'torus', pos: v3(wx, wy, hz1 + 0.02), R: 0.31, r: 0.055, mat: 'limestone', axis: 'z' });
  b.add({ kind: 'torus', pos: v3(wx, wy, hz1 + 0.01), R: 0.245, r: 0.02, mat: 'bronze', axis: 'z' });
  b.vb(wx - 0.245, wy - 0.012, hz1 - 0.01, wx + 0.245, wy + 0.012, hz1 + 0.022, 'bronze', 0.004, false);
  b.vb(wx - 0.012, wy - 0.245, hz1 - 0.01, wx + 0.012, wy + 0.245, hz1 + 0.022, 'bronze', 0.004, false);
  // The pane sits in the reveal: a dark interior behind it and glass on top (discs facing the garden).
  const disc = (r: number, z: number): V3[] => Array.from({ length: 32 }, (_, i) => v3(wx + Math.cos((i / 32) * Math.PI * 2) * r, wy + Math.sin((i / 32) * Math.PI * 2) * r, z));
  b.add({ kind: 'prism', pts: disc(0.25, hz1 - 0.018), n: v3(0, 0, 1), depth: 0.01, mat: 'iron', shadow: false });
  b.add({ kind: 'prism', pts: disc(0.25, hz1 - 0.004), n: v3(0, 0, 1), depth: 0.004, mat: 'glass', shadow: false });
  // Wrought-iron lantern bracket: a swept arm with a scrolled brace on a wall plate.
  const lx = 1.12, ly = 2.3, zw = hz1 + 0.012;
  const arm: V3[] = [v3(lx, ly, zw)];
  for (let i = 0; i <= 10; i++) { const a = (i / 10) * Math.PI * 0.5; arm.push(v3(lx, ly + 0.05 * Math.sin(a * 2), zw + 0.03 + 0.26 * (i / 10))); }
  for (let i = 1; i <= 8; i++) { const a = (i / 8) * Math.PI * 1.5; arm.push(v3(lx, ly - 0.03 + 0.03 * Math.cos(a), zw + 0.29 + 0.03 * Math.sin(a))); }
  b.add({ kind: 'tube', path: arm, r: 0.008, segs: 8, mat: 'iron' });
  const brace: V3[] = [];
  for (let i = 0; i <= 12; i++) { const a = (i / 12) * Math.PI * 0.5; brace.push(v3(lx, ly - 0.2 + 0.2 * Math.sin(a), zw + 0.2 - 0.2 * Math.cos(a))); }
  b.add({ kind: 'tube', path: brace, r: 0.006, segs: 8, mat: 'iron' });
  b.vb(lx - 0.035, ly - 0.24, hz1, lx + 0.035, ly + 0.04, hz1 + 0.012, 'iron', 0.004, false);
  b.add({ kind: 'model', id: 'Lantern_01', alt: ['wooden_lantern_01'], pos: v3(lx, ly - 0.5, hz1 + 0.3), fitH: 0.44, lodBias: 2 });
  b.vb(-0.86, 0, hz1, 0.86, 0.05, hz1 + 0.56, 'stoneDark', 0.014, false);
  b.vb(-0.74, 0.05, hz1, 0.74, 0.055, hz1 + 0.44, 'stone', 0.004, false);

  // West side: a casement window with louvred shutters and a planted window box; a second window at the back.
  const win = (face: 'W' | 'N', c: number, y0: number, y1: number, hw: number) => {
    // `c` is the centre along the wall; the helper works in (u along the wall, o out of the wall).
    const P = (u: number, y: number, o: number): V3 => (face === 'W' ? v3(hx0 - o, y, c + u) : v3(c + u, y, hz0 - o));
    const boxP = (u0: number, ya: number, o0: number, u1: number, yb: number, o1: number, mat: MatId, bevel = 0.005) => { const p = P(u0, ya, o0), q = P(u1, yb, o1); b.vb(p.x, p.y, p.z, q.x, q.y, q.z, mat, bevel, false); };
    boxP(-hw, y0, -0.01, hw, y1, 0.006, 'iron', 0.001);                                   // dark room behind the glass
    b.add({ kind: 'card', pts: face === 'W' ? [P(hw, y0, 0.012), P(-hw, y0, 0.012), P(-hw, y1, 0.012), P(hw, y1, 0.012)] : [P(-hw, y0, 0.012), P(hw, y0, 0.012), P(hw, y1, 0.012), P(-hw, y1, 0.012)], mat: 'glass' });
    boxP(-hw - 0.05, y0 - 0.05, 0, -hw, y1 + 0.05, 0.05, 'wood'); boxP(hw, y0 - 0.05, 0, hw + 0.05, y1 + 0.05, 0.05, 'wood');
    boxP(-hw - 0.05, y1, 0, hw + 0.05, y1 + 0.05, 0.05, 'wood'); boxP(-hw - 0.09, y0 - 0.075, 0, hw + 0.09, y0 - 0.02, 0.085, 'stone', 0.01);
    boxP(-0.018, y0, 0.01, 0.018, y1, 0.04, 'wood', 0.004); boxP(-hw, (y0 + y1) / 2 - 0.015, 0.01, hw, (y0 + y1) / 2 + 0.015, 0.036, 'wood', 0.004);
    for (const s of [-1, 1]) {
      // Shutter folded back against the wall: stiles, rails and angled louvres.
      const a0 = s * (hw + 0.07), a1 = s * (hw + 0.07 + hw * 0.98);
      const u0 = Math.min(a0, a1), u1 = Math.max(a0, a1);
      boxP(u0, y0 - 0.03, 0, u0 + 0.05, y1 + 0.03, 0.032, 'weathered'); boxP(u1 - 0.05, y0 - 0.03, 0, u1, y1 + 0.03, 0.032, 'weathered');
      for (const ry2 of [y0 - 0.03, (y0 + y1) / 2 - 0.03, y1 - 0.03]) boxP(u0 + 0.05, ry2, 0, u1 - 0.05, ry2 + 0.06, 0.03, 'weathered');
      for (let yy = y0 + 0.06; yy < y1 - 0.04; yy += 0.055) if (Math.abs(yy - (y0 + y1) / 2) > 0.05) boxP(u0 + 0.05, yy, 0.006, u1 - 0.05, yy + 0.034, 0.022, 'weathered', 0.003);
      boxP(s > 0 ? u0 - 0.012 : u1 - 0.02, y0 + 0.12, 0.03, s > 0 ? u0 + 0.02 : u1 + 0.012, y0 + 0.2, 0.042, 'iron', 0.003);
      boxP(s > 0 ? u0 - 0.012 : u1 - 0.02, y1 - 0.2, 0.03, s > 0 ? u0 + 0.02 : u1 + 0.012, y1 - 0.12, 0.042, 'iron', 0.003);
    }
  };
  win('W', -3.7, 1.05, 2.05, 0.42);
  win('N', -0.2, 1.05, 2.05, 0.42);
  // Window box on iron brackets, planted.
  b.vb(hx0 - 0.26, 0.78, -4.2, hx0 - 0.06, 0.96, -3.2, 'weathered', 0.008);
  for (const z of [-4.05, -3.35]) b.vb(hx0 - 0.22, 0.62, z - 0.015, hx0, 0.78, z + 0.015, 'iron', 0.005, false);
  const boxPlants: ModelSpot[] = [];
  for (let i = 0; i < 6; i++) boxPlants.push({ pos: v3(hx0 - 0.16 + (hash(i, 3) - 0.5) * 0.05, 0.93, -4.1 + i * 0.165), yaw: hash(i, 5) * 6.28, scale: 0.85 + hash(i, 8) * 0.4 });
  b.add({ kind: 'scatter', id: 'periwinkle_plant', items: boxPlants.filter((_, i) => i % 2 === 0), fitH: 0.3, lod: 1, shadow: false });
  b.add({ kind: 'scatter', id: 'flower_gazania', items: boxPlants.filter((_, i) => i % 2 === 1), fitH: 0.24, lod: 1, shadow: false });

  // ------------------------------------------------------------------ garden
  tree(b, -5.2, -4.6, 3.0, 1.5, 0); tree(b, 5.6, 4.6, 3.4, 1.6, 1); tree(b, -6.2, 4.2, 2.6, 1.25, 1); tree(b, 6.8, -7.4, 2.8, 1.2, 2);
  // Beyond the wall: the crowns of the neighbours' trees, so the garden sits in a landscape rather than under bare sky.
  const beyond = (pts: [number, number][], seed: number): ModelSpot[] => pts.map(([x, z], i) => ({ pos: v3(x, -0.3, z), yaw: hash(x, z, seed) * 6.28, scale: 0.82 + hash(i, seed, 2) * 0.4 }));
  b.add({ kind: 'scatter', id: 'island_tree_02', items: beyond([[-6.5, -13.6], [5.2, -14.5], [-13.9, 1.5], [14.2, -6.5], [7.5, 13.8]], 1), fitH: 8.6, lod: 2, shadow: false, thin: true });
  b.add({ kind: 'scatter', id: 'island_tree_02', items: beyond([[0.5, -12.6], [-13.2, -7.5], [13.4, 2.4], [-5.5, 13.4], [-14.5, 9.5]], 2), fitH: 7.2, lod: 2, shadow: false, thin: true });
  b.add({ kind: 'scatter', id: 'searsia_burchellii', items: beyond([[11.5, -12.5], [-12.4, -13], [13.8, 9.6], [1.5, 15.2]], 3), fitH: 6.6, lod: 2, shadow: false, thin: true });
  // Raised beds in dressed stone (the volume the collider already blocks), planted with a row of shrubs and ferns.
  const BED = ['shrub_02', 'wild_rooibos_bush', 'shrub_02'];
  [[-8.9, 5.5, -8.2, 8.9], [-8.9, -8.9, -3.4, -8.2], [8.2, -1.5, 8.9, 3.5], [2.2, 8.3, 8.9, 8.9]].forEach(([x0, z0, x1, z1], i) => {
    b.solid(x0!, 0, z0!, x1!, 0.85, z1!);
    const alongX = x1! - x0! > z1! - z0!, cxh = (x0! + x1!) / 2, czh = (z0! + z1!) / 2, bh = 0.4;
    b.vb(x0!, 0, z0!, x1!, bh, z1!, 'stone', 0.012);
    b.vb(x0! - 0.03, bh, z0! - 0.03, x1! + 0.03, bh + 0.05, z1! + 0.03, 'limestone', 0.012);
    b.vb(x0! + 0.1, bh + 0.02, z0! + 0.1, x1! - 0.1, bh + 0.062, z1! - 0.1, 'soil', 0.004, false);
    const items = (alongX ? row(x0! + 0.3, czh, x1! - 0.3, czh, 0.42, { jitter: 0.08 }) : row(cxh, z0! + 0.3, cxh, z1! - 0.3, 0.42, { jitter: 0.08 }))
      .map((it) => ({ ...it, pos: v3(it.pos.x, bh + 0.05, it.pos.z) }));
    b.add({ kind: 'scatter', id: BED[i % 3]!, items: items.filter((_, k) => k % 3 !== 2), fitH: 0.78, lod: 1 });
    b.add({ kind: 'scatter', id: BED[(i + 1) % 3]!, items: items.filter((_, k) => k % 3 === 2), fitH: 0.7, lod: 1 });
    const low = (alongX ? row(x0! + 0.2, czh + 0.14, x1! - 0.2, czh - 0.14, 0.3, { jitter: 0.1 }) : row(cxh + 0.14, z0! + 0.2, cxh - 0.14, z1! - 0.2, 0.3, { jitter: 0.1 }))
      .map((it) => ({ ...it, pos: v3(it.pos.x, bh + 0.055, it.pos.z) }));
    b.add({ kind: 'scatter', id: 'fern_02', items: low.filter((_, k) => k % 2 === 0), fitH: 0.36, lod: 1, shadow: false });
    b.add({ kind: 'scatter', id: 'periwinkle_plant', items: low.filter((_, k) => k % 2 === 1), fitH: 0.3, lod: 1, shadow: false });
    b.add({ kind: 'blob', pos: v3(cxh, 0.004, czh), w: (x1! - x0!) + 0.7, d: (z1! - z0!) + 0.7, mat: 'contact' });
  });
  planter(b, -1.5, 1.2, { r: 0.34, bush: 0.42, pick: 0 }); planter(b, 1.5, 1.2, { r: 0.34, bush: 0.42, pick: 0 });
  planter(b, -2.4, -1.6, { r: 0.3, h: 0.5, bush: 0.36, pick: 2 }); planter(b, 2.4, -1.6, { r: 0.3, h: 0.5, bush: 0.36, pick: 2 });
  bench(b, -4.4, 0.6, -3.9, 2.4);
  bench(b, 6.2, -1.9, 8.0, -1.4);
  // Left on the benches by whoever tends the garden.
  still(b, 'watering_can_metal_01', -4.15, 0.46, 1.0, { h: 0.3, yaw: 0.6 });
  still(b, 'wooden_bucket_01', 7.5, 0.46, -1.65, { h: 0.27 });
  // Unmown edges: grass and a few flowers where the mower cannot reach, stones at the foot of the trees.
  const tufts: ModelSpot[] = [], flowers: ModelSpot[] = [], weeds: ModelSpot[] = [];
  const edge = (x0: number, z0: number, x1: number, z1: number, n: number, spread: number, seed: number) => {
    for (let i = 0; i < n; i++) {
      const t = (i + hash(i, seed)) / n, x = x0 + (x1 - x0) * t + (hash(i, seed, 2) - 0.5) * spread, z = z0 + (z1 - z0) * t + (hash(i, seed, 3) - 0.5) * spread;
      const spot = { pos: v3(x, 0, z), yaw: hash(i, seed, 4) * 6.28, scale: 0.7 + hash(i, seed, 5) * 0.7 };
      const pickN = hash(i, seed, 6);
      (pickN < 0.72 ? tufts : pickN < 0.88 ? weeds : flowers).push(spot);
    }
  };
  edge(-8.75, -8.0, -8.75, 5.3, 30, 0.35, 1); edge(8.75, -8.7, 8.75, -1.7, 16, 0.35, 2); edge(8.75, 3.7, 8.75, 8.1, 10, 0.35, 3);
  edge(-3.2, -8.75, 8.7, -8.75, 26, 0.35, 4); edge(-8.0, 8.75, -1.7, 8.75, 14, 0.35, 5); edge(1.7, 8.72, 2.1, 8.72, 2, 0.2, 6);
  edge(-1.12, 7.9, -1.12, -1.7, 16, 0.14, 7); edge(1.12, 7.9, 1.12, -1.7, 16, 0.14, 8);
  for (const [tx, tz] of [[-5.2, -4.6], [5.6, 4.6], [-6.2, 4.2], [6.8, -7.4]] as const) edge(tx - 0.4, tz - 0.4, tx + 0.4, tz + 0.4, 7, 0.7, tx * 3 + tz);
  b.add({ kind: 'scatter', id: 'grass_bermuda_01', items: tufts, fitH: 0.24, lod: 2, shadow: false, thin: true });
  b.add({ kind: 'scatter', id: 'dandelion_01', items: weeds, fitH: 0.2, lod: 2, shadow: false, thin: true });
  b.add({ kind: 'scatter', id: 'flower_gazania', items: flowers, fitH: 0.2, lod: 2, shadow: false });
  still(b, 'rock_moss_set_01', -5.75, -0.02, -4.15, { w: 0.42, alt: ['rock_07'] }); still(b, 'rock_07', 5.2, -0.02, 5.0, { w: 0.36 });
  still(b, 'rock_07', -6.6, -0.02, 4.6, { w: 0.3 }); still(b, 'rock_moss_set_01', 7.2, -0.02, -7.85, { w: 0.4, alt: ['rock_07'] });

  // Gate behind the start: dressed piers with caps, a ledged and braced boarded door on iron strap hinges, an oak lintel.
  for (const sx of [-1, 1]) {
    b.bbox(sx * 1.5, 0, 8.7, sx * 1.1, 3.1, 9.0, 'stone', 0.02);
    const px0 = Math.min(sx * 1.5, sx * 1.1), px1 = Math.max(sx * 1.5, sx * 1.1);
    b.vb(px0 - 0.04, 0, 8.66, px1 + 0.04, 0.3, 9.0, 'stoneDark', 0.02);
    b.vb(px0 - 0.05, 3.1, 8.65, px1 + 0.05, 3.2, 9.0, 'stoneDark', 0.016);
    b.add({ kind: 'lathe', pos: v3(sx * 1.3, 3.2, 8.85), profile: [[0.11, 0], [0.11, 0.03], [0.06, 0.06], [0.055, 0.09], [0.1, 0.13], [0.135, 0.2], [0.135, 0.25], [0.1, 0.32], [0.04, 0.37], [0, 0.38]], segs: 20, mat: 'limestone' });
  }
  b.solid(-1.1, 0, 8.8, 1.1, 2.6, 8.95);
  for (let i = 0; i < 11; i++) b.vb(-1.1 + i * 0.2 + 0.003, 0.03, 8.8, -1.1 + (i + 1) * 0.2 - 0.003, 2.6, 8.85, 'weathered', 0.006);
  for (const y of [0.35, 1.3, 2.25]) {
    b.vb(-1.08, y, 8.768, 1.08, y + 0.14, 8.8, 'weathered', 0.008);
    for (const sx of [-1, 1]) {
      b.vb(sx * 1.09, y + 0.035, 8.755, sx * 0.25, y + 0.105, 8.768, 'iron', 0.004, false);
      for (const u of [0.95, 0.7, 0.45]) stud(b, sx * u, y + 0.07, 8.755, 0.014, 'z', -1);
    }
  }
  b.vb(-0.012, 0.03, 8.79, 0.012, 2.6, 8.802, 'iron', 0.003, false);
  b.add({ kind: 'torus', pos: v3(-0.16, 1.18, 8.745), R: 0.055, r: 0.009, mat: 'iron', axis: 'z' });
  stud(b, -0.16, 1.24, 8.768, 0.022, 'z', -1);
  b.vb(-1.55, 2.62, 8.7, 1.55, 2.86, 8.98, 'beam', 0.02);

  return done(b, {
    chapter: 1, name: L('Courtyard', '庭院'), outdoor: true,
    bounds: { min: v3(-9, -0.5, -9), max: v3(9, 14, 9) },
    spawn: { pos: v3(0, 0.012, 6.2), yaw: 0 },
  });
}

// -------------------------------------------------------------------- hall
export const GALLERY_Y = 4.2;

/** Tuscan column in dressed stone: plinth, base mouldings, tapering shaft, necking, echinus and abacus. */
function column(b: RoomBuilder, x: number, z: number, H: number): void {
  b.vb(x - 0.26, 0, z - 0.26, x + 0.26, 0.09, z + 0.26, 'limestone', 0.01);
  b.add({
    kind: 'lathe', pos: v3(x, 0, z), segs: 32, mat: 'limestone', profile: [
      [0.225, 0.09], [0.242, 0.104], [0.242, 0.124], [0.226, 0.14], [0.2, 0.15], [0.195, 0.168], [0.206, 0.184], [0.206, 0.198], [0.186, 0.214], [0.172, 0.23],
      [0.172, 0.7], [0.168, 1.5], [0.159, 2.6], [0.148, H - 0.42], [0.166, H - 0.41], [0.166, H - 0.388], [0.148, H - 0.378], [0.148, H - 0.3],
      [0.16, H - 0.28], [0.2, H - 0.2], [0.226, H - 0.16], [0.232, H - 0.14], [0.232, H - 0.09],
    ],
  });
  b.vb(x - 0.255, H - 0.09, z - 0.255, x + 0.255, H, z + 0.255, 'limestone', 0.008);
  ground(b, x, z, 1.1, 1.1);
}

/** Turned oak baluster. */
const BALUSTER: [number, number][] = [[0.03, 0], [0.03, 0.05], [0.019, 0.07], [0.036, 0.2], [0.043, 0.3], [0.031, 0.42], [0.017, 0.52], [0.022, 0.56], [0.017, 0.6], [0.024, 0.83], [0.03, 0.86], [0.03, 0.92]];
const HANDRAIL: [number, number][] = [[-0.04, 0], [-0.048, 0.02], [-0.038, 0.046], [-0.016, 0.06], [0.016, 0.06], [0.038, 0.046], [0.048, 0.02], [0.04, 0], [-0.04, 0]];

/** Tall round-headed window in the hall's west wall: stone archivolt and sill, bronze glazing bars, glass, and sun shafts. */
function hallWindow(b: RoomBuilder, at: number, x: number, sun: V3): void {
  const y0 = 0.9, ys = 5.2, R = 1.1, N = v3(1, 0, 0);
  const outline = (r: number, xx: number): V3[] => {
    const pts: V3[] = [v3(xx, y0, at + r)];
    for (let i = 0; i <= 24; i++) { const a = (i / 24) * Math.PI; pts.push(v3(xx, ys + Math.sin(a) * r, at + Math.cos(a) * r)); }
    pts.push(v3(xx, y0, at - r));
    return pts;
  };
  b.add({ kind: 'sweep', path: outline(R, x), n: N, mat: 'limestone', shadow: false, profile: [[0, 0], [0, 0.028], [0.018, 0.04], [0.1, 0.04], [0.118, 0.056], [0.15, 0.056], [0.16, 0.04], [0.162, 0]] });
  b.add({ kind: 'prism', pts: [v3(x + 0.06, ys + R - 0.02, at - 0.09), v3(x + 0.06, ys + R - 0.02, at + 0.09), v3(x + 0.06, ys + R + 0.24, at + 0.13), v3(x + 0.06, ys + R + 0.24, at - 0.13)], n: N, depth: 0.06, mat: 'stoneDark', shadow: false });
  b.vb(x - 0.2, y0 - 0.1, at - R - 0.2, x + 0.16, y0, at + R + 0.2, 'limestone', 0.014, false);
  b.add({ kind: 'sweep', path: [v3(x, y0 - 0.1, at + R + 0.18), v3(x, y0 - 0.1, at - R - 0.18)], n: v3(0, 1, 0), mat: 'limestone', shadow: false, profile: [[0.14, 0], [0.12, -0.02], [0.06, -0.035], [0.03, -0.06], [0, -0.065]] });
  // Bronze frame set toward the outside of the wall, a mullion, two transoms and a fanlight.
  const fx = x - 0.09, r1 = R - 0.05;
  b.add({ kind: 'sweep', path: outline(r1, fx), n: N, mat: 'bronze', shadow: false, profile: [[0, 0], [0, 0.045], [0.05, 0.045], [0.05, 0]] });
  b.vb(fx, y0, at - 0.022, fx + 0.04, ys + r1, at + 0.022, 'bronze', 0.005, false);
  for (const y of [3.05, ys]) b.vb(fx, y - 0.022, at - r1, fx + 0.04, y + 0.022, at + r1, 'bronze', 0.005, false);
  for (const a of [Math.PI / 3, (2 * Math.PI) / 3]) b.add({ kind: 'tube', path: [v3(fx + 0.02, ys, at), v3(fx + 0.02, ys + Math.sin(a) * r1, at + Math.cos(a) * r1)], r: 0.016, segs: 6, mat: 'bronze', shadow: false });
  b.add({ kind: 'tube', path: outline(r1 * 0.45, fx + 0.02).slice(1, -1), r: 0.013, segs: 6, mat: 'bronze', shadow: false });
  b.add({ kind: 'card', pts: [v3(fx + 0.02, y0, at + r1), v3(fx + 0.02, y0, at - r1), v3(fx + 0.02, ys, at - r1), v3(fx + 0.02, ys, at + r1)], mat: 'glass' });
  b.add({ kind: 'prism', pts: outline(r1, fx + 0.02).slice(1, -1), n: N, depth: 0.004, mat: 'glass' });
  // Shafts of sun: slanted sheets from the glazing to the floor.
  const ox = -sun.x / sun.y, oz = -sun.z / sun.y;
  for (const dz of [-0.78, -0.26, 0.26, 0.78]) {
    const top = ys + Math.sqrt(Math.max(0, r1 * r1 - dz * dz)) * 0.92, z = at + dz;
    b.add({ kind: 'card', pts: [v3(x + ox * y0, 0.02, z + oz * y0), v3(x + ox * top, 0.02, z + oz * top), v3(x, top, z), v3(x, y0, z)], mat: 'shaft' });
  }
}

export function buildHall(): Built {
  const b = new RoomBuilder('hall', { sun: v3(-0.78, 0.5, 0.2), sunColor: 0xffe6bd, sunIntensity: 4.4, fillIntensity: 0.6, ambient: 0.5, env: 1.6, bg: 0xcfe4f1 });
  const x0 = -7, x1 = 7, z0 = -10, z1 = 10, h = 8, sun = b.light!.sun;
  shell(b, {
    x0, x1, z0, z1, h, floor: 'terrazzo', wall: 'plaster', ceil: 'white',
    doors: [
      { id: 'hall.entry', side: 'S', at: 0, symbol: 'sun', label: L('Courtyard', '庭院') },
      { id: 'hall.home', side: 'S', at: -4, symbol: 'home', label: L('Home', '回家'), controlled: true },
      { id: 'hall.c2', side: 'N', at: 0, symbol: 'leaf', label: L('Leaf Passage', '葉廊') },
      { id: 'hall.c3', side: 'N', at: 5.7, y: GALLERY_Y, symbol: 'cube', label: L('Twin Doors', '雙門室') },
      { id: 'hall.gallery', side: 'E', at: 2, y: GALLERY_Y, symbol: 'ripple', label: L('Ripple Passage', '波紋廊') },
      { id: 'hall.ret', side: 'E', at: 6.5, symbol: 'star', label: L('Exit Hall', '出口前廳') },
    ],
    windows: [-7.5, -2.5, 2.5, 7.5].map((at) => ({ side: 'W' as const, at, w: 2.2, y0: 0.9, y1: 6.3, arch: true })),
  });
  for (const at of [-7.5, -2.5, 2.5, 7.5]) hallWindow(b, at, x0, sun);
  // A dado rail and a picture rail break up the tall plaster walls.
  const railP: [number, number][] = [[0, 0.03], [0.012, 0.03], [0.022, 0.02], [0.022, -0.02], [0.012, -0.03], [0, -0.03]];
  for (const [ax, az, bx, bz] of [[x1, z0, x0, z0], [x0, z1, x1, z1], [x1, z1, x1, 4.0]] as const) {
    b.add({ kind: 'sweep', path: [v3(ax, 6.85, az), v3(bx, 6.85, bz)], n: UP, profile: railP, mat: 'white', shadow: false });
  }
  b.add({ kind: 'sweep', path: [v3(x1, 6.85, 4.0), v3(x1, 6.85, z0)], n: UP, profile: railP, mat: 'white', shadow: false });

  // Brass inlay lines in the floor, leading the eye to the moon.
  const inlay = { collide: false, shadow: false } as const;
  b.box(-0.02, 0, -9.9, 0.02, 0.004, 9.9, 'brass', inlay);
  for (const z of [-5, 0, 5]) b.box(-6.9, 0, z - 0.02, 6.9, 0.004, z + 0.02, 'brass', inlay);
  // The moon: landmark above the far doorway and inlaid in the floor in front of it.
  b.add({ kind: 'emblem', symbol: 'moon', pos: v3(0, 4.9, z0 + 0.03), q: 0, size: 2.6, depth: 0.06, mat: 'brass' });
  b.add({ kind: 'torus', pos: v3(0, 4.9, z0 + 0.03), R: 1.75, r: 0.03, mat: 'brass', axis: 'z' });
  b.add({ kind: 'torus', pos: v3(0, 4.9, z0 + 0.012), R: 1.9, r: 0.045, mat: 'limestone', axis: 'z' });
  b.add({ kind: 'inlay', symbol: 'moon', pos: v3(0, 0.005, -8.1), size: 1.5, mat: 'brass' });

  // Upper gallery along the east wall: parquet deck on oak joists and a bressummer, carried by stone columns.
  const gx = 4.4, gz1 = 4.0, gu = GALLERY_Y - 0.25;
  b.box(gx, gu, z0, x1, GALLERY_Y, gz1, 'parquet', { surface: 'wood', occluder: true });
  b.vb(gx - 0.03, gu - 0.17, z0, gx + 0.15, GALLERY_Y + 0.02, gz1 + 0.03, 'beam', 0.014);
  b.vb(gx + 0.15, gu - 0.17, gz1 - 0.15, x1, GALLERY_Y + 0.02, gz1 + 0.03, 'beam', 0.014);
  for (let z = z0 + 0.5; z < gz1 - 0.3; z += 0.62) b.vb(gx + 0.15, gu - 0.13, z - 0.04, x1, gu + 0.002, z + 0.04, 'beam', 0.008, false);
  b.vb(gx + 0.15, gu - 0.004, z0, x1, gu + 0.004, gz1 - 0.15, 'white', 0, false);
  // Guard rail: full-height collider; turned balusters between a sole rail and a moulded handrail, newels at the ends.
  const rail = (ax0: number, az0: number, ax1: number, az1: number) => {
    b.col(ax0, GALLERY_Y, az0, ax1, GALLERY_Y + 1.15, az1);
    const along = ax1 - ax0 > az1 - az0, len = along ? ax1 - ax0 : az1 - az0, n = Math.round(len / 0.15);
    const c = along ? (az0 + az1) / 2 : (ax0 + ax1) / 2;
    for (let i = 1; i < n; i++) {
      const t = (i / n) * len;
      b.add({ kind: 'lathe', pos: along ? v3(ax0 + t, GALLERY_Y + 0.07, c) : v3(c, GALLERY_Y + 0.07, az0 + t), profile: BALUSTER, segs: 10, mat: 'wood', shadow: i % 2 === 0 });
    }
    if (along) b.vb(ax0, GALLERY_Y, c - 0.045, ax1, GALLERY_Y + 0.07, c + 0.045, 'woodDark', 0.008);
    else b.vb(c - 0.045, GALLERY_Y, az0, c + 0.045, GALLERY_Y + 0.07, az1, 'woodDark', 0.008);
  };
  rail(gx, z0, gx + 0.1, gz1);
  rail(gx, gz1 - 0.1, x1, gz1);
  b.add({ kind: 'sweep', path: [v3(gx + 0.05, GALLERY_Y + 0.99, z0), v3(gx + 0.05, GALLERY_Y + 0.99, gz1 - 0.05), v3(x1, GALLERY_Y + 0.99, gz1 - 0.05)], n: UP, profile: HANDRAIL, mat: 'woodDark' });
  for (const [nx, nz] of [[gx + 0.05, gz1 - 0.05], [gx + 0.05, z0 + 0.06], [x1 - 0.06, gz1 - 0.05], [gx + 0.05, -3.2]] as const) {
    b.vb(nx - 0.055, GALLERY_Y, nz - 0.055, nx + 0.055, GALLERY_Y + 1.1, nz + 0.055, 'woodDark', 0.008);
    b.add({ kind: 'lathe', pos: v3(nx, GALLERY_Y + 1.1, nz), profile: [[0.06, 0], [0.066, 0.012], [0.04, 0.03], [0.036, 0.045], [0.058, 0.075], [0.062, 0.1], [0.046, 0.13], [0, 0.145]], segs: 14, mat: 'woodDark' });
  }
  for (const z of [-8.6, -4.4, -0.2, 3.8]) {
    column(b, gx + 0.25, z, gu - 0.17);
    b.col(gx + 0.08, 0, z - 0.17, gx + 0.42, GALLERY_Y - 0.25, z + 0.17);
  }
  // Viewpoint: an inlaid mark on the gallery floor, flanked by planters.
  b.add({ kind: 'inlay', symbol: 'star', pos: v3(5.5, GALLERY_Y + 0.004, -4), size: 1.1, mat: 'brass' });
  planter(b, 6.6, -5.9, { r: 0.26, h: 0.5, bush: 0.36, y: GALLERY_Y, pick: 3 }); planter(b, 6.6, -2.1, { r: 0.26, h: 0.5, bush: 0.36, y: GALLERY_Y, pick: 4 });
  trim(b, [[x1, z0], [gx + 0.1, z0]], h, { cornice: null, y: GALLERY_Y, ao: true });
  trim(b, [[x1, gz1 - 0.1], [x1, z0]], h, { cornice: null, y: GALLERY_Y, ao: true });

  // Ground floor furnishing.
  slats(b, -2.0, 7.4, -1.9, 9.5, 3.2); slats(b, 1.9, 7.4, 2.0, 9.5, 3.2);
  [-5, 0, 5].forEach((z, i) => {
    // Stone planter box with a small tree.
    b.solid(-6.7, 0, z - 0.55, -5.6, 0.5, z + 0.55);
    b.vb(-6.66, 0.05, z - 0.51, -5.64, 0.46, z + 0.51, 'stone', 0.01);
    const ring = loopOut(-6.66, -5.64, z - 0.51, z + 0.51);
    b.add({ kind: 'sweep', path: ring.map(([px, pz]) => v3(px, 0, pz)), n: UP, closed: true, mat: 'stoneDark', profile: [[0, 0.11], [0.014, 0.1], [0.03, 0.075], [0.04, 0.06], [0.04, 0]] });
    b.add({ kind: 'sweep', path: ring.map(([px, pz]) => v3(px, 0.5, pz)), n: UP, closed: true, mat: 'stoneDark', profile: [[-0.09, 0], [0.04, 0], [0.04, -0.03], [0.03, -0.045], [0.012, -0.06], [0, -0.07]] });
    b.vb(-6.58, 0.4, z - 0.43, -5.72, 0.455, z + 0.43, 'soil', 0, false);
    b.add({ kind: 'model', id: ['pachira_aquatica_01', 'island_tree_02', 'pachira_aquatica_01'][i]!, alt: ['island_tree_02'], pos: v3(-6.15, 0.44, z), yaw: hash(z, 3) * 6.28, fitH: [2.7, 3.4, 2.4][i]!, fitW: 2.8 });
    b.add({ kind: 'scatter', id: 'fern_02', items: [{ pos: v3(-6.4, 0.45, z + 0.3), yaw: 1, scale: 1 }, { pos: v3(-5.9, 0.45, z - 0.3), yaw: 4, scale: 0.8 }], fitH: 0.4, lod: 1, shadow: false });
    ground(b, -6.15, z, 1.9, 1.9);
  });
  bench(b, 5.3, -7.4, 5.8, -5.6); bench(b, 5.3, -3.4, 5.8, -1.6);
  still(b, 'brass_vase_02', 5.55, 0.46, -6.9, { h: 0.26, yaw: 0.3 });
  planter(b, -6.3, 9.3, { r: 0.36, bush: 0.5, pick: 3 }); planter(b, 6.3, 9.3, { r: 0.36, bush: 0.5, pick: 4 });
  planter(b, -2.0, -9.4, { r: 0.34, bush: 0.46, pick: 1 }); planter(b, 2.0, -9.4, { r: 0.34, bush: 0.46, pick: 1 });
  // Wall dressing on the east wall under the gallery and beside the doors.
  picture(b, 'fancy_picture_frame_01', x1 - 0.005, 2.15, -6.5, 3, 1.1);
  picture(b, 'hanging_picture_frame_02', x1 - 0.005, 2.1, -2.5, 3, 0.9);
  picture(b, 'ornate_mirror_01', 3.0, 2.2, z1 - 0.005, 2, 1.3);

  // Oak ceiling: four tie beams on stone corbels with purlins between, and two chandeliers on chains.
  for (const z of [-7.5, -2.5, 2.5, 7.5]) {
    b.vb(x0, h - 0.36, z - 0.12, x1, h, z + 0.12, 'beam', 0.016);
    for (const sx of [-1, 1]) {
      const wx = sx < 0 ? x0 : x1;
      b.add({ kind: 'prism', pts: [v3(wx, h - 0.36, z + 0.1), v3(wx + -sx * 0.5, h - 0.36, z + 0.1), v3(wx + -sx * 0.42, h - 0.46, z + 0.1), v3(wx + -sx * 0.16, h - 0.52, z + 0.1), v3(wx + -sx * 0.1, h - 0.74, z + 0.1), v3(wx, h - 0.8, z + 0.1)], n: v3(0, 0, 1), depth: 0.2, mat: 'limestone', shadow: false });
    }
  }
  for (const x of [-4.2, -1.4, 1.5, 4.2]) b.vb(x - 0.07, h - 0.2, z0, x + 0.07, h, z1, 'beam', 0.01, false);
  for (const z of [-5, 5]) {
    b.add({ kind: 'model', id: 'Chandelier_02', pos: v3(1.5, 4.95, z), fitH: 1.5, lodBias: 2 });
    b.add({ kind: 'tube', path: [v3(1.5, 6.4, z), v3(1.5, h - 0.2, z)], r: 0.012, segs: 6, mat: 'bronze', shadow: false });
    b.add({ kind: 'lathe', pos: v3(1.5, h - 0.26, z), profile: [[0.02, 0], [0.07, 0.02], [0.09, 0.05], [0.09, 0.06]], segs: 14, mat: 'bronze', shadow: false });
  }

  return done(b, {
    chapter: 1, name: L('Great Hall', '主廳'),
    bounds: { min: v3(x0, -0.5, z0), max: v3(x1, h, z1) },
    spawn: { pos: v3(0, 0, 8), yaw: 0 },
  });
}

// ---------------------------------------------------------------- corridors
/** A wall-hung console shelf on timber brackets, standing where the collider already is. */
function consoleShelf(b: RoomBuilder, x0: number, z0: number, x1: number, z1: number, hTop: number): void {
  b.solid(x0, 0, z0, x1, hTop, z1);
  b.vb(x0, hTop - 0.04, z0, x1, hTop, z1, 'wood', 0.008);
  const alongX = x1 - x0 > z1 - z0;
  for (const t of [0.12, 0.88]) {
    if (alongX) { const x = x0 + (x1 - x0) * t; b.vb(x - 0.03, 0, z0 + 0.03, x + 0.03, hTop - 0.04, z1 - 0.03, 'woodDark', 0.008); }
    else { const z = z0 + (z1 - z0) * t; b.vb(x0 + 0.03, 0, z - 0.03, x1 - 0.03, hTop - 0.04, z + 0.03, 'woodDark', 0.008); }
  }
  if (alongX) b.vb(x0 + (x1 - x0) * 0.12, 0.1, (z0 + z1) / 2 - 0.02, x0 + (x1 - x0) * 0.88, 0.15, (z0 + z1) / 2 + 0.02, 'woodDark', 0.006);
  else b.vb((x0 + x1) / 2 - 0.02, 0.1, z0 + (z1 - z0) * 0.12, (x0 + x1) / 2 + 0.02, 0.15, z0 + (z1 - z0) * 0.88, 'woodDark', 0.006);
  ground(b, (x0 + x1) / 2, (z0 + z1) / 2, (x1 - x0) + 0.3, (z1 - z0) + 0.4);
}

export function buildCorA(): Built {
  const b = new RoomBuilder('corA', indoor({ sun: v3(0.2, 0.92, 0.3) }));
  const h = 3.2, W = 'plasterSage';
  b.box(-1.12, -0.4, -7.12, 1.12, 0, 0.12, 'tileFloor', { surface: 'stone' });
  b.box(1.12, -0.4, -7.12, 6.12, 0, -4.88, 'tileFloor', { surface: 'stone' });
  const din = b.door({ id: 'corA.in', side: 'S', coord: 0, at: 0, symbol: 'arch', label: L('Great Hall', '主廳') });
  const dout = b.door({ id: 'corA.out', side: 'E', coord: 6, at: -6, symbol: 'ripple', label: L('Ripple Passage', '波紋廊') });
  b.wall('S', 0, -1.12, 1.12, 0, h, [din], W);
  b.wall('W', -1, -7.12, 0, 0, h, [], W);
  b.wall('N', -7, -1.12, 6.12, 0, h, [], W);
  b.wall('E', 1, -5, 0, 0, h, [], W);
  b.wall('S', -5, 1, 6.12, 0, h, [], W);
  b.wall('E', 6, -7, -5, 0, h, [dout], W);
  b.slab('y', h, h + 0.16, -1.12, 1.12, -7.12, 0.12, [{ u0: -0.6, u1: 0.6, v0: -6.6, v1: -5.4 }, ], 'white', { collide: false });
  b.slab('y', h, h + 0.16, 1.12, 6.12, -7.12, -4.88, [{ u0: 3.0, u1: 4.2, v0: -6.6, v1: -5.4 }], 'white', { collide: false });
  lightWell(b, -0.6, 0.6, -6.6, -5.4, h); lightWell(b, 3.0, 4.2, -6.6, -5.4, h);
  trim(b, [[6, -7], [-1, -7], [-1, 0], [1, 0], [1, -5], [6, -5]], h);
  // Landmark: a large leaf where the passage turns right.
  b.add({ kind: 'emblem', symbol: 'leaf', pos: v3(0, 1.85, -6.97), q: 0, size: 1.3, depth: 0.05, mat: 'green' });
  consoleShelf(b, -0.75, -7, 0.75, -6.72, 0.42);
  still(b, 'ceramic_vase_01', -0.48, 0.42, -6.86, { h: 0.3, alt: ['ceramic_vase_03'] });
  still(b, 'potted_plant_04', 0.45, 0.42, -6.86, { h: 0.42, w: 0.3 });
  b.add({ kind: 'inlay', symbol: 'leaf', pos: v3(0, 0.004, -3.2), size: 0.9, mat: 'brass' });
  picture(b, 'hanging_picture_frame_02', -0.995, 2.0, -1.6, 1, 0.8);
  picture(b, 'hanging_picture_frame_03', -0.995, 2.0, -3.4, 1, 0.8);
  picture(b, 'fancy_picture_frame_01', 3.6, 2.0, -5.005, 2, 0.8);
  return done(b, {
    chapter: 2, name: L('Leaf Passage', '葉廊'),
    bounds: { min: v3(-1, -0.5, -7), max: v3(6, h, 0) },
    spawn: { pos: v3(0, 0, -1.6), yaw: 0 },
  });
}

export function buildCorB(): Built {
  const b = new RoomBuilder('corB', indoor({ sun: v3(-0.25, 0.92, 0.25) }));
  const h = 3.2, W = 'plasterWarm';
  b.box(-0.12, -0.4, -1.12, 5.12, 0, 1.12, 'stoneFloor', { surface: 'stone' });
  b.box(2.88, -0.4, 1.12, 5.12, 0, 7.12, 'stoneFloor', { surface: 'stone' });
  const din = b.door({ id: 'corB.in', side: 'W', coord: 0, at: 0, symbol: 'leaf', label: L('Leaf Passage', '葉廊') });
  const dout = b.door({ id: 'corB.out', side: 'W', coord: 3, at: 5.8, symbol: 'moon', label: L('Gallery', '高處迴廊') });
  b.wall('W', 0, -1, 1, 0, h, [din], W);
  b.wall('N', -1, -0.12, 5.12, 0, h, [], W);
  b.wall('E', 5, -1, 7.12, 0, h, [], W);
  b.wall('S', 1, -0.12, 3, 0, h, [], W);
  b.wall('W', 3, 1.12, 7, 0, h, [dout], W);
  b.wall('S', 7, 2.88, 5.12, 0, h, [], W);
  b.slab('y', h, h + 0.16, -0.12, 5.12, -1.12, 1.12, [{ u0: 3.4, u1: 4.6, v0: -0.6, v1: 0.6 }], 'white', { collide: false });
  b.slab('y', h, h + 0.16, 2.88, 5.12, 1.12, 7.12, [{ u0: 3.4, u1: 4.6, v0: 4.9, v1: 6.1 }], 'white', { collide: false });
  lightWell(b, 3.4, 4.6, -0.6, 0.6, h); lightWell(b, 3.4, 4.6, 4.9, 6.1, h);
  trim(b, [[5, -1], [0, -1], [0, 1], [3, 1], [3, 7], [5, 7]], h);
  // Landmark: ripples at the second right turn, a moon by the last door.
  b.add({ kind: 'emblem', symbol: 'ripple', pos: v3(4.97, 1.85, 0), q: 3, size: 1.3, depth: 0.05, mat: 'brass' });
  consoleShelf(b, 4.72, -0.75, 5, 0.75, 0.42);
  still(b, 'brass_vase_01', 4.86, 0.42, -0.42, { h: 0.34, alt: ['brass_vase_03', 'ceramic_vase_03'] });
  still(b, 'mantel_clock_01', 4.86, 0.42, 0.36, { h: 0.26, yaw: -1.57 });
  b.add({ kind: 'inlay', symbol: 'ripple', pos: v3(2.0, 0.004, 0), size: 0.9, mat: 'brass' });
  b.add({ kind: 'emblem', symbol: 'moon', pos: v3(4, 1.85, 6.97), q: 2, size: 1.1, depth: 0.05, mat: 'brass' });
  b.add({ kind: 'inlay', symbol: 'moon', pos: v3(4, 0.004, 3.4), size: 0.9, mat: 'brass' });
  picture(b, 'hanging_picture_frame_03', 1.6, 2.0, -0.995, 0, 0.8);
  picture(b, 'hanging_picture_frame_02', 4.995, 2.0, 3.6, 3, 0.8);
  return done(b, {
    chapter: 2, name: L('Ripple Passage', '波紋廊'),
    bounds: { min: v3(0, -0.5, -1), max: v3(5, h, 7) },
    spawn: { pos: v3(1.2, 0, 0), yaw: -Math.PI / 2 },
  });
}

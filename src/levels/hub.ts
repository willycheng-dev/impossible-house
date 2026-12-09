import { v3 } from '../core/math';
import type { EndpointDef, RoomDef, RoomLight } from '../core/types';
import { L, RoomBuilder, bench, lightWell, planter, shell, slats, tree } from './builder';

export interface Built { room: RoomDef; endpoints: EndpointDef[] }
const done = (b: RoomBuilder, o: Parameters<RoomBuilder['finish']>[0]): Built => ({ room: b.finish(o), endpoints: b.endpoints });

const SKY = 0xbfd9ee;
export const indoor = (o: Partial<RoomLight> = {}): RoomLight => ({
  sun: v3(0.28, 0.9, 0.34), sunColor: 0xfff1d6, sunIntensity: 3.4, fillIntensity: 0.55, ambient: 0.62, env: 0.55, bg: SKY, ...o,
});

// --------------------------------------------------------------- courtyard
export function buildCourt(): Built {
  const b = new RoomBuilder('court');
  b.box(-9.5, -0.4, -9.5, 9.5, 0, 9.5, 'grass', { surface: 'grass' });
  // Garden walls with stone copings.
  const wallH = 2.7;
  for (const [x0, z0, x1, z1] of [[-9.5, -9.5, 9.5, -9], [-9.5, 9, 9.5, 9.5], [-9.5, -9, -9, 9], [9, -9, 9.5, 9]] as const) {
    b.box(x0, 0, z0, x1, wallH, z1, 'plasterWarm');
    b.box(x0 - 0.05, wallH, z0 - 0.05, x1 + 0.05, wallH + 0.09, z1 + 0.05, 'stone', { collide: false });
  }
  // Paving: a path from the gate to the front door and a terrace round the house.
  const pave = { surface: 'stone' as const, shadow: false };
  b.box(-0.9, 0, -2.0, 0.9, 0.012, 8.2, 'stone', pave);
  b.box(-3.0, 0, -6.3, 5.6, 0.012, -2.0, 'stone', pave);
  b.box(5.6, 0, -5.6, 8.2, 0.012, -2.6, 'gravel', { surface: 'gravel', shadow: false });
  for (let i = 0; i < 9; i++) b.box(-0.9, 0.012, 7.6 - i * 1.1, 0.9, 0.016, 7.57 - i * 1.1, 'stoneDark', { collide: false, shadow: false });

  // The small house: four thin walls, hollow, with a hip roof. 3.4 m x 3.1 m outside.
  const hx0 = -1.7, hx1 = 1.7, hz0 = -5.1, hz1 = -2.0, hh = 2.9;
  const entry = b.door({ id: 'court.entry', side: 'N', coord: hz1, at: 0, symbol: 'arch', label: L('Great Hall', '主廳') });
  b.slab('z', hz1 - 0.12, hz1, hx0, hx1, 0, hh, [entry], 'plaster', { occluder: true });
  b.box(hx0, 0, hz0, hx1, hh, hz0 + 0.12, 'plaster', { occluder: true });
  b.box(hx0, 0, hz0 + 0.12, hx0 + 0.12, hh, hz1 - 0.12, 'plaster', { occluder: true });
  const home = b.door({ id: 'court.home', side: 'W', coord: hx1, at: -3.55, symbol: 'arch', label: L('Great Hall', '主廳'), controlled: true });
  b.slab('x', hx1 - 0.12, hx1, hz0 + 0.12, hz1 - 0.12, 0, hh, [home], 'plaster', { occluder: true });
  b.box(hx0 - 0.28, hh, hz0 - 0.28, hx1 + 0.28, hh + 0.1, hz1 + 0.28, 'stone', { collide: false });
  b.add({ kind: 'pyramid', pos: v3(0, hh + 0.1, (hz0 + hz1) / 2), w: hx1 - hx0 + 0.5, d: hz1 - hz0 + 0.5, h: 1.25, mat: 'roof' });
  b.box(0.75, hh + 0.1, -4.6, 1.15, hh + 1.5, -4.2, 'plasterWarm', { collide: false });
  b.box(0.7, hh + 1.5, -4.65, 1.2, hh + 1.58, -4.15, 'stone', { collide: false });
  // A little round window and a lantern so the facade reads as a real, tiny house.
  b.add({ kind: 'torus', pos: v3(-1.05, 1.75, hz1 + 0.01), R: 0.26, r: 0.035, mat: 'brass', axis: 'z' });
  b.add({ kind: 'cyl', pos: v3(-1.05, 1.75, hz1 - 0.02), r: 0.25, h: 0.03, mat: 'glass', segs: 24 });
  b.box(1.0, 1.9, hz1, 1.16, 2.16, hz1 + 0.14, 'brass', { collide: false });
  b.box(-0.75, 0, hz1, 0.75, 0.04, hz1 + 0.5, 'stoneDark', { collide: false, shadow: false });
  // Window box and shutters-like panel on the west side.
  b.box(hx0 - 0.06, 1.0, -4.2, hx0, 2.0, -3.2, 'woodDark', { collide: false });
  b.box(hx0 - 0.22, 0.82, -4.3, hx0, 1.0, -3.1, 'wood', { collide: false });
  b.add({ kind: 'sphere', pos: v3(hx0 - 0.12, 1.08, -3.7), r: 0.2, mat: 'foliage', scale: v3(0.8, 0.7, 2.4) });

  // Garden.
  tree(b, -5.2, -4.6, 3.0, 1.5); tree(b, 5.6, 4.6, 3.4, 1.6); tree(b, -6.2, 4.2, 2.6, 1.25); tree(b, 6.8, -7.4, 2.8, 1.2);
  for (const [x0, z0, x1, z1] of [[-8.9, 5.5, -8.2, 8.9], [-8.9, -8.9, -3.4, -8.2], [8.2, -1.5, 8.9, 3.5], [2.2, 8.3, 8.9, 8.9]] as const) {
    b.box(x0, 0, z0, x1, 0.85, z1, 'foliageDark');
  }
  planter(b, -1.5, 1.2, { r: 0.34, bush: 0.42 }); planter(b, 1.5, 1.2, { r: 0.34, bush: 0.42 });
  planter(b, -2.4, -1.6, { r: 0.3, h: 0.5, bush: 0.36 }); planter(b, 2.4, -1.6, { r: 0.3, h: 0.5, bush: 0.36 });
  bench(b, -4.4, 0.6, -3.9, 2.4);
  bench(b, 6.2, -1.9, 8.0, -1.4);
  // Gate posts behind the start so the yard feels enclosed.
  b.box(-1.5, 0, 8.7, -1.1, 3.1, 9.0, 'stone'); b.box(1.1, 0, 8.7, 1.5, 3.1, 9.0, 'stone');
  b.box(-1.1, 0, 8.8, 1.1, 2.6, 8.95, 'woodDark');

  return done(b, {
    chapter: 1, name: L('Courtyard', '庭院'), outdoor: true,
    bounds: { min: v3(-9, -0.5, -9), max: v3(9, 14, 9) },
    spawn: { pos: v3(0, 0.012, 6.2), yaw: 0 },
    light: { sun: v3(-0.5, 0.72, 0.62), sunColor: 0xfff0d2, sunIntensity: 3.6, fillIntensity: 0.5, ambient: 0.9, env: 0.8, bg: 0xc9e2f2 },
  });
}

// -------------------------------------------------------------------- hall
export const GALLERY_Y = 4.2;
export function buildHall(): Built {
  const b = new RoomBuilder('hall');
  const x0 = -7, x1 = 7, z0 = -10, z1 = 10, h = 8;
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
  // Window sills, mullions and deep reveals.
  for (const at of [-7.5, -2.5, 2.5, 7.5]) {
    b.box(x0 - 0.2, 0.82, at - 1.2, x0 + 0.12, 0.9, at + 1.2, 'stone', { collide: false });
    b.box(x0 - 0.1, 0.9, at - 0.02, x0 - 0.06, 6.3, at + 0.02, 'brass', { collide: false });
    b.box(x0 - 0.1, 3.4, at - 1.1, x0 - 0.06, 3.44, at + 1.1, 'brass', { collide: false });
  }
  // Brass inlay lines in the terrazzo, leading the eye to the moon.
  const inlay = { collide: false, shadow: false } as const;
  b.box(-0.02, 0, -9.9, 0.02, 0.004, 9.9, 'brass', inlay);
  for (const z of [-5, 0, 5]) b.box(-6.9, 0, z - 0.02, 6.9, 0.004, z + 0.02, 'brass', inlay);
  // The moon: landmark above the far doorway and inlaid in the floor in front of it.
  b.add({ kind: 'emblem', symbol: 'moon', pos: v3(0, 4.9, z0 + 0.03), q: 0, size: 2.6, depth: 0.06, mat: 'brass' });
  b.add({ kind: 'torus', pos: v3(0, 4.9, z0 + 0.03), R: 1.75, r: 0.03, mat: 'brass', axis: 'z' });
  b.add({ kind: 'inlay', symbol: 'moon', pos: v3(0, 0.005, -8.1), size: 1.5, mat: 'brass' });

  // Upper gallery along the east wall.
  const gx = 4.4, gz1 = 4.0;
  b.box(gx, GALLERY_Y - 0.25, z0, x1, GALLERY_Y, gz1, 'wood', { surface: 'wood', occluder: true });
  b.box(gx - 0.03, GALLERY_Y - 0.33, z0, gx, GALLERY_Y + 0.02, gz1 + 0.03, 'brass', { collide: false });
  b.box(gx - 0.03, GALLERY_Y - 0.33, gz1, x1, GALLERY_Y + 0.02, gz1 + 0.03, 'brass', { collide: false });
  // Guard rail: full-height collider, slim balusters, timber handrail.
  const rail = (ax0: number, az0: number, ax1: number, az1: number) => {
    b.col(ax0, GALLERY_Y, az0, ax1, GALLERY_Y + 1.15, az1);
    const along = ax1 - ax0 > az1 - az0, len = along ? ax1 - ax0 : az1 - az0, n = Math.round(len / 0.22);
    for (let i = 0; i <= n; i++) {
      const t = (i / n) * len;
      if (along) b.box(ax0 + t - 0.012, GALLERY_Y, az0 + 0.035, ax0 + t + 0.012, GALLERY_Y + 1.05, az0 + 0.06, 'brass', { collide: false });
      else b.box(ax0 + 0.035, GALLERY_Y, az0 + t - 0.012, ax0 + 0.06, GALLERY_Y + 1.05, az0 + t + 0.012, 'brass', { collide: false });
    }
    b.box(ax0, GALLERY_Y + 1.05, az0, ax1, GALLERY_Y + 1.12, az1, 'woodDark', { collide: false });
  };
  rail(gx, z0, gx + 0.1, gz1);
  rail(gx, gz1 - 0.1, x1, gz1);
  for (const z of [-8.6, -4.4, -0.2, 3.8]) {
    b.add({ kind: 'cyl', pos: v3(gx + 0.25, 0, z), r: 0.17, h: GALLERY_Y - 0.25, mat: 'plaster', segs: 20 });
    b.add({ kind: 'cyl', pos: v3(gx + 0.25, 0, z), r: 0.24, h: 0.12, mat: 'stone', segs: 20 });
    b.col(gx + 0.08, 0, z - 0.17, gx + 0.42, GALLERY_Y - 0.25, z + 0.17);
  }
  // Viewpoint: an inlaid mark on the gallery floor, flanked by planters.
  b.add({ kind: 'inlay', symbol: 'star', pos: v3(5.5, GALLERY_Y + 0.004, -4), size: 1.1, mat: 'brass' });
  planter(b, 6.6, -5.9, { r: 0.26, h: 0.5, bush: 0.36, y: GALLERY_Y }); planter(b, 6.6, -2.1, { r: 0.26, h: 0.5, bush: 0.36, y: GALLERY_Y });

  // Ground floor furnishing.
  slats(b, -2.0, 7.4, -1.9, 9.5, 3.2); slats(b, 1.9, 7.4, 2.0, 9.5, 3.2);
  for (const z of [-5, 0, 5]) {
    b.box(-6.7, 0, z - 0.55, -5.6, 0.5, z + 0.55, 'stone');
    b.add({ kind: 'cyl', pos: v3(-6.15, 0.5, z), r: 0.09, rTop: 0.06, h: 2.2, mat: 'trunk', segs: 8 });
    b.add({ kind: 'sphere', pos: v3(-6.15, 3.2, z), r: 0.95, mat: 'foliage', scale: v3(1, 0.85, 1) });
    b.add({ kind: 'sphere', pos: v3(-5.75, 2.85, z + 0.45), r: 0.6, mat: 'foliageDark' });
    b.add({ kind: 'sphere', pos: v3(-6.35, 2.9, z - 0.5), r: 0.62, mat: 'foliage' });
  }
  bench(b, 5.3, -7.4, 5.8, -5.6); bench(b, 5.3, -3.4, 5.8, -1.6);
  planter(b, -6.3, 9.3, { r: 0.36, bush: 0.5 }); planter(b, 6.3, 9.3, { r: 0.36, bush: 0.5 });
  planter(b, -2.0, -9.4, { r: 0.34, bush: 0.46 }); planter(b, 2.0, -9.4, { r: 0.34, bush: 0.46 });
  // Timber ceiling beams and hanging lamps.
  for (const z of [-7.5, -2.5, 2.5, 7.5]) b.box(x0, h - 0.34, z - 0.11, x1, h, z + 0.11, 'woodDark', { collide: false });
  for (const z of [-5, 5]) {
    b.box(1.49, 5.6, z - 0.01, 1.51, h - 0.34, z + 0.01, 'brass', { collide: false, shadow: false });
    b.add({ kind: 'sphere', pos: v3(1.5, 5.45, z), r: 0.24, mat: 'skyGlow', shadow: false });
    b.add({ kind: 'torus', pos: v3(1.5, 5.45, z), R: 0.3, r: 0.02, mat: 'brass', axis: 'y' });
  }

  return done(b, {
    chapter: 1, name: L('Great Hall', '主廳'),
    bounds: { min: v3(x0, -0.5, z0), max: v3(x1, h, z1) },
    spawn: { pos: v3(0, 0, 8), yaw: 0 },
    light: { sun: v3(-0.78, 0.5, 0.2), sunColor: 0xffe9c4, sunIntensity: 4.2, fillIntensity: 0.6, ambient: 0.8, env: 0.7, bg: 0xcfe4f1 },
  });
}

// ---------------------------------------------------------------- corridors
export function buildCorA(): Built {
  const b = new RoomBuilder('corA');
  const h = 3.2, W = 'plasterSage';
  b.box(-1.12, -0.4, -7.12, 1.12, 0, 0.12, 'stone', { surface: 'stone' });
  b.box(1.12, -0.4, -7.12, 6.12, 0, -4.88, 'stone', { surface: 'stone' });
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
  // Landmark: a large leaf where the passage turns right.
  b.add({ kind: 'emblem', symbol: 'leaf', pos: v3(0, 1.85, -6.97), q: 0, size: 1.3, depth: 0.05, mat: 'green' });
  b.box(-0.75, 0, -7, 0.75, 0.42, -6.72, 'wood');
  b.add({ kind: 'sphere', pos: v3(-0.45, 0.6, -6.86), r: 0.2, mat: 'foliage' }); b.add({ kind: 'sphere', pos: v3(0.45, 0.58, -6.86), r: 0.18, mat: 'foliageDark' });
  b.add({ kind: 'inlay', symbol: 'leaf', pos: v3(0, 0.004, -3.2), size: 0.9, mat: 'brass' });
  for (const z of [-1.6, -3.4]) b.box(-1, 2.2, z - 0.3, -0.97, 2.26, z + 0.3, 'brass', { collide: false, shadow: false });
  return done(b, {
    chapter: 2, name: L('Leaf Passage', '葉廊'),
    bounds: { min: v3(-1, -0.5, -7), max: v3(6, h, 0) },
    spawn: { pos: v3(0, 0, -1.6), yaw: 0 },
    light: indoor({ sun: v3(0.2, 0.92, 0.3), ambient: 0.7 }),
  });
}

export function buildCorB(): Built {
  const b = new RoomBuilder('corB');
  const h = 3.2, W = 'plasterWarm';
  b.box(-0.12, -0.4, -1.12, 5.12, 0, 1.12, 'stone', { surface: 'stone' });
  b.box(2.88, -0.4, 1.12, 5.12, 0, 7.12, 'stone', { surface: 'stone' });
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
  // Landmark: ripples at the second right turn, a moon by the last door.
  b.add({ kind: 'emblem', symbol: 'ripple', pos: v3(4.97, 1.85, 0), q: 3, size: 1.3, depth: 0.05, mat: 'brass' });
  b.box(4.72, 0, -0.75, 5, 0.42, 0.75, 'wood');
  b.add({ kind: 'sphere', pos: v3(4.86, 0.6, -0.4), r: 0.2, mat: 'foliage' });
  b.add({ kind: 'inlay', symbol: 'ripple', pos: v3(2.0, 0.004, 0), size: 0.9, mat: 'brass' });
  b.add({ kind: 'emblem', symbol: 'moon', pos: v3(4, 1.85, 6.97), q: 2, size: 1.1, depth: 0.05, mat: 'brass' });
  b.add({ kind: 'inlay', symbol: 'moon', pos: v3(4, 0.004, 3.4), size: 0.9, mat: 'brass' });
  return done(b, {
    chapter: 2, name: L('Ripple Passage', '波紋廊'),
    bounds: { min: v3(0, -0.5, -1), max: v3(5, h, 7) },
    spawn: { pos: v3(1.2, 0, 0), yaw: -Math.PI / 2 },
    light: indoor({ sun: v3(-0.25, 0.92, 0.25), ambient: 0.7 }),
  });
}

import { v3 } from '../core/math';
import type { RoomBuilder as RB } from './builder';
import { L, RoomBuilder, bench, glassWall, ground, hash, planter, plinth, shell, table, vestibuleN } from './builder';
import { type Built, indoor, picture, still } from './hub';

const done = (b: RB, o: Omit<Parameters<RB['finish']>[0], 'light'>): Built => ({ room: b.finish({ ...o, light: b.light! }), endpoints: b.endpoints });
export const gateBoxes: Record<string, { min: { x: number; y: number; z: number }; max: { x: number; y: number; z: number } }> = {};

// ------------------------------------------------------------- chapter 3
export function buildM3(): Built {
  const b = new RoomBuilder('m3', indoor());
  shell(b, {
    x0: -5, x1: 5, z0: -4, z1: 4, h: 3.6, floor: 'checker', wall: 'plaster',
    doors: [
      { id: 'm3.in', side: 'S', at: 0, symbol: 'arch', label: L('Gallery', '高處迴廊') },
      { id: 'm3.left', side: 'N', at: -2.8, symbol: 'leaf', label: L('Leaf Door', '葉門') },
      { id: 'm3.right', side: 'N', at: 2.8, symbol: 'moon', label: L('Moon Door', '月門') },
    ],
    skylights: [{ x0: -3.6, x1: -2.0, z0: -1.4, z1: 0.2 }, { x0: 2.0, x1: 3.6, z0: -1.4, z1: 0.2 }],
  });
  b.add({ kind: 'inlay', symbol: 'leaf', pos: v3(-2.8, 0.004, -2.6), size: 0.8, mat: 'brass' });
  b.add({ kind: 'inlay', symbol: 'moon', pos: v3(2.8, 0.004, -2.6), size: 0.8, mat: 'brass' });
  picture(b, 'hanging_picture_frame_02', -4.995, 2.2, -1.4, 1, 0.8); picture(b, 'hanging_picture_frame_03', 4.995, 2.15, -1.4, 3, 0.85);
  planter(b, 0, -3.5, { r: 0.4, h: 0.6, bush: 0.55 });
  table(b, -0.7, 0.2, 0.7, 1.3, 0.48);
  bench(b, -4.8, 1.2, -4.3, 3.2); bench(b, 4.3, 1.2, 4.8, 3.2);
  return done(b, {
    chapter: 3, name: L('Twin Doors', '雙門室'),
    bounds: { min: v3(-5, -0.5, -4), max: v3(5, 3.6, 4) },
    spawn: { pos: v3(0, 0, 3), yaw: 0 }
  });
}

/** Display room split by glass: pick-up side x<0, pedestal side x>0. */
export function buildS3(): Built {
  const b = new RoomBuilder('s3', indoor({ sun: v3(-0.2, 0.9, 0.38) }));
  shell(b, {
    x0: -4, x1: 4, z0: -3, z1: 3, h: 3.4, floor: 'parquet', wall: 'plasterWarm',
    doors: [
      { id: 's3.a', side: 'W', at: 0, symbol: 'leaf', label: L('Twin Doors', '雙門室') },
      { id: 's3.b', side: 'E', at: 0, symbol: 'moon', label: L('Twin Doors', '雙門室') },
      { id: 's3.exit', side: 'N', at: 2.4, symbol: 'key', label: L('Dial Room', '旋鈕室') },
    ],
    skylights: [{ x0: -3.0, x1: -1.6, z0: -2.3, z1: -0.9 }, { x0: 1.4, x1: 2.8, z0: 0.6, z1: 2.0 }],
  });
  glassWall(b, 0, -3, 3, 3.4);
  plinth(b, -2.3, -1.6);
  picture(b, 'fancy_picture_frame_01', -1.6, 2.2, 2.995, 2, 0.8); picture(b, 'ornate_mirror_01', 1.8, 2.3, 2.995, 2, 1.15);
  gateBoxes['gate3'] = vestibuleN(b, 2.4, -3, 3.4);
  planter(b, -3.4, 2.4, { r: 0.3, bush: 0.42 }); planter(b, 3.4, 2.5, { r: 0.3, bush: 0.42 });
  b.add({ kind: 'inlay', symbol: 'cube', pos: v3(-2.3, 0.004, 0.6), size: 0.7, mat: 'brass' });
  return done(b, {
    chapter: 3, name: L('Display Room', '展示房'),
    bounds: { min: v3(-4, -0.5, -3), max: v3(4, 3.4, 3) },
    spawn: { pos: v3(-3, 0, 0), yaw: -Math.PI / 2 }
  });
}

// ------------------------------------------------------------- chapter 4
export function buildM4(): Built {
  const b = new RoomBuilder('m4', indoor());
  shell(b, {
    x0: -4, x1: 4, z0: -4, z1: 4, h: 3.4, floor: 'tileFloor', wall: 'plaster',
    doors: [
      { id: 'm4.in', side: 'S', at: -2, symbol: 'cube', label: L('Display Room', '展示房') },
      { id: 'm4.door', side: 'N', at: 0, symbol: 'moon', label: L('Pedestal Room', '基座室'), controlled: true },
    ],
    skylights: [{ x0: -0.8, x1: 0.8, z0: -1.6, z1: 0 }],
  });
  table(b, 2.3, -3.5, 3.5, -2.3);
  b.add({ kind: 'inlay', symbol: 'cube', pos: v3(2.9, 0.004, -1.7), size: 0.6, mat: 'brass' });
  planter(b, -3.4, -3.4, { r: 0.34, bush: 0.5 });
  bench(b, 1.2, 3.3, 3.2, 3.8);
  still(b, 'antique_ceramic_vase_01', 2.9, 0.46, 3.55, { h: 0.34 });
  picture(b, 'hanging_picture_frame_03', 3.995, 2.2, 0.4, 3, 0.9); picture(b, 'hanging_picture_frame_02', -3.995, 2.2, 0.6, 1, 0.8);
  return done(b, {
    chapter: 4, name: L('Dial Room', '旋鈕室'),
    bounds: { min: v3(-4, -0.5, -4), max: v3(4, 3.4, 4) },
    spawn: { pos: v3(-2, 0, 3), yaw: 0 }
  });
}

export function buildSt4(): Built {
  const b = new RoomBuilder('st4', indoor());
  shell(b, {
    x0: -2.5, x1: 2.5, z0: -5, z1: 0, h: 3.0, floor: 'stoneFloor', wall: 'plasterSage',
    doors: [{ id: 'st4.door', side: 'S', at: 0, symbol: 'key', label: L('Dial Room', '旋鈕室'), controlled: true }],
    skylights: [{ x0: -0.7, x1: 0.7, z0: -4.3, z1: -2.9 }],
  });
  plinth(b, 0, -3.6);
  b.add({ kind: 'emblem', symbol: 'leaf', pos: v3(0, 1.9, -4.97), q: 0, size: 1.1, depth: 0.05, mat: 'green' });
  // Shelving along both side walls: uprights, a boarded back and four oak shelves, loaded with what a house keeps out of sight.
  const STORE: [string, number][][] = [
    [['wooden_crate_02', 0.4], ['wine_barrel_01', 0.42], ['wooden_bucket_01', 0.3], ['wooden_crate_02', 0.36]],
    [['ceramic_vase_01', 0.3], ['brass_vase_02', 0.26], ['wooden_lantern_01', 0.34], ['ceramic_vase_03', 0.32]],
    [['mantel_clock_01', 0.3], ['ceramic_vase_02', 0.28], ['brass_vase_04', 0.24], ['antique_ceramic_vase_01', 0.36]],
  ];
  for (const sx of [-1, 1]) {
    const xa = sx < 0 ? -2.5 : 2.05, xb = sx < 0 ? -2.05 : 2.5, back = sx < 0 ? xa : xb, front = sx < 0 ? xb : xa;
    b.col(xa, 0, -4.6, xb, 2.2, -1.2);
    b.vb(Math.min(back, back - sx * 0.02), 0.06, -4.58, Math.max(back, back - sx * 0.02), 2.2, -1.22, 'weathered', 0.002, false);
    for (const z of [-4.6, -2.92, -1.245]) b.vb(xa, 0, z, xb, 2.24, z + 0.045, 'woodDark', 0.006);
    for (const y of [0.45, 1.05, 1.65, 2.2]) {
      b.vb(xa, y - 0.034, -4.56, xb, y, -1.24, 'wood', 0.005);
      b.vb(Math.min(front, front + sx * 0.012), y - 0.06, -4.56, Math.max(front, front + sx * 0.012), y - 0.034, -1.24, 'woodDark', 0.004, false);
    }
    b.vb(xa, 0, -4.56, xb, 0.06, -1.24, 'woodDark', 0.006);
    const xm = (xa + xb) / 2;
    STORE.forEach((shelf, row) => shelf.forEach(([id, hgt], i) => {
      const k = sx < 0 ? i : shelf.length - 1 - i, z = -4.2 + k * 0.82 + (hash(row, i, sx + 2) - 0.5) * 0.12;
      still(b, id, xm + (hash(i, row, 3) - 0.5) * 0.05, [0.06, 0.45, 1.05][row]!, z, { h: Math.min(hgt, row === 0 ? 0.34 : 0.5), w: 0.36, yaw: sx * 1.57 + (hash(i, row, 5) - 0.5) * 0.7 });
    }));
    still(b, 'potted_plant_02', xm, 1.65, -3.9, { h: 0.42, w: 0.34 }); still(b, 'brass_vase_01', xm, 1.65, -2.2, { h: 0.3 });
    ground(b, xm, -2.9, 0.9, 3.7);
  }
  return done(b, {
    chapter: 4, name: L('Storeroom', '儲物室'),
    bounds: { min: v3(-2.5, -0.5, -5), max: v3(2.5, 3.0, 0) },
    spawn: { pos: v3(0, 0, -1.2), yaw: 0 }
  });
}

export function buildTg4(): Built {
  const b = new RoomBuilder('tg4', indoor({ sun: v3(0.3, 0.9, -0.2) }));
  shell(b, {
    x0: -3, x1: 3, z0: -6, z1: 0, h: 3.4, floor: 'terrazzo', wall: 'plasterWarm',
    doors: [
      { id: 'tg4.door', side: 'S', at: 0, symbol: 'key', label: L('Dial Room', '旋鈕室'), controlled: true },
      { id: 'tg4.exit', side: 'N', at: 1.5, symbol: 'star', label: L('Folding Rooms', '摺疊室') },
    ],
    skylights: [{ x0: -2.2, x1: -0.8, z0: -3.9, z1: -2.5 }],
  });
  gateBoxes['gate4'] = vestibuleN(b, 1.5, -6, 3.4);
  b.add({ kind: 'emblem', symbol: 'moon', pos: v3(-2.97, 2.0, -3.2), q: 1, size: 1.1, depth: 0.05, mat: 'brass' });
  picture(b, 'fancy_picture_frame_01', 2.995, 2.15, -3.2, 3, 0.85);
  planter(b, -2.4, -5.4, { r: 0.32, bush: 0.46 }); planter(b, 2.5, -0.6, { r: 0.3, bush: 0.4 });
  return done(b, {
    chapter: 4, name: L('Pedestal Room', '基座室'),
    bounds: { min: v3(-3, -0.5, -6), max: v3(3, 3.4, 0) },
    spawn: { pos: v3(0, 0, -1.2), yaw: 0 }
  });
}

// ------------------------------------------------------------- chapter 5
export function buildH5(): Built {
  const b = new RoomBuilder('h5', indoor());
  shell(b, {
    x0: -4, x1: 4, z0: -4, z1: 4, h: 3.6, floor: 'planks', wall: 'plaster',
    doors: [
      { id: 'h5.in', side: 'S', at: -2, symbol: 'moon', label: L('Pedestal Room', '基座室') },
      { id: 'h5.a', side: 'N', at: 0, symbol: 'leaf', label: L('Display · Box Side', '展示房・取物側'), controlled: true },
    ],
    skylights: [{ x0: -0.8, x1: 0.8, z0: -1.4, z1: 0.2 }],
  });
  table(b, 2.3, -3.5, 3.5, -2.3);
  b.add({ kind: 'inlay', symbol: 'cube', pos: v3(2.9, 0.004, -1.7), size: 0.6, mat: 'brass' });
  picture(b, 'hanging_picture_frame_03', -3.995, 2.2, 0, 1, 0.85); picture(b, 'ornate_mirror_01', 3.995, 2.3, 0.6, 3, 1.15);
  planter(b, -3.4, -3.4, { r: 0.34, bush: 0.5 }); planter(b, 3.4, 3.4, { r: 0.34, bush: 0.5 });
  return done(b, {
    chapter: 5, name: L('Entry Room', '入口主室'),
    bounds: { min: v3(-4, -0.5, -4), max: v3(4, 3.6, 4) },
    spawn: { pos: v3(-2, 0, 3), yaw: 0 }
  });
}

export function buildP5(): Built {
  const b = new RoomBuilder('p5', indoor());
  shell(b, {
    x0: -3.5, x1: 3.5, z0: -3.5, z1: 3.5, h: 3.4, floor: 'checker', wall: 'plasterSage',
    doors: [
      { id: 'p5.a', side: 'S', at: 0, symbol: 'arch', label: L('Entry Room', '入口主室'), controlled: true },
      { id: 'p5.b', side: 'E', at: 0, symbol: 'sun', label: L('Exit Hall', '出口前廳'), controlled: true },
    ],
    skylights: [{ x0: -0.8, x1: 0.8, z0: -0.8, z1: 0.8 }],
  });
  table(b, 1.9, -3.2, 3.1, -2.2);
  b.add({ kind: 'inlay', symbol: 'cube', pos: v3(2.5, 0.004, -1.6), size: 0.6, mat: 'brass' });
  b.add({ kind: 'emblem', symbol: 'ripple', pos: v3(-3.47, 2.0, 0), q: 1, size: 1.2, depth: 0.05, mat: 'brass' });
  still(b, 'brass_vase_03', -3.05, 0.46, 2.5, { h: 0.3 });
  picture(b, 'hanging_picture_frame_02', -1.6, 2.2, -3.495, 0, 0.8);
  planter(b, -2.9, -2.9, { r: 0.34, bush: 0.5 }); bench(b, -3.3, 0.8, -2.8, 2.8);
  return done(b, {
    chapter: 5, name: L('Relay Room', '中繼室'),
    bounds: { min: v3(-3.5, -0.5, -3.5), max: v3(3.5, 3.4, 3.5) },
    spawn: { pos: v3(0, 0, 2.3), yaw: 0 }
  });
}

export function buildS5(): Built {
  const b = new RoomBuilder('s5', indoor({ sun: v3(-0.2, 0.9, 0.38) }));
  shell(b, {
    x0: -4.5, x1: 4.5, z0: -3, z1: 3, h: 3.4, floor: 'parquet', wall: 'plasterWarm',
    doors: [
      { id: 's5.a', side: 'S', at: -2.4, symbol: 'arch', label: L('Entry Room', '入口主室'), controlled: true },
      { id: 's5.b', side: 'E', at: 0, symbol: 'ripple', label: L('Relay Room', '中繼室'), controlled: true },
    ],
    skylights: [{ x0: -3.1, x1: -1.7, z0: -2.5, z1: -1.1 }, { x0: 1.5, x1: 2.9, z0: -2.2, z1: -0.8 }],
  });
  glassWall(b, 0, -3, 3, 3.4);
  plinth(b, -2.4, -1.8);
  picture(b, 'hanging_picture_frame_02', -4.495, 2.2, 0.4, 1, 0.8); picture(b, 'fancy_picture_frame_01', 2.4, 2.2, 2.995, 2, 0.8);
  planter(b, -4.0, 2.4, { r: 0.3, bush: 0.4 }); planter(b, 3.9, 2.4, { r: 0.3, bush: 0.4 });
  b.add({ kind: 'emblem', symbol: 'cube', pos: v3(2.2, 2.1, -2.97), q: 0, size: 0.8, depth: 0.04, mat: 'brass' });
  return done(b, {
    chapter: 5, name: L('Display Room', '展示房'),
    bounds: { min: v3(-4.5, -0.5, -3), max: v3(4.5, 3.4, 3) },
    spawn: { pos: v3(-2.4, 0, 1.6), yaw: 0 }
  });
}

export function buildG5(): Built {
  const b = new RoomBuilder('g5', indoor());
  shell(b, {
    x0: -2.5, x1: 2.5, z0: -6, z1: 0, h: 3.4, floor: 'stoneFloor', wall: 'plaster',
    doors: [
      { id: 'g5.a', side: 'S', at: 0, symbol: 'ripple', label: L('Relay Room', '中繼室'), controlled: true },
      { id: 'g5.exit', side: 'N', at: 0, symbol: 'arch', label: L('Great Hall', '主廳') },
    ],
    skylights: [{ x0: -0.7, x1: 0.7, z0: -2.6, z1: -1.2 }],
  });
  // Fixed screen across the room with a gate opening in the middle: a panelled dwarf wall, bronze bars and an oak head.
  for (const [xa, xb] of [[-2.5, -0.8], [0.8, 2.5]] as const) {
    b.solid(xa, 0, -3.6, xb, 1.0, -3.5);
    b.col(xa, 1.0, -3.6, xb, 3.4, -3.5);
    b.vb(xa, 0, -3.6, xb, 0.97, -3.5, 'woodDark', 0.004);
    b.vb(xa, 0.97, -3.625, xb, 1.0, -3.475, 'wood', 0.008);
    for (const f of [-1, 1]) {
      const zf = f < 0 ? -3.6 : -3.5;
      b.vb(xa, 0, Math.min(zf, zf + f * 0.014), xb, 0.13, Math.max(zf, zf + f * 0.014), 'wood', 0.004, false);
      const n = 2, wPan = (xb - xa - 0.12) / n;
      for (let i = 0; i < n; i++) {
        const px0 = xa + 0.08 + i * wPan + 0.04, px1 = xa + 0.08 + (i + 1) * wPan - 0.04;
        b.vb(px0, 0.24, Math.min(zf, zf + f * 0.012), px1, 0.86, Math.max(zf, zf + f * 0.012), 'wood', 0.009, false);
      }
    }
    for (let x = xa + 0.1; x < xb - 0.02; x += 0.14) b.add({ kind: 'cyl', pos: v3(x, 1.0, -3.55), r: 0.013, h: 2.22, mat: 'bronze', segs: 10 });
    for (const y of [1.14, 2.2, 3.16]) b.vb(xa, y - 0.02, -3.572, xb, y + 0.02, -3.528, 'bronze', 0.005, false);
    b.vb(xa, 3.2, -3.61, xb, 3.4, -3.49, 'beam', 0.008, false);
  }
  for (const sx of [-1, 1]) b.vb(sx * 0.8 - 0.045, 0, -3.615, sx * 0.8 + 0.045, 2.5, -3.485, 'woodDark', 0.008, false);
  b.vb(-0.8, 2.5, -3.61, 0.8, 3.4, -3.49, 'beam', 0.008, false);
  b.vb(-0.86, 2.5, -3.63, 0.86, 2.56, -3.47, 'wood', 0.01, false);
  gateBoxes['gate5'] = { min: v3(-0.8, 0, -3.6), max: v3(0.8, 2.5, -3.5) };
  planter(b, -1.9, -0.7, { r: 0.3, bush: 0.42 }); planter(b, 1.9, -0.7, { r: 0.3, bush: 0.42 });
  b.add({ kind: 'inlay', symbol: 'sun', pos: v3(0, 0.004, -4.7), size: 0.9, mat: 'brass' });
  return done(b, {
    chapter: 5, name: L('Exit Hall', '出口前廳'),
    bounds: { min: v3(-2.5, -0.5, -6), max: v3(2.5, 3.4, 0) },
    spawn: { pos: v3(0, 0, -1.2), yaw: 0 }
  });
}

// ------------------------------------------------------------------- lab
/** Minimal calibration rooms for portal verification (dev / bridge only; unreachable in normal play). */
export function buildLab(id: 'labA' | 'labB'): Built {
  const b = new RoomBuilder(id, indoor());
  const a = id === 'labA';
  shell(b, {
    x0: -3, x1: 3, z0: -3, z1: 3, h: 3.2, floor: a ? 'terrazzo' : 'stoneFloor', wall: a ? 'plaster' : 'plasterSage',
    doors: a
      ? [{ id: 'labA.n', side: 'N', at: 0, symbol: 'leaf', label: L('Lab B', 'Lab B') }, { id: 'labA.e', side: 'E', at: 0, symbol: 'moon', label: L('Lab B', 'Lab B') }]
      : [{ id: 'labB.s', side: 'S', at: 0, symbol: 'leaf', label: L('Lab A', 'Lab A') }, { id: 'labB.n', side: 'N', at: -1.5, symbol: 'moon', label: L('Lab A', 'Lab A') }],
    skylights: [{ x0: -0.6, x1: 0.6, z0: -0.6, z1: 0.6 }],
  });
  // Calibration grid on the floor plus deliberately asymmetric landmarks.
  for (let i = -3; i <= 3; i++) {
    b.box(i - 0.01, 0, -3, i + 0.01, 0.003, 3, 'brass', { collide: false, shadow: false });
    b.box(-3, 0, i - 0.01, 3, 0.003, i + 0.01, 'brass', { collide: false, shadow: false });
  }
  if (a) { b.box(-2.6, 0, -2.6, -2.0, 1.4, -2.0, 'green'); b.box(2.2, 0, 2.0, 2.6, 0.6, 2.6, 'roof'); }
  else { b.box(1.8, 0, -1.0, 2.4, 2.0, -0.4, 'roof'); b.add({ kind: 'emblem', symbol: 'ripple', pos: v3(-2.97, 1.8, 1.2), q: 1, size: 1, depth: 0.05, mat: 'brass' }); }
  return done(b, {
    chapter: 0, name: L(id, id),
    bounds: { min: v3(-3, -0.5, -3), max: v3(3, 3.2, 3) },
    spawn: { pos: v3(0, 0, 1.5), yaw: 0 }
  });
}

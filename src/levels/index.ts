import { v3 } from '../core/math';
import type { ChapterDef, ControllerDef, EndpointDef, RoomDef, WorldDef } from '../core/types';
import { L } from './builder';
import { GALLERY_Y, buildCorA, buildCorB, buildCourt, buildHall } from './hub';
import { buildG5, buildH5, buildLab, buildM3, buildM4, buildP5, buildS3, buildS5, buildSt4, buildTg4, gateBoxes } from './puzzles';

/**
 * The whole house. Room geometry lives in per-room local frames; how rooms
 * connect is defined only by the pairings below, never by where a room
 * happens to sit in space.
 */
export function buildWorldDef(): WorldDef {
  const built = [
    buildCourt(), buildHall(), buildCorA(), buildCorB(),
    buildM3(), buildS3(), buildM4(), buildSt4(), buildTg4(),
    buildH5(), buildP5(), buildS5(), buildG5(),
    buildLab('labA'), buildLab('labB'),
  ];
  const rooms: RoomDef[] = built.map((b) => b.room);
  const endpoints: EndpointDef[] = built.flatMap((b) => b.endpoints);

  const controllers: ControllerDef[] = [
    {
      id: 'knob4', room: 'm4', chapter: 4, pos: v3(1.6, 1.25, -3.93), q: 0, name: L('Door dial', '門扉旋鈕'), initial: 'target',
      modes: [
        { id: 'storage', symbol: 'leaf', label: L('Storeroom', '儲物室'), pairs: [['m4.door', 'st4.door']] },
        { id: 'target', symbol: 'moon', label: L('Pedestal Room', '基座室'), pairs: [['m4.door', 'tg4.door']] },
      ],
    },
    {
      id: 'alpha', room: 'h5', chapter: 5, pos: v3(1.6, 1.25, -3.93), q: 0, name: L('Dial α', '旋鈕 α'), initial: 'pickup',
      modes: [
        { id: 'pickup', symbol: 'leaf', label: L('Display · Box Side', '展示房・取物側'), pairs: [['h5.a', 's5.a']] },
        { id: 'relay', symbol: 'ripple', label: L('Relay Room', '中繼室'), pairs: [['h5.a', 'p5.a']] },
      ],
    },
    {
      id: 'beta', room: 'p5', chapter: 5, pos: v3(3.43, 1.25, -1.6), q: 3, name: L('Dial β', '旋鈕 β'), initial: 'exit',
      modes: [
        { id: 'socket', symbol: 'moon', label: L('Display · Pedestal Side', '展示房・基座側'), pairs: [['p5.b', 's5.b']] },
        { id: 'exit', symbol: 'sun', label: L('Exit Hall', '出口前廳'), pairs: [['p5.b', 'g5.a']] },
      ],
    },
    {
      id: 'home', room: 'hall', chapter: 6, pos: v3(-2.75, 1.25, 9.93), q: 2, name: L('Home dial', '回家旋鈕'), initial: 'closed',
      requiresChapter: 5, oneWay: true,
      modes: [
        { id: 'closed', symbol: 'closed', label: L('Closed', '關閉'), pairs: [] },
        { id: 'home', symbol: 'home', label: L('Home', '回家'), pairs: [['hall.home', 'court.home']] },
      ],
    },
  ];

  const chapters: ChapterDef[] = [
    { n: 1, title: L('Larger Within', '門內之外'), spawn: { room: 'court', pos: v3(0, 0.012, 6.2), yaw: 0 } },
    { n: 2, title: L('A Different Return', '右轉之後'), spawn: { room: 'hall', pos: v3(0, 0, -7.4), yaw: 0 } },
    { n: 3, title: L('The Same Room', '同一個房間'), spawn: { room: 'm3', pos: v3(0, 0, 3), yaw: 0 } },
    { n: 4, title: L('One Door, Two Destinations', '門的記憶'), spawn: { room: 'm4', pos: v3(-2, 0, 3), yaw: 0 } },
    { n: 5, title: L('Fold a Path', '折出一條路'), spawn: { room: 'h5', pos: v3(-2, 0, 3), yaw: 0 } },
    { n: 6, title: L('Home Again', '回到小屋'), spawn: { room: 'hall', pos: v3(5.6, 0, 6.5), yaw: Math.PI / 2 } },
  ];

  return {
    rooms, endpoints, controllers, chapters,
    fixedPairs: [
      ['court.entry', 'hall.entry'],
      ['hall.c2', 'corA.in'], ['corA.out', 'corB.in'], ['corB.out', 'hall.gallery'],
      ['hall.c3', 'm3.in'], ['m3.left', 's3.a'], ['m3.right', 's3.b'],
      ['s3.exit', 'm4.in'], ['tg4.exit', 'h5.in'], ['g5.exit', 'hall.ret'],
      ['labA.n', 'labB.s'], ['labA.e', 'labB.n'],
    ],
    carryables: [
      { id: 'box3', chapter: 3, room: 's3', pos: v3(-2.3, 0.65, -1.6), symbol: 'cube' },
      { id: 'box4', chapter: 4, room: 'st4', pos: v3(0, 0.65, -3.6), symbol: 'cube' },
      { id: 'box5', chapter: 5, room: 's5', pos: v3(-2.4, 0.65, -1.8), symbol: 'cube' },
      { id: 'boxLab', chapter: 0, room: 'labA', pos: v3(1.2, 0.2, -1.2), symbol: 'cube' },
    ],
    sockets: [
      { id: 'socket3', chapter: 3, room: 's3', pos: v3(2.2, 0, 1.4), accepts: 'box3', symbol: 'cube' },
      { id: 'socket4', chapter: 4, room: 'tg4', pos: v3(-1.5, 0, -3.2), accepts: 'box4', symbol: 'cube' },
      { id: 'socket5', chapter: 5, room: 's5', pos: v3(2.2, 0, -1.5), accepts: 'box5', symbol: 'cube' },
    ],
    gates: [
      { id: 'gate3', room: 's3', box: gateBoxes['gate3']!, socket: 'socket3', axis: 'x' },
      { id: 'gate4', room: 'tg4', box: gateBoxes['gate4']!, socket: 'socket4', axis: 'x' },
      { id: 'gate5', room: 'g5', box: gateBoxes['gate5']!, socket: 'socket5', axis: 'x' },
    ],
    zones: [
      { id: 'hall.moon', room: 'hall', box: { min: v3(-2.3, -0.1, -10), max: v3(2.3, 3, -6.9) } },
      { id: 'hall.view', room: 'hall', box: { min: v3(4.4, GALLERY_Y - 0.1, -5.6), max: v3(7, GALLERY_Y + 3, -2.4) } },
      { id: 'court.safe', room: 'court', box: { min: v3(3.6, -0.1, -7.5), max: v3(8.9, 3, 0.5) } },
    ],
    start: { room: 'court', pos: v3(0, 0.012, 6.2), yaw: 0 },
  };
}

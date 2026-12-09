import { type V3, vcopy } from './math';
import type { BoxPhase, Progress } from './types';
import { type World, freshProgress } from './world';

export const SCHEMA_VERSION = 1;
export const CONTENT_VERSION = 1;

export interface SaveData {
  schemaVersion: number;
  contentVersion: number;
  build: string;
  savedAtTick: number;
  chapter: number;
  player: { room: string; pos: V3; yaw: number; pitch: number };
  boxes: Record<string, { room: string; pos: V3; phase: BoxPhase; q: number }>;
  controllers: Record<string, string>;
  sockets: Record<string, boolean>;
  progress: Progress;
}

export type LoadResult =
  | { ok: true; data: SaveData }
  | { ok: false; reason: 'empty' }
  | { ok: false; reason: 'corrupt' | 'incompatible'; salvaged: boolean[] | null };

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const vec = (v: unknown): v is V3 => !!v && typeof v === 'object' && num((v as V3).x) && num((v as V3).y) && num((v as V3).z);

/** One consistent snapshot of a finished simulation tick. */
export function snapshot(w: World, build: string, chapter: number): SaveData {
  const boxes: SaveData['boxes'] = {};
  for (const b of w.boxes.values()) {
    // A recovering box is on its way home; store it there.
    const home = w.carryDefs.get(b.id)!;
    boxes[b.id] = b.phase === 'recovering'
      ? { room: home.room, pos: vcopy(home.pos), phase: 'free', q: 0 }
      : { room: b.room, pos: vcopy(b.pos), phase: b.phase, q: b.q };
  }
  const controllers: Record<string, string> = {};
  for (const [id, st] of w.ctrl) controllers[id] = st.mode;
  const sockets: Record<string, boolean> = {};
  for (const [id, v] of w.latched) sockets[id] = v;
  const p = w.player;
  return {
    schemaVersion: SCHEMA_VERSION, contentVersion: CONTENT_VERSION, build, savedAtTick: w.tick, chapter,
    player: { room: p.room, pos: vcopy(p.pos), yaw: p.yaw, pitch: p.pitch },
    boxes, controllers, sockets,
    progress: JSON.parse(JSON.stringify(w.progress)) as Progress,
  };
}

function salvageCompleted(raw: unknown): boolean[] | null {
  const c = (raw as { progress?: { completed?: unknown } } | null)?.progress?.completed;
  if (!Array.isArray(c) || c.length < 7) return null;
  return [0, 1, 2, 3, 4, 5, 6].map((i) => c[i] === true);
}

/** Parse and validate stored JSON against the current world. Never throws. */
export function parseSave(json: string | null, w: World): LoadResult {
  if (!json) return { ok: false, reason: 'empty' };
  let raw: unknown;
  try { raw = JSON.parse(json); } catch { return { ok: false, reason: 'corrupt', salvaged: null }; }
  const d = raw as Partial<SaveData> | null;
  const salvaged = salvageCompleted(raw);
  if (!d || typeof d !== 'object' || !num(d.schemaVersion)) return { ok: false, reason: 'corrupt', salvaged };
  if (d.schemaVersion !== SCHEMA_VERSION || d.contentVersion !== CONTENT_VERSION) return { ok: false, reason: 'incompatible', salvaged };
  const bad = (): LoadResult => ({ ok: false, reason: 'corrupt', salvaged });
  const p = d.player;
  if (!p || !w.rooms.has(p.room) || !vec(p.pos) || !num(p.yaw) || !num(p.pitch)) return bad();
  const inside = (room: string, v: V3, pad: number): boolean => {
    const b = w.rooms.get(room)!.bounds;
    return v.x >= b.min.x - pad && v.x <= b.max.x + pad && v.y >= b.min.y - pad && v.y <= b.max.y + pad && v.z >= b.min.z - pad && v.z <= b.max.z + pad;
  };
  if (!inside(p.room, p.pos, 0.01)) return bad();
  if (!d.boxes || !d.controllers || !d.sockets || !d.progress || !salvaged) return bad();
  for (const id of w.carryDefs.keys()) {
    const b = d.boxes[id];
    if (!b || !w.rooms.has(b.room) || !vec(b.pos) || !['free', 'held', 'latched', 'recovering'].includes(b.phase)) return bad();
    if (!inside(b.room, b.pos, 0.01)) return bad();
  }
  for (const [id, c] of w.controllers) {
    const m = d.controllers[id];
    if (typeof m !== 'string' || !c.modes.some((x) => x.id === m)) return bad();
  }
  for (const id of w.socketDefs.keys()) if (typeof d.sockets[id] !== 'boolean') return bad();
  // Cross-checks: a latched socket must hold its box and vice versa.
  for (const s of w.socketDefs.values()) {
    const box = d.boxes[s.accepts]!, latched = d.sockets[s.id], boxLatched = box.phase === 'latched';
    if (latched !== boxLatched) return bad();
    if (latched && (box.room !== s.room || Math.hypot(box.pos.x - s.pos.x, box.pos.z - s.pos.z) > 0.05)) return bad();
  }
  return { ok: true, data: d as SaveData };
}

/** Apply a validated snapshot to the world. */
export function restore(w: World, d: SaveData): void {
  w.resetAll();
  for (const [id, m] of Object.entries(d.controllers)) {
    const c = w.controllers.get(id), st = w.ctrl.get(id);
    if (!c || !st || st.mode === m) continue;
    w.applyPairs(c.modes.find((x) => x.id === st.mode)!.pairs, c.modes.find((x) => x.id === m)!.pairs);
    st.mode = m;
  }
  for (const e of w.shutter.keys()) w.shutter.set(e, w.pair.has(e) ? 0 : 1);
  for (const [id, v] of Object.entries(d.sockets)) {
    if (!w.latched.has(id)) continue;
    w.latched.set(id, v);
    if (v) for (const g of w.gateDefs.values()) if (g.socket === id) w.gateOpen.set(g.id, 1);
  }
  for (const [id, s] of Object.entries(d.boxes)) {
    const b = w.boxes.get(id);
    if (!b) continue;
    b.room = s.room; b.pos = vcopy(s.pos); b.prevPos = vcopy(s.pos); b.q = s.q ?? 0; b.vy = 0; b.resting = false;
    b.phase = s.phase === 'latched' ? 'latched' : 'free';   // never restore into a held/recovering state
  }
  const f = freshProgress(), g = d.progress;
  w.progress = {
    completed: f.completed.map((_, i) => g.completed[i] === true),
    homeOperated: g.homeOperated === true, cameHome: g.cameHome === true, enteredHall: g.enteredHall === true, endingSeen: g.endingSeen === true,
    hintTier: Object.fromEntries(Object.entries(g.hintTier ?? {}).filter(([, v]) => v === 1 || v === 2 || v === 3)),
    tutorial: { moved: !!g.tutorial?.moved, looked: !!g.tutorial?.looked, crossed: !!g.tutorial?.crossed, carried: !!g.tutorial?.carried },
  };
  w.player = w.freshPlayer({ room: d.player.room, pos: d.player.pos, yaw: d.player.yaw });
  w.player.pitch = d.player.pitch;
  w.dirty = false;
}

/**
 * Rebuild a consistent world from nothing but a list of finished chapters
 * (used when a save is damaged or from an older version). Finished puzzles
 * are put in their solved state; the player starts the first unfinished chapter.
 */
export function restoreSalvaged(w: World, completed: boolean[]): void {
  w.resetAll();
  // Chapters form a chain: keep only an unbroken run from chapter 1.
  let upTo = 0;
  for (let n = 1; n <= 6 && completed[n]; n++) upTo = n;
  for (let n = 1; n <= upTo; n++) w.progress.completed[n] = true;
  for (const s of w.socketDefs.values()) {
    if (s.chapter > upTo) continue;
    const b = w.boxes.get(s.accepts)!;
    b.phase = 'latched'; b.room = s.room; b.resting = true;
    b.pos = { x: s.pos.x, y: s.pos.y + 0.55 + 0.2, z: s.pos.z }; b.prevPos = vcopy(b.pos);
    w.latched.set(s.id, true);
    for (const g of w.gateDefs.values()) if (g.socket === s.id) w.gateOpen.set(g.id, 1);
  }
  if (upTo >= 1) w.progress.enteredHall = true;
  if (upTo >= 6) {
    const c = w.controllers.get('home')!;
    w.applyPairs([], c.modes.find((m) => m.id === 'home')!.pairs);
    w.ctrl.get('home')!.mode = 'home'; w.shutter.set('hall.home', 0); w.shutter.set('court.home', 0);
    w.progress.homeOperated = true; w.progress.endingSeen = true;
  }
  const next = w.def.chapters.find((c) => c.n === Math.min(6, upTo + 1))!;
  w.player = w.freshPlayer(upTo >= 6 ? w.def.start : next.spawn);
  w.dirty = true;
}

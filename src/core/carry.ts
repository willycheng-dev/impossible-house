import {
  type V3, DOOR_H, DOOR_W, boxAround, boxOverlap, clamp, segBox, toLocal, v3, vadd, vcopy, vdist, vscale,
  vsub, xfBetween, xfPoint, crossesOpening, vdot, vlen,
} from './math';
import { eyeOf, viewDir } from './player';
import { controllerLocked, nextMode, requestSwitch } from './routing';
import { BOX_HALF, type BoxState, type Focus } from './types';
import { SOCKET_H, type World } from './world';

export const HOLD_MAX = 1.0;
const HOLD_DROP = -0.38;
const BOX_GRAVITY = 14;
const RECOVER_TIME = 0.7;

/** Box-centre position (player-room frame) at boom parameter t. */
function holdPoint(w: World, t: number): V3 {
  const p = w.player;
  const dir = viewDir(p.yaw, clamp(p.pitch, -1.05, 0.5));
  return vadd(v3(p.pos.x, p.pos.y + 1.58 + HOLD_DROP, p.pos.z), vscale(dir, t));
}

/** Move `prevPos` into the new room's frame when a box changes rooms, so render interpolation stays valid. */
function rebasePrev(w: World, b: BoxState, oldRoom: string): void {
  let best: { d: number; p: V3 } | null = null;
  for (const e of w.endpointsByRoom.get(oldRoom)!) {
    const o = w.pairedOf(e.id);
    if (!o || w.endpoints.get(o)!.room !== b.room) continue;
    const moved = xfPoint(xfBetween(e, w.endpoints.get(o)!), b.prevPos);
    const d = vdist(moved, b.pos);
    if (!best || d < best.d) best = { d, p: moved };
  }
  b.prevPos = best && best.d < 2 ? best.p : vcopy(b.pos);
}

/** Is the box sitting where it would obstruct a doorway? Such spots cannot be used to put it down. */
export function inThreshold(w: World, room: string, pos: V3): boolean {
  for (const e of w.endpointsByRoom.get(room)!) {
    const l = toLocal(e, pos);
    if (Math.abs(l.x) < DOOR_W / 2 + BOX_HALF + 0.12 && l.z < 0.64 && l.z > -1 && l.y < DOOR_H + BOX_HALF) return true;
  }
  return false;
}

/** Top of the highest surface directly under the box, or -Infinity. */
export function supportUnder(w: World, b: BoxState): number {
  const region = {
    min: v3(b.pos.x - BOX_HALF + 0.01, b.pos.y - 12, b.pos.z - BOX_HALF + 0.01),
    max: v3(b.pos.x + BOX_HALF - 0.01, b.pos.y - BOX_HALF + 0.03, b.pos.z + BOX_HALF - 0.01),
  };
  let y = -Infinity;
  for (const c of w.collidersNear(b.room, region, 'box:' + b.id)) if (c.max.y <= b.pos.y - BOX_HALF + 0.03 && c.max.y > y) y = c.max.y;
  return y;
}

/**
 * The held box rides a collision-limited boom from the player's chest
 * along the view direction. Its room is derived every tick: if the boom
 * tip lies beyond a passable portal plane the box is expressed in the
 * partner room through the shared transform. One authoritative box, no
 * copies; the box may cross before the player or come back with them.
 */
export function updateHeld(w: World, dt: number): void {
  const p = w.player;
  if (!p.held) { w.dropPreview = null; return; }
  const b = w.boxes.get(p.held)!;
  const far = holdPoint(w, HOLD_MAX), near = holdPoint(w, 0);
  const region = {
    min: v3(Math.min(far.x, near.x) - BOX_HALF, Math.min(far.y, near.y) - BOX_HALF, Math.min(far.z, near.z) - BOX_HALF),
    max: v3(Math.max(far.x, near.x) + BOX_HALF, Math.max(far.y, near.y) + BOX_HALF, Math.max(far.z, near.z) + BOX_HALF),
  };
  const cols = w.collidersNear(p.room, region, 'box:' + b.id);
  let free = 0;
  for (let t = 0.05; t <= HOLD_MAX + 1e-6; t += 0.05) {
    const bb = boxAround(holdPoint(w, t), BOX_HALF, BOX_HALF, BOX_HALF);
    if (cols.some((c) => boxOverlap(c, bb, 1e-4))) break;
    free = t;
  }
  p.holdT = Math.min(free, p.holdT + 3.5 * dt);
  const c = holdPoint(w, p.holdT);

  const oldRoom = b.room;
  b.prevPos = vcopy(b.pos);
  let room = p.room, pos = c;
  for (const e of w.endpointsByRoom.get(p.room)!) {
    if (!w.isPassable(e.id)) continue;
    const l = toLocal(e, c);
    if (l.z < 0 && l.z > -2.5 && Math.abs(l.x) < 3 && l.y > -1 && l.y < DOOR_H + 1) {
      const o = w.endpoints.get(w.pairedOf(e.id)!)!;
      room = o.room; pos = xfPoint(xfBetween(e, o), c);
      break;
    }
  }
  b.room = room; b.pos = pos; b.vy = 0; b.resting = false;
  if (oldRoom !== room) rebasePrev(w, b, oldRoom);
  if (vdist(b.prevPos, b.pos) > 1.5) b.prevPos = vcopy(b.pos);

  const top = supportUnder(w, b);
  const valid = top > -Infinity && !inThreshold(w, b.room, b.pos);
  w.dropPreview = { room: b.room, pos: v3(b.pos.x, Math.max(top, b.pos.y - 8), b.pos.z), valid };
}

export function updateFreeBoxes(w: World, dt: number): void {
  for (const b of w.boxes.values()) {
    if (b.phase === 'held') continue;
    b.prevPos = vcopy(b.pos);
    if (b.phase === 'latched') continue;
    if (b.phase === 'recovering') {
      b.timer -= dt;
      if (b.timer <= 0) {
        const d = w.carryDefs.get(b.id)!;
        b.room = d.room; b.pos = vcopy(d.pos); b.prevPos = vcopy(d.pos); b.vy = 0; b.phase = 'free'; b.resting = false;
        w.dirty = true;
      }
      continue;
    }
    const top = supportUnder(w, b);
    const floorY = top + BOX_HALF;
    if (b.pos.y - floorY > 1e-4) {
      b.resting = false;
      b.vy -= BOX_GRAVITY * dt;
      b.pos.y += b.vy * dt;
      if (b.pos.y <= floorY) {
        if (b.vy < -1.2) w.emit({ type: 'thud', id: b.id });
        b.pos.y = floorY; b.vy = 0; b.resting = true; w.dirty = true;
      }
    } else if (!b.resting) { b.pos.y = floorY; b.vy = 0; b.resting = true; w.dirty = true; }
    const bounds = w.rooms.get(b.room)!.bounds;
    if (b.pos.y < bounds.min.y - 4 || !Number.isFinite(b.pos.y)) recoverBox(w, b.id);
    // A box set down on its own pedestal docks itself.
    if (b.resting) {
      for (const s of w.socketDefs.values()) {
        if (s.accepts !== b.id || s.room !== b.room || w.latched.get(s.id)) continue;
        if (Math.hypot(b.pos.x - s.pos.x, b.pos.z - s.pos.z) < 0.3 && Math.abs(b.pos.y - (s.pos.y + SOCKET_H + BOX_HALF)) < 0.05) latch(w, s.id);
      }
    }
  }
}

export function recoverBox(w: World, id: string): void {
  const b = w.boxes.get(id);
  if (!b || b.phase === 'latched' || b.phase === 'recovering') return;
  if (w.player.held === id) w.player.held = null;
  b.phase = 'recovering'; b.timer = RECOVER_TIME; b.vy = 0;
  w.emit({ type: 'recover', id });
}

function latch(w: World, socketId: string): void {
  const s = w.socketDefs.get(socketId)!, b = w.boxes.get(s.accepts)!;
  if (w.player.held === b.id) w.player.held = null;
  b.phase = 'latched'; b.room = s.room; b.vy = 0; b.resting = true;
  b.pos = v3(s.pos.x, s.pos.y + SOCKET_H + BOX_HALF, s.pos.z);
  w.latched.set(socketId, true);
  w.dirty = true;
  w.emit({ type: 'latch', socket: socketId, box: b.id });
}

export function updateGates(w: World, dt: number): void {
  for (const g of w.gateDefs.values()) {
    const v = w.gateOpen.get(g.id) ?? 0;
    if (w.latched.get(g.socket) && v < 1) {
      if (v === 0) w.emit({ type: 'gate', id: g.id });
      w.gateOpen.set(g.id, Math.min(1, v + dt / 1.1));
    }
  }
}

/** Unobstructed straight line between two points in a room frame (glass and walls both block reach). */
function clearLine(w: World, room: string, a: V3, b: V3, exclude?: string): boolean {
  const region = {
    min: v3(Math.min(a.x, b.x) - 0.01, Math.min(a.y, b.y) - 0.01, Math.min(a.z, b.z) - 0.01),
    max: v3(Math.max(a.x, b.x) + 0.01, Math.max(a.y, b.y) + 0.01, Math.max(a.z, b.z) + 0.01),
  };
  for (const c of w.collidersNear(room, region, exclude)) if (segBox(a, b, c) >= 0) return false;
  return true;
}

function aim(eye: V3, dir: V3, target: V3): { dist: number; angle: number } {
  const to = vsub(target, eye), dist = vlen(to);
  if (dist < 1e-6) return { dist, angle: 0 };
  return { dist, angle: Math.acos(clamp(vdot(to, dir) / dist, -1, 1)) };
}

/** Position of a box in the player's room frame if reachable directly or through one passable portal. */
function boxInPlayerFrame(w: World, b: BoxState, eye: V3): V3 | null {
  const p = w.player;
  if (b.room === p.room) return b.pos;
  for (const e of w.endpointsByRoom.get(p.room)!) {
    if (!w.isPassable(e.id)) continue;
    const o = w.endpoints.get(w.pairedOf(e.id)!)!;
    if (o.room !== b.room) continue;
    const pos = xfPoint(xfBetween(o, e), b.pos);
    if (crossesOpening(e, eye, pos) >= 0) return pos;   // one hop only, and only through the actual opening
  }
  return null;
}

/** What the interact button would do right now. Purely a query. */
export function computeFocus(w: World): Focus {
  const p = w.player, eye = eyeOf(w), dir = viewDir(p.yaw, p.pitch);
  if (p.held) {
    const b = w.boxes.get(p.held)!;
    for (const s of w.socketDefs.values()) {
      if (s.accepts !== b.id || s.room !== p.room || b.room !== s.room || w.latched.get(s.id)) continue;
      const target = v3(s.pos.x, s.pos.y + SOCKET_H + BOX_HALF, s.pos.z);
      const a = aim(eye, dir, target);
      if (a.dist < 2.3 && a.angle < 0.8 && clearLine(w, p.room, eye, target, 'socket:' + s.id)) return { kind: 'dock', socket: s.id };
    }
    let knob: string | undefined;
    for (const c of w.controllers.values()) {
      if (c.room !== p.room) continue;
      const a = aim(eye, dir, c.pos);
      if (a.dist < 2.1 && a.angle < 0.5) knob = c.id;
    }
    return { kind: 'drop', valid: !!w.dropPreview?.valid, knob };
  }
  let best: Focus = { kind: 'none' }, bestScore = Infinity;
  for (const b of w.boxes.values()) {
    if (b.phase !== 'free') continue;
    const pos = boxInPlayerFrame(w, b, eye);
    if (!pos) continue;
    const a = aim(eye, dir, pos);
    const ok = (a.dist < 2.2 && a.angle < 0.5) || (a.dist < 1.5 && a.angle < 0.95);
    if (!ok || !clearLine(w, p.room, eye, pos, 'box:' + b.id)) continue;
    const score = a.angle + a.dist * 0.15;
    if (score < bestScore) { bestScore = score; best = { kind: 'pickup', id: b.id }; }
  }
  for (const c of w.controllers.values()) {
    if (c.room !== p.room) continue;
    const a = aim(eye, dir, c.pos);
    if (a.dist > 2.1 || a.angle > 0.62 || !clearLine(w, p.room, eye, c.pos)) continue;
    const score = a.angle + a.dist * 0.15 + 0.05;
    if (score < bestScore) {
      bestScore = score;
      best = { kind: 'knob', id: c.id, next: nextMode(w, c.id), busyHands: false, locked: controllerLocked(w, c.id) };
    }
  }
  return best;
}

/** Perform the focused action (called on an interact press). */
export function interact(w: World): void {
  const p = w.player, f = computeFocus(w);
  switch (f.kind) {
    case 'pickup': {
      const b = w.boxes.get(f.id)!;
      b.phase = 'held'; b.resting = false; b.vy = 0;
      p.held = b.id; p.holdT = 0.3;
      w.progress.tutorial.carried = true;
      w.emit({ type: 'pickup', id: b.id });
      break;
    }
    case 'drop': {
      if (!f.valid) { w.emit({ type: 'dropBlocked' }); break; }
      const b = w.boxes.get(p.held!)!;
      b.phase = 'free'; b.vy = 0; b.resting = false;
      p.held = null; w.dropPreview = null;
      w.emit({ type: 'drop', id: b.id });
      break;
    }
    case 'dock': latch(w, f.socket); break;
    case 'knob': requestSwitch(w, f.id); break;
    default: break;
  }
}

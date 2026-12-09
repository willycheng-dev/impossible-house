import { type V3, clamp, crossesOpening, v3, vcopy, xfDir, xfPoint, xfYaw } from './math';
import { EYE_H, PLAYER_H, PLAYER_R, STEP_H, type Surface, type TickInput } from './types';
import type { World } from './world';

export const WALK_SPEED = 3.1;
const ACCEL = 11;
const GRAVITY = 16;
const SNAP_DOWN = 0.36;
/** Safety cap on portal crossings handled in one tick (normal play needs 1). */
const MAX_CROSSINGS_PER_TICK = 3;

export function eyeOf(w: World): V3 {
  const p = w.player;
  return v3(p.pos.x, p.pos.y + EYE_H, p.pos.z);
}
export function viewDir(yaw: number, pitch: number): V3 {
  const c = Math.cos(pitch);
  return v3(-Math.sin(yaw) * c, Math.sin(pitch), -Math.cos(yaw) * c);
}

/** Push the player's circle out of nearby colliders in the XZ plane. */
function resolveXZ(w: World): void {
  const p = w.player;
  const region = {
    min: v3(p.pos.x - PLAYER_R - 0.05, p.pos.y + STEP_H + 0.02, p.pos.z - PLAYER_R - 0.05),
    max: v3(p.pos.x + PLAYER_R + 0.05, p.pos.y + PLAYER_H, p.pos.z + PLAYER_R + 0.05),
  };
  const cols = w.collidersNear(p.room, region);
  for (let iter = 0; iter < 4; iter++) {
    let moved = false;
    for (const c of cols) {
      const cx = clamp(p.pos.x, c.min.x, c.max.x), cz = clamp(p.pos.z, c.min.z, c.max.z);
      let dx = p.pos.x - cx, dz = p.pos.z - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 >= PLAYER_R * PLAYER_R) continue;
      let push: number;
      if (d2 > 1e-12) {
        const d = Math.sqrt(d2);
        dx /= d; dz /= d; push = PLAYER_R - d;
      } else {
        // Centre is inside the box: leave through the nearest face.
        const l = p.pos.x - c.min.x, r = c.max.x - p.pos.x, n = p.pos.z - c.min.z, f = c.max.z - p.pos.z;
        const m = Math.min(l, r, n, f);
        dx = 0; dz = 0;
        if (m === l) dx = -1; else if (m === r) dx = 1; else if (m === n) dz = -1; else dz = 1;
        push = m + PLAYER_R;
      }
      p.pos.x += dx * push; p.pos.z += dz * push;
      const vn = p.vel.x * dx + p.vel.z * dz;
      if (vn < 0) { p.vel.x -= dx * vn; p.vel.z -= dz * vn; }
      moved = true;
    }
    if (!moved) break;
  }
}

/** Highest walkable surface under the player's feet, or -Infinity. */
function findSupport(w: World): { y: number; surface: Surface } {
  const p = w.player, f = PLAYER_R * 0.62;
  const region = {
    min: v3(p.pos.x - f, p.pos.y - 2.5, p.pos.z - f),
    max: v3(p.pos.x + f, p.pos.y + STEP_H + 0.001, p.pos.z + f),
  };
  let y = -Infinity, surface: Surface = 'stone';
  for (const c of w.collidersNear(p.room, region)) {
    if (c.max.y <= p.pos.y + STEP_H && c.max.y > y) { y = c.max.y; surface = c.surface ?? 'stone'; }
  }
  return { y, surface };
}

/**
 * Detect a front-to-back crossing of a passable opening between `before`
 * and the current position and, if found, move the player (position,
 * heading, velocity, previous-state) into the partner room.
 */
function tryTraverse(w: World, before: V3): boolean {
  const p = w.player;
  for (const e of w.endpointsByRoom.get(p.room)!) {
    if (!w.isPassable(e.id)) continue;
    if (crossesOpening(e, before, p.pos) < 0) continue;
    const otherId = w.pairedOf(e.id)!;
    const x = w.xf(e.id);
    p.pos = xfPoint(x, p.pos);
    p.prevPos = xfPoint(x, p.prevPos);
    p.vel = xfDir(x, p.vel);
    p.yaw = xfYaw(x, p.yaw);
    p.prevYaw = xfYaw(x, p.prevYaw);
    p.room = w.endpoints.get(otherId)!.room;
    w.progress.tutorial.crossed = true;
    w.emit({ type: 'portal', from: e.id, to: otherId });
    return true;
  }
  return false;
}

export function stepPlayer(w: World, inp: TickInput, dt: number): void {
  const p = w.player;
  p.prevPos = vcopy(p.pos);
  p.prevYaw = p.yaw;
  p.yaw += inp.lookX;
  p.pitch = clamp(p.pitch + inp.lookY, -1.45, 1.45);
  if (Math.abs(inp.lookX) + Math.abs(inp.lookY) > 0.002) w.progress.tutorial.looked = true;

  let mx = inp.moveX, my = inp.moveY;
  const m = Math.hypot(mx, my);
  if (m > 1) { mx /= m; my /= m; }
  const s = Math.sin(p.yaw), c = Math.cos(p.yaw);
  const wx = (-s * my + c * mx) * WALK_SPEED, wz = (-c * my - s * mx) * WALK_SPEED;
  const k = Math.min(1, ACCEL * dt);
  p.vel.x += (wx - p.vel.x) * k;
  p.vel.z += (wz - p.vel.z) * k;
  if (Math.abs(p.vel.x) < 1e-4) p.vel.x = 0;
  if (Math.abs(p.vel.z) < 1e-4) p.vel.z = 0;

  const dist = Math.hypot(p.vel.x, p.vel.z) * dt;
  const n = Math.max(1, Math.ceil(dist / 0.08));
  let crossings = 0;
  for (let i = 0; i < n; i++) {
    const before = vcopy(p.pos);
    p.pos.x += (p.vel.x * dt) / n;
    p.pos.z += (p.vel.z * dt) / n;
    resolveXZ(w);
    if (crossings < MAX_CROSSINGS_PER_TICK && tryTraverse(w, before)) crossings++;
  }

  const sup = findSupport(w);
  if (p.grounded) {
    if (sup.y >= p.pos.y - SNAP_DOWN) {
      const dy = sup.y - p.pos.y;
      p.pos.y = sup.y;
      if (Math.abs(dy) > 1e-4) p.eyeLag = clamp(p.eyeLag - dy, -0.4, 0.4);
    } else { p.grounded = false; p.vel.y = 0; }
  }
  if (!p.grounded) {
    p.vel.y -= GRAVITY * dt;
    p.pos.y += p.vel.y * dt;
    if (p.pos.y <= sup.y) { p.pos.y = sup.y; p.grounded = true; p.vel.y = 0; }
  }
  p.eyeLag *= Math.exp(-dt * 13);

  if (p.grounded && dist > 1e-4) {
    p.stepAcc += dist;
    if (p.stepAcc > 0.3) w.progress.tutorial.moved = true;
    if (p.stepAcc >= 0.78) { p.stepAcc -= 0.78; w.emit({ type: 'step', surface: sup.surface }); }
  }

  // Recovery: never leave the player outside the playable volume.
  const b = w.rooms.get(p.room)!.bounds;
  if (p.pos.y < b.min.y - 6 || p.pos.x < b.min.x - 3 || p.pos.x > b.max.x + 3 || p.pos.z < b.min.z - 3 || p.pos.z > b.max.z + 3) {
    const sp = w.rooms.get(p.room)!.spawn;
    p.pos = vcopy(sp.pos); p.prevPos = vcopy(sp.pos); p.vel = v3(); p.yaw = p.prevYaw = sp.yaw; p.grounded = true;
    w.emit({ type: 'playerRecover' });
  }
}

import { type Box3, DOOR_H, DOOR_W, boxAround, boxContains, boxOverlap, toWorld, v3 } from './math';
import { BOX_HALF, PLAYER_H, PLAYER_R, type RoomDef, type WorldDef } from './types';

/**
 * Development-time checks on level data. Returns human-readable errors;
 * an empty array means the definition is consistent.
 */
export function validateWorld(def: WorldDef): string[] {
  const err: string[] = [];
  const dup = (kind: string, ids: string[]) => {
    const seen = new Set<string>();
    for (const id of ids) { if (seen.has(id)) err.push(`duplicate ${kind} id "${id}"`); seen.add(id); }
  };
  dup('room', def.rooms.map((r) => r.id));
  dup('endpoint', def.endpoints.map((e) => e.id));
  dup('controller', def.controllers.map((c) => c.id));
  dup('carryable', def.carryables.map((c) => c.id));
  dup('socket', def.sockets.map((s) => s.id));
  dup('gate', def.gates.map((g) => g.id));
  dup('zone', def.zones.map((z) => z.id));

  const rooms = new Map(def.rooms.map((r) => [r.id, r]));
  const eps = new Map(def.endpoints.map((e) => [e.id, e]));

  const blocked = (r: RoomDef, b: Box3) => r.colliders.some((c) => boxOverlap(c, b, 1e-6));
  const hasFloor = (r: RoomDef, x: number, y: number, z: number) =>
    r.colliders.some((c) => c.min.x <= x && c.max.x >= x && c.min.z <= z && c.max.z >= z && Math.abs(c.max.y - y) < 0.02);
  const checkSpawn = (what: string, roomId: string, p: { x: number; y: number; z: number }) => {
    const r = rooms.get(roomId);
    if (!r) { err.push(`${what}: unknown room "${roomId}"`); return; }
    if (!boxContains(r.bounds, p)) err.push(`${what}: position outside room bounds of ${roomId}`);
    if (blocked(r, { min: v3(p.x - PLAYER_R, p.y + 0.02, p.z - PLAYER_R), max: v3(p.x + PLAYER_R, p.y + PLAYER_H, p.z + PLAYER_R) })) {
      err.push(`${what}: spawn point is inside a collider in ${roomId}`);
    }
    if (!hasFloor(r, p.x, p.y, p.z)) err.push(`${what}: no floor under spawn point in ${roomId}`);
  };

  for (const e of def.endpoints) {
    const r = rooms.get(e.room);
    if (!r) { err.push(`endpoint ${e.id}: unknown room "${e.room}"`); continue; }
    if (!Number.isInteger(e.q) || e.q < 0 || e.q > 3) err.push(`endpoint ${e.id}: q must be 0..3`);
    // The opening and the approach in front of it must be free of static geometry, with floor to stand on.
    const a = toWorld(e, v3(-DOOR_W / 2 + 0.02, 0.05, 0.01)), b = toWorld(e, v3(DOOR_W / 2 - 0.02, DOOR_H - 0.02, 0.9));
    const open: Box3 = {
      min: v3(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.min(a.z, b.z)),
      max: v3(Math.max(a.x, b.x), Math.max(a.y, b.y), Math.max(a.z, b.z)),
    };
    if (blocked(r, open)) err.push(`endpoint ${e.id}: opening or approach is obstructed by a collider`);
    for (const lz of [0.02, 0.5]) {
      const f = toWorld(e, v3(0, 0, lz));
      if (!hasFloor(r, f.x, f.y, f.z)) err.push(`endpoint ${e.id}: no floor at local z=${lz}`);
    }
  }

  const fixed = new Set<string>();
  for (const [a, b] of def.fixedPairs) {
    for (const id of [a, b]) {
      if (!eps.has(id)) err.push(`fixed pair references unknown endpoint "${id}"`);
      else if (eps.get(id)!.controlled) err.push(`fixed endpoint ${id} must not be marked controlled`);
      if (fixed.has(id)) err.push(`endpoint ${id} appears in more than one fixed pair`);
      fixed.add(id);
    }
    if (a === b) err.push(`endpoint ${a} is paired with itself`);
  }

  const owned = new Map<string, string>();
  for (const c of def.controllers) {
    if (!rooms.has(c.room)) err.push(`controller ${c.id}: unknown room "${c.room}"`);
    if (!c.modes.some((m) => m.id === c.initial)) err.push(`controller ${c.id}: initial mode "${c.initial}" missing`);
    dup(`controller ${c.id} mode`, c.modes.map((m) => m.id));
    const mine = new Set<string>();
    for (const m of c.modes) {
      const inMode = new Set<string>();
      for (const [a, b] of m.pairs) {
        for (const id of [a, b]) {
          const e = eps.get(id);
          if (!e) { err.push(`controller ${c.id}/${m.id}: unknown endpoint "${id}"`); continue; }
          if (!e.controlled) err.push(`controller ${c.id}/${m.id}: endpoint ${id} is not marked controlled`);
          if (fixed.has(id)) err.push(`controller ${c.id}/${m.id}: endpoint ${id} is also in a fixed pair`);
          if (inMode.has(id)) err.push(`controller ${c.id}/${m.id}: endpoint ${id} connected twice in one mode`);
          inMode.add(id); mine.add(id);
        }
        if (a === b) err.push(`controller ${c.id}/${m.id}: endpoint ${a} paired with itself`);
      }
    }
    for (const id of mine) {
      if (owned.has(id)) err.push(`endpoint ${id} is driven by two controllers (${owned.get(id)} and ${c.id})`);
      owned.set(id, c.id);
    }
  }
  for (const e of def.endpoints) {
    if (!fixed.has(e.id) && !owned.has(e.id)) err.push(`endpoint ${e.id} is never paired`);
    if (e.controlled && !owned.has(e.id)) err.push(`endpoint ${e.id} is controlled but no controller drives it`);
  }

  const carry = new Map(def.carryables.map((c) => [c.id, c]));
  for (const c of def.carryables) {
    const r = rooms.get(c.room);
    if (!r) { err.push(`carryable ${c.id}: unknown room "${c.room}"`); continue; }
    if (!boxContains(r.bounds, c.pos)) err.push(`carryable ${c.id}: home outside room bounds`);
    if (blocked(r, boxAround(c.pos, BOX_HALF - 0.005, BOX_HALF - 0.005, BOX_HALF - 0.005))) err.push(`carryable ${c.id}: home overlaps a collider`);
  }
  const sockets = new Map(def.sockets.map((s) => [s.id, s]));
  for (const s of def.sockets) {
    if (!rooms.has(s.room)) err.push(`socket ${s.id}: unknown room "${s.room}"`);
    if (!carry.has(s.accepts)) err.push(`socket ${s.id}: accepts unknown carryable "${s.accepts}"`);
  }
  for (const g of def.gates) {
    if (!rooms.has(g.room)) err.push(`gate ${g.id}: unknown room "${g.room}"`);
    if (!sockets.has(g.socket)) err.push(`gate ${g.id}: unknown socket "${g.socket}"`);
  }
  for (const z of def.zones) if (!rooms.has(z.room)) err.push(`zone ${z.id}: unknown room "${z.room}"`);

  for (const r of def.rooms) checkSpawn(`room ${r.id} recovery point`, r.id, r.spawn.pos);
  checkSpawn('world start', def.start.room, def.start.pos);
  for (let n = 1; n <= 6; n++) {
    const ch = def.chapters.find((c) => c.n === n);
    if (!ch) err.push(`chapter ${n} is missing`);
    else checkSpawn(`chapter ${n} start`, ch.spawn.room, ch.spawn.pos);
  }
  return err;
}

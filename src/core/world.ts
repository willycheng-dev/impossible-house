import {
  type Box3, type Frame, type V3, type Xf, DOOR_H, DOOR_W, boxAround, boxOverlap, clipBoxBehind, toLocal,
  toWorld, v3, vcopy, xfBetween, xfBox,
} from './math';
import {
  BOX_HALF, type BoxState, type Collider, type ControllerDef, type ControllerState, type EndpointDef,
  type Focus, type GameEvent, type GateDef, PLAYER_R, type PlayerState, type Progress, type RoomDef,
  type SocketDef, type WorldDef, type CarryDef, type ZoneDef,
} from './types';
import { validateWorld } from './validate';

export const SOCKET_H = 0.55;
export const SOCKET_HALF = 0.32;

/** World-space box from endpoint-local extents. */
export function localBox(f: Frame, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): Box3 {
  const a = toWorld(f, v3(x0, y0, z0)), b = toWorld(f, v3(x1, y1, z1));
  return {
    min: v3(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.min(a.z, b.z)),
    max: v3(Math.max(a.x, b.x), Math.max(a.y, b.y), Math.max(a.z, b.z)),
  };
}

export const freshProgress = (): Progress => ({
  completed: [false, false, false, false, false, false, false],
  homeOperated: false,
  cameHome: false,
  enteredHall: false,
  hintTier: {},
  tutorial: { moved: false, looked: false, crossed: false, carried: false },
  endingSeen: false,
});

/**
 * Authoritative game state. Nothing in here knows about rendering; portal
 * render passes only ever read from it.
 */
export class World {
  readonly rooms = new Map<string, RoomDef>();
  readonly endpoints = new Map<string, EndpointDef>();
  readonly endpointsByRoom = new Map<string, EndpointDef[]>();
  readonly controllers = new Map<string, ControllerDef>();
  readonly carryDefs = new Map<string, CarryDef>();
  readonly socketDefs = new Map<string, SocketDef>();
  readonly gateDefs = new Map<string, GateDef>();
  readonly zones = new Map<string, ZoneDef>();
  /** Which controller owns a controlled endpoint. */
  readonly ownerOf = new Map<string, string>();
  private readonly staticCols = new Map<string, Collider[]>();

  pair = new Map<string, string>();
  pairVersion = 0;
  ctrl = new Map<string, ControllerState>();
  shutter = new Map<string, number>();
  boxes = new Map<string, BoxState>();
  latched = new Map<string, boolean>();
  gateOpen = new Map<string, number>();
  player!: PlayerState;
  progress: Progress = freshProgress();
  tick = 0;
  events: GameEvent[] = [];
  focus: Focus = { kind: 'none' };
  dropPreview: { room: string; pos: V3; valid: boolean } | null = null;
  /** Set when state changed in a way worth checkpointing. */
  dirty = true;

  constructor(readonly def: WorldDef) {
    const errors = validateWorld(def);
    if (errors.length) throw new Error('World definition invalid:\n - ' + errors.join('\n - '));
    for (const r of def.rooms) { this.rooms.set(r.id, r); this.endpointsByRoom.set(r.id, []); this.staticCols.set(r.id, [...r.colliders]); }
    for (const e of def.endpoints) { this.endpoints.set(e.id, e); this.endpointsByRoom.get(e.room)!.push(e); }
    for (const c of def.controllers) {
      this.controllers.set(c.id, c);
      for (const m of c.modes) for (const [a, b] of m.pairs) { this.ownerOf.set(a, c.id); this.ownerOf.set(b, c.id); }
    }
    for (const c of def.carryables) this.carryDefs.set(c.id, c);
    for (const s of def.sockets) {
      this.socketDefs.set(s.id, s);
      const b = boxAround(v3(s.pos.x, s.pos.y + SOCKET_H / 2, s.pos.z), SOCKET_HALF, SOCKET_H / 2, SOCKET_HALF);
      this.staticCols.get(s.room)!.push({ ...b, kind: 'solid', surface: 'stone', ref: 'socket:' + s.id });
    }
    for (const g of def.gates) this.gateDefs.set(g.id, g);
    for (const z of def.zones) this.zones.set(z.id, z);
    this.resetAll();
  }

  // ---------------------------------------------------------------- reset
  resetAll(): void {
    this.pair.clear();
    for (const [a, b] of this.def.fixedPairs) { this.pair.set(a, b); this.pair.set(b, a); }
    for (const c of this.def.controllers) this.resetController(c);
    for (const c of this.def.carryables) this.boxes.set(c.id, this.freshBox(c));
    for (const s of this.def.sockets) this.latched.set(s.id, false);
    for (const g of this.def.gates) this.gateOpen.set(g.id, 0);
    this.pairVersion++;
    this.progress = freshProgress();
    this.player = this.freshPlayer(this.def.start);
    this.tick = 0;
    this.focus = { kind: 'none' };
    this.dropPreview = null;
    this.dirty = true;
  }

  freshPlayer(s: { room: string; pos: V3; yaw: number }): PlayerState {
    return {
      room: s.room, pos: vcopy(s.pos), prevPos: vcopy(s.pos), vel: v3(), yaw: s.yaw, prevYaw: s.yaw, pitch: 0,
      grounded: true, held: null, holdT: 0.6, stepAcc: 0, eyeLag: 0,
    };
  }

  private freshBox(c: CarryDef): BoxState {
    return { id: c.id, room: c.room, pos: vcopy(c.pos), prevPos: vcopy(c.pos), vy: 0, phase: 'free', resting: false, timer: 0, q: 0 };
  }

  private resetController(c: ControllerDef): void {
    const all = new Set<string>();
    for (const m of c.modes) for (const [a, b] of m.pairs) { all.add(a); all.add(b); }
    for (const e of all) this.pair.delete(e);
    const mode = c.modes.find((m) => m.id === c.initial)!;
    for (const [a, b] of mode.pairs) { this.pair.set(a, b); this.pair.set(b, a); }
    this.ctrl.set(c.id, { mode: c.initial, phase: 'idle', timer: 0, pending: null });
    for (const e of all) this.shutter.set(e, this.pair.has(e) ? 0 : 1);
  }

  /** Restore one chapter's entities to their initial state and put the player at its start. Global progress is kept. */
  resetChapter(n: number): void {
    const ch = this.def.chapters.find((c) => c.n === n);
    if (!ch) return;
    for (const c of this.def.controllers) if (c.chapter === n) this.resetController(c);
    for (const c of this.def.carryables) if (c.chapter === n) this.boxes.set(c.id, this.freshBox(c));
    for (const s of this.def.sockets) if (s.chapter === n) {
      this.latched.set(s.id, false);
      for (const g of this.def.gates) if (g.socket === s.id) this.gateOpen.set(g.id, 0);
    }
    if (n === 6) { this.progress.homeOperated = false; this.progress.cameHome = false; }
    for (const k of Object.keys(this.progress.hintTier)) if (k.startsWith(`c${n}.`)) delete this.progress.hintTier[k];
    this.pairVersion++;
    this.player = this.freshPlayer(ch.spawn);
    this.focus = { kind: 'none' };
    this.dropPreview = null;
    this.dirty = true;
  }

  // ------------------------------------------------------------- pairing
  frame(id: string): Frame { return this.endpoints.get(id)!; }
  pairedOf(id: string): string | undefined { return this.pair.get(id); }
  /** Transform from endpoint `id`'s room frame into its partner's room frame. */
  xf(id: string): Xf { return xfBetween(this.frame(id), this.frame(this.pair.get(id)!)); }
  /** Paired and physically passable (shutter out of the way). */
  isPassable(id: string): boolean {
    if (!this.pair.has(id)) return false;
    return !this.shutterBlocks(id);
  }
  shutterBlocks(id: string): boolean {
    const owner = this.ownerOf.get(id);
    if (!owner) return false;
    if (!this.pair.has(id)) return true;
    const st = this.ctrl.get(owner)!;
    return st.phase !== 'idle' || (this.shutter.get(id) ?? 0) > 0.15;
  }

  /**
   * Atomic pairing transaction. Either every edge is applied (both
   * directions) or nothing changes.
   */
  applyPairs(remove: [string, string][], add: [string, string][]): void {
    const next = new Map(this.pair);
    for (const [a, b] of remove) {
      if (next.get(a) !== b || next.get(b) !== a) throw new Error(`pairing ${a}<->${b} is not active`);
      next.delete(a); next.delete(b);
    }
    for (const [a, b] of add) {
      if (!this.endpoints.has(a) || !this.endpoints.has(b)) throw new Error(`unknown endpoint in ${a}<->${b}`);
      if (a === b) throw new Error(`endpoint ${a} paired with itself`);
      if (next.has(a) || next.has(b)) throw new Error(`endpoint already paired: ${a}<->${b}`);
      next.set(a, b); next.set(b, a);
    }
    this.pair = next;
    this.pairVersion++;
  }

  // ------------------------------------------------------------ colliders
  private dynamicCols(room: string, out: Collider[]): void {
    for (const g of this.gateDefs.values()) {
      if (g.room === room && (this.gateOpen.get(g.id) ?? 0) < 0.9) out.push({ ...g.box, kind: 'solid', ref: 'gate:' + g.id });
    }
    for (const e of this.endpointsByRoom.get(room)!) {
      if (e.controlled && this.shutterBlocks(e.id)) {
        out.push({ ...localBox(e, -DOOR_W / 2, DOOR_W / 2, 0, DOOR_H, 0, 0.1), kind: 'solid', ref: 'shutter:' + e.id });
      }
    }
    for (const b of this.boxes.values()) {
      if (b.room === room && (b.phase === 'free' || b.phase === 'latched')) {
        out.push({ ...boxAround(b.pos, BOX_HALF, BOX_HALF, BOX_HALF), kind: 'solid', surface: 'wood', ref: 'box:' + b.id });
      }
    }
  }

  private roomCols(room: string, region: Box3, out: Collider[]): void {
    for (const c of this.staticCols.get(room)!) if (boxOverlap(c, region)) out.push(c);
    const dyn: Collider[] = [];
    this.dynamicCols(room, dyn);
    for (const c of dyn) if (boxOverlap(c, region)) out.push(c);
  }

  /**
   * Colliders relevant to `region` in `room`'s frame, including the part of
   * a neighbouring room that lies beyond any passable portal nearby. Other
   * rooms never leak in any other way.
   */
  collidersNear(room: string, region: Box3, excludeRef?: string): Collider[] {
    const out: Collider[] = [];
    this.roomCols(room, region, out);
    for (const e of this.endpointsByRoom.get(room)!) {
      if (!this.isPassable(e.id)) continue;
      const vicinity = localBox(e, -DOOR_W / 2 - 0.6, DOOR_W / 2 + 0.6, -0.6, DOOR_H + 0.6, -1.6, 1.0);
      if (!boxOverlap(vicinity, region)) continue;
      const other = this.endpoints.get(this.pair.get(e.id)!)!;
      const fwd = xfBetween(e, other), back = xfBetween(other, e);
      const far: Collider[] = [];
      this.roomCols(other.room, xfBox(fwd, region), far);
      for (const c of far) {
        const clipped = clipBoxBehind(e, xfBox(back, c));
        if (clipped && boxOverlap(clipped, region)) out.push({ ...clipped, kind: c.kind, surface: c.surface, ref: c.ref });
      }
    }
    return excludeRef ? out.filter((c) => c.ref !== excludeRef) : out;
  }

  /** Is anything standing in (or poking through) this endpoint's threshold? */
  thresholdOccupied(id: string): boolean {
    const e = this.endpoints.get(id)!;
    if (this.player.room === e.room) {
      const l = toLocal(e, this.player.pos);
      if (Math.abs(l.x) < DOOR_W / 2 + PLAYER_R && l.z < PLAYER_R + 0.17 && l.z > -1) return true;
    }
    for (const b of this.boxes.values()) {
      if (b.room !== e.room || b.phase === 'recovering') continue;
      const l = toLocal(e, b.pos);
      if (Math.abs(l.x) < DOOR_W / 2 + BOX_HALF && l.z < BOX_HALF + 0.15 && l.z > -1 && l.y < DOOR_H + BOX_HALF) return true;
    }
    return false;
  }

  /** Horizontal distance from a point to the nearest endpoint opening in a room (for checkpoint stability). */
  distToNearestDoor(room: string, p: V3): number {
    let best = Infinity;
    for (const e of this.endpointsByRoom.get(room)!) {
      const l = toLocal(e, p);
      const dx = Math.max(0, Math.abs(l.x) - DOOR_W / 2);
      best = Math.min(best, Math.hypot(dx, l.z));
    }
    return best;
  }

  inZone(id: string): boolean {
    const z = this.zones.get(id);
    if (!z || z.room !== this.player.room) return false;
    const p = this.player.pos;
    return p.x >= z.box.min.x && p.x <= z.box.max.x && p.z >= z.box.min.z && p.z <= z.box.max.z &&
      p.y >= z.box.min.y - 0.1 && p.y <= z.box.max.y;
  }

  emit(e: GameEvent): void { this.events.push(e); }
}

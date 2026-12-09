import { expect } from 'vitest';
// @ts-expect-error plain ESM helper shared with the browser e2e scripts
import { Bot } from '../e2e/bot.mjs';
import { WALL_T } from '../src/core/math';
import { BOX_HALF, PLAYER_H, PLAYER_R } from '../src/core/types';
import type { World } from '../src/core/world';
import { SimDriver } from './simDriver';

export interface BotLike {
  goTo(x: number, z: number, o?: Record<string, unknown>): Promise<boolean>;
  through(id: string): Promise<string>;
  face(x: number, y: number, z: number): Promise<boolean>;
  idle(n?: number): Promise<void>;
  press(): Promise<void>;
  pickUp(id: string): Promise<void>;
  putDown(x: number, y: number, z: number): Promise<void>;
  dock(socket: string, x: number, y: number, z: number): Promise<void>;
  turnDial(id: string, x: number, y: number, z: number, mode: string): Promise<void>;
  waitFor(pred: (s: ReturnType<SimDriver['state']>) => boolean, what: string, timeout?: number): Promise<boolean>;
  expectFocus(kind: string): Promise<void>;
}

/** World-wide consistency rules that must hold after every single tick. */
export function checkInvariants(w: World): void {
  // Pairing is symmetric and exclusive.
  for (const [a, b] of w.pair) {
    expect(w.pair.get(b), `pair ${a}<->${b} must be symmetric`).toBe(a);
    expect(a).not.toBe(b);
  }
  // Every controlled endpoint is either paired by its controller's current mode or closed.
  for (const c of w.controllers.values()) {
    const st = w.ctrl.get(c.id)!;
    const active = new Set(c.modes.find((m) => m.id === st.mode)!.pairs.flat());
    for (const m of c.modes) for (const e of m.pairs.flat()) {
      expect(w.pair.has(e), `${e} in mode ${st.mode}`).toBe(active.has(e));
    }
  }
  // Exactly one authoritative instance of every box, in a real room, and "held" agrees on both sides.
  expect(w.boxes.size).toBe(w.carryDefs.size);
  let held = 0;
  for (const b of w.boxes.values()) {
    expect(w.rooms.has(b.room)).toBe(true);
    expect(Number.isFinite(b.pos.x + b.pos.y + b.pos.z)).toBe(true);
    if (b.phase === 'held') { held++; expect(w.player.held).toBe(b.id); }
  }
  expect(held).toBe(w.player.held ? 1 : 0);
  for (const s of w.socketDefs.values()) {
    const b = w.boxes.get(s.accepts)!;
    expect(b.phase === 'latched').toBe(w.latched.get(s.id));
    if (b.phase === 'latched') { expect(b.room).toBe(s.room); expect(Math.hypot(b.pos.x - s.pos.x, b.pos.z - s.pos.z)).toBeLessThan(1e-6); }
  }
  // The player is inside the room they are said to be in and not inside anything solid.
  const p = w.player, bounds = w.rooms.get(p.room)!.bounds;
  // (A doorway is cut through a 0.12 m wall, so a person in the opening is up to that far past the inner wall face.)
  const pad = WALL_T + 0.011;
  expect(p.pos.x).toBeGreaterThan(bounds.min.x - pad); expect(p.pos.x).toBeLessThan(bounds.max.x + pad);
  expect(p.pos.z).toBeGreaterThan(bounds.min.z - pad); expect(p.pos.z).toBeLessThan(bounds.max.z + pad);
  const region = { min: { x: p.pos.x - PLAYER_R, y: p.pos.y + 0.35, z: p.pos.z - PLAYER_R }, max: { x: p.pos.x + PLAYER_R, y: p.pos.y + PLAYER_H, z: p.pos.z + PLAYER_R } };
  for (const c of w.collidersNear(p.room, region)) {
    // Circle-vs-box penetration deeper than a centimetre would be a tunnelling bug.
    const cx = Math.max(c.min.x, Math.min(p.pos.x, c.max.x)), cz = Math.max(c.min.z, Math.min(p.pos.z, c.max.z));
    const d = Math.hypot(p.pos.x - cx, p.pos.z - cz);
    if (c.ref?.startsWith('box:') && w.boxes.get(c.ref.slice(4))!.phase !== 'latched') continue;   // a just-dropped box may overlap briefly
    expect(d, `player inside ${c.ref ?? 'collider'} in ${p.room} at ${p.pos.x.toFixed(2)},${p.pos.z.toFixed(2)}`).toBeGreaterThan(PLAYER_R - 0.011);
  }
  void BOX_HALF;
}

/** A sim driver + bot whose every tick is checked against the invariants. */
export function makeBot(opts: { invariants?: boolean; world?: World } = {}): { d: SimDriver; bot: BotLike; lines: string[] } {
  const d = new SimDriver(opts.world);
  const lines: string[] = [];
  if (opts.invariants) {
    const step = d.step.bind(d);
    d.step = (inp) => { step(inp); checkInvariants(d.world); };
  }
  const bot = new Bot(d, (s: string) => lines.push(s)) as BotLike;
  return { d, bot, lines };
}

/** Run a few idle ticks. */
export function ticks(d: SimDriver, n: number, inp: Partial<{ forward: boolean; dyaw: number; dpitch: number; interact: boolean }> = {}): void {
  for (let i = 0; i < n; i++) d.step({ forward: false, dyaw: 0, dpitch: 0, interact: false, ...inp });
}

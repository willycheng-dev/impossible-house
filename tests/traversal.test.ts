import { describe, expect, it } from 'vitest';
import { signedDist, toLocal, toWorld, v3, vdist, xfBetween, xfDir, xfPoint, xfYaw } from '../src/core/math';
import { WALK_SPEED, viewDir } from '../src/core/player';
import { type GameEvent, PLAYER_R, TICK, type TickInput } from '../src/core/types';
import { checkInvariants } from './helpers';
import { SimDriver } from './simDriver';

const idle: TickInput = { moveX: 0, moveY: 0, lookX: 0, lookY: 0, interact: false };

/** Put the player at a door-local position, looking along a door-local heading (0 = straight into the door). */
function placeAt(d: SimDriver, endpoint: string, lx: number, lz: number, headingOff = 0): void {
  const w = d.world, e = w.endpoints.get(endpoint)!;
  const p = toWorld(e, v3(lx, 0, lz));
  w.player = w.freshPlayer({ room: e.room, pos: v3(p.x, e.pos.y + 0.012, p.z), yaw: e.q * (Math.PI / 2) + headingOff });
}

function run(d: SimDriver, n: number, inp: Partial<TickInput>, each?: (events: GameEvent[]) => void): GameEvent[] {
  const all: GameEvent[] = [];
  for (let i = 0; i < n; i++) {
    const ev = d.sim.step({ ...idle, ...inp });
    checkInvariants(d.world);
    all.push(...ev); each?.(ev);
  }
  return all;
}

describe('walking through a doorway', () => {
  it('heading 0 at a door really does walk into it (convention check)', () => {
    const d = new SimDriver();
    placeAt(d, 'court.entry', 0, 2);
    const f = viewDir(d.world.player.yaw, 0);
    expect(f.z).toBeCloseTo(-1, 9);          // court.entry faces +Z, so "into the door" is -Z
  });

  it('frontal: one continuous step, nothing lost, nothing gained', () => {
    const d = new SimDriver(), w = d.world;
    placeAt(d, 'court.entry', 0, 1.2);
    const a = w.endpoints.get('court.entry')!, b = w.endpoints.get('hall.entry')!, T = xfBetween(a, b);
    let crossed = false;
    for (let i = 0; i < 200 && !crossed; i++) {
      const before = { pos: { ...w.player.pos }, yaw: w.player.yaw, vel: { ...w.player.vel } };
      const ev = d.sim.step({ ...idle, moveY: 1 });
      checkInvariants(w);
      if (ev.some((e) => e.type === 'portal')) {
        crossed = true;
        expect(w.player.room).toBe('hall');
        // The whole tick's displacement is still there, just expressed in the new room.
        const expected = xfPoint(T, { x: before.pos.x + w.player.vel.x * 0, y: before.pos.y, z: before.pos.z });
        const moved = vdist(expected, w.player.pos);
        expect(moved).toBeGreaterThan(WALK_SPEED * TICK * 0.9);
        expect(moved).toBeLessThan(WALK_SPEED * TICK * 1.1);
        // The interpolation origin was moved through the same transform, so rendering cannot jump.
        expect(vdist(w.player.prevPos, expected)).toBeLessThan(1e-9);
        // Heading and velocity turn with the same transform; speed is unchanged.
        expect(Math.cos(w.player.yaw)).toBeCloseTo(Math.cos(xfYaw(T, before.yaw)), 9);
        expect(Math.sin(w.player.yaw)).toBeCloseTo(Math.sin(xfYaw(T, before.yaw)), 9);
        expect(Math.hypot(w.player.vel.x, w.player.vel.z)).toBeCloseTo(Math.hypot(before.vel.x, before.vel.z), 1);
        const vd = xfDir(T, before.vel);
        expect(w.player.vel.x * vd.x + w.player.vel.z * vd.z).toBeGreaterThan(0.99 * WALK_SPEED * Math.hypot(vd.x, vd.z));
        // Now on the room side of the partner door, by less than one step.
        const sd = signedDist(b, w.player.pos);
        expect(sd).toBeGreaterThan(0);
        expect(sd).toBeLessThan(WALK_SPEED * TICK + 1e-6);
      }
    }
    expect(crossed).toBe(true);
  });

  it('oblique approach crosses once and comes out at the mirrored offset', () => {
    const d = new SimDriver(), w = d.world;
    placeAt(d, 'court.entry', 0.75, 1.3, 0.5);        // 0.75 m to one side, walking in at ~29°
    const start = w.player.yaw;
    const ev = run(d, 90, { moveY: 1 });
    expect(ev.filter((e) => e.type === 'portal')).toHaveLength(1);
    expect(w.player.room).toBe('hall');
    expect(w.player.yaw - start).toBeCloseTo(xfBetween(w.endpoints.get('court.entry')!, w.endpoints.get('hall.entry')!).q * Math.PI / 2, 9);
  });

  it('walking backwards through the door works the same', () => {
    const d = new SimDriver(), w = d.world;
    placeAt(d, 'court.entry', 0, 1.0, Math.PI);       // back to the door
    const ev = run(d, 80, { moveY: -1 });
    expect(ev.filter((e) => e.type === 'portal')).toHaveLength(1);
    expect(w.player.room).toBe('hall');
    // Still facing back toward the door they came through.
    const f = viewDir(w.player.yaw, 0), n = toWorld({ pos: v3(), q: w.endpoints.get('hall.entry')!.q }, v3(0, 0, 1));
    expect(f.x * n.x + f.z * n.z).toBeLessThan(-0.99);
  });

  it('strafing diagonally through works and never ends up inside a jamb', () => {
    const d = new SimDriver(), w = d.world;
    placeAt(d, 'court.entry', -0.9, 0.9, 0);
    const ev = run(d, 120, { moveY: 1, moveX: 1 });
    // Either slid along the far jamb and stayed, or went through: both are fine, tunnelling is not (checked per tick).
    expect(ev.filter((e) => e.type === 'portal').length).toBeLessThanOrEqual(1);
    expect(['court', 'hall']).toContain(w.player.room);
  });

  it('stepping in and straight back out returns to the same place', () => {
    const d = new SimDriver(), w = d.world;
    placeAt(d, 'court.entry', 0.2, 0.5);
    const home = { ...w.player.pos };
    let ev = run(d, 22, { moveY: 1 });
    expect(w.player.room).toBe('hall');
    ev = ev.concat(run(d, 60, { moveY: -1 }));
    expect(w.player.room).toBe('court');
    expect(ev.filter((e) => e.type === 'portal')).toHaveLength(2);
    expect(Math.abs(w.player.pos.x - home.x)).toBeLessThan(0.02);
  });

  it('standing on the threshold does not flicker between rooms', () => {
    const d = new SimDriver(), w = d.world;
    placeAt(d, 'court.entry', 0, 0.3);
    let n = 0;
    // Tap forward until just across, then stand still, then nudge back and forth with tiny inputs.
    for (let i = 0; i < 400; i++) {
      const ev = d.sim.step({ ...idle, moveY: i < 12 ? 1 : i % 40 < 3 ? 0.4 : i % 40 > 36 ? -0.4 : 0 });
      checkInvariants(w);
      n += ev.filter((e) => e.type === 'portal').length;
    }
    expect(n).toBeLessThanOrEqual(21);               // at most one room change per deliberate nudge
    expect(Number.isFinite(w.player.pos.x + w.player.pos.z)).toBe(true);
  });

  it('a wall next to the door is still a wall', () => {
    const d = new SimDriver(), w = d.world;
    placeAt(d, 'court.entry', 1.3, 1.5);              // 1.3 m off-centre: house wall, not opening
    const ev = run(d, 120, { moveY: 1 });
    expect(ev.some((e) => e.type === 'portal')).toBe(false);
    expect(w.player.room).toBe('court');
    const l = toLocal(w.endpoints.get('court.entry')!, w.player.pos);
    expect(l.z).toBeGreaterThan(PLAYER_R + 0.1);      // stopped at the wall face (0.12 m thick) and not beyond
  });

  it('an unpaired (closed) door cannot be walked through', () => {
    const d = new SimDriver(), w = d.world;
    expect(w.pair.has('court.home')).toBe(false);
    placeAt(d, 'court.home', 0, 1.5);
    const ev = run(d, 120, { moveY: 1 });
    expect(ev.some((e) => e.type === 'portal')).toBe(false);
    expect(w.player.room).toBe('court');
    expect(toLocal(w.endpoints.get('court.home')!, w.player.pos).z).toBeGreaterThan(PLAYER_R - 0.01);
  });

  it('a 90° pair turns the walker by exactly the door-to-door angle', () => {
    const d = new SimDriver(), w = d.world;
    placeAt(d, 'm3.left', 0.15, 1.2, -0.2);
    const a = w.endpoints.get('m3.left')!, b = w.endpoints.get('s3.a')!, T = xfBetween(a, b);
    expect(T.q % 2).toBe(1);                           // really a quarter-turn pairing
    const before = viewDir(w.player.yaw, 0);
    const ev = run(d, 80, { moveY: 1 });
    expect(ev.filter((e) => e.type === 'portal')).toHaveLength(1);
    expect(w.player.room).toBe('s3');
    const after = viewDir(w.player.yaw, 0), want = xfDir(T, before);
    expect(after.x).toBeCloseTo(want.x, 9); expect(after.z).toBeCloseTo(want.z, 9);
    // Walking into the door means walking away from the partner door: along its normal.
    expect(signedDist(b, w.player.pos)).toBeGreaterThan(0.3);
  });

  it('every fixed doorway in the game can be walked both ways', () => {
    const d = new SimDriver(), w = d.world;
    for (const [a, b] of w.def.fixedPairs) {
      for (const [from, to] of [[a, b], [b, a]] as const) {
        if (w.gateDefs.size && (from === 's3.exit' || from === 'tg4.exit' || from === 'g5.exit')) continue;   // behind closed gates until solved
        placeAt(d, from, 0, 0.9);
        const ev = run(d, 60, { moveY: 1 });
        expect(ev.filter((e) => e.type === 'portal'), `${from} -> ${to}`).toHaveLength(1);
        expect(w.player.room).toBe(w.endpoints.get(to)!.room);
      }
    }
  });
});

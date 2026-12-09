import { describe, expect, it } from 'vitest';
import { toWorld, v3 } from '../src/core/math';
import { SHUTTER_TIME, requestSwitch } from '../src/core/routing';
import { TICK } from '../src/core/types';
// @ts-expect-error plain ESM helper shared with the browser e2e scripts
import { chapter1, chapter2, chapter3 } from '../e2e/route.mjs';
import { checkInvariants, makeBot, ticks } from './helpers';
import { SimDriver } from './simDriver';

const pairsOf = (d: SimDriver) => JSON.stringify([...d.world.pair].sort());

describe('routing controller transactions', () => {
  it('switches both directions of every affected pairing in the same tick', () => {
    const d = new SimDriver(), w = d.world;
    expect(w.pair.get('m4.door')).toBe('tg4.door');
    expect(w.pair.get('tg4.door')).toBe('m4.door');
    expect(w.pair.has('st4.door')).toBe(false);
    expect(requestSwitch(w, 'knob4')).toBe(true);
    const before = pairsOf(d);
    let commits = 0;
    for (let i = 0; i < 80; i++) {
      const prev = pairsOf(d);
      ticks(d, 1);
      checkInvariants(w);                      // symmetric + exclusive on every tick, including the commit tick
      const now = pairsOf(d);
      if (now !== prev) {
        commits++;
        expect(prev).toBe(before);             // nothing changed before the commit…
        expect(w.pair.get('m4.door')).toBe('st4.door');
        expect(w.pair.get('st4.door')).toBe('m4.door');
        expect(w.pair.has('tg4.door')).toBe(false);          // …and the old far end is closed, not left one-way
      }
      if (w.ctrl.get('knob4')!.phase !== 'idle') {
        // While the shutters move nothing can pass either way through any affected door.
        for (const e of ['m4.door', 'tg4.door', 'st4.door']) expect(w.isPassable(e)).toBe(false);
      }
    }
    expect(commits).toBe(1);
    expect(w.ctrl.get('knob4')).toMatchObject({ mode: 'storage', phase: 'idle' });
    expect(w.isPassable('m4.door')).toBe(true);
    expect(w.isPassable('tg4.door')).toBe(false);
  });

  it('ignores rapid repeated requests while a switch is in progress', () => {
    const d = new SimDriver(), w = d.world;
    let accepted = 0;
    const events: string[] = [];
    for (let i = 0; i < Math.ceil((2 * SHUTTER_TIME) / TICK) + 5; i++) {
      if (i < 30 && requestSwitch(w, 'knob4')) accepted++;
      ticks(d, 1);
      events.push(...d.events.splice(0).map((e) => e.type));
    }
    expect(accepted).toBe(1);
    expect(events.filter((e) => e === 'knobSwitched')).toHaveLength(1);
    expect(w.ctrl.get('knob4')!.mode).toBe('storage');
  });

  it('refuses to switch while the player stands in an affected doorway, and changes nothing', () => {
    const d = new SimDriver(), w = d.world;
    for (const door of ['m4.door', 'tg4.door', 'st4.door']) {
      const e = w.endpoints.get(door)!, p = toWorld(e, v3(0.1, 0, 0.25));
      w.player = w.freshPlayer({ room: e.room, pos: v3(p.x, 0.012, p.z), yaw: 0 });
      const before = pairsOf(d);
      w.events = [];
      expect(requestSwitch(w, 'knob4'), door).toBe(false);
      expect(w.events).toContainEqual({ type: 'knobBlocked', id: 'knob4', reason: 'threshold' });
      ticks(d, 60);
      expect(pairsOf(d)).toBe(before);
      expect(w.ctrl.get('knob4')!.mode).toBe('target');
    }
  });

  it('refuses to switch while a box rests in an affected doorway', () => {
    const d = new SimDriver(), w = d.world;
    const e = w.endpoints.get('m4.door')!, b = w.boxes.get('box4')!, p = toWorld(e, v3(0, 0.2, 0.2));
    b.room = 'm4'; b.pos = p; b.prevPos = { ...p };
    w.player = w.freshPlayer({ room: 'm4', pos: v3(-2, 0.012, 3), yaw: 0 });
    ticks(d, 30);
    w.events = [];
    expect(requestSwitch(w, 'knob4')).toBe(false);
    expect(w.events).toContainEqual({ type: 'knobBlocked', id: 'knob4', reason: 'threshold' });
  });

  it('a rejected pairing transaction leaves the old pairing fully intact', () => {
    const d = new SimDriver(), w = d.world;
    const before = pairsOf(d), version = w.pairVersion;
    expect(() => w.applyPairs([['m4.door', 'tg4.door']], [['m4.door', 'court.entry']])).toThrow(/already paired/);
    expect(() => w.applyPairs([['m4.door', 'st4.door']], [])).toThrow(/not active/);
    expect(() => w.applyPairs([], [['m4.door', 'm4.door']])).toThrow();
    expect(() => w.applyPairs([], [['nope', 'st4.door']])).toThrow(/unknown/);
    expect(pairsOf(d)).toBe(before);
    expect(w.pairVersion).toBe(version);
  });

  it('keeps the way home locked until chapter 5 is finished, then opens it for good', () => {
    const d = new SimDriver(), w = d.world;
    w.events = [];
    expect(requestSwitch(w, 'home')).toBe(false);
    expect(w.events).toContainEqual({ type: 'knobBlocked', id: 'home', reason: 'locked' });
    expect(w.pair.has('hall.home')).toBe(false);
    w.progress.completed[5] = true;
    expect(requestSwitch(w, 'home')).toBe(true);
    ticks(d, 80);
    expect(w.pair.get('hall.home')).toBe('court.home');
    expect(w.pair.get('court.home')).toBe('hall.home');
    expect(w.progress.homeOperated).toBe(true);
    w.events = [];
    expect(requestSwitch(w, 'home')).toBe(false);               // it does not close again
    expect(w.pair.get('hall.home')).toBe('court.home');
  });

  it('the dial cannot be turned with the box in hand (played with ordinary inputs)', async () => {
    const { d, bot } = makeBot();
    await chapter1(bot, { wanderBack: false }); await chapter2(bot); await chapter3(bot);
    await bot.goTo(1.6, -2.8);
    await bot.turnDial('knob4', 1.6, 1.25, -3.93, 'storage');
    await bot.through('m4.door');
    await bot.goTo(0, -2.5);
    await bot.pickUp('box4');
    await bot.through('st4.door');
    await bot.goTo(1.6, -2.4);
    await bot.face(1.6, 1.25, -3.93);
    await bot.idle(20);
    const s = d.state();
    expect(s.focus).toMatchObject({ kind: 'drop', knob: 'knob4' });
    d.events.length = 0;
    await bot.press();
    await bot.idle(60);
    // The press puts the box down (that is what the prompt offers); the dial itself has not moved.
    expect(d.state().ctrl.knob4).toEqual({ mode: 'storage', phase: 'idle' });
    expect(d.events.some((e) => e.type === 'knobStart' || e.type === 'knobSwitched')).toBe(false);
  });
});

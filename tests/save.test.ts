import { describe, expect, it } from 'vitest';
import { CONTENT_VERSION, SCHEMA_VERSION, type SaveData, parseSave, restore, restoreSalvaged, snapshot } from '../src/core/save';
import { activeChapter } from '../src/core/chapters';
import { World } from '../src/core/world';
import { buildWorldDef } from '../src/levels';
// @ts-expect-error plain ESM helper shared with the browser e2e scripts
import { chapter1, chapter2, chapter3, chapter4, chapter5, chapter6, fullRoute } from '../e2e/route.mjs';
import { checkInvariants, makeBot } from './helpers';

const fresh = () => new World(buildWorldDef());
const view = (w: World) => JSON.stringify(snapshot(w, 't', activeChapter(w)), (k, v) => (k === 'savedAtTick' ? 0 : v));

describe('saving and loading', () => {
  it('every checkpoint written during a full playthrough restores to exactly the same world', async () => {
    const { d, bot } = makeBot();
    const saves: SaveData[] = [];
    d.sim.onCheckpoint = (s) => saves.push(JSON.parse(JSON.stringify(s)) as SaveData);
    await fullRoute(bot);
    expect(saves.length).toBeGreaterThan(20);
    for (const s of saves) {
      expect(s.schemaVersion).toBe(SCHEMA_VERSION);
      expect(s.contentVersion).toBe(CONTENT_VERSION);
      const res = parseSave(JSON.stringify(s), d.world);
      expect(res.ok).toBe(true);
      if (!res.ok) continue;
      // Checkpoints are only taken at calm moments: nothing in hand, nobody in a doorway.
      for (const b of Object.values(s.boxes)) expect(['free', 'latched']).toContain(b.phase);
      const w = fresh();
      restore(w, res.data);
      checkInvariants(w);
      const again = JSON.parse(view(w)) as SaveData, orig = JSON.parse(JSON.stringify(s, (k, v) => (k === 'savedAtTick' ? 0 : v))) as SaveData;
      expect({ ...again, build: '' }).toEqual({ ...orig, build: '' });
      expect(w.distToNearestDoor(w.player.room, w.player.pos)).toBeGreaterThanOrEqual(0.75);
    }
    // Chapter numbers in the saves only ever go forward.
    const chapters = saves.map((s) => s.chapter);
    expect([...chapters].sort((a, b) => a - b)).toEqual(chapters);
  }, 60000);

  it('the game can be finished from a save made in the middle of chapter 4 and of chapter 5', async () => {
    for (const stopAfter of [3, 4]) {
      const { d, bot } = makeBot();
      const routes = [chapter1, chapter2, chapter3, chapter4, chapter5, chapter6];
      for (let i = 0; i < stopAfter; i++) await routes[i](bot);
      // Fiddle with the next chapter first so the save is not a pristine start: flip its dial.
      await bot.goTo(1.6, -2.8);
      await bot.turnDial(stopAfter === 3 ? 'knob4' : 'alpha', 1.6, 1.25, -3.93, stopAfter === 3 ? 'storage' : 'relay');
      await bot.goTo(-2, 2.6);
      await bot.idle(30);
      const json = JSON.stringify(d.sim.checkpoint);
      const w = fresh(), res = parseSave(json, w);
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      restore(w, res.data);
      expect(w.ctrl.get(stopAfter === 3 ? 'knob4' : 'alpha')!.mode).toBe(stopAfter === 3 ? 'storage' : 'relay');
      const again = makeBot({ world: w, invariants: true });
      // Put the dial back the ordinary way, then play on to the end.
      await again.bot.goTo(1.6, -2.8);
      await again.bot.turnDial(stopAfter === 3 ? 'knob4' : 'alpha', 1.6, 1.25, -3.93, stopAfter === 3 ? 'target' : 'pickup');
      await again.bot.goTo(-2, 3);
      for (let i = stopAfter; i < 6; i++) await routes[i](again.bot);
      expect(again.d.state().completed.slice(1)).toEqual([true, true, true, true, true, true]);
    }
  }, 60000);

  it('never throws on damaged data and reports what kind of problem it is', () => {
    const w = fresh();
    const good = snapshot(w, 't', 1);
    expect(parseSave(null, w)).toEqual({ ok: false, reason: 'empty' });
    expect(parseSave('', w)).toEqual({ ok: false, reason: 'empty' });
    for (const junk of ['{', 'null', '42', '"text"', '[]', '{"schemaVersion":"1"}', '{"a":1}']) {
      const r = parseSave(junk, w);
      expect(r.ok, junk).toBe(false);
      if (!r.ok) expect(r.reason).toBe('corrupt');
    }
    const broken: ((d: SaveData) => void)[] = [
      (d) => { d.player.room = 'atlantis'; },
      (d) => { d.player.pos.x = Number.NaN; },
      (d) => { d.player.pos = { x: 9999, y: 0, z: 0 }; },                      // outside every room
      (d) => { delete (d.boxes as Record<string, unknown>).box4; },
      (d) => { d.boxes.box3!.phase = 'vanished' as never; },
      (d) => { d.boxes.box5!.pos.y = -500; },
      (d) => { d.controllers.alpha = 'sideways'; },
      (d) => { d.sockets.socket3 = true; },                                     // socket latched but its box is not there
      (d) => { d.boxes.box4!.phase = 'latched'; },                              // box latched but its socket is not
      (d) => { (d as { progress: unknown }).progress = null; },
      (d) => { (d.sockets as Record<string, unknown>).socket5 = 'yes'; },
    ];
    for (const [i, f] of broken.entries()) {
      const d = JSON.parse(JSON.stringify(good)) as SaveData;
      f(d);
      let r!: ReturnType<typeof parseSave>;
      expect(() => { r = parseSave(JSON.stringify(d), w); }, `case ${i}`).not.toThrow();
      expect(r.ok, `case ${i}`).toBe(false);
    }
  });

  it('an older or newer save format is not loaded as if it were current, but finished chapters are kept', () => {
    const w = fresh();
    const old = snapshot(w, 'old', 3) as SaveData & { schemaVersion: number };
    old.progress.completed = [false, true, true, false, false, false, false];
    for (const v of [0, SCHEMA_VERSION + 1]) {
      const r = parseSave(JSON.stringify({ ...old, schemaVersion: v }), w);
      expect(r).toMatchObject({ ok: false, reason: 'incompatible', salvaged: [false, true, true, false, false, false, false] });
    }
    const r = parseSave(JSON.stringify({ ...old, contentVersion: CONTENT_VERSION + 1 }), w);
    expect(r).toMatchObject({ ok: false, reason: 'incompatible' });
    restoreSalvaged(w, [false, true, true, false, false, false, false]);
    checkInvariants(w);
    expect(w.progress.completed.slice(1)).toEqual([true, true, false, false, false, false]);
    expect(activeChapter(w)).toBe(3);
  });

  it('salvaged progress is a consistent, playable world: solved rooms are solved, the next chapter is completable', async () => {
    const w = fresh();
    restoreSalvaged(w, [false, true, true, true, true, false, false]);
    checkInvariants(w);
    expect(w.latched.get('socket3')).toBe(true);
    expect(w.latched.get('socket4')).toBe(true);
    expect(w.latched.get('socket5')).toBe(false);
    expect(w.gateOpen.get('gate3')).toBe(1);
    expect(w.gateOpen.get('gate4')).toBe(1);
    expect(w.player.room).toBe('h5');
    // A gap in the list is not trusted: chapters must be an unbroken run.
    const g = fresh();
    restoreSalvaged(g, [false, true, false, true, true, true, true]);
    expect(g.progress.completed.slice(1)).toEqual([true, false, false, false, false, false]);
    const { d, bot } = makeBot({ world: w, invariants: true });
    await chapter5(bot); await chapter6(bot);
    expect(d.state().completed.slice(1)).toEqual([true, true, true, true, true, true]);
  }, 30000);

  it('resetting one chapter leaves the others exactly as they were', async () => {
    const { d, bot } = makeBot();
    await chapter1(bot, { wanderBack: false }); await chapter2(bot); await chapter3(bot);
    const w = d.world;
    const before3 = JSON.stringify([w.boxes.get('box3'), w.latched.get('socket3'), w.gateOpen.get('gate3')]);
    await bot.goTo(1.6, -2.8);
    await bot.turnDial('knob4', 1.6, 1.25, -3.93, 'storage');
    w.resetChapter(4);
    expect(w.ctrl.get('knob4')!.mode).toBe('target');
    expect(w.pair.get('m4.door')).toBe('tg4.door');
    expect(JSON.stringify([w.boxes.get('box3'), w.latched.get('socket3'), w.gateOpen.get('gate3')])).toBe(before3);
    expect(w.progress.completed.slice(1, 4)).toEqual([true, true, true]);
    checkInvariants(w);
    // Replaying a finished chapter resets its puzzle but does not take the completion away.
    w.resetChapter(3);
    expect(w.progress.completed[3]).toBe(true);
    expect(w.latched.get('socket3')).toBe(false);
    expect(w.gateOpen.get('gate3')).toBe(0);
    expect(w.player.room).toBe('m3');
    checkInvariants(w);
    await chapter3(bot);
    expect(w.latched.get('socket3')).toBe(true);
  }, 30000);
});

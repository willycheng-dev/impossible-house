import { describe, expect, it } from 'vitest';
import { buildWorldDef } from '../src/levels';
// @ts-expect-error plain ESM helper shared with the browser e2e scripts
import { chapter5, chapter5AfterDock, chapter5FromHolding, chapter6 } from '../e2e/route.mjs';
import { World } from '../src/core/world';
import { type BotLike, makeBot } from './helpers';
import type { SimDriver } from './simDriver';

/** A world at the start of chapter 5 (chapters 1-4 finished the proper way are covered by the playthrough tests). */
function atChapter5(): { d: SimDriver; bot: BotLike; lines: string[] } {
  const w = new World(buildWorldDef());
  for (let n = 1; n <= 4; n++) w.progress.completed[n] = true;
  w.progress.enteredHall = true;
  w.resetChapter(5);
  return makeBot({ invariants: true, world: w });
}
const ALPHA = [1.6, 1.25, -3.93] as const, BETA = [3.43, 1.25, -1.6] as const;
const alpha = (bot: BotLike, to: string) => bot.goTo(1.6, -2.8).then(() => bot.turnDial('alpha', ...ALPHA, to));
const beta = (bot: BotLike, to: string) => bot.goTo(2.5, -1.6).then(() => bot.turnDial('beta', ...BETA, to));
const done = (d: SimDriver) => d.state().completed[5];
const blocked = async (p: Promise<unknown>) => { await expect(p).rejects.toThrow(/timed out/); };

describe('chapter 5 — Fold a Path', () => {
  it('starts in the documented configuration', () => {
    const { d } = atChapter5();
    const w = d.world;
    expect(w.ctrl.get('alpha')!.mode).toBe('pickup');
    expect(w.ctrl.get('beta')!.mode).toBe('exit');
    expect(w.pair.get('h5.a')).toBe('s5.a');
    expect(w.pair.get('p5.b')).toBe('g5.a');
    expect(w.pair.has('p5.a')).toBe(false);
    expect(w.pair.has('s5.b')).toBe(false);
    expect(w.boxes.get('box5')).toMatchObject({ room: 's5', phase: 'free' });
  });

  it('standard route', async () => {
    const { d, bot } = atChapter5();
    await chapter5(bot);
    expect(done(d)).toBe(true);
    expect(d.state().room).toBe('hall');
  }, 30000);

  it('visiting the exit room first only shows a closed gate; the puzzle is still solvable', async () => {
    const { d, bot } = atChapter5();
    await alpha(bot, 'relay');
    await bot.through('h5.a');
    await bot.goTo(2.2, 0);
    await bot.through('p5.b');
    expect(d.state().room).toBe('g5');
    await blocked(bot.goTo(0, -4.6, { timeout: 240 }));           // the gate really is shut
    expect(d.state().gates.gate5).toBe(0);
    expect(done(d)).toBe(false);
    await bot.through('g5.a');
    await bot.goTo(0, 2);
    await bot.through('p5.a');
    await alpha(bot, 'pickup');
    await chapter5(bot);
    expect(done(d)).toBe(true);
  }, 30000);

  it('setting both dials before fetching the box leads to the wrong side of the glass, not a dead end', async () => {
    const { d, bot } = atChapter5();
    await alpha(bot, 'relay');
    await bot.through('h5.a');
    await beta(bot, 'socket');
    await bot.goTo(2.2, 0);
    await bot.through('p5.b');
    expect(d.state().room).toBe('s5');
    await blocked(bot.goTo(-2.4, -0.7, { timeout: 240 }));         // glass between the pedestal side and the box
    expect(d.state().pos.x).toBeGreaterThan(0.2);
    expect(d.state().focus.kind).not.toBe('pickup');
    await bot.goTo(3.2, 0);
    await bot.through('s5.b');
    await beta(bot, 'exit');
    await bot.goTo(0, 2);
    await bot.through('p5.a');
    await alpha(bot, 'pickup');
    await chapter5(bot);
    expect(done(d)).toBe(true);
  }, 30000);

  it('a box left behind in the display room can always be fetched again', async () => {
    const { d, bot } = atChapter5();
    await bot.through('h5.a');
    await bot.goTo(-2.4, -0.7);
    await bot.pickUp('box5');
    await bot.goTo(-1.9, 0.6);
    await bot.putDown(-1.0, 0.1, 1.0);                             // on the floor, away from the door
    await bot.goTo(-2.4, 0.9);
    await bot.through('s5.a');
    await alpha(bot, 'relay');                                    // the way back to the box is now closed
    expect(d.world.pair.has('s5.a')).toBe(false);
    await bot.through('h5.a');
    expect(d.state().room).toBe('p5');
    await bot.goTo(0, 2);
    await bot.through('p5.a');
    await alpha(bot, 'pickup');
    await bot.through('h5.a');
    const b = d.state().boxes.box5!;
    await bot.goTo(b.pos.x - 0.75, b.pos.z - 0.75);
    await bot.pickUp('box5');
    await bot.goTo(-2.4, 0.6);
    await chapter5FromHolding(bot);
    expect(done(d)).toBe(true);
  }, 30000);

  it('turning the dials after the box is latched changes routes only; the pedestal and gate stay solved', async () => {
    const { d, bot } = atChapter5();
    await bot.through('h5.a');
    await bot.goTo(-2.4, -0.7);
    await bot.pickUp('box5');
    await bot.through('s5.a');
    await bot.goTo(2.9, -1.4);
    await bot.putDown(2.9, 0.95, -2.5);
    await alpha(bot, 'relay');
    await bot.goTo(2.9, -1.4);
    await bot.pickUp('box5');
    await bot.through('h5.a');
    await bot.goTo(2.5, -1.3);
    await bot.putDown(2.5, 0.95, -2.4);
    await beta(bot, 'socket');
    await bot.goTo(2.5, -1.3);
    await bot.pickUp('box5');
    await bot.goTo(2.2, 0);
    await bot.through('p5.b');
    await bot.goTo(3.2, -0.9);
    await bot.dock('socket5', 2.2, 0.95, -1.5);
    await bot.waitFor((s) => s.gates.gate5 >= 1, 'gate open', 240);
    await bot.through('s5.b');
    for (const m of ['exit', 'socket', 'exit', 'socket']) await beta(bot, m);
    await bot.goTo(0, 2);
    await bot.through('p5.a');
    for (const m of ['pickup', 'relay', 'pickup']) await alpha(bot, m);
    // The latched box cannot be taken again and nothing has un-solved itself.
    await bot.through('h5.a');
    expect(d.state().room).toBe('s5');
    expect(d.state().latched.socket5).toBe(true);
    expect(d.state().boxes.box5!.phase).toBe('latched');
    expect(d.state().gates.gate5).toBe(1);
    await bot.through('s5.a');
    await alpha(bot, 'relay');
    await bot.through('h5.a');
    await bot.goTo(2.2, 0);
    await bot.through('p5.b');                                    // beta is on "socket": pedestal side again
    expect(d.state().room).toBe('s5');
    await chapter5AfterDock(bot);
    expect(done(d)).toBe(true);
    // …and the way home (chapter 6) works from here.
    await chapter6(bot);
    expect(d.state().completed[6]).toBe(true);
    expect(d.events.filter((e) => e.type === 'ending')).toHaveLength(1);
  }, 60000);

  it('resetting the chapter from a tangled state restores a solvable start and keeps earlier progress', async () => {
    const { d, bot } = atChapter5();
    await bot.through('h5.a');
    await bot.goTo(-2.4, -0.7);
    await bot.pickUp('box5');
    await bot.through('s5.a');
    await bot.goTo(2.9, -1.4);
    await bot.putDown(2.9, 0.95, -2.5);
    await alpha(bot, 'relay');
    await bot.through('h5.a');
    d.world.resetChapter(5);
    expect(d.state().completed.slice(1, 5)).toEqual([true, true, true, true]);
    expect(d.state().ctrl).toMatchObject({ alpha: { mode: 'pickup' }, beta: { mode: 'exit' } });
    expect(d.state().boxes.box5).toMatchObject({ room: 's5', phase: 'free' });
    expect(d.state().room).toBe('h5');
    await chapter5(bot);
    expect(done(d)).toBe(true);
  }, 30000);
});

/**
 * Exhaustive check on the chapter's logic, built from the real level data:
 * every state the player can reach (where they are, where the box is, both
 * dials, latched or not) still has a way to the exit. So no sequence of
 * ordinary actions needs the reset button.
 */
describe('chapter 5 has no dead ends (state-space search over the real routing data)', () => {
  const def = buildWorldDef();
  const ctrl = (id: string) => def.controllers.find((c) => c.id === id)!;
  // Walkable areas. The display room and the exit room are each split in two (glass wall / gate).
  const zoneOf: Record<string, string> = { 'h5.in': 'H', 'h5.a': 'H', 'p5.a': 'P', 'p5.b': 'P', 's5.a': 'Sbox', 's5.b': 'Sped', 'g5.a': 'Gin', 'g5.exit': 'Gout' };
  type S = { at: string; box: string; a: string; b: string };            // box: zone | 'hand' | 'latched'
  const key = (s: S) => `${s.at}|${s.box}|${s.a}|${s.b}`;
  const pairs = (s: S) => [...ctrl('alpha').modes.find((m) => m.id === s.a)!.pairs, ...ctrl('beta').modes.find((m) => m.id === s.b)!.pairs];

  function moves(s: S): S[] {
    const out: S[] = [];
    for (const [x, y] of pairs(s)) for (const [from, to] of [[x, y], [y, x]] as const) {
      if (zoneOf[from] === s.at) out.push({ ...s, at: zoneOf[to]! });      // walk through (the held box comes along)
    }
    if (s.at === 'Gin' && s.box === 'latched') out.push({ ...s, at: 'Gout' });   // gate opens only when latched
    if (s.at === 'Gout') out.push({ ...s, at: 'Gin' });
    if (s.box === s.at) out.push({ ...s, box: 'hand' });                  // pick up
    if (s.box === 'hand') {
      out.push({ ...s, box: s.at });                                      // put down
      if (s.at === 'Sped') out.push({ ...s, box: 'latched' });            // dock
    }
    if (s.box !== 'hand') {                                               // dials need free hands
      if (s.at === 'H') for (const m of ctrl('alpha').modes) if (m.id !== s.a) out.push({ ...s, a: m.id });
      if (s.at === 'P') for (const m of ctrl('beta').modes) if (m.id !== s.b) out.push({ ...s, b: m.id });
    }
    return out;
  }

  it('the level data matches the model assumptions', () => {
    expect(ctrl('alpha').room).toBe('h5');
    expect(ctrl('beta').room).toBe('p5');
    expect(def.carryables.find((c) => c.id === 'box5')!.room).toBe('s5');
    expect(def.sockets.find((s) => s.id === 'socket5')).toMatchObject({ room: 's5', accepts: 'box5' });
    expect(def.gates.find((g) => g.id === 'gate5')).toMatchObject({ room: 'g5', socket: 'socket5' });
    expect(def.carryables.find((c) => c.id === 'box5')!.pos.x).toBeLessThan(0);     // box side of the glass
    expect(def.sockets.find((s) => s.id === 'socket5')!.pos.x).toBeGreaterThan(0);  // pedestal side
  });

  it('from every reachable state the exit can still be reached', () => {
    const start: S = { at: 'H', box: 'Sbox', a: ctrl('alpha').initial, b: ctrl('beta').initial };
    const seen = new Map<string, S>([[key(start), start]]);
    const queue = [start];
    while (queue.length) for (const n of moves(queue.shift()!)) if (!seen.has(key(n))) { seen.set(key(n), n); queue.push(n); }
    const canFinish = (from: S): boolean => {
      const v = new Set([key(from)]), q = [from];
      while (q.length) {
        const s = q.shift()!;
        if (s.at === 'Gout') return true;
        for (const n of moves(s)) if (!v.has(key(n))) { v.add(key(n)); q.push(n); }
      }
      return false;
    };
    const stuck = [...seen.values()].filter((s) => !canFinish(s)).map(key);
    expect(seen.size).toBeGreaterThan(40);
    expect(stuck).toEqual([]);
    // The shortest solution needs both dials and the relay room: it is a real multi-step puzzle.
    const dist = new Map<string, number>([[key(start), 0]]), q = [start];
    let best = Infinity;
    while (q.length) { const s = q.shift()!; if (s.at === 'Gout') { best = dist.get(key(s))!; break; } for (const n of moves(s)) if (!dist.has(key(n))) { dist.set(key(n), dist.get(key(s))! + 1); q.push(n); } }
    expect(best).toBeGreaterThanOrEqual(14);
  });
});

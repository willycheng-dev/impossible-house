import { describe, expect, it } from 'vitest';
import { recoverBox } from '../src/core/carry';
import { signedDist, toLocal } from '../src/core/math';
import { BOX_HALF } from '../src/core/types';
// @ts-expect-error plain ESM helper shared with the browser e2e scripts
import { chapter1, chapter2, fullRoute } from '../e2e/route.mjs';
import { checkInvariants, makeBot, ticks } from './helpers';

describe('the one authoritative box', () => {
  it('stays unique and consistent on every tick of a complete playthrough', async () => {
    const { d, bot, lines } = makeBot({ invariants: true });
    try { await fullRoute(bot, (s: string) => lines.push(s)); } catch (e) { console.log(lines.join('\n')); throw e; }
    expect(d.state().completed.slice(1)).toEqual([true, true, true, true, true, true]);
    // Each box was picked up, moved and latched; none was ever duplicated or lost.
    for (const id of ['box3', 'box4', 'box5']) expect(d.world.boxes.get(id)!.phase).toBe('latched');
    expect(d.events.filter((e) => e.type === 'recover')).toHaveLength(0);
  }, 60000);

  it('goes through a doorway ahead of the player, and cannot be put down in the doorway', async () => {
    const { d, bot } = makeBot({ invariants: true });
    await chapter1(bot, { wanderBack: false }); await chapter2(bot);
    await bot.goTo(-2.8, 2.6);
    await bot.through('m3.left');
    await bot.goTo(-2.3, -0.55);
    await bot.pickUp('box3');
    // Stand a little inside the display room, facing its door: the box at arm's length is already in the next room.
    const w = d.world, a = w.endpoints.get('s3.a')!;
    await bot.goTo(-3.3, 0);
    await bot.face(-8, 1.3, 0);
    await bot.idle(30);
    const box = w.boxes.get('box3')!;
    expect(w.player.room).toBe('s3');
    expect(toLocal(a, w.player.pos).z).toBeGreaterThan(0);
    expect(box.room).toBe('m3');
    expect(signedDist(w.endpoints.get('m3.left')!, box.pos)).toBeGreaterThan(-1e-6);   // on the far room's side of its door
    expect(box.phase).toBe('held');
    // Putting it down here would block the doorway: refused, with feedback, and still in hand.
    expect(d.state().focus).toMatchObject({ kind: 'drop', valid: false });
    d.events.length = 0;
    await bot.press();
    expect(d.events.some((e) => e.type === 'dropBlocked')).toBe(true);
    expect(w.player.held).toBe('box3');
    // Step back: the same single box comes back with the player.
    await bot.goTo(-2.0, 0);
    await bot.idle(20);
    expect(box.room).toBe('s3');
    expect(w.boxes.size).toBe(w.carryDefs.size);
  }, 30000);

  it('rests on tables and floors without sinking or floating', async () => {
    const { d, bot } = makeBot({ invariants: true });
    await chapter1(bot, { wanderBack: false }); await chapter2(bot);
    await bot.goTo(-2.8, 2.6);
    await bot.through('m3.left');
    await bot.goTo(-2.3, -0.55);
    await bot.pickUp('box3');
    await bot.goTo(-1.6, 0.9);
    await bot.putDown(-1.6, 0.1, 2.0);                       // onto the floor
    const box = d.world.boxes.get('box3')!;
    expect(box.resting).toBe(true);
    expect(box.pos.y).toBeCloseTo(BOX_HALF, 3);
    await bot.pickUp('box3');
    expect(d.world.player.held).toBe('box3');
  }, 30000);

  it('comes home if it ever leaves the playable space, and on request', () => {
    const { d } = makeBot();
    const w = d.world, b = w.boxes.get('box5')!, home = w.carryDefs.get('box5')!;
    b.pos.y = -40; b.prevPos.y = -40; b.resting = false;      // simulate a fall out of the world
    ticks(d, 5);
    expect(d.events.some((e) => e.type === 'recover' && e.id === 'box5')).toBe(true);
    ticks(d, 120);
    expect(b).toMatchObject({ room: home.room, phase: 'free' });
    expect(Math.hypot(b.pos.x - home.pos.x, b.pos.z - home.pos.z)).toBeLessThan(1e-9);
    // Manual recall from anywhere, including straight out of the player's hands.
    b.phase = 'held'; w.player.held = 'box5';
    recoverBox(w, 'box5');
    expect(w.player.held).toBeNull();
    ticks(d, 120);
    checkInvariants(w);
    expect(b).toMatchObject({ room: home.room, phase: 'free', resting: true });
    // A latched box is finished: recall leaves it alone.
    const b3 = w.boxes.get('box3')!;
    b3.phase = 'latched'; w.latched.set('socket3', true);
    const s3 = w.socketDefs.get('socket3')!; b3.room = s3.room; b3.pos = { x: s3.pos.x, y: s3.pos.y + 0.75, z: s3.pos.z };
    recoverBox(w, 'box3');
    expect(b3.phase).toBe('latched');
  });
});

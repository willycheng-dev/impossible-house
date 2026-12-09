import { describe, expect, it } from 'vitest';
// @ts-expect-error plain ESM helper shared with the browser e2e scripts
import { Bot } from '../e2e/bot.mjs';
// @ts-expect-error plain ESM helper shared with the browser e2e scripts
import { fullRoute } from '../e2e/route.mjs';
import { SimDriver } from './simDriver';

describe('full playthrough with ordinary inputs (headless simulation)', () => {
  it('completes all six chapters from a clean start', async () => {
    const d = new SimDriver();
    const lines: string[] = [];
    const bot = new Bot(d, (s: string) => lines.push(s));
    try {
      await fullRoute(bot, (s: string) => lines.push(s));
    } catch (e) {
      console.log(lines.join('\n'));
      throw e;
    }
    const s = d.state();
    expect(s.completed.slice(1)).toEqual([true, true, true, true, true, true]);
    expect(s.room).toBe('court');
    // Exactly one authoritative box per chapter, each latched exactly once.
    expect(d.events.filter((e) => e.type === 'latch').map((e) => (e as { socket: string }).socket).sort()).toEqual(['socket3', 'socket4', 'socket5']);
    expect(d.events.filter((e) => e.type === 'ending')).toHaveLength(1);
    console.log(`playthrough took ${d.world.tick} ticks = ${(d.world.tick / 60).toFixed(0)} s of game time`);
  });
});

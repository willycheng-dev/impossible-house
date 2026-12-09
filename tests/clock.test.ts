import { describe, expect, it } from 'vitest';
import { FixedClock } from '../src/core/clock';
import { TICK, type TickInput } from '../src/core/types';
import { SimDriver } from './simDriver';

const schedule = (hz: number, seconds: number) => Array.from({ length: Math.round(hz * seconds) }, () => 1 / hz);

describe('fixed simulation step', () => {
  it('runs the same number of ticks per second at 30, 60, 90, 120 and 144 Hz', () => {
    for (const hz of [30, 60, 90, 120, 144]) {
      const c = new FixedClock();
      let n = 0;
      for (const dt of schedule(hz, 10)) { n += c.advance(dt); expect(c.alpha).toBeGreaterThanOrEqual(0); expect(c.alpha).toBeLessThanOrEqual(1); }
      expect(Math.abs(n - 600), `${hz} Hz`).toBeLessThanOrEqual(1);
    }
  });

  it('copes with irregular frames and drops a long stall instead of replaying it', () => {
    const c = new FixedClock();
    let n = 0, t = 0;
    for (let i = 0; i < 2000; i++) { const dt = 0.004 + ((i * 7919) % 23) / 1000; t += dt; n += c.advance(dt); }
    expect(Math.abs(n - t / TICK)).toBeLessThanOrEqual(1);
    expect(c.advance(5)).toBeLessThanOrEqual(5);          // a five-second freeze is at most five ticks
    expect(c.advance(1 / 60)).toBeLessThanOrEqual(2);     // and nothing is owed afterwards
    expect(c.advance(0)).toBe(0);
    expect(c.advance(NaN)).toBe(0);
    expect(c.advance(-1)).toBe(0);
  });

  it('walking through a doorway gives the same result whatever the display rate', () => {
    const results: string[] = [];
    for (const hz of [30, 60, 144]) {
      const d = new SimDriver(), w = d.world, c = new FixedClock();
      const inp: TickInput = { moveX: 0, moveY: 1, lookX: 0, lookY: 0, interact: false };
      let ticks = 0;
      for (const dt of schedule(hz, 4)) {
        const n = c.advance(dt);
        for (let i = 0; i < n && ticks < 230; i++) { d.sim.step(inp); ticks++; }
      }
      while (ticks < 230) { d.sim.step(inp); ticks++; }
      results.push(`${w.player.room} ${w.player.pos.x.toFixed(6)} ${w.player.pos.z.toFixed(6)}`);
    }
    expect(results[0]!.startsWith('hall')).toBe(true);
    expect(new Set(results).size).toBe(1);
  });
});

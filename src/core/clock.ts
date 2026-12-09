import { TICK } from './types';

/**
 * Turns variable frame times into whole simulation ticks. The simulation
 * therefore behaves the same at 30, 60 or 144 Hz; rendering interpolates
 * with `alpha`. A long stall is dropped rather than replayed.
 */
export class FixedClock {
  private acc = 0;
  constructor(readonly tick = TICK, readonly maxSteps = 5, readonly maxFrame = 0.1) {}

  /** Add one frame's elapsed seconds; returns how many ticks to simulate now. */
  advance(dt: number): number {
    if (!(dt > 0)) return 0;
    this.acc += Math.min(dt, this.maxFrame);
    let n = 0;
    while (this.acc >= this.tick - 1e-9 && n < this.maxSteps) { this.acc -= this.tick; n++; }
    if (this.acc < 0) this.acc = 0;
    if (n === this.maxSteps && this.acc >= this.tick) this.acc = 0;   // drop the backlog instead of spiralling
    return n;
  }

  /** Fraction of a tick left over, for interpolation (0..1). */
  get alpha(): number { return Math.min(1, this.acc / this.tick); }
  reset(): void { this.acc = 0; }
}

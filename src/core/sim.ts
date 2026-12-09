import { computeFocus, interact, updateFreeBoxes, updateGates, updateHeld } from './carry';
import { activeChapter, updateChapters } from './chapters';
import { stepPlayer } from './player';
import { updateControllers } from './routing';
import { type SaveData, snapshot } from './save';
import { type GameEvent, TICK, type TickInput } from './types';
import type { World } from './world';

/**
 * Fixed-step simulation. Exactly one authoritative update per tick, no
 * matter how many cameras look at a room.
 */
export class Sim {
  /** Last consistent snapshot taken at a safe, stable moment. */
  checkpoint: SaveData | null = null;
  onCheckpoint: ((d: SaveData) => void) | null = null;
  private lastChapter = 0;
  private sinceSave = 0;

  constructor(readonly world: World, readonly build = 'dev') {}

  /** Advance one tick and return the events it produced. */
  step(inp: TickInput): GameEvent[] {
    const w = this.world;
    w.events = [];
    w.tick++;
    updateControllers(w, TICK);
    stepPlayer(w, inp, TICK);
    updateHeld(w, TICK);
    updateFreeBoxes(w, TICK);
    if (inp.interact) { interact(w); updateHeld(w, 0); }
    updateGates(w, TICK);
    updateChapters(w);
    w.focus = computeFocus(w);

    const ch = activeChapter(w);
    if (ch !== this.lastChapter) {
      this.lastChapter = ch;
      w.dirty = true;
      w.emit({ type: 'chapterStart', n: ch });
    }
    this.sinceSave += TICK;
    if ((w.dirty || this.sinceSave > 8) && this.stable()) this.takeCheckpoint();
    return w.events;
  }

  /** Forget chapter-change tracking (after load / reset) without emitting a title card twice. */
  syncChapter(silent: boolean): void { this.lastChapter = silent ? activeChapter(this.world) : 0; }

  /**
   * A moment is safe to save when nothing is mid-transition: the player is
   * on the ground away from every threshold, hands empty, all boxes at
   * rest and no shutter moving.
   */
  stable(): boolean {
    const w = this.world, p = w.player;
    if (!p.grounded || p.held) return false;
    if (w.distToNearestDoor(p.room, p.pos) < 0.75) return false;
    for (const b of w.boxes.values()) if (b.phase === 'recovering' || (b.phase === 'free' && !b.resting)) return false;
    for (const st of w.ctrl.values()) if (st.phase !== 'idle') return false;
    for (const [g, v] of w.gateOpen) if (v > 0 && v < 1 && g) return false;
    return true;
  }

  takeCheckpoint(): void {
    const w = this.world;
    this.checkpoint = snapshot(w, this.build, activeChapter(w));
    w.dirty = false;
    this.sinceSave = 0;
    w.emit({ type: 'saved' });
    this.onCheckpoint?.(this.checkpoint);
  }
}

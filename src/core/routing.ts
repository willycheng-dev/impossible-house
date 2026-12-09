import type { ControllerDef } from './types';
import type { World } from './world';

export const SHUTTER_TIME = 0.38;

const mode = (c: ControllerDef, id: string) => c.modes.find((m) => m.id === id)!;

export function nextMode(w: World, id: string): string {
  const c = w.controllers.get(id)!, st = w.ctrl.get(id)!;
  const i = c.modes.findIndex((m) => m.id === st.mode);
  return c.modes[(i + 1) % c.modes.length]!.id;
}

export function controllerLocked(w: World, id: string): boolean {
  const c = w.controllers.get(id)!, st = w.ctrl.get(id)!;
  if (c.requiresChapter && !w.progress.completed[c.requiresChapter]) return true;
  return !!c.oneWay && st.mode !== c.initial;
}

/**
 * Ask a routing controller to advance to its next mode. The request is a
 * single transaction: validate → check thresholds → close shutters →
 * swap both directions of every affected pairing at once → reopen.
 * Returns true if the switch was started.
 */
export function requestSwitch(w: World, id: string): boolean {
  const c = w.controllers.get(id), st = w.ctrl.get(id);
  if (!c || !st) return false;
  if (st.phase !== 'idle') return false;               // debounce: one switch at a time
  if (controllerLocked(w, id)) { w.emit({ type: 'knobBlocked', id, reason: 'locked' }); return false; }
  if (w.player.held) { w.emit({ type: 'knobBlocked', id, reason: 'hands' }); return false; }
  const to = nextMode(w, id);
  const affected = new Set<string>();
  for (const [a, b] of mode(c, st.mode).pairs) { affected.add(a); affected.add(b); }
  for (const [a, b] of mode(c, to).pairs) { affected.add(a); affected.add(b); }
  for (const e of affected) {
    if (w.thresholdOccupied(e)) { w.emit({ type: 'knobBlocked', id, reason: 'threshold' }); return false; }
  }
  st.phase = 'closing'; st.timer = 0; st.pending = to;
  w.emit({ type: 'knobStart', id });
  return true;
}

export function updateControllers(w: World, dt: number): void {
  for (const c of w.controllers.values()) {
    const st = w.ctrl.get(c.id)!;
    if (st.phase === 'closing') {
      st.timer += dt;
      if (st.timer >= SHUTTER_TIME && st.pending) {
        // Commit: both directions of every edge change in the same tick.
        w.applyPairs(mode(c, st.mode).pairs, mode(c, st.pending).pairs);
        st.mode = st.pending; st.pending = null; st.phase = 'opening'; st.timer = 0;
        if (c.id === 'home') w.progress.homeOperated = true;
        w.dirty = true;
        w.emit({ type: 'knobSwitched', id: c.id, mode: st.mode });
      }
    } else if (st.phase === 'opening') {
      st.timer += dt;
      if (st.timer >= SHUTTER_TIME) { st.phase = 'idle'; st.timer = 0; }
    }
  }
  // Shutters follow pairing state; an unpaired endpoint is a closed door.
  const rate = dt / SHUTTER_TIME;
  for (const [e, v] of w.shutter) {
    const st = w.ctrl.get(w.ownerOf.get(e)!)!;
    const target = !w.pair.has(e) || st.phase === 'closing' ? 1 : 0;
    w.shutter.set(e, target > v ? Math.min(target, v + rate) : Math.max(target, v - rate));
  }
}

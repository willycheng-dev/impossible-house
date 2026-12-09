import { activeChapter } from '../src/core/chapters';
import { Sim } from '../src/core/sim';
import type { GameEvent } from '../src/core/types';
import { World } from '../src/core/world';
import { buildWorldDef } from '../src/levels';

/** Headless driver for the shared bot: one bot step = one simulation tick. */
export class SimDriver {
  readonly world: World;
  readonly sim: Sim;
  events: GameEvent[] = [];

  constructor(world?: World) {
    this.world = world ?? new World(buildWorldDef());
    this.sim = new Sim(this.world, 'test');
  }

  state() {
    const w = this.world, p = w.player;
    const boxes: Record<string, { room: string; pos: { x: number; y: number; z: number }; phase: string }> = {};
    for (const b of w.boxes.values()) boxes[b.id] = { room: b.room, pos: { ...b.pos }, phase: b.phase };
    const ctrl: Record<string, { mode: string; phase: string }> = {};
    for (const [id, st] of w.ctrl) ctrl[id] = { mode: st.mode, phase: st.phase };
    return {
      room: p.room, pos: { ...p.pos }, yaw: p.yaw, pitch: p.pitch, speed: Math.hypot(p.vel.x, p.vel.z), held: p.held,
      focus: w.focus, boxes, ctrl, latched: Object.fromEntries(w.latched), gates: Object.fromEntries(w.gateOpen),
      completed: [...w.progress.completed], chapter: activeChapter(w), ended: w.progress.completed[6],
    };
  }

  endpoint(id: string) {
    const e = this.world.endpoints.get(id);
    if (!e) throw new Error('unknown endpoint ' + id);
    return { room: e.room, pos: e.pos, q: e.q };
  }

  step(inp: { forward: boolean; dyaw: number; dpitch: number; interact: boolean }) {
    this.events.push(...this.sim.step({ moveX: 0, moveY: inp.forward ? 1 : 0, lookX: inp.dyaw, lookY: inp.dpitch, interact: inp.interact }));
  }
}

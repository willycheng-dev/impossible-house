import { activeChapter, hintStage } from '../core/chapters';
import type { Input } from '../input/input';
import type { World } from '../core/world';
import type { GameView } from '../render/view';

export interface BridgeHost { world: World; view: GameView; input: Input; frameTimes: number[]; build: string; screen(): string }

/**
 * Read-only test bridge, installed only in dev builds or when the page is
 * opened with ?bridge=1. It can observe state and measurements; it has no
 * way to move the player, set flags or complete anything — tests drive the
 * game with real keyboard, mouse and touch events.
 */
export function installBridge(host: BridgeHost): void {
  const api = {
    build: host.build,
    state() {
      const w = host.world, p = w.player;
      const boxes: Record<string, unknown> = {};
      for (const b of w.boxes.values()) boxes[b.id] = { room: b.room, pos: { ...b.pos }, phase: b.phase };
      const ctrl: Record<string, unknown> = {};
      for (const [id, st] of w.ctrl) ctrl[id] = { mode: st.mode, phase: st.phase };
      return {
        room: p.room, pos: { ...p.pos }, yaw: p.yaw, pitch: p.pitch, speed: Math.hypot(p.vel.x, p.vel.z), held: p.held,
        focus: w.focus, boxes, ctrl, latched: Object.fromEntries(w.latched), gates: Object.fromEntries(w.gateOpen),
        completed: [...w.progress.completed], chapter: activeChapter(w), ended: w.progress.completed[6], tick: w.tick,
        hintStage: hintStage(w), pairs: Object.fromEntries(w.pair), screen: host.screen(),
        lookScale: host.input.lookScale(), locked: host.input.pointerLocked, touch: host.input.touchMode,
      };
    },
    endpoint(id: string) { const e = host.world.endpoints.get(id); return e ? { room: e.room, pos: { ...e.pos }, q: e.q } : null; },
    stats() {
      const r = host.view.renderer, q = host.view.quality;
      return {
        portal: { ...host.view.portals.stats }, quality: { ...q }, buffer: [r.domElement.width, r.domElement.height],
        memory: { ...r.info.memory }, programs: r.info.programs?.length ?? 0, shadowMaps: host.view.shadowMapCount, triangles: host.view.triangles + host.view.models.triangles,
        assets: { ...host.view.assets.progress, busy: host.view.assets.busy, complete: host.view.artComplete },
        frameTimes: [...host.frameTimes], dpr: window.devicePixelRatio,
        gl: (() => { const gl = r.getContext(); const ext = gl.getExtension('WEBGL_debug_renderer_info'); return ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : 'unknown'; })(),
      };
    },
    resetFrameTimes() { host.frameTimes.length = 0; },
  };
  (window as unknown as { __ih: typeof api }).__ih = api;
}

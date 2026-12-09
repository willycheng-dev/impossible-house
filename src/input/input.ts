import type { TickInput } from '../core/types';

export interface InputSettings { sensitivity: number; invertY: boolean; lefty: boolean }

const MOUSE_RAD_PER_PX = 0.0021;
const TOUCH_RAD_PER_PX = 0.0052;
const STICK_RADIUS = 56;

/**
 * Desktop + touch input behind one small interface. The simulation only
 * ever sees `consume()`; nothing here touches game state.
 */
export class Input {
  enabled = false;
  settings: InputSettings = { sensitivity: 1, invertY: false, lefty: false };
  /** True once any touch has been seen: switches prompts and shows touch controls. */
  touchMode = false;
  pointerLocked = false;
  onTouchMode: (on: boolean) => void = () => {};
  onPauseRequest: () => void = () => {};
  onHintRequest: () => void = () => {};
  onLockChange: (locked: boolean) => void = () => {};
  onStick: (active: boolean, ox: number, oy: number, dx: number, dy: number) => void = () => {};

  private keys = new Set<string>();
  private unlockedAt = -1e9;
  private lookX = 0;
  private lookY = 0;
  private interactQueued = false;
  private stick = { id: -1, ox: 0, oy: 0, x: 0, y: 0 };
  private look = { id: -1, x: 0, y: 0 };
  private drag = { on: false, x: 0, y: 0 };

  constructor(private readonly surface: HTMLElement) {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', () => this.clear());
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.clear(); });
    document.addEventListener('pointerlockchange', () => {
      this.pointerLocked = document.pointerLockElement === this.surface;
      if (!this.pointerLocked) { this.keys.clear(); this.unlockedAt = performance.now(); }
      this.onLockChange(this.pointerLocked);
    });
    document.addEventListener('mousemove', this.onMouseMove);
    surface.addEventListener('pointerdown', this.onPointerDown);
    surface.addEventListener('pointermove', this.onPointerMove);
    for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) surface.addEventListener(ev, this.onPointerEnd);
    surface.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('orientationchange', () => this.clear());
  }

  /** Drop every held key, stick and drag (focus loss, pause, rotation, touch cancel). */
  clear(): void {
    this.keys.clear();
    this.lookX = this.lookY = 0;
    this.interactQueued = false;
    if (this.stick.id !== -1) this.onStick(false, 0, 0, 0, 0);
    this.stick.id = -1; this.stick.x = this.stick.y = 0;
    this.look.id = -1;
    this.drag.on = false;
  }

  requestLock(): void {
    if (this.touchMode || this.pointerLocked) return;
    try {
      const p = this.surface.requestPointerLock() as unknown as Promise<void> | undefined;
      if (p && typeof p.catch === 'function') p.catch(() => { /* drag-look fallback stays available */ });
    } catch { /* unsupported: drag-look fallback */ }
  }

  exitLock(): void { if (document.pointerLockElement) document.exitPointerLock(); }

  pressInteract(): void { if (this.enabled) this.interactQueued = true; }

  private setTouchMode(on: boolean): void {
    if (this.touchMode === on) return;
    this.touchMode = on;
    this.onTouchMode(on);
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (e.code === 'Escape' || e.code === 'KeyP') {
      // Esc/P toggle pause. While the pointer is locked the browser itself consumes Esc to release it
      // (which pauses through onLockChange); ignore an Esc that arrives right after that release.
      if (e.repeat || (e.code === 'Escape' && (this.pointerLocked || performance.now() - this.unlockedAt < 350))) return;
      this.onPauseRequest();
      return;
    }
    if (!this.enabled) return;
    if (e.code === 'Tab') { e.preventDefault(); return; }
    if (e.repeat) return;
    if (e.code === 'KeyE' || e.code === 'KeyF' || e.code === 'Space' || e.code === 'Enter') { this.interactQueued = true; e.preventDefault(); return; }
    if (e.code === 'KeyH') { this.onHintRequest(); return; }
    this.keys.add(e.code);
    if (e.code.startsWith('Arrow')) e.preventDefault();
  };

  private onKeyUp = (e: KeyboardEvent): void => { this.keys.delete(e.code); };

  private addLook(dx: number, dy: number, scale: number): void {
    const s = scale * this.settings.sensitivity;
    this.lookX -= dx * s;
    this.lookY -= dy * s * (this.settings.invertY ? -1 : 1);
  }

  private onMouseMove = (e: MouseEvent): void => {
    if (!this.enabled || !this.pointerLocked) return;
    // Guard against the occasional huge delta some browsers emit when the lock engages.
    if (Math.abs(e.movementX) > 400 || Math.abs(e.movementY) > 400) return;
    this.addLook(e.movementX, e.movementY, MOUSE_RAD_PER_PX);
  };

  private onPointerDown = (e: PointerEvent): void => {
    if (!this.enabled) return;
    if (e.pointerType === 'touch') {
      this.setTouchMode(true);
      const w = this.surface.clientWidth, left = e.clientX < w * 0.45;
      const moveSide = this.settings.lefty ? !left : left;
      if (moveSide && this.stick.id === -1) {
        this.stick = { id: e.pointerId, ox: e.clientX, oy: e.clientY, x: 0, y: 0 };
        this.onStick(true, e.clientX, e.clientY, 0, 0);
      } else if (this.look.id === -1) {
        this.look = { id: e.pointerId, x: e.clientX, y: e.clientY };
      } else return;
      this.surface.setPointerCapture(e.pointerId);
      e.preventDefault();
      return;
    }
    this.setTouchMode(false);
    if (e.button !== 0) return;
    if (!this.pointerLocked) {
      // Drag-look works immediately; pointer lock is requested as an upgrade.
      this.drag = { on: true, x: e.clientX, y: e.clientY };
      this.surface.setPointerCapture(e.pointerId);
      this.requestLock();
    }
  };

  private onPointerMove = (e: PointerEvent): void => {
    if (!this.enabled) return;
    if (e.pointerId === this.stick.id) {
      let dx = e.clientX - this.stick.ox, dy = e.clientY - this.stick.oy;
      const len = Math.hypot(dx, dy);
      if (len > STICK_RADIUS) { dx *= STICK_RADIUS / len; dy *= STICK_RADIUS / len; }
      this.stick.x = dx / STICK_RADIUS; this.stick.y = -dy / STICK_RADIUS;
      this.onStick(true, this.stick.ox, this.stick.oy, dx, dy);
    } else if (e.pointerId === this.look.id) {
      this.addLook(e.clientX - this.look.x, e.clientY - this.look.y, TOUCH_RAD_PER_PX);
      this.look.x = e.clientX; this.look.y = e.clientY;
    } else if (this.drag.on && e.pointerType !== 'touch' && !this.pointerLocked) {
      this.addLook(e.clientX - this.drag.x, e.clientY - this.drag.y, MOUSE_RAD_PER_PX * 1.6);
      this.drag.x = e.clientX; this.drag.y = e.clientY;
    }
  };

  private onPointerEnd = (e: PointerEvent): void => {
    if (e.pointerId === this.stick.id) { this.stick.id = -1; this.stick.x = this.stick.y = 0; this.onStick(false, 0, 0, 0, 0); }
    if (e.pointerId === this.look.id) this.look.id = -1;
    if (e.pointerType !== 'touch') this.drag.on = false;
  };

  /** Look input received since the last tick, for zero-latency camera turning. */
  pendingLook(): { x: number; y: number } { return { x: this.lookX, y: this.lookY }; }

  /** Radians of view rotation per pixel for the active pointer mode (read by the e2e bot). */
  lookScale(): number { return (this.touchMode ? TOUCH_RAD_PER_PX : this.pointerLocked ? MOUSE_RAD_PER_PX : MOUSE_RAD_PER_PX * 1.6) * this.settings.sensitivity; }

  consume(): TickInput {
    let x = 0, y = 0;
    if (this.enabled) {
      const k = this.keys;
      if (k.has('KeyW') || k.has('ArrowUp')) y += 1;
      if (k.has('KeyS') || k.has('ArrowDown')) y -= 1;
      if (k.has('KeyD') || k.has('ArrowRight')) x += 1;
      if (k.has('KeyA') || k.has('ArrowLeft')) x -= 1;
      // Small dead zone and a gentle curve make the touch stick easy to hold steady.
      const sx = this.stick.x, sy = this.stick.y, m = Math.hypot(sx, sy);
      if (m > 0.14) { const g = Math.min(1, (m - 0.14) / 0.7) / m; x += sx * g; y += sy * g; }
    }
    const out: TickInput = { moveX: x, moveY: y, lookX: this.lookX, lookY: this.lookY, interact: this.interactQueued };
    this.lookX = this.lookY = 0;
    this.interactQueued = false;
    return out;
  }
}

// Drives the game with real multi-touch events (Chrome DevTools touch input):
// one finger on the walk side, one on the look side, taps on the Use button.
// State is only read through the read-only bridge.
export class TouchDriver {
  constructor(page, cdp, { width, height }) {
    this.page = page; this.cdp = cdp; this.w = width; this.h = height;
    this.stick = null; this.look = null; this.cache = null; this.steps = 0; this.fx = 0; this.fy = 0; this.nextId = 1;
    this.stickHome = { x: Math.round(width * 0.2), y: Math.round(height * 0.66) };
    this.lookHome = { x: Math.round(width * 0.7), y: Math.round(height * 0.48) };
    this.multiTouchSteps = 0;
  }

  fmt(t) { return { x: t.x, y: t.y, id: t.id, radiusX: 8, radiusY: 8, force: 1 }; }
  all() { return [this.stick, this.look].filter(Boolean).map((t) => this.fmt(t)); }
  note(s) { (this.trace ??= []).push(s); if (this.trace.length > 160) this.trace.shift(); }

  /** A new finger goes down (the others stay where they are). */
  async down(finger) {
    this.note(`down ${finger.id}@${finger.x},${finger.y}`);
    await this.cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [...this.all().filter((p) => p.id !== finger.id), this.fmt(finger)] });
  }
  /** Fingers that are down slide to their current positions. */
  async move() {
    const pts = this.all();
    if (pts.length) await this.cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pts });
  }
  /** One finger lifts; in this protocol a touchEnd names the fingers that leave. */
  async up(finger) {
    this.note(`up ${finger.id}`);
    await this.cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [this.fmt(finger)] });
  }
  /** The system takes every touch away (incoming call, gesture, rotation…). */
  async cancelAll() {
    this.stick = null; this.look = null;
    await this.cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
  }

  async state() {
    if (!this.cache) this.cache = await this.page.evaluate(() => window.__ih.state());
    return this.cache;
  }

  async endpoint(id) {
    const e = await this.page.evaluate((i) => window.__ih.endpoint(i), id);
    if (!e) throw new Error('unknown endpoint ' + id);
    return e;
  }

  async grab() { /* fingers go down on demand */ }

  async release() {
    if (this.stick) { const f = this.stick; this.stick = null; await this.up(f); }
    if (this.look) { const f = this.look; this.look = null; await this.up(f); }
  }

  async tapUse() {
    const r = await this.page.evaluate(() => { const b = document.getElementById('act').getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; });
    const finger = { x: Math.round(r.x), y: Math.round(r.y), id: this.nextId++ };
    await this.down(finger);             // another finger taps Use while the others stay put
    await this.up(finger);
  }

  async step({ forward, brief = false, dyaw, dpitch, interact }) {
    const s = await this.state();
    // The stick is analog: full push to walk, a gentle push for the last short steps up to a spot
    // (what a thumb does when lining up with something), so a late frame cannot carry the player past it.
    const push = brief ? 24 : 72;
    // Order matters when frames are slow: every touch event dispatched here waits for the page to take it, which can
    // be a frame or more each. Anything done between pushing the stick and reading the state is time spent walking
    // blind, so the look finger is handled first and the stick last. If the look finger has run out of room and must
    // be lifted and put down again (three more events), the thumb lets go of the stick for that step.
    let dx = 0, dy = 0, regrab = false;
    if (dyaw !== 0 || dpitch !== 0) {
      this.fx += -dyaw / s.lookScale; this.fy += -dpitch / s.lookScale;
      dx = Math.round(this.fx); dy = Math.round(this.fy);
      this.fx -= dx; this.fy -= dy;
      const out = (x, y) => x < this.w * 0.5 + 12 || x > this.w - 14 || y < 70 || y > this.h - 20;
      regrab = (dx !== 0 || dy !== 0) && (!this.look || out(this.look.x + dx, this.look.y + dy));
    }
    if (this.stick && (!forward || regrab)) { const f = this.stick; this.stick = null; await this.up(f); }
    if (dx !== 0 || dy !== 0) {
      if (regrab) {
        if (this.look) { const f = this.look; this.look = null; await this.up(f); }      // lift, reposition, touch down again
        this.look = { ...this.lookHome, id: this.nextId++ };
        await this.down(this.look);
      }
      this.look.x += dx; this.look.y += dy;
      await this.move();
      if (this.stick) this.multiTouchSteps++;
    }
    if (forward && !this.stick) {
      this.stick = { ...this.stickHome, id: this.nextId++ };
      await this.down(this.stick);
      this.stick.y -= push; this.push = push;
      await this.move();
    } else if (forward && this.push !== push) {
      this.stick.y = this.stickHome.y - push; this.push = push;
      await this.move();
    }
    if (interact) await this.tapUse();
    this.cache = await this.page.evaluate((t0) => new Promise((res, rej) => {
      const t = performance.now();
      const poll = () => {
        const st = window.__ih.state();
        if (st.tick > t0) res(st);
        else if (st.screen !== 'playing') rej(new Error('game is not in play: ' + st.screen));
        else if (performance.now() - t > 8000) rej(new Error('simulation stalled'));
        else requestAnimationFrame(poll);
      };
      requestAnimationFrame(poll);
    }), s.tick);
    if (brief && this.stick) { const f = this.stick; this.stick = null; await this.up(f); }   // a short push of the stick
    this.note(`  -> tick ${this.cache.tick} speed ${this.cache.speed.toFixed(2)} room ${this.cache.room} at ${this.cache.pos.x.toFixed(2)},${this.cache.pos.z.toFixed(2)} fwd=${forward}${brief ? ' (gentle)' : ''}`);
    this.steps++;
  }
}

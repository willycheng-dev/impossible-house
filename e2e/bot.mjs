// Driver-agnostic player bot. It only ever does what a person can do:
// hold "forward", turn the view, and press interact. The same code drives
// the headless simulation (tests/) and the real game in a browser (e2e/).
//
// A driver provides:
//   state()      -> read-only snapshot { room, pos, yaw, pitch, speed, held, focus, boxes, ctrl, latched, gates, completed, chapter, ended }
//   endpoint(id) -> { room, pos, q }
//   step({ forward, brief, dyaw, dpitch, interact }) -> advance a little with those inputs
//     (brief: only tap "forward" instead of holding it)

const wrap = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const rotQ = (v, q) => {
  switch (((q % 4) + 4) % 4) {
    case 1: return { x: v.z, y: v.y, z: -v.x };
    case 2: return { x: -v.x, y: v.y, z: -v.z };
    case 3: return { x: -v.z, y: v.y, z: v.x };
    default: return { ...v };
  }
};
const toWorld = (e, l) => { const r = rotQ(l, e.q); return { x: r.x + e.pos.x, y: r.y + e.pos.y, z: r.z + e.pos.z }; };

export class Bot {
  constructor(driver, log = () => {}) { this.d = driver; this.log = log; this.maxTurn = 0.14; this.adv = 0.05; }

  async state() { return this.d.state(); }

  /** Named moment in a route (used by the browser run to take evidence screenshots). */
  async mark(name) { if (this.onMark) await this.onMark(name); }

  /** Turn toward a yaw/pitch target; returns remaining error. */
  async aim(yaw, pitch, forward = false) {
    const s = await this.d.state();
    const ey = wrap(yaw - s.yaw), ep = pitch - s.pitch;
    await this.d.step({ forward, dyaw: clamp(ey, -this.maxTurn, this.maxTurn), dpitch: clamp(ep, -0.1, 0.1), interact: false });
    return Math.abs(ey) + Math.abs(ep);
  }

  async goTo(x, z, { tol = 0.22, timeout = 1500, pitch = -0.12, stopAtRoomChange = false } = {}) {
    const start = (await this.d.state()).room;
    let prev = null, held = false;
    for (let i = 0; i < timeout; i++) {
      const s = await this.d.state();
      if (stopAtRoomChange && s.room !== start) return true;
      const dx = x - s.pos.x, dz = z - s.pos.z, dist = Math.hypot(dx, dz);
      if (dist < tol) { await this.d.step({ forward: false, dyaw: 0, dpitch: 0, interact: false }); return true; }
      // How far one step of holding "forward" carries us. A step is one tick in the headless
      // simulation but can span many ticks in a slow browser, so the bot measures it.
      if (held && prev && prev.room === s.room) {
        const m = Math.hypot(s.pos.x - prev.x, s.pos.z - prev.z);
        if (m < 2) this.adv = Math.max(m, this.adv * 0.7);
      }
      prev = { room: s.room, x: s.pos.x, z: s.pos.z };
      const err = wrap(Math.atan2(-dx, -dz) - s.yaw);
      // Walk only when facing the target (more strictly when steps are coarse); close to it,
      // switch to short taps so we do not overshoot.
      const facing = Math.abs(err) < clamp((0.6 * tol) / this.adv, 0.06, 0.3);
      const far = dist > Math.max(0.5, 1.5 * this.adv + 0.25);
      const forward = facing && (far || s.speed < 0.9);
      held = forward && far;
      await this.d.step({ forward, brief: forward && !far, dyaw: clamp(err, -this.maxTurn, this.maxTurn), dpitch: clamp(pitch - s.pitch, -0.08, 0.08), interact: false });
    }
    const s = await this.d.state();
    throw new Error(`goTo(${x},${z}) timed out in ${s.room} at ${s.pos.x.toFixed(2)},${s.pos.z.toFixed(2)}`);
  }

  /** Walk up to a doorway and straight through it. */
  async through(id, { offset = 0 } = {}) {
    const e = await this.d.endpoint(id);
    const s0 = await this.d.state();
    if (s0.room !== e.room) throw new Error(`through(${id}): player is in ${s0.room}, door is in ${e.room}`);
    const a = toWorld(e, { x: offset, y: 0, z: 1.0 }), b = toWorld(e, { x: offset, y: 0, z: -0.9 });
    await this.goTo(a.x, a.z, { tol: 0.2 });
    await this.goTo(b.x, b.z, { tol: 0.05, timeout: 600, stopAtRoomChange: true });
    const s1 = await this.d.state();
    if (s1.room === e.room) throw new Error(`through(${id}): still in ${e.room} at ${s1.pos.x.toFixed(2)},${s1.pos.z.toFixed(2)}`);
    this.log(`  through ${id} -> ${s1.room}`);
    return s1.room;
  }

  async face(x, y, z, { tol = 0.04, timeout = 300 } = {}) {
    for (let i = 0; i < timeout; i++) {
      const s = await this.d.state();
      const dx = x - s.pos.x, dy = y - (s.pos.y + 1.58), dz = z - s.pos.z;
      const yaw = Math.atan2(-dx, -dz), pitch = Math.atan2(dy, Math.hypot(dx, dz));
      if ((await this.aim(yaw, clamp(pitch, -1.3, 1.3))) < tol) return true;
    }
    throw new Error(`face(${x},${y},${z}) timed out`);
  }

  async idle(n = 10) { for (let i = 0; i < n; i++) await this.d.step({ forward: false, dyaw: 0, dpitch: 0, interact: false }); }

  async press() {
    await this.d.step({ forward: false, dyaw: 0, dpitch: 0, interact: true });
    await this.idle(4);
  }

  async waitFor(pred, what, timeout = 600) {
    for (let i = 0; i < timeout; i++) {
      if (pred(await this.d.state())) return true;
      await this.idle(1);
    }
    throw new Error(`waitFor(${what}) timed out`);
  }

  async expectFocus(kind) {
    await this.idle(2);
    const s = await this.d.state();
    if (s.focus.kind !== kind) throw new Error(`expected focus "${kind}" but got "${s.focus.kind}" in ${s.room} at ${s.pos.x.toFixed(2)},${s.pos.z.toFixed(2)}`);
  }

  async pickUp(id) {
    const s = await this.d.state();
    const b = s.boxes[id];
    if (b.room !== s.room) throw new Error(`pickUp(${id}): box is in ${b.room}, player in ${s.room}`);
    await this.face(b.pos.x, b.pos.y, b.pos.z);
    await this.expectFocus('pickup');
    await this.press();
    await this.waitFor((t) => t.held === id, `holding ${id}`, 60);
    this.log(`  picked up ${id}`);
  }

  async putDown(x, y, z) {
    await this.face(x, y, z);
    await this.idle(25);
    await this.expectFocus('drop');
    const id = (await this.d.state()).held;
    await this.press();
    await this.waitFor((t) => t.held === null && t.boxes[id].phase === 'free', 'box released', 60);
    await this.idle(50);
    this.log(`  put down ${id}`);
  }

  async dock(socket, x, y, z) {
    await this.face(x, y, z);
    await this.expectFocus('dock');
    await this.press();
    await this.waitFor((t) => t.latched[socket] === true, `${socket} latched`, 60);
    this.log(`  docked into ${socket}`);
  }

  async turnDial(id, x, y, z, toMode) {
    await this.face(x, y, z);
    await this.expectFocus('knob');
    await this.press();
    await this.waitFor((t) => t.ctrl[id].mode === toMode && t.ctrl[id].phase === 'idle', `${id} -> ${toMode}`, 240);
    this.log(`  dial ${id} -> ${toMode}`);
  }
}

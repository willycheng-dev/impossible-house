// Drives the real game in a real browser with ordinary inputs only:
// the W key, mouse drags on the canvas and the E key. Game state is read
// through the read-only bridge (?bridge=1); nothing is ever written to it.
import { chromium, GL_ARGS } from './pw.mjs';

export const BASE = process.env.IH_URL ?? 'http://127.0.0.1:4173/';

export async function launch({ width = 800, height = 450, quality = 'low', profile = 'e2e', lang, scale = 1, touch = false, extra = '', video, save, allowLock = false, base = BASE } = {}) {
  const browser = await chromium.launch({ args: GL_ARGS });
  const context = await browser.newContext({
    viewport: { width, height }, deviceScaleFactor: scale, hasTouch: touch, isMobile: touch,
    ...(video ? { recordVideo: { dir: video, size: { width, height } } } : {}),
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  // Headless automation cannot produce raw relative mouse motion, so the browser reports pointer
  // lock as unavailable and the game's own drag-to-look fallback is what gets exercised.
  await page.addInitScript(([key, q, lg, fresh, save, allowLock]) => {
    if (!allowLock) Element.prototype.requestPointerLock = function () { return Promise.reject(new Error('pointer lock unavailable in automation')); };
    if (fresh && !sessionStorage.getItem('ih-e2e-init')) {
      sessionStorage.setItem('ih-e2e-init', '1');
      // `save` is a save file produced by the game itself in an earlier real run; it is loaded via Continue.
      if (save) localStorage.setItem('impossible-house.save.v1.' + key, save); else localStorage.removeItem('impossible-house.save.v1.' + key);
      localStorage.setItem('impossible-house.settings.v1.' + key, JSON.stringify({ quality: q, ...(lg ? { lang: lg } : {}) }));
    }
  }, [profile, quality, lang ?? null, true, save ?? null, allowLock]);
  const url = `${base}?bridge=1&profile=${profile}${extra}`;
  await page.goto(url);
  await page.waitForFunction(() => typeof window.__ih === 'object' && !document.getElementById('boot'), null, { timeout: 240000 });
  return { browser, context, page, errors, url };
}

export class BrowserDriver {
  constructor(page, { width, height }) {
    this.page = page; this.w = width; this.h = height;
    this.mx = width / 2; this.my = height / 2; this.down = false; this.forward = false;
    this.fx = 0; this.fy = 0; this.cache = null; this.steps = 0; this.frameMs = 16;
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

  async grab() {
    await this.page.mouse.move(this.mx, this.my);
    await this.page.mouse.down();
    this.down = true;
  }

  async release() {
    if (this.forward) { await this.page.keyboard.up('KeyW'); this.forward = false; }
    if (this.down) { await this.page.mouse.up(); this.down = false; }
  }

  async step({ forward, brief = false, dyaw, dpitch, interact }) {
    const page = this.page, s = await this.state();
    // A tap is handled after the look, below; anything else just holds or releases the key.
    const hold = forward && !brief;
    if (hold !== this.forward) { await (hold ? page.keyboard.down('KeyW') : page.keyboard.up('KeyW')); this.forward = hold; }
    if (dyaw !== 0 || dpitch !== 0) {
      // The game turns by -dx * lookScale radians per pixel; keep sub-pixel remainders for the next step.
      this.fx += -dyaw / s.lookScale; this.fy += -dpitch / s.lookScale;
      const dx = Math.round(this.fx), dy = Math.round(this.fy);
      this.fx -= dx; this.fy -= dy;
      if (dx !== 0 || dy !== 0) {
        let nx = this.mx + dx, ny = this.my + dy;
        if (!this.down || nx < 110 || nx > this.w - 110 || ny < 110 || ny > this.h - 110) {
          // Ran out of desk: lift the button, bring the mouse back, press again (as a person would).
          if (this.down) await page.mouse.up();
          this.mx = this.w / 2; this.my = this.h / 2;
          await page.mouse.move(this.mx, this.my);
          await page.mouse.down(); this.down = true;
          nx = this.mx + dx; ny = this.my + dy;
        }
        await page.mouse.move(nx, ny);
        this.mx = nx; this.my = ny;
      }
    }
    if (interact) await page.keyboard.press('KeyE');
    // A tap of the walk key: held for about one displayed frame, so the game is sure to see it.
    if (brief && forward) await page.keyboard.press('KeyW', { delay: Math.min(250, Math.max(20, this.frameMs * 1.1)) });
    // Wait for the simulation to advance at least one tick, then read the new state.
    this.cache = await page.evaluate((t0) => new Promise((res, rej) => {
      const t = performance.now();
      const poll = () => {
        const st = window.__ih.state();
        if (st.tick > t0) { const f = window.__ih.stats().frameTimes.slice(-7).sort((a, b) => a - b); st.frameMs = f[f.length >> 1] ?? 16; res(st); }
        else if (st.screen !== 'playing') rej(new Error('game is not in play: ' + st.screen));
        else if (performance.now() - t > 8000) rej(new Error('simulation stalled'));
        else requestAnimationFrame(poll);
      };
      requestAnimationFrame(poll);
    }), s.tick);
    this.frameMs = this.cache.frameMs;
    this.steps++;
  }
}

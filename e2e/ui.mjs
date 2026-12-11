// Interface, settings, save and failure-handling checks in a real browser (production build).
//   node e2e/ui.mjs
import { mkdirSync } from 'node:fs';
import { BrowserDriver, launch } from './browserDriver.mjs';
import { Bot } from './bot.mjs';

const out = 'e2e/out/ui'; mkdirSync(out, { recursive: true });
const results = [];
let current = '';
const check = (cond, what) => { results.push({ test: current, what, ok: !!cond }); if (!cond) console.error(`  ✗ ${current}: ${what}`); };
const state = (page) => page.evaluate(() => window.__ih.state());
const ready = (page) => page.waitForFunction(() => typeof window.__ih === 'object' && !document.getElementById('boot'), null, { timeout: 240000 });
const SAVE = 'impossible-house.save.v1.', SET = 'impossible-house.settings.v1.';

async function test(name, fn) {
  current = name;
  const t = Date.now();
  try { await fn(); } catch (e) { check(false, 'threw: ' + (e.message ?? e)); }
  console.log(`${results.filter((r) => r.test === name).every((r) => r.ok) ? '✓' : '✗'} ${name} (${((Date.now() - t) / 1000).toFixed(1)}s)`);
}

await test('language switch on the title screen is immediate and complete', async () => {
  const { browser, page, errors } = await launch({ width: 1280, height: 720, profile: 'ui-lang' });
  check((await page.textContent('#m-start')).trim() === 'Start', 'default language is English');
  check(await page.evaluate(() => document.documentElement.lang) === 'en', 'html lang=en');
  await page.click('#m-lang');
  check((await page.textContent('#m-start')).trim() === '開始', 'Start button is Chinese after one click');
  check((await page.textContent('#menu h1')).trim() === '不可能的房子', 'title is Chinese');
  check(await page.evaluate(() => document.documentElement.lang) === 'zh-Hant', 'html lang=zh-Hant');
  await page.screenshot({ path: `${out}/title-zh.png` });
  await page.reload(); await ready(page);
  check((await page.textContent('#m-start')).trim() === '開始', 'language choice survives a reload');
  await page.click('#m-lang');
  check((await page.textContent('#m-start')).trim() === 'Start', 'and switches back');
  check(errors.length === 0, 'no page errors: ' + errors.join('; '));
  await browser.close();
});

await test('pause, settings, language and quality changes do not disturb the game', async () => {
  const { browser, page, errors } = await launch({ width: 1280, height: 720, profile: 'ui-pause' });
  await page.click('#m-start');
  await page.waitForFunction(() => window.__ih.state().screen === 'playing');
  await page.keyboard.down('KeyW'); await page.waitForTimeout(1200); await page.keyboard.up('KeyW');
  await page.waitForFunction(() => window.__ih.state().speed === 0);
  const a = await state(page);
  check(a.pos.z < 6.0, 'W moved the player forward');
  await page.keyboard.press('Escape');
  await page.waitForSelector('#p-resume');
  check((await state(page)).screen === 'paused', 'Esc pauses');
  await page.screenshot({ path: `${out}/pause-en.png` });
  const tick0 = (await state(page)).tick;
  await page.keyboard.down('KeyW'); await page.waitForTimeout(400); await page.keyboard.up('KeyW');
  check((await state(page)).tick === tick0, 'simulation is frozen while paused, keys do nothing');
  await page.click('#p-set');
  await page.screenshot({ path: `${out}/settings-en.png` });
  await page.click('#s-lang');
  check((await page.textContent('.panel h2')).trim() === '設定', 'settings panel re-labels in Chinese in place');
  await page.screenshot({ path: `${out}/settings-zh.png` });
  for (const q of ['low', 'balanced', 'auto']) {
    await page.click(`[data-q="${q}"]`);
    await page.waitForTimeout(250);
    check((await page.evaluate(() => window.__ih.stats().quality.mode)) === q, `quality ${q} applied`);
  }
  await page.click('#s-left'); await page.click('#s-calm'); await page.click('#s-inv');
  await page.fill('#s-vol', '0.3').catch(async () => { await page.$eval('#s-vol', (e) => { e.value = '0.3'; e.dispatchEvent(new Event('input')); }); });
  await page.click('#s-back');
  check((await page.textContent('#p-resume')).trim() === '繼續遊戲', 'pause menu is Chinese');
  await page.screenshot({ path: `${out}/pause-zh.png` });
  await page.click('#p-resume');
  await page.waitForFunction(() => window.__ih.state().screen === 'playing');
  const b = await state(page);
  check(Math.abs(b.pos.x - a.pos.x) < 1e-6 && Math.abs(b.pos.z - a.pos.z) < 1e-6 && b.room === a.room, `player exactly where they were (${a.pos.x},${a.pos.z} -> ${b.pos.x},${b.pos.z})`);
  check(JSON.stringify(b.completed) === JSON.stringify(a.completed), 'progress untouched');
  check((await page.textContent('#chip')).includes('門內之外'), 'chapter chip shows the Chinese chapter name');
  const stored = await page.evaluate((k) => JSON.parse(localStorage.getItem(k)), SET + 'ui-pause');
  check(stored.lang === 'zh' && stored.lefty === true && stored.reduceMotion === true && stored.invertY === true && Math.abs(stored.volume - 0.3) < 1e-9, 'settings persisted');
  // P also pauses and resumes.
  await page.keyboard.press('KeyP'); await page.waitForSelector('#p-resume');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => window.__ih.state().screen === 'playing');
  check(true, 'P pauses, Esc resumes');
  check(errors.length === 0, 'no page errors: ' + errors.join('; '));
  await browser.close();
});

await test('hints come one tier at a time and match the current step', async () => {
  const { browser, page } = await launch({ width: 1280, height: 720, profile: 'ui-hint' });
  await page.click('#m-start');
  await page.waitForFunction(() => window.__ih.state().screen === 'playing');
  check(await page.locator('#hints.hidden').count() === 1, 'no hint shown until asked');
  const count = () => page.locator('#hints:not(.hidden) li').count();
  await page.keyboard.press('KeyH'); await page.waitForTimeout(250);
  check(await count() === 1, 'first press: one hint');
  const first = await page.textContent('#hints li');
  await page.keyboard.press('KeyH'); await page.waitForTimeout(250);
  check(await count() === 2, 'second press: two hints');
  await page.click('#h-more'); await page.waitForTimeout(250);
  check(await count() === 3, 'button reveals the third');
  check(await page.locator('#h-more').count() === 0, 'no "more" after the last tier');
  await page.screenshot({ path: `${out}/hints-en.png` });
  check((await state(page)).hintStage === 'c1.outside', 'stage is the courtyard step');
  await page.click('#h-close'); await page.waitForTimeout(150);
  check(await page.locator('#hints.hidden').count() === 1, 'close hides the panel');
  // Walk into the hall: the hint context follows the player and starts again at tier one.
  const d = new BrowserDriver(page, { width: 1280, height: 720 }); await d.grab();
  const bot = new Bot(d);
  await bot.through('court.entry');
  await d.release();
  check((await state(page)).hintStage === 'c1.hall', 'stage changed inside the hall');
  await page.click('#b-hint'); await page.waitForTimeout(250);
  check(await count() === 1, 'new step starts with a single hint');
  check((await page.textContent('#hints li')) !== first, 'and it is a different hint');
  await browser.close();
});

await test('reset chapter, reload/continue and new game', async () => {
  const { browser, page } = await launch({ width: 1280, height: 720, profile: 'ui-save' });
  await page.click('#m-start');
  await page.waitForFunction(() => window.__ih.state().screen === 'playing');
  const d = new BrowserDriver(page, { width: 1280, height: 720 }); await d.grab();
  const bot = new Bot(d);
  await bot.through('court.entry');
  await bot.goTo(-3, 4);
  await d.release();
  // Standing still in a safe spot is checkpointed within eight seconds of game time; wait for that save
  // (game time runs slower than the wall clock under software rendering).
  const readSave = () => page.evaluate((k) => JSON.parse(localStorage.getItem(k)), SAVE + 'ui-save');
  let a = await state(page), saved = await readSave();
  for (let i = 0; i < 120 && !(saved && saved.player.room === a.room && Math.hypot(saved.player.pos.x - a.pos.x, saved.player.pos.z - a.pos.z) < 0.05); i++) {
    await page.waitForTimeout(500);
    a = await state(page); saved = await readSave();
  }
  check(saved && saved.player.room === 'hall', 'a checkpoint was written inside the hall');
  check(saved && saved.schemaVersion === 1 && typeof saved.build === 'string', 'save carries schema version and build id');
  await page.reload(); await ready(page);
  check((await page.textContent('#m-start')).trim() === 'Continue', 'title offers Continue after reload');
  check(await page.locator('#m-new').count() === 1, 'and New game');
  await page.click('#m-start');
  await page.waitForFunction(() => window.__ih.state().screen === 'playing');
  const b = await state(page);
  check(b.room === 'hall' && Math.hypot(b.pos.x - saved.player.pos.x, b.pos.z - saved.player.pos.z) < 1e-6, 'continue resumes at the checkpoint');
  check(Math.hypot(b.pos.x - a.pos.x, b.pos.z - a.pos.z) < 0.5, 'which is where the player stopped');
  // Reset chapter 1: back to the courtyard start.
  await page.keyboard.press('Escape'); await page.waitForSelector('#p-reset');
  await page.click('#p-reset'); await page.waitForSelector('#k-yes');
  await page.screenshot({ path: `${out}/confirm.png` });
  await page.click('#k-no'); await page.waitForSelector('#p-resume');
  check((await state(page)).room === 'hall', 'cancel changes nothing');
  await page.click('#p-reset'); await page.click('#k-yes');
  await page.waitForFunction(() => window.__ih.state().screen === 'playing');
  const c = await state(page);
  check(c.room === 'court' && Math.abs(c.pos.z - 6.2) < 0.01, 'chapter reset puts the player at the chapter start');
  // Title → New game wipes the save after confirmation.
  await page.keyboard.press('Escape'); await page.waitForSelector('#p-title');
  await page.click('#p-title'); await page.waitForSelector('#m-new');
  await page.click('#m-new'); await page.click('#k-yes');
  await page.waitForFunction(() => window.__ih.state().screen === 'playing');
  check((await state(page)).tick < 30, 'new game starts from tick zero');
  await browser.close();
});

await test('damaged, outdated and unavailable storage are handled without a crash', async () => {
  const { browser, page, errors } = await launch({ width: 1280, height: 720, profile: 'ui-bad' });
  await page.evaluate((k) => localStorage.setItem(k, '{"schemaVersion":1,"player":'), SAVE + 'ui-bad');
  await page.reload(); await ready(page);
  check(await page.locator('#notice').count() === 1, 'a notice explains the unreadable save');
  check((await page.textContent('#m-start')).trim() === 'Start', 'title offers a fresh start');
  await page.screenshot({ path: `${out}/save-corrupt.png` });
  check((await page.evaluate((k) => localStorage.getItem(k), SAVE + 'ui-bad')) === null, 'the unusable save was removed');
  // An old-format save with two finished chapters.
  await page.evaluate((k) => localStorage.setItem(k, JSON.stringify({ schemaVersion: 0, progress: { completed: [false, true, true, false, false, false, false] } })), SAVE + 'ui-bad');
  await page.reload(); await ready(page);
  check((await page.textContent('#notice span')).includes('older version'), 'older-version notice shown');
  check((await page.textContent('#m-start')).trim() === 'Continue', 'finished chapters were kept');
  await page.click('#m-start');
  await page.waitForFunction(() => window.__ih.state().screen === 'playing');
  const s = await state(page);
  check(s.completed[1] && s.completed[2] && !s.completed[3] && s.chapter === 3 && s.room === 'm3', 'resumes at the first unfinished chapter');
  check(errors.length === 0, 'no page errors: ' + errors.join('; '));
  await browser.close();

  const blocked = await launch({ width: 1280, height: 720, profile: 'ui-nostore' });
  await blocked.page.addInitScript(() => { Storage.prototype.setItem = function () { throw new DOMException('denied', 'QuotaExceededError'); }; });
  await blocked.page.reload(); await ready(blocked.page);
  await blocked.page.click('#m-start');
  await blocked.page.waitForFunction(() => window.__ih.state().screen === 'playing');
  await blocked.page.keyboard.down('KeyW'); await blocked.page.waitForTimeout(1500); await blocked.page.keyboard.up('KeyW');
  await blocked.page.waitForSelector('#notice', { timeout: 15000 });
  check((await blocked.page.textContent('#notice span')).includes('cannot be saved'), 'storage failure is explained once');
  check((await state(blocked.page)).screen === 'playing', 'and the game keeps running');
  check(blocked.errors.length === 0, 'no page errors: ' + blocked.errors.join('; '));
  await blocked.browser.close();
});

await test('no WebGL 2 and a lost graphics context give a clear message', async () => {
  const { browser, context, page } = await launch({ width: 1280, height: 720, profile: 'ui-gl' });
  // Fault injection: lose the context the way a GPU reset would.
  await page.click('#m-start');
  await page.waitForFunction(() => window.__ih.state().screen === 'playing');
  await page.evaluate(() => { const gl = document.getElementById('view').getContext('webgl2'); window.__lose = gl.getExtension('WEBGL_lose_context'); window.__lose.loseContext(); });
  await page.waitForSelector('#n-act', { timeout: 5000 });
  check((await page.textContent('#notice span')).includes('graphics context was lost'), 'context loss notice');
  check((await state(page)).screen === 'paused', 'game paused on context loss');
  await page.screenshot({ path: `${out}/context-lost.png` });
  await page.click('#n-act');
  await ready(page);
  check((await page.textContent('#m-start')).trim().length > 0, 'reload button brings the title back');
  const p2 = await context.newPage();
  await p2.addInitScript(() => {
    const orig = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, ...rest) { return type === 'webgl2' ? null : orig.call(this, type, ...rest); };
  });
  await p2.goto(page.url());
  await p2.waitForTimeout(1200);
  check((await p2.textContent('#boot-text')).includes('WebGL 2'), 'no-WebGL2 message shown instead of a blank page');
  await p2.screenshot({ path: `${out}/no-webgl2.png` });
  await browser.close();
});

await test('losing focus releases held keys', async () => {
  const { browser, page } = await launch({ width: 1280, height: 720, profile: 'ui-blur' });
  await page.click('#m-start');
  await page.waitForFunction(() => window.__ih.state().screen === 'playing');
  await page.keyboard.down('KeyW'); await page.waitForTimeout(600);
  check((await state(page)).speed > 1, 'walking');
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  // Coasting to a stop takes game time, and game time runs slower than the wall clock when frames are long.
  const stopped = await page.waitForFunction(() => window.__ih.state().speed < 0.05, null, { timeout: 15000 }).then(() => true, () => false);
  check(stopped, 'stops when the window loses focus, although the key was never released');
  await page.keyboard.up('KeyW');
  await browser.close();
});

await test('pointer lock: engages on start, turns the view, and releasing it pauses', async () => {
  const { browser, page } = await launch({ width: 1280, height: 720, profile: 'ui-lock', allowLock: true });
  await page.click('#m-start');
  await page.waitForFunction(() => window.__ih.state().screen === 'playing');
  await page.waitForFunction(() => window.__ih.state().locked, null, { timeout: 5000 });
  check(true, 'pointer lock is taken when the game starts from a click');
  const a = await state(page);
  check(Math.abs(a.lookScale - 0.0021) < 1e-9, 'locked look scale in use');
  // Automation cannot move a locked pointer, so relative motion is delivered as a synthetic event here.
  await page.evaluate(() => document.dispatchEvent(new MouseEvent('mousemove', { movementX: 100, movementY: -50 })));
  await page.waitForTimeout(400);
  const b = await state(page);
  check(Math.abs((b.yaw - a.yaw) - (-100 * 0.0021)) < 1e-6, `100 px right turns the view right by 0.21 rad (got ${(b.yaw - a.yaw).toFixed(4)})`);
  check(Math.abs((b.pitch - a.pitch) - (50 * 0.0021)) < 1e-6, 'moving the mouse up looks up');
  await page.evaluate(() => document.exitPointerLock());
  await page.waitForFunction(() => window.__ih.state().screen === 'paused', null, { timeout: 5000 });
  check(true, 'losing the lock (Esc in a real browser) pauses the game');
  await page.click('#p-resume');
  await page.waitForFunction(() => window.__ih.state().screen === 'playing' && window.__ih.state().locked, null, { timeout: 5000 });
  check(true, 'Resume takes the lock again');
  await browser.close();
});

await test('the production build runs from a sub-path with relative asset URLs', async () => {
  const { createServer } = await import('node:http');
  const { readFile } = await import('node:fs/promises');
  const { extname, join, normalize } = await import('node:path');
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png', '.woff2': 'font/woff2' };
  const prefix = '/games/impossible-house/';
  const requests = [];
  const server = createServer(async (req, res) => {
    const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    requests.push(path);
    if (!path.startsWith(prefix)) { res.writeHead(404).end('outside sub-path'); return; }
    const rel = normalize(path.slice(prefix.length) || 'index.html');
    try { const body = await readFile(join('dist', rel)); res.writeHead(200, { 'content-type': types[extname(rel)] ?? 'application/octet-stream' }).end(body); }
    catch { res.writeHead(404).end('not found'); }
  });
  await new Promise((r) => server.listen(4188, '127.0.0.1', r));
  const { browser, page, errors } = await launch({ width: 800, height: 450, profile: 'ui-sub', base: `http://127.0.0.1:4188${prefix}` });
  await page.click('#m-start');
  await page.waitForFunction(() => window.__ih.state().screen === 'playing');
  await page.keyboard.down('KeyW'); await page.waitForTimeout(800); await page.keyboard.up('KeyW');
  check((await state(page)).pos.z < 6.1, 'game starts and moves when served from /games/impossible-house/');
  const outside = requests.filter((r) => !r.startsWith(prefix));
  check(outside.length === 0, 'no request left the sub-path: ' + outside.join(', '));
  check(errors.length === 0, 'no page errors: ' + errors.join('; '));
  await browser.close(); server.close();
});

await test('sound: audio starts with the Start button, events make sounds, mute works', async () => {
  const { browser, page, errors } = await launch({ width: 800, height: 450, profile: 'ui-audio' });
  // Observe the Web Audio objects the game creates (the game itself is untouched).
  await page.addInitScript(() => {
    const AC = window.AudioContext;
    window.__audio = { ctx: [], sources: 0, oscillators: 0, gains: [] };
    window.AudioContext = class extends AC {
      constructor(...a) { super(...a); window.__audio.ctx.push(this); }
      createBufferSource() { window.__audio.sources++; return super.createBufferSource(); }
      createOscillator() { window.__audio.oscillators++; return super.createOscillator(); }
      createGain() { const g = super.createGain(); window.__audio.gains.push(g); return g; }
    };
  });
  await page.reload(); await ready(page);
  const au = () => page.evaluate(() => ({ n: window.__audio.ctx.length, state: window.__audio.ctx[0]?.state, sources: window.__audio.sources, osc: window.__audio.oscillators, master: window.__audio.gains[0]?.gain.value, time: window.__audio.ctx[0]?.currentTime }));
  check((await au()).n === 0, 'no audio context before the player presses Start');
  await page.click('#m-start');
  await page.waitForFunction(() => window.__ih.state().screen === 'playing');
  await page.waitForTimeout(400);
  let a = await au();
  check(a.n === 1 && a.state === 'running', `one audio context, running after Start (${a.state})`);
  check(a.sources >= 1, 'room tone is playing');
  check(a.master > 0.3, `master gain follows the default volume (${a.master?.toFixed(2)})`);
  const before = a.sources, t0 = a.time;
  await page.keyboard.down('KeyW'); await page.waitForTimeout(1500); await page.keyboard.up('KeyW');
  a = await au();
  check(a.sources >= before + 2, `footsteps trigger sounds while walking (${a.sources - before} bursts)`);
  check(a.time > t0 + 1, 'audio clock is advancing');
  await page.keyboard.press('Escape'); await page.waitForSelector('#p-set');
  await page.click('#p-set'); await page.waitForSelector('#s-mute');
  await page.click('#s-mute'); await page.waitForTimeout(400);
  check((await au()).master < 0.01, 'mute silences the master gain');
  await page.click('#s-mute'); await page.waitForTimeout(400);
  check((await au()).master > 0.3, 'unmute restores it');
  check(errors.length === 0, 'no page errors: ' + errors.join('; '));
  await browser.close();
});

await test('resetting a chapter over and over does not accumulate GPU resources', async () => {
  const { browser, page, errors } = await launch({ width: 800, height: 450, profile: 'ui-leak' });
  await page.click('#m-start');
  await page.waitForFunction(() => window.__ih.state().screen === 'playing');
  const mem = () => page.evaluate(() => { const s = window.__ih.stats(); return { ...s.memory, programs: s.programs }; });
  // The art library streams in room by room after Start; counts are only comparable once that has finished.
  await page.waitForFunction(() => window.__ih.stats().assets.complete, null, { timeout: 300000 });
  const once = async () => {
    await page.keyboard.press('Escape'); await page.waitForSelector('#p-reset');
    await page.click('#p-reset'); await page.click('#k-yes');
    await page.waitForFunction(() => window.__ih.state().screen === 'playing');
    await page.keyboard.down('KeyW'); await page.waitForTimeout(500); await page.keyboard.up('KeyW');
  };
  await once();
  const a = await mem();
  for (let i = 0; i < 6; i++) await once();
  const b = await mem();
  check(b.geometries === a.geometries && b.textures === a.textures && b.programs === a.programs, `counts unchanged after 6 more resets: ${JSON.stringify(a)} -> ${JSON.stringify(b)}`);
  // Quality changes resize the drawing buffer; they must not rebuild the scene either.
  await page.keyboard.press('Escape'); await page.waitForSelector('#p-set'); await page.click('#p-set');
  const frames = () => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(null)))));
  const cycle = async () => { for (const q of ['balanced', 'low', 'auto', 'low']) { await page.click(`[data-q="${q}"]`); await frames(); await page.waitForTimeout(300); } return mem(); };
  const c1 = await cycle(), c2 = await cycle(), c3 = await cycle();
  // A tier that draws a coarser or finer level of detail uploads those meshes the first time they are drawn;
  // after one full cycle every level in view has been seen, and nothing may grow from then on.
  check(c2.geometries === c1.geometries && c3.geometries === c1.geometries, `quality switching keeps the scene geometry (${a.geometries} before, ${c1.geometries} -> ${c3.geometries} over three cycles)`);
  // The first switch away from Low creates the shadow/environment textures once; after that nothing may grow.
  check(c2.textures === c1.textures && c3.textures === c1.textures && c3.programs === c2.programs, `repeated quality cycles are stable: ${JSON.stringify(c1)} -> ${JSON.stringify(c3)}`);
  const maps = async (q) => { await page.click(`[data-q="${q}"]`); await page.waitForTimeout(300); return page.evaluate(() => window.__ih.stats().shadowMaps); };
  const rooms = await page.evaluate(() => Object.keys(window.__ih.state().boxes).length >= 0 && window.__ih.stats().shadowMaps);
  check(rooms === 0, 'Low keeps no shadow maps');
  const baked = await maps('balanced');
  check(baked >= 10, `Balanced bakes one sun shadow map per room (${baked})`);
  check(await maps('low') === 0, 'and Low releases them again');
  check(await page.evaluate(() => typeof window.__app) === 'undefined', 'the production build exposes no writable game handle');
  check(errors.length === 0, 'no page errors: ' + errors.join('; '));
  await browser.close();
});

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
if (failed.length) { console.log(failed.map((f) => ` - ${f.test}: ${f.what}`).join('\n')); process.exit(1); }

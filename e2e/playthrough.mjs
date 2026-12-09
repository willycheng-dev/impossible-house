// Full six-chapter playthrough in a real browser against the production build, from the normal
// entry (title screen → Start), using only ordinary player input:
//   --input=mouse  keyboard (W, E) + mouse drag        (default)
//   --input=touch  multi-touch: walk stick, look drag, Use button
// Other options: --quality=low|balanced|auto  --size=800x450  --shots=dir  --lang=en|zh  --chapters=N (stop after N)
import { mkdirSync, writeFileSync } from 'node:fs';
import { Bot } from './bot.mjs';
import { BrowserDriver, launch } from './browserDriver.mjs';
import * as route from './route.mjs';
import { TouchDriver } from './touchDriver.mjs';

const arg = (k, d) => (process.argv.find((a) => a.startsWith(`--${k}=`)) ?? `--${k}=${d}`).split('=')[1];
const input = arg('input', 'mouse'), touch = input === 'touch';
const [width, height] = arg('size', touch ? '844x390' : '800x450').split('x').map(Number);
const quality = arg('quality', 'low'), lang = arg('lang', 'en'), upTo = Number(arg('chapters', '6'));
const shots = arg('shots', `e2e/out/playthrough-${input}`);
const video = arg('video', '');
mkdirSync(shots, { recursive: true });

const t0 = Date.now();
const { browser, context, page, errors } = await launch({ width, height, quality, lang, touch, profile: `e2e-${input}-${width}`, ...(video ? { video } : {}) });
const timeline = [];
const log = (s) => { timeline.push({ t: (Date.now() - t0) / 1000, what: s.trim() }); console.log(`[${((Date.now() - t0) / 1000).toFixed(0).padStart(4)}s] ${s}`); };
const fail = async (msg) => { console.error('FAIL: ' + msg); await page.screenshot({ path: `${shots}/FAILED.png` }).catch(() => {}); await browser.close(); process.exit(1); };
const press = (sel) => (touch ? page.tap(sel) : page.click(sel));
const st = () => page.evaluate(() => window.__ih.state());
const playing = () => page.waitForFunction(() => window.__ih.state().screen === 'playing');
const pause = async () => { if (touch) await page.tap('#b-pause'); else await page.keyboard.press('Escape'); await page.waitForSelector('#p-resume'); };

try {
  // Normal entry: the title screen offers only Start on a clean profile.
  if (await page.locator('#m-new').count()) await fail('clean profile unexpectedly offers Continue');
  await page.screenshot({ path: `${shots}/00-title.png` });
  await press('#m-start');
  await playing();
  const d = touch ? new TouchDriver(page, await context.newCDPSession(page), { width, height }) : new BrowserDriver(page, { width, height });
  await d.grab();
  globalThis.__driver = d;
  const bot = new Bot(d, log);
  let n = 0;
  bot.onMark = async (name) => {
    await bot.idle(3); await page.screenshot({ path: `${shots}/${String(++n).padStart(2, '0')}-${name}.png` }); log('  shot ' + name);
    if (name === 'ch6-home-door') {
      // Keep the game's own checkpoint from this moment so the layout run can reach the end screen quickly.
      await bot.idle(40);
      const save = await page.evaluate((k) => localStorage.getItem(k), `impossible-house.save.v1.e2e-${input}-${width}`);
      if (save) writeFileSync('e2e/out/near-ending-save.json', save);
    }
  };
  for (let c = 1; c <= upTo; c++) { log(`chapter ${c}`); await route[`chapter${c}`](bot); }

  const s = await st();
  if (touch && !s.touch) await fail('game never switched to touch mode');
  if (!s.completed.slice(1, upTo + 1).every(Boolean)) await fail('chapters not complete: ' + JSON.stringify(s.completed));
  await d.release();
  const stats = await page.evaluate(() => window.__ih.stats());

  if (upTo === 6) {
    if (s.room !== 'court') await fail('ending did not happen in the courtyard: ' + s.room);
    await page.waitForFunction(() => window.__ih.state().screen === 'end', null, { timeout: 15000 });
    await page.waitForTimeout(700);
    await page.screenshot({ path: `${shots}/${String(++n).padStart(2, '0')}-end-screen.png` });
    log('end screen shown');

    // The save written during play must bring a reload back to a finished game, not a fresh one.
    await page.reload();
    await page.waitForFunction(() => typeof window.__ih === 'object' && !document.getElementById('boot'));
    if (!(await page.locator('#m-new').count())) await fail('no Continue after reload');
    await press('#m-start');
    await playing();
    const r = await st();
    if (!r.completed.slice(1).every(Boolean)) await fail('progress lost after reload: ' + JSON.stringify(r.completed));
    if (!r.latched.socket3 || !r.latched.socket4 || !r.latched.socket5) await fail('pedestal state lost after reload');
    if (r.pairs['hall.home'] !== 'court.home') await fail('way home closed after reload');
    log(`reload restored: room ${r.room}, all chapters complete, way home open`);

    // After the ending: replay a chapter from the chapter list, then start over.
    await pause();
    await press('#p-chap');
    await page.waitForSelector('[data-ch="3"]');
    if ((await page.locator('[data-ch]').count()) !== 6) await fail('not every chapter is replayable after the ending');
    await page.screenshot({ path: `${shots}/${String(++n).padStart(2, '0')}-chapter-select.png` });
    await press('[data-ch="3"]');
    await playing();
    const c3 = await st();
    if (c3.room !== 'm3' || c3.latched.socket3 || !c3.completed.slice(1).every(Boolean) || !c3.latched.socket5) await fail('replaying chapter 3 did not reset just that chapter: ' + JSON.stringify(c3.latched));
    log('chapter select: chapter 3 reset on its own, the rest untouched');
    await pause();
    await press('#p-restart');
    await press('#k-yes');
    await playing();
    const fresh = await st();
    if (fresh.completed.some(Boolean) || fresh.room !== 'court' || fresh.latched.socket5 || fresh.pairs['hall.home']) await fail('start over did not wipe progress');
    log('start over: clean slate');
  }
  if (errors.length) await fail('page errors:\n' + errors.join('\n'));

  const ft = stats.frameTimes.slice().sort((a, b) => a - b);
  const summary = {
    result: 'PASS', date: new Date().toISOString(), input, lang, viewport: `${width}x${height}`, quality, chapters: upTo, botSteps: d.steps, gameTicks: s.tick,
    ...(touch ? { stepsWithTwoFingersDown: d.multiTouchSteps } : {}),
    wallSeconds: Math.round((Date.now() - t0) / 1000), renderer: stats.gl,
    frameMs: { median: ft[ft.length >> 1], p95: ft[Math.floor(ft.length * 0.95)] }, memory: stats.memory, programs: stats.programs,
    build: await page.evaluate(() => window.__ih.build ?? null), timeline,
  };
  writeFileSync(`${shots}/result.json`, JSON.stringify(summary, null, 2));
  console.log(JSON.stringify({ ...summary, timeline: undefined }, null, 2));
  const vid = video ? page.video() : null;
  await context.close();
  if (vid) { const pth = await vid.path(); writeFileSync(`${shots}/video-path.txt`, pth); }
  await browser.close();
} catch (e) {
  const s = await st().catch(() => null);
  if (s) console.error(`state: room ${s.room} pos ${s.pos.x.toFixed(2)},${s.pos.z.toFixed(2)} yaw ${s.yaw.toFixed(2)} focus ${s.focus.kind} screen ${s.screen}`);
  if (errors.length) console.error(errors.join('\n'));
  if (process.env.TRACE && globalThis.__driver?.trace) console.error(globalThis.__driver.trace.join('\n'));
  await fail(e.stack ?? String(e));
}

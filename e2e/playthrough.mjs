// Full six-chapter playthrough in a real browser against the production build,
// from the normal entry (title screen → Start) with keyboard + mouse only.
//   node e2e/playthrough.mjs [--quality=low|balanced|auto] [--size=800x450] [--shots=dir]
import { mkdirSync, writeFileSync } from 'node:fs';
import { Bot } from './bot.mjs';
import { BrowserDriver, launch } from './browserDriver.mjs';
import { fullRoute } from './route.mjs';

const arg = (k, d) => (process.argv.find((a) => a.startsWith(`--${k}=`)) ?? `--${k}=${d}`).split('=')[1];
const [width, height] = arg('size', '800x450').split('x').map(Number);
const quality = arg('quality', 'low'), shots = arg('shots', 'e2e/out/playthrough');
mkdirSync(shots, { recursive: true });

const t0 = Date.now();
const { browser, page, errors } = await launch({ width, height, quality, profile: 'e2e-play' });
const log = (s) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0).padStart(4)}s] ${s}`);
const fail = async (msg) => { console.error('FAIL: ' + msg); await page.screenshot({ path: `${shots}/FAILED.png` }).catch(() => {}); await browser.close(); process.exit(1); };

try {
  // Normal entry: the title screen offers only Start on a clean profile.
  if (await page.locator('#m-new').count()) await fail('clean profile unexpectedly offers Continue');
  await page.screenshot({ path: `${shots}/00-title.png` });
  await page.click('#m-start');
  await page.waitForFunction(() => window.__ih.state().screen === 'playing');
  const d = new BrowserDriver(page, { width, height });
  await d.grab();
  const bot = new Bot(d, log);
  let n = 0;
  bot.onMark = async (name) => { await bot.idle(3); await page.screenshot({ path: `${shots}/${String(++n).padStart(2, '0')}-${name}.png` }); log('  shot ' + name); };
  await fullRoute(bot, log);

  const s = await page.evaluate(() => window.__ih.state());
  if (!s.completed.slice(1).every(Boolean)) await fail('not all chapters complete: ' + JSON.stringify(s.completed));
  if (s.room !== 'court') await fail('ending did not happen in the courtyard: ' + s.room);
  await d.release();
  await page.waitForFunction(() => window.__ih.state().screen === 'end', null, { timeout: 15000 });
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${shots}/${String(++n).padStart(2, '0')}-end-screen.png` });
  log('end screen shown');

  // The save written during play must bring a reload back to a finished game, not a fresh one.
  const stats = await page.evaluate(() => window.__ih.stats());
  await page.reload();
  await page.waitForFunction(() => typeof window.__ih === 'object' && !document.getElementById('boot'));
  if (!(await page.locator('#m-new').count())) await fail('no Continue after reload');
  await page.click('#m-start');
  await page.waitForFunction(() => window.__ih.state().screen === 'playing');
  const r = await page.evaluate(() => window.__ih.state());
  if (!r.completed.slice(1).every(Boolean)) await fail('progress lost after reload: ' + JSON.stringify(r.completed));
  if (!r.latched.socket3 || !r.latched.socket4 || !r.latched.socket5) await fail('pedestal state lost after reload');
  log(`reload restored: room ${r.room}, all chapters complete`);
  if (errors.length) await fail('page errors:\n' + errors.join('\n'));

  const ft = stats.frameTimes.slice().sort((a, b) => a - b);
  const summary = {
    result: 'PASS', date: new Date().toISOString(), viewport: `${width}x${height}`, quality, botSteps: d.steps, gameTicks: s.tick,
    wallSeconds: Math.round((Date.now() - t0) / 1000), renderer: stats.gl,
    frameMs: { median: ft[ft.length >> 1], p95: ft[Math.floor(ft.length * 0.95)] }, memory: stats.memory, programs: stats.programs,
  };
  writeFileSync(`${shots}/result.json`, JSON.stringify(summary, null, 2));
  console.log(JSON.stringify(summary, null, 2));
  await browser.close();
} catch (e) {
  const st = await page.evaluate(() => window.__ih.state()).catch(() => null);
  if (st) console.error(`state: room ${st.room} pos ${st.pos.x.toFixed(2)},${st.pos.z.toFixed(2)} yaw ${st.yaw.toFixed(2)} focus ${st.focus.kind} screen ${st.screen}`);
  if (errors.length) console.error(errors.join('\n'));
  await fail(e.stack ?? String(e));
}

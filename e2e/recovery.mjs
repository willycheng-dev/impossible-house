// Chapter 5 mistake-and-recover run in a real browser, with ordinary input only.
// Plays chapters 1-4 normally, then deliberately takes a wrong route in chapter 5:
// both dials are set before the box has been fetched, which leads to the pedestal
// side of the display room with the box out of reach behind the glass. The run checks
// that this is not a dead end, that the hints describe the actual situation, and then
// undoes the mistake on foot and finishes the chapter the proper way.
import { mkdirSync, writeFileSync } from 'node:fs';
import { Bot } from './bot.mjs';
import { BrowserDriver, launch } from './browserDriver.mjs';
import * as route from './route.mjs';

const out = 'e2e/out/recovery';
mkdirSync(out, { recursive: true });
const width = 800, height = 450, t0 = Date.now();
const { browser, page, errors } = await launch({ width, height, quality: 'low', profile: 'e2e-recovery' });
const log = (s) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0).padStart(4)}s] ${s}`);
const checks = [];
const check = (ok, what) => { checks.push({ ok: !!ok, what }); log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); };
const blocked = async (p) => { try { await p; return false; } catch (e) { return /timed out/.test(String(e)); } };

try {
  await page.click('#m-start');
  await page.waitForFunction(() => window.__ih.state().screen === 'playing');
  const d = new BrowserDriver(page, { width, height });
  await d.grab();
  const bot = new Bot(d, log);
  await route.chapter1(bot, { wanderBack: false });
  for (const c of [2, 3, 4]) { log(`chapter ${c}`); await route[`chapter${c}`](bot); }
  let s = await d.state();
  check(s.completed.slice(1, 5).every(Boolean) && !s.completed[5], 'chapters 1-4 finished by normal play');

  log('chapter 5, wrong order: both dials first');
  const alpha = async (to) => { await bot.goTo(1.6, -2.8); await bot.turnDial('alpha', 1.6, 1.25, -3.93, to); };
  const beta = async (to) => { await bot.goTo(2.5, -1.6); await bot.turnDial('beta', 3.43, 1.25, -1.6, to); };
  await alpha('relay');
  await bot.through('h5.a');
  await beta('socket');
  await bot.goTo(2.2, 0);
  await bot.through('p5.b');
  s = await d.state();
  check(s.room === 's5', 'arrived in the display room from the relay room');
  check(await blocked(bot.goTo(-2.4, -0.7, { timeout: 60 })), 'the glass really keeps the player from the box');
  s = await d.state();
  check(s.pos.x > 0.2 && s.held === null && s.focus.kind !== 'pickup', 'box is visible but cannot be picked up from this side');
  check(s.boxes.box5.room === 's5' && s.boxes.box5.phase === 'free' && !s.latched.socket5, 'the one box is still where it was');
  await bot.face(s.boxes.box5.pos.x, s.boxes.box5.pos.y, s.boxes.box5.pos.z);
  await page.screenshot({ path: `${out}/01-wrong-side-of-glass.png` });

  // Ask for all three hint tiers here: they must talk about this situation.
  for (let i = 0; i < 3; i++) { await page.keyboard.press('KeyH'); await page.waitForTimeout(250); }
  const hints = await page.locator('#hints:not(.hidden) li').allTextContents();
  const stage = (await page.evaluate(() => window.__ih.state())).hintStage;
  await page.screenshot({ path: `${out}/02-hints-on-wrong-side.png` });
  check(hints.length === 3, 'three hint tiers shown');
  check(stage === 'c5.needPickup', `hints are for this situation (stage ${stage})`);
  log('  hints: ' + hints.join(' | '));
  await page.keyboard.press('KeyH'); await page.waitForTimeout(250);      // a fourth press closes the panel
  check(await page.locator('#hints.hidden').count() === 1, 'hint panel closed again');
  d.cache = null;

  log('undo on foot and solve properly');
  await bot.goTo(3.2, 0);
  await bot.through('s5.b');
  await beta('exit');
  await bot.goTo(0, 2);
  await bot.through('p5.a');
  await alpha('pickup');
  await route.chapter5(bot);
  s = await d.state();
  check(s.completed[5] && s.room === 'hall' && s.latched.socket5, 'chapter 5 completed after the detour');
  check(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors.join('; ') : ''));
  await page.screenshot({ path: `${out}/03-chapter5-done.png` });
  const build = await page.evaluate(() => window.__ih.build);
  const failed = checks.filter((c) => !c.ok);
  writeFileSync(`${out}/result.json`, JSON.stringify({ result: failed.length ? 'FAIL' : 'PASS', date: new Date().toISOString(), build, viewport: `${width}x${height}`, stage, hints, checks, wallSeconds: Math.round((Date.now() - t0) / 1000), gameTicks: s.tick }, null, 2));
  console.log(failed.length ? `FAIL (${failed.length})` : `PASS ${checks.length}/${checks.length}`);
  await browser.close();
  process.exit(failed.length ? 1 : 0);
} catch (e) {
  console.error('FAIL: ' + (e.stack ?? e));
  await page.screenshot({ path: `${out}/FAILED.png` }).catch(() => {});
  await browser.close();
  process.exit(1);
}

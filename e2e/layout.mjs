// Layout matrix: every screen of the interface at the required sizes, in both languages,
// with automatic checks for clipping, overlap, touch-target size and overflow.
//   node e2e/layout.mjs [--only=390x844]
// Uses e2e/out/near-ending-save.json (written by a real playthrough) to reach the end screen quickly;
// that save is loaded through the ordinary Continue button.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { Bot } from './bot.mjs';
import { BrowserDriver, launch } from './browserDriver.mjs';
import { TouchDriver } from './touchDriver.mjs';

const out = 'e2e/out/layout'; mkdirSync(out, { recursive: true });
const only = (process.argv.find((a) => a.startsWith('--only=')) ?? '').split('=')[1];
const MATRIX = [
  { w: 1440, h: 900, touch: false }, { w: 1280, h: 720, touch: false },
  { w: 844, h: 390, touch: true }, { w: 390, h: 844, touch: true },
].filter((m) => !only || only === `${m.w}x${m.h}`);
const nearEnd = existsSync('e2e/out/near-ending-save.json') ? readFileSync('e2e/out/near-ending-save.json', 'utf8') : null;
const problems = [], report = [];

/** Runs in the page: measure everything visible in the interface. */
function audit(minTarget) {
  const vw = innerWidth, vh = innerHeight, issues = [];
  const vis = (e) => { const s = getComputedStyle(e), r = e.getBoundingClientRect(); return s.display !== 'none' && s.visibility !== 'hidden' && Number(s.opacity) > 0.05 && r.width > 0 && r.height > 0 && !e.closest('.hidden'); };
  const name = (e) => (e.id ? '#' + e.id : e.dataset.q ? `[q=${e.dataset.q}]` : e.dataset.ch ? `[ch=${e.dataset.ch}]` : e.tagName.toLowerCase() + '.' + e.className) + ` "${(e.textContent || e.getAttribute('aria-label') || '').trim().slice(0, 18)}"`;
  const topLayer = document.querySelector('#layer .veil');
  const scope = topLayer ?? document.getElementById('ui');
  const controls = [...scope.querySelectorAll('button, input')].filter(vis);
  const rects = controls.map((e) => ({ e, r: e.getBoundingClientRect() }));
  for (const { e, r } of rects) {
    // A control inside a scrolling panel may be below the fold; it must then be reachable by scrolling.
    const scroller = e.closest('.panel');
    const scrollable = scroller && scroller.scrollHeight > scroller.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(scroller).overflowY);
    if (r.left < -0.5 || r.right > vw + 0.5) issues.push(`${name(e)} leaves the screen horizontally (${r.left.toFixed(0)}..${r.right.toFixed(0)} of ${vw})`);
    if ((r.top < -0.5 || r.bottom > vh + 0.5) && !scrollable) issues.push(`${name(e)} leaves the screen vertically (${r.top.toFixed(0)}..${r.bottom.toFixed(0)} of ${vh})`);
    if (e.tagName === 'BUTTON') {
      if (r.width < minTarget - 0.5 || r.height < minTarget - 0.5) issues.push(`${name(e)} is ${r.width.toFixed(0)}x${r.height.toFixed(0)}, below ${minTarget}px`);
      if (e.scrollWidth > e.clientWidth + 1) issues.push(`${name(e)} text is clipped`);
    } else {
      const row = e.closest('.field')?.getBoundingClientRect();
      if (row && row.height < minTarget - 0.5) issues.push(`${name(e)} row is only ${row.height.toFixed(0)}px tall`);
    }
  }
  for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) {
    const a = rects[i].r, b = rects[j].r;
    if (rects[i].e.contains(rects[j].e) || rects[j].e.contains(rects[i].e)) continue;
    if (a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1) issues.push(`${name(rects[i].e)} overlaps ${name(rects[j].e)}`);
  }
  if (!topLayer) {
    // In-game: fixed HUD elements must not sit on top of each other or leave the screen.
    const hud = ['#chip', '#hudbtns', '#prompt', '#tut', '#act', '#hints', '#toast.on', '#stickhint'].map((s) => document.querySelector(s)).filter((e) => e && vis(e));
    for (const e of hud) { const r = e.getBoundingClientRect(); if (r.left < -0.5 || r.right > vw + 0.5 || r.top < -0.5 || r.bottom > vh + 0.5) issues.push(`${name(e)} leaves the screen`); }
    for (let i = 0; i < hud.length; i++) for (let j = i + 1; j < hud.length; j++) {
      const a = hud[i].getBoundingClientRect(), b = hud[j].getBoundingClientRect();
      if (a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1) issues.push(`${name(hud[i])} overlaps ${name(hud[j])}`);
    }
  } else {
    const p = topLayer.querySelector('.panel').getBoundingClientRect();
    if (p.left < -0.5 || p.right > vw + 0.5 || p.top < -0.5 || p.bottom > vh + 0.5) issues.push(`panel leaves the screen (${p.left.toFixed(0)},${p.top.toFixed(0)} ${p.width.toFixed(0)}x${p.height.toFixed(0)})`);
  }
  for (const e of [...scope.querySelectorAll('h1, h2, h3, p, li, .name, .sub, #chip, #prompt span, #tut, #toast.on')].filter(vis)) {
    const r = e.getBoundingClientRect();
    if (r.left < -0.5 || r.right > vw + 0.5) issues.push(`text ${name(e)} runs off the screen`);
  }
  if (document.documentElement.scrollWidth > vw + 1 || document.documentElement.scrollHeight > vh + 1) issues.push('page scrolls');
  const c = document.getElementById('view').getBoundingClientRect();
  if (Math.abs(c.width - vw) > 1 || Math.abs(c.height - vh) > 1) issues.push(`canvas is ${c.width}x${c.height}, viewport ${vw}x${vh}`);
  return issues;
}

for (const m of MATRIX) for (const lang of ['en', 'zh']) {
  const tag = `${m.w}x${m.h}-${lang}`, min = m.touch ? 48 : 40;
  const { browser, context, page, errors } = await launch({ width: m.w, height: m.h, touch: m.touch, scale: m.touch ? 2 : 1, lang, quality: 'low', profile: `layout-${tag}` });
  const press = (sel) => (m.touch ? page.tap(sel) : page.click(sel));
  const shot = async (name) => {
    await page.waitForTimeout(350);
    const issues = await page.evaluate(audit, min);
    await page.screenshot({ path: `${out}/${tag}-${name}.png` });
    report.push({ view: tag, screen: name, issues });
    for (const i of issues) problems.push(`${tag} / ${name}: ${i}`);
    console.log(`${issues.length ? '✗' : '✓'} ${tag} ${name}${issues.length ? '\n    ' + issues.join('\n    ') : ''}`);
  };
  try {
    await shot('title');
    await press('#m-set'); await shot('title-settings'); await press('#s-back');
    await press('#m-start');
    await page.waitForFunction(() => window.__ih.state().screen === 'playing');
    const d = m.touch ? new TouchDriver(page, await context.newCDPSession(page), { width: m.w, height: m.h }) : new BrowserDriver(page, { width: m.w, height: m.h });
    await d.grab();
    const bot = new Bot(d);
    await bot.goTo(0, 3.2);                                // walk a little: tutorial lines, controls visible
    await d.release();
    await shot('hud');
    await press('#b-hint'); await page.waitForTimeout(200); await press('#h-more'); await page.waitForTimeout(200); await press('#h-more');
    await shot('hints');
    await press('#h-close');
    await press('#b-pause'); await page.waitForSelector('#p-resume'); await shot('pause');
    await press('#p-set'); await shot('settings'); await press('#s-back');
    await press('#p-chap'); await shot('chapters'); await press('#c-back');
    await press('#p-reset'); await shot('confirm'); await press('#k-no');
    await press('#p-resume');
    if (m.touch) {
      // Rotating the device mid-game: the view re-fits, nothing is stuck, the game goes on.
      const before = await page.evaluate(() => window.__ih.state());
      await page.setViewportSize({ width: m.h, height: m.w });
      await page.waitForTimeout(700);
      const issues = await page.evaluate(audit, min);
      const after = await page.evaluate(() => ({ s: window.__ih.state(), buf: window.__ih.stats().buffer, vw: innerWidth, vh: innerHeight }));
      if (Math.abs(after.buf[0] / after.buf[1] - after.vw / after.vh) > 0.02) issues.push(`drawing buffer ${after.buf} does not match rotated viewport ${after.vw}x${after.vh}`);
      if (after.s.room !== before.room || after.s.speed > 0.01 || after.s.screen !== 'playing') issues.push('rotation disturbed the game');
      await page.screenshot({ path: `${out}/${tag}-rotated.png` });
      report.push({ view: tag, screen: 'rotated', issues });
      for (const i of issues) problems.push(`${tag} / rotated: ${i}`);
      console.log(`${issues.length ? '✗' : '✓'} ${tag} rotated${issues.length ? '\n    ' + issues.join('\n    ') : ''}`);
      await page.setViewportSize({ width: m.w, height: m.h });
      await page.waitForTimeout(500);
    }
    if (errors.length) problems.push(`${tag}: page errors ${errors.join('; ')}`);
  } catch (e) {
    problems.push(`${tag}: ${e.message}`);
    console.log(`✗ ${tag} aborted: ${e.message}`);
    await page.screenshot({ path: `${out}/${tag}-FAILED.png` }).catch(() => {});
  }
  await browser.close();
  if (!nearEnd) continue;
  // Finish the game from a real save made just before the last doorway, to check the end screen at this size.
  const fin = await launch({ width: m.w, height: m.h, touch: m.touch, scale: m.touch ? 2 : 1, lang, quality: 'low', profile: `layout-end-${tag}`, save: nearEnd });
  try {
    const page = fin.page, context = fin.context;
    const press = (sel) => (m.touch ? page.tap(sel) : page.click(sel));
    const shot = async (name) => {
      await page.waitForTimeout(350);
      const issues = await page.evaluate(audit, min);
      await page.screenshot({ path: `${out}/${tag}-${name}.png` });
      report.push({ view: tag, screen: name, issues });
      for (const i of issues) problems.push(`${tag} / ${name}: ${i}`);
      console.log(`${issues.length ? '✗' : '✓'} ${tag} ${name}${issues.length ? '\n    ' + issues.join('\n    ') : ''}`);
    };
    await shot('title-continue');
    await press('#m-start');
    await page.waitForFunction(() => window.__ih.state().screen === 'playing');
    // The last few steps home are walked in a small window on desktop sizes (software rendering makes a
    // large one too slow to steer in); the window is put back to the size under test for the end screen.
    const walk = m.touch ? { width: m.w, height: m.h } : { width: 640, height: 360 };
    if (!m.touch) await page.setViewportSize(walk);
    const d2 = m.touch ? new TouchDriver(page, await context.newCDPSession(page), walk) : new BrowserDriver(page, walk);
    await d2.grab();
    const bot2 = new Bot(d2);
    await bot2.goTo(-3.6, 7.6);
    await bot2.through('hall.home');
    // The end screen may come up while the bot is still walking; that is the expected outcome, not a failure.
    await bot2.goTo(5.2, -3.6).catch((e) => { if (!/not in play: end/.test(String(e))) throw e; });
    await d2.release();
    await page.waitForFunction(() => window.__ih.state().screen === 'end', null, { timeout: 20000 });
    if (!m.touch) { await page.setViewportSize({ width: m.w, height: m.h }); await page.waitForTimeout(400); }
    await shot('end');
    await press('#e-chap'); await shot('end-chapters'); await press('#c-back');
    await press('#e-restart'); await shot('end-confirm'); await press('#k-no');
    await press('#e-go');
    await page.waitForFunction(() => window.__ih.state().screen === 'playing');
    if (fin.errors.length) problems.push(`${tag}: page errors ${fin.errors.join('; ')}`);
  } catch (e) {
    problems.push(`${tag} (end): ${e.message}`);
    console.log(`✗ ${tag} end aborted: ${e.message}`);
    await fin.page.screenshot({ path: `${out}/${tag}-end-FAILED.png` }).catch(() => {});
  }
  await fin.browser.close();
}
writeFileSync(`${out}/report.json`, JSON.stringify({ date: new Date().toISOString(), screens: report.length, problems, report }, null, 2));
console.log(`\n${report.length} screens checked, ${problems.length} problems`);
if (problems.length) process.exit(1);

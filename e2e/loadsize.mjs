// Download size of the production build (developer measurement; preview server).
//   node e2e/loadsize.mjs [out.json]
// For a desktop profile (Auto) and a phone profile (touch): bytes fetched until the title screen appears
// ("first load") and until every room's art has streamed in ("everything"), grouped by kind.
import { writeFileSync } from 'node:fs';
import { BASE } from './browserDriver.mjs';
import { chromium, GL_ARGS } from './pw.mjs';

const kindOf = (u) => (u.includes('/art/tex/') ? 'textures' : u.includes('/art/models/') ? 'models' : u.includes('/art/hdri/') || u.includes('/art/sky/') ? 'environment' : u.includes('/art/') || u.includes('basis') ? 'art runtime' : 'app');
async function measure(name, touch) {
  const browser = await chromium.launch({ args: GL_ARGS });
  const context = await browser.newContext({ viewport: touch ? { width: 844, height: 390 } : { width: 1280, height: 720 }, hasTouch: touch, isMobile: touch, deviceScaleFactor: touch ? 2 : 1 });
  const page = await context.newPage();
  const got = [];
  page.on('response', async (r) => { try { const b = await r.body(); got.push({ url: new URL(r.url()).pathname, bytes: b.length, kind: kindOf(r.url()) }); } catch { /* aborted */ } });
  const sum = () => { const o = { files: got.length, bytes: 0, byKind: {} }; for (const g of got) { o.bytes += g.bytes; o.byKind[g.kind] = (o.byKind[g.kind] ?? 0) + g.bytes; } return o; };
  const t0 = Date.now();
  await page.goto(`${BASE}?bridge=1&profile=loadsize-${name}`);
  await page.waitForFunction(() => typeof window.__ih === 'object' && !document.getElementById('boot'), null, { timeout: 240000 });
  await page.waitForTimeout(500);
  const first = { ...sum(), seconds: (Date.now() - t0) / 1000 };
  await page.waitForFunction(() => window.__ih.stats().assets.complete, null, { timeout: 600000 });
  await page.waitForTimeout(500);
  const all = { ...sum(), seconds: (Date.now() - t0) / 1000 };
  const stats = await page.evaluate(() => { const s = window.__ih.stats(); return { memory: s.memory, programs: s.programs, assets: s.assets, gl: s.gl }; });
  await browser.close();
  return { profile: name, firstLoad: first, everything: all, stats, largest: [...got].sort((a, b) => b.bytes - a.bytes).slice(0, 8) };
}
const out = { note: 'Uncompressed transfer sizes as served by the preview server (KTX2 and Meshopt GLB are already compressed; JS/CSS/HDR would shrink further with gzip or brotli on a real host). Seconds are for local loading with software rendering and mean nothing for a network.', desktop: await measure('desktop', false), phone: await measure('phone', true) };
const mb = (n) => (n / 1048576).toFixed(1) + ' MB';
for (const p of [out.desktop, out.phone]) console.log(p.profile, 'first load', mb(p.firstLoad.bytes), JSON.stringify(Object.fromEntries(Object.entries(p.firstLoad.byKind).map(([k, v]) => [k, mb(v)]))), '| everything', mb(p.everything.bytes), JSON.stringify(Object.fromEntries(Object.entries(p.everything.byKind).map(([k, v]) => [k, mb(v)]))));
if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify(out, null, 1));

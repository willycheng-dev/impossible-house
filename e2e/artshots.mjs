// Fixed art-review cameras (developer tool; needs the dev server because it places the camera directly).
// Not gameplay evidence: playthrough verification never uses this.
//   IH_URL=http://127.0.0.1:5173/ node e2e/artshots.mjs <out-dir> [quality] [filter]
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { launch } from './browserDriver.mjs';
// Two presented frames, so a screenshot never lands between a state change and the frame that draws it.
const settle = (page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(null)))));
const [dir, quality = 'auto', filter = ''] = process.argv.slice(2);
mkdirSync(dir, { recursive: true });
const cams = JSON.parse(readFileSync(new URL('./artcams.json', import.meta.url), 'utf8')).filter((c) => c.includes(filter));
const size = (process.env.SIZE ?? '1280x720').split('x').map(Number);
const { browser, page, errors } = await launch({ width: size[0], height: size[1], quality, profile: 'artshots', touch: process.env.TOUCH === '1', scale: Number(process.env.DPR ?? 1) });
await page.click('#m-start');
await page.waitForTimeout(400);
// Wait until the whole art library has streamed in (new builds only).
await page.evaluate(async () => { const v = window.__app?.view; if (v?.complete) await v.complete; });
if (process.env.HIDE_UI !== '0') await page.addStyleTag({ content: '#ui{display:none!important}' });
if (process.env.EVAL) await page.evaluate(process.env.EVAL);
const stats = [];
for (const v of cams) {
  const [room, x, z, yaw, pitch, name] = v.split(',');
  await page.evaluate(([room, x, z, yaw, pitch]) => {
    const w = window.__app.world, p = w.player;
    const y = Number(room === 'hall' && Number(x) > 4.4 && Number(z) < 4 ? 4.2 : 0) + 0.012;
    p.room = room; p.pos = { x: Number(x), y, z: Number(z) }; p.prevPos = { ...p.pos }; p.vel = { x: 0, y: 0, z: 0 };
    p.yaw = Number(yaw) * Math.PI / 180; p.pitch = Number(pitch) * Math.PI / 180; p.eyeLag = 0;
  }, [room, x, z, yaw, pitch]);
  await page.waitForTimeout(Number(process.env.WAIT ?? 1200));
  await page.evaluate(() => window.__ih.resetFrameTimes?.());
  await page.waitForTimeout(Number(process.env.MEASURE ?? 600));
  const s = await page.evaluate(() => { const s = window.__ih.stats(); const f = [...(s.frameTimes ?? [])].sort((a, b) => a - b); return { passes: s.portal?.passes, calls: s.portal?.calls, triangles: s.portal?.triangles, frameMs: f.length ? f[f.length >> 1] : null, memory: s.memory }; });
  stats.push({ name, ...s });
  await settle(page);
  await page.screenshot({ path: `${dir}/${name}.png` });
}
writeFileSync(`${dir}/stats.json`, JSON.stringify(stats, null, 1));
if (errors.length) console.log([...new Set(errors)].join('\n'));
await browser.close();

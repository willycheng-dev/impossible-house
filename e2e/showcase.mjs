// Asset showcase (developer tool; dev server only): every important model from two views, in four modes:
//   game  = as lit in the game        neutral = same materials under plain white light
//   clay  = textures and colour removed (form only)      wire = triangle mesh
//   IH_URL=http://127.0.0.1:5173/ node e2e/showcase.mjs <out-dir> [filter]
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { launch } from './browserDriver.mjs';
// Two presented frames, so a screenshot never lands between a state change and the frame that draws it.
const settle = (page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(null)))));
const [dir, filter = ''] = process.argv.slice(2);
mkdirSync(dir, { recursive: true });
const items = JSON.parse(readFileSync(new URL('./showcase.json', import.meta.url), 'utf8')).filter((c) => c.name.includes(filter));
const size = (process.env.SIZE ?? '960x720').split('x').map(Number);
const { browser, page, errors } = await launch({ width: size[0], height: size[1], quality: 'auto', profile: 'showcase' });
await page.click('#m-start');
await page.waitForTimeout(400);
await page.evaluate(async () => { const v = window.__app?.view; if (v?.complete) await v.complete; });
await page.addStyleTag({ content: '#ui{display:none!important}' });
const MODES = [['game', 'lit', false], ['neutral', 'lit', true], ['clay', 'clay', true], ['wire', 'wire', true]];
const out = [];
for (const it of items) {
  for (let v = 0; v < it.views.length; v++) {
    const [cam, look] = it.views[v];
    const dx = look[0] - cam[0], dy = look[1] - cam[1], dz = look[2] - cam[2];
    const yaw = Math.atan2(-dx, -dz), pitch = Math.atan2(dy, Math.hypot(dx, dz));
    for (const [label, mode, neutral] of MODES) {
      await page.evaluate(([room, at, y, cam, yaw, pitch, mode, neutral]) => {
        const a = window.__app, p = a.world.player;
        p.room = room; p.pos = { x: at[0], y: (y ?? 0) + 0.012, z: at[1] }; p.prevPos = { ...p.pos }; p.vel = { x: 0, y: 0, z: 0 };
        p.yaw = yaw; p.pitch = pitch; p.eyeLag = 0;
        a.view.debugCam = { x: cam[0], y: cam[1], z: cam[2] };
        a.view.setArtMode(mode, neutral);
      }, [it.room, it.at, it.y ?? 0, cam, yaw, pitch, mode, neutral]);
      await page.waitForTimeout(Number(process.env.WAIT ?? 700));
      const file = `${it.name}-${v + 1}-${label}.png`;
      await settle(page);
      await page.screenshot({ path: `${dir}/${file}` });
      out.push(file);
    }
  }
}
writeFileSync(`${dir}/index.json`, JSON.stringify({ items: items.map((i) => i.name), modes: MODES.map((m) => m[0]), files: out }, null, 1));
if (errors.length) console.log([...new Set(errors)].join('\n'));
await browser.close();

// Developer aid ONLY (not a test, not evidence): place the camera anywhere to review art and
// portal rendering quickly. Uses the dev handle, which exists on the development server only
// (`npm run dev`), never in a production build, and which the verification runs never touch.
//   IH_URL=http://localhost:5173/ node e2e/devlook.mjs out-dir quality "room,x,z,yawDeg,pitchDeg[,name]" ...
import { mkdirSync } from 'node:fs';
import { launch } from './browserDriver.mjs';
const [dir, quality, ...views] = process.argv.slice(2);
mkdirSync(dir, { recursive: true });
const size = (process.env.SIZE ?? '1280x720').split('x').map(Number);
const { browser, page, errors } = await launch({ width: size[0], height: size[1], quality, profile: 'devlook', extra: process.env.EXTRA ?? '' });
await page.click('#m-start');
await page.waitForTimeout(500);
for (const v of views) {
  const [room, x, z, yaw, pitch, name] = v.split(',');
  await page.evaluate(([room, x, z, yaw, pitch]) => {
    const w = window.__app.world, p = w.player;
    const y = Number(room === 'hall' && Number(x) > 4.4 && Number(z) < 4 ? 4.2 : 0) + 0.012;
    p.room = room; p.pos = { x: Number(x), y, z: Number(z) }; p.prevPos = { ...p.pos }; p.vel = { x: 0, y: 0, z: 0 };
    p.yaw = Number(yaw) * Math.PI / 180; p.pitch = Number(pitch) * Math.PI / 180; p.eyeLag = 0;
  }, [room, x, z, yaw, pitch]);
  await page.waitForTimeout(Number(process.env.WAIT ?? 900));
  await page.screenshot({ path: `${dir}/${name ?? `${room}_${x}_${z}_${yaw}`}.png` });
}
if (errors.length) console.log(errors.join('\n'));
await browser.close();

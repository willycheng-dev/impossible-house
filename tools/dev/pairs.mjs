// Before / after composites: node tools/dev/pairs.mjs <before-dir> <after-dir> <out-dir> [cellWidth]
// For every PNG present in both folders writes <out-dir>/<name>.jpg with the two frames side by side, labelled.
import { mkdirSync, readdirSync } from 'node:fs';
import sharp from 'sharp';
const [before, after, out, cw = '960'] = process.argv.slice(2);
const W = Number(cw);
mkdirSync(out, { recursive: true });
const names = readdirSync(before).filter((f) => f.endsWith('.png') && readdirSync(after).includes(f));
const label = (text, w) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="30"><rect width="100%" height="100%" fill="#111"/><text x="10" y="21" font-family="sans-serif" font-size="16" fill="#eee">${text}</text></svg>`);
for (const f of names) {
  const a = await sharp(`${before}/${f}`).resize({ width: W }).toBuffer({ resolveWithObject: true });
  const b = await sharp(`${after}/${f}`).resize({ width: W, height: a.info.height, fit: 'cover' }).toBuffer();
  const name = f.replace(/\.png$/, '');
  await sharp({ create: { width: W * 2 + 6, height: a.info.height + 30, channels: 3, background: '#111' } })
    .composite([
      { input: label(`${name} — before (commit d01ebf1)`, W), left: 0, top: 0 }, { input: label('after', W), left: W + 6, top: 0 },
      { input: a.data, left: 0, top: 30 }, { input: b, left: W + 6, top: 30 },
    ]).jpeg({ quality: 84 }).toFile(`${out}/${name}.jpg`);
}
console.log(names.length, 'pairs ->', out);

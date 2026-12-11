// Contact sheet of the source colour maps for the textures in the manifest (review aid).
import sharp from 'sharp';
import fs from 'node:fs';
const root = new URL('../../', import.meta.url).pathname;
const out = process.argv[2] ?? '/tmp/texsheet.jpg';
const filter = process.argv[3] ? new RegExp(process.argv[3]) : null;
const man = JSON.parse(fs.readFileSync(root + 'public/art/manifest.json', 'utf8'));
const ids = Object.keys(man.textures).filter((id) => !filter || filter.test(id)).sort();
const cell = 320, cols = Math.min(6, ids.length), rows = Math.ceil(ids.length / cols);
const comps = [];
for (let i = 0; i < ids.length; i++) {
  const src = `${root}assets-src/${ids[i]}/diff.png`;
  if (!fs.existsSync(src)) continue;
  // 2x2 tiled so repetition is visible
  const one = await sharp(src).resize(cell / 2, cell / 2).toBuffer();
  const tile = await sharp({ create: { width: cell, height: cell, channels: 3, background: '#000' } })
    .composite([{ input: one, left: 0, top: 0 }, { input: one, left: cell / 2, top: 0 }, { input: one, left: 0, top: cell / 2 }, { input: one, left: cell / 2, top: cell / 2 }]).png().toBuffer();
  const label = Buffer.from(`<svg width="${cell}" height="22"><rect width="100%" height="100%" fill="#000a"/><text x="4" y="16" font-size="14" fill="#fff" font-family="sans-serif">${ids[i]}</text></svg>`);
  const left = (i % cols) * cell, top = Math.floor(i / cols) * cell;
  comps.push({ input: tile, left, top }, { input: label, left, top });
}
await sharp({ create: { width: cols * cell, height: rows * cell, channels: 3, background: '#222' } }).composite(comps).jpeg({ quality: 82 }).toFile(out);
console.log(out, ids.length);

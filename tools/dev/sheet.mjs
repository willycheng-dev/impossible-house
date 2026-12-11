// Contact sheet of screenshots: node tools/dev/sheet.mjs <dir> <out.jpg> [cols] [cellWidth] [files...]
import sharp from 'sharp';
import fs from 'node:fs';
const [dir, out, cols = '3', w = '640', ...names] = process.argv.slice(2);
const all = names.length ? names : fs.readdirSync(dir).filter((f) => f.endsWith('.png')).sort();
const C = Number(cols), W = Number(w);
const meta = await sharp(`${dir}/${all[0]}`).metadata(), H = Math.round(W * meta.height / meta.width);
const comps = [];
for (let i = 0; i < all.length; i++) {
  const left = (i % C) * W, top = Math.floor(i / C) * H;
  comps.push({ input: await sharp(`${dir}/${all[i]}`).resize(W, H).toBuffer(), left, top });
  comps.push({ input: Buffer.from(`<svg width="${W}" height="20"><rect width="100%" height="100%" fill="#000b"/><text x="4" y="15" font-size="13" fill="#fff" font-family="sans-serif">${all[i].replace('.png', '')}</text></svg>`), left, top });
}
await sharp({ create: { width: C * W, height: Math.ceil(all.length / C) * H, channels: 3, background: '#111' } }).composite(comps).jpeg({ quality: 84 }).toFile(out);

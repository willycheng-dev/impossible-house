#!/usr/bin/env node
// Build tiling PBR texture sets (KTX2/Basis, 1024² + 512²) + copy HDRIs from assets-src/ into public/art/,
// and update manifest.json.  Usage: node tools/art/build_textures.mjs [--jobs N] [id ...]
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { updateManifest, ROOT } from './manifest.mjs';
import { encodeKTX2, log } from './ktx.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.join(ROOT, 'assets-src');
const OUT = path.join(ROOT, 'public/art');
const cfg = JSON.parse(fs.readFileSync(path.join(HERE, 'assets.json'), 'utf8'));
const SIZES = [1024, 512];
const MAPS = [['color', 'diff', 'color'], ['normal', 'nor_gl', 'normal'], ['arm', 'arm', 'arm']];

const args = process.argv.slice(2);
const isChild = args[0] === '--child';
if (isChild) args.shift();
let jobs = 3;
if (args[0] === '--jobs') { args.shift(); jobs = Math.max(1, +args.shift()); }
const only = args;

const findSrc = (id, base) => {
  for (const ext of ['png', 'jpg']) {
    const p = path.join(SRC, id, `${base}.${ext}`);
    if (fs.existsSync(p)) return p;
  }
  throw new Error(`${id}: missing source ${base}`);
};
const authorsOf = (info) => Object.keys(info.authors ?? {});
const readInfo = (id) => JSON.parse(fs.readFileSync(path.join(SRC, id, '_info.json'), 'utf8'));

async function rgba8(file, size) {
  // Sources are 8-bit sRGB-encoded (colour) or linear data PNG/JPG; values are passed through unchanged.
  const { data, info } = await sharp(file, { limitInputPixels: 1 << 28 })
    .removeAlpha().toColourspace('srgb')
    .resize(size, size, { kernel: 'lanczos3', fit: 'fill' })
    .ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  if (info.channels !== 4) throw new Error(`unexpected channel count ${info.channels} for ${file}`);
  return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
}

function renormalize(buf) {
  for (let i = 0; i < buf.length; i += 4) {
    const x = buf[i] / 127.5 - 1, y = buf[i + 1] / 127.5 - 1, z = buf[i + 2] / 127.5 - 1;
    const l = Math.hypot(x, y, z) || 1;
    buf[i] = Math.round((x / l + 1) * 127.5);
    buf[i + 1] = Math.round((y / l + 1) * 127.5);
    buf[i + 2] = Math.round((z / l + 1) * 127.5);
  }
}

async function buildTexture(id) {
  const info = readInfo(id);
  const dir = path.join(OUT, 'tex', id);
  fs.mkdirSync(dir, { recursive: true });
  const bytes = {}, encoding = {};
  for (const [name, base, kind] of MAPS) {
    const src = findSrc(id, base);
    for (const size of SIZES) {
      const raw = await rgba8(src, size);
      if (name === 'normal') renormalize(raw);
      const key = size === 1024 ? name : `${name}_${size}`;
      const { data, preset } = await encodeKTX2(raw, size, size, kind);
      const file = path.join(dir, `${key}.ktx2`);
      fs.writeFileSync(file + '.tmp', data);
      fs.renameSync(file + '.tmp', file);
      bytes[key] = data.length;
      encoding[key] = preset.startsWith('normalSmooth') ? 'uastc' : 'etc1s';
    }
  }
  const dims = info.dimensions ?? [1000, 1000];
  return {
    source: `https://polyhaven.com/a/${id}`,
    authors: authorsOf(info),
    license: 'CC0-1.0',
    sizeM: [+(dims[0] / 1000).toFixed(3), +(dims[1] / 1000).toFixed(3)],
    maps: ['color', 'normal', 'arm'],
    ext: 'ktx2',
    px: SIZES,
    bytes,
    encoding,
  };
}

function buildHdri(id) {
  const info = readInfo(id);
  const dir = path.join(OUT, 'hdri');
  fs.mkdirSync(dir, { recursive: true });
  const res = ['1k', '2k'].find((r) => fs.existsSync(path.join(SRC, id, `${id}_${r}.hdr`)));
  if (!res) throw new Error(`${id}: no 1k/2k .hdr in cache`);
  const rel = `hdri/${id}_${res}.hdr`;
  fs.copyFileSync(path.join(SRC, id, `${id}_${res}.hdr`), path.join(OUT, rel));
  return { source: `https://polyhaven.com/a/${id}`, authors: authorsOf(info), license: 'CC0-1.0', file: rel, bytes: fs.statSync(path.join(OUT, rel)).size };
}

const texIds = cfg.textures.filter((id) => !only.length || only.includes(id));
if (isChild) {
  for (const id of texIds) {
    try {
      const entry = await buildTexture(id);
      updateManifest((m) => { m.textures[id] = entry; });
      log('texture', id, entry.sizeM, Object.values(entry.bytes).reduce((a, b) => a + b, 0), 'normal:' + entry.encoding.normal);
    } catch (e) { log('FAILED texture', id, e.message); process.exitCode = 1; }
  }
} else {
  for (const id of cfg.hdris) {
    if (only.length && !only.includes(id)) continue;
    try { const h = buildHdri(id); updateManifest((m) => { m.hdris[id] = h; }); log('hdri', id, h.bytes); } catch (e) { log('FAILED hdri', id, e.message); }
  }
  const groups = Array.from({ length: Math.min(jobs, texIds.length) }, () => []);
  texIds.forEach((id, i) => groups[i % groups.length].push(id));
  const codes = await Promise.all(groups.map((g) => new Promise((res) => {
    spawn(process.execPath, [fileURLToPath(import.meta.url), '--child', ...g], { stdio: 'inherit' }).on('exit', res);
  })));
  log(codes.some((c) => c) ? 'DONE (with failures)' : 'DONE');
}

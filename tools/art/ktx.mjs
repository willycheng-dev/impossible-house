// KTX2 / Basis Universal encoding (ktx2-encoder wasm) + decoding (three.js basis transcoder) helpers.
// Importing this module silences console.log (the wasm encoder is very chatty); use log() instead.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import sharp from 'sharp';
import { ROOT } from './manifest.mjs';

export const log = (...a) => process.stderr.write(a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' ') + '\n');
console.log = () => {};
console.info = () => {};
const { encodeToKTX2 } = await import('ktx2-encoder');

const CACHE = path.join(ROOT, 'assets-src/.cache/ktx2');
const VERSION = 'k1';

// Encoder presets (agreed with the renderer side).
export const PRESETS = {
  color: { isUASTC: false, qualityLevel: 200, isPerceptual: true, isSetKTX2SRGBTransferFunc: true },
  arm: { isUASTC: false, qualityLevel: 200, isPerceptual: false, isSetKTX2SRGBTransferFunc: false },
  normalSmooth: { isUASTC: true, uastcLDRQualityLevel: 2, enableRDO: true, rdoQualityLevel: 2, needSupercompression: true, isNormalMap: true, isPerceptual: false, isSetKTX2SRGBTransferFunc: false },
  normalDetailed: { isUASTC: false, qualityLevel: 255, isNormalMap: true, isPerceptual: false, isSetKTX2SRGBTransferFunc: false },
};

/** A normal map counts as smooth/low-frequency when its WebP(q90) is < 150 KB at 1024² (area-scaled). */
export async function isSmoothNormal(rgba, width, height) {
  const webp = await sharp(Buffer.from(rgba.buffer, rgba.byteOffset, rgba.byteLength), { raw: { width, height, channels: 4 } })
    .removeAlpha().webp({ quality: 90, effort: 4, smartSubsample: true }).toBuffer();
  return webp.length < 150000 * (width * height) / (1024 * 1024);
}

/** Encode raw RGBA8 (top-left origin, no flip) to KTX2 with mipmaps. kind: color | arm | normal. Cached by content hash. */
export async function encodeKTX2(rgba, width, height, kind) {
  let preset = kind; // color | arm | normal (auto) | normalSmooth | normalDetailed
  if (kind === 'normal') preset = (await isSmoothNormal(rgba, width, height)) ? 'normalSmooth' : 'normalDetailed';
  const opts = PRESETS[preset];
  const key = crypto.createHash('sha1').update(VERSION).update(JSON.stringify([width, height, preset, opts])).update(rgba).digest('hex');
  const file = path.join(CACHE, key.slice(0, 2), key + '.ktx2');
  if (fs.existsSync(file)) return { data: new Uint8Array(fs.readFileSync(file)), preset, cached: true };
  const imageDecoder = async () => ({ width, height, data: rgba });
  const out = await encodeToKTX2(new Uint8Array(4), { ...opts, generateMipmap: true, isKTX2File: true, isYFlip: false, imageDecoder });
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file + '.tmp' + process.pid, out);
  fs.renameSync(file + '.tmp' + process.pid, file);
  return { data: out, preset, cached: false };
}

let basisModule = null;
async function basis() {
  if (basisModule) return basisModule;
  const require = createRequire(import.meta.url);
  const dir = path.join(ROOT, 'node_modules/three/examples/jsm/libs/basis/');
  const src = fs.readFileSync(dir + 'basis_transcoder.js', 'utf8');
  const BASIS = new Function('require', 'module', 'exports', '__dirname', '__filename', src + '\nreturn BASIS;')(require, {}, {}, dir, dir + 'basis_transcoder.js');
  basisModule = await BASIS({ wasmBinary: fs.readFileSync(dir + 'basis_transcoder.wasm') });
  basisModule.initializeBasis();
  return basisModule;
}

/** Decode mip 0 of a KTX2 (Basis) file to RGBA8 using the same transcoder three.js ships. */
export async function decodeKTX2(buf) {
  const mod = await basis();
  const f = new mod.KTX2File(new Uint8Array(buf));
  try {
    if (!f.isValid()) throw new Error('invalid ktx2');
    const info = { width: f.getWidth(), height: f.getHeight(), levels: f.getLevels(), alpha: !!f.getHasAlpha(), uastc: !!f.isUASTC() };
    if (!f.startTranscoding()) throw new Error('startTranscoding failed');
    const RGBA32 = 13;
    const dst = new Uint8Array(f.getImageTranscodedSizeInBytes(0, 0, 0, RGBA32));
    if (!f.transcodeImage(dst, 0, 0, 0, RGBA32, 0, -1, -1)) throw new Error('transcode failed');
    return { ...info, data: dst };
  } finally { f.close(); f.delete(); }
}

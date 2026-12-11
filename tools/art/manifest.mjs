// Shared manifest helpers (locked, atomic read-modify-write of public/art/manifest.json).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(HERE, '../..');
export const MANIFEST = path.join(ROOT, 'public/art/manifest.json');
export const TEXTURE_FORMAT = 'ktx2';
const LOCK = MANIFEST + '.lock';

export function readManifest() {
  let m = {};
  try { m = JSON.parse(fs.readFileSync(MANIFEST, 'utf8')); } catch { /* first run */ }
  return {
    generated: m.generated ?? '',
    textureFormat: TEXTURE_FORMAT,
    // Loader requirements for consumers (three.js): GLBs need KTX2Loader + MeshoptDecoder.
    gltfExtensionsRequired: ['KHR_texture_basisu', 'EXT_meshopt_compression'],
    textures: m.textures ?? {}, hdris: m.hdris ?? {}, sky: m.sky ?? {}, models: m.models ?? {},
  };
}

function sleepMs(ms) { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); }

export function updateManifest(fn) {
  fs.mkdirSync(path.dirname(MANIFEST), { recursive: true });
  for (let i = 0; ; i++) {
    try { fs.mkdirSync(LOCK); break; } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      // stale lock (crashed writer) after 20 s
      try { if (Date.now() - fs.statSync(LOCK).mtimeMs > 20000) fs.rmdirSync(LOCK); } catch { /* raced */ }
      sleepMs(50);
    }
  }
  try {
    const m = readManifest();
    fn(m);
    m.generated = new Date().toISOString();
    const tmp = `${MANIFEST}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(m, null, 1) + '\n');
    fs.renameSync(tmp, MANIFEST);
    return m;
  } finally { fs.rmdirSync(LOCK); }
}

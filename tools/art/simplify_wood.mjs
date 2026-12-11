#!/usr/bin/env node
// Error-bounded simplification of tree wood (trunk / branches / twigs) with meshoptimizer.
// Called by build_models.py:  node tools/art/simplify_wood.mjs <dir>
//
// <dir>/meta.json  { nverts, ntris, bins: [absoluteError, ...], targets?: [triangleCount per bin] }
// <dir>/pos.f32    vertex positions (xyz float32; vertices are split on UV / normal seams)
// <dir>/idx.u32    triangle indices
// <dir>/bin.u8     per-triangle bin (triangles of a bin are simplified together with that bin's error cap)
// -> <dir>/out.u32 simplified indices (into the same vertex buffer), <dir>/out.json { counts: [indexCount per bin] }
//
// Only the regular (never the "sloppy") simplifier is used: it collapses edges onto existing vertices, keeps
// attribute seams and stops as soon as the geometric error would exceed the cap, so tubes stay tubes.
import fs from 'node:fs';
import path from 'node:path';
import { MeshoptSimplifier } from 'meshoptimizer';

const dir = process.argv[2];
const meta = JSON.parse(fs.readFileSync(path.join(dir, 'meta.json'), 'utf8'));
const read = (name, T) => {
  const b = fs.readFileSync(path.join(dir, name));
  return new T(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
};
const pos = read('pos.f32', Float32Array);
const idx = read('idx.u32', Uint32Array);
const bin = read('bin.u8', Uint8Array);
if (pos.length !== meta.nverts * 3 || idx.length !== meta.ntris * 3 || bin.length !== meta.ntris) throw new Error('size mismatch');

await MeshoptSimplifier.ready;
const sizes = new Uint32Array(meta.bins.length);
for (let t = 0; t < bin.length; t++) sizes[bin[t]]++;
const chunks = [];
const counts = [];
for (let b = 0; b < meta.bins.length; b++) {
  const sub = new Uint32Array(sizes[b] * 3);
  let k = 0;
  for (let t = 0; t < bin.length; t++) {
    if (bin[t] !== b) continue;
    sub[k++] = idx[t * 3]; sub[k++] = idx[t * 3 + 1]; sub[k++] = idx[t * 3 + 2];
  }
  let out = sub;
  if (sub.length >= 12 && meta.bins[b] > 0) {
    const target = meta.targets ? Math.min(sub.length, meta.targets[b] * 3) : 0;
    [out] = MeshoptSimplifier.simplify(sub, pos, 3, target, meta.bins[b], ['ErrorAbsolute', 'Sparse']);
  }
  chunks.push(out);
  counts.push(out.length);
}
const total = counts.reduce((a, c) => a + c, 0);
const all = new Uint32Array(total);
let o = 0;
for (const c of chunks) { all.set(c, o); o += c.length; }
fs.writeFileSync(path.join(dir, 'out.u32'), Buffer.from(all.buffer));
fs.writeFileSync(path.join(dir, 'out.json'), JSON.stringify({ counts }));

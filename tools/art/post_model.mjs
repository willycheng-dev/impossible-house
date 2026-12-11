#!/usr/bin/env node
// Stage 2 of the model build (gltf-transform): take assets-src/.build/<id>/stage.glb (geometry + LOD nodes from
// Blender), rebuild clean PBR materials from the *source* textures (baseColor[+alpha] / normal / packed ORM),
// encode them as KTX2 (KHR_texture_basisu), dedup/prune/weld, Meshopt-compress, enforce the size budget by
// shrinking textures, validate by reading the file back, write public/art/models/<id>.glb and update the manifest.
//
// Usage: node tools/art/post_model.mjs <id> [--dry] [--preview-dir <dir>]
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { NodeIO, PropertyType } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression, KHRMeshQuantization, KHRTextureBasisu } from '@gltf-transform/extensions';
import { dedup, dequantize, prune, quantize, reorder, weld } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import { ROOT, updateManifest } from './manifest.mjs';
import { decodeKTX2, encodeKTX2, log } from './ktx.mjs';

const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools/art/assets.json'), 'utf8'));
const argv = process.argv.slice(2);
const id = argv[0];
const DRY = argv.includes('--dry');
const previewDir = argv.includes('--preview-dir') ? argv[argv.indexOf('--preview-dir') + 1] : null;
if (!id || !cfg.models[id]) { log('unknown model id', id); process.exit(2); }
const spec = cfg.models[id];
const cat = cfg.categories[spec.category];
const SRC = path.join(ROOT, 'assets-src', id);
const BUILD = path.join(ROOT, 'assets-src/.build', id);
const OUT = path.join(ROOT, 'public/art/models', `${id}.glb`);
const PLANT = ['tree', 'shrub', 'potted'].includes(spec.category);
const MIN_TEX = 128;

await MeshoptEncoder.ready;
await MeshoptDecoder.ready;

// ---------------------------------------------------------------------------------------------- source materials
const srcGltf = JSON.parse(fs.readFileSync(path.join(SRC, 'model.gltf'), 'utf8'));
const stageMeta = JSON.parse(fs.readFileSync(path.join(BUILD, 'stage.json'), 'utf8'));
const info = JSON.parse(fs.readFileSync(path.join(SRC, '_info.json'), 'utf8'));
const imageUri = (texInfo) => {
  if (!texInfo) return null;
  const tex = srcGltf.textures[texInfo.index];
  const img = srcGltf.images[tex.source];
  const p = path.normalize(path.join(SRC, decodeURIComponent(img.uri)));
  if (!p.startsWith(SRC + path.sep)) throw new Error('unsafe image uri ' + img.uri);
  return p;
};
const srcMaterials = new Map();
for (const m of srcGltf.materials ?? []) {
  const pbr = m.pbrMetallicRoughness ?? {};
  const tt = pbr.baseColorTexture?.extensions?.KHR_texture_transform ?? m.normalTexture?.extensions?.KHR_texture_transform ?? null;
  srcMaterials.set(m.name, {
    name: m.name,
    base: imageUri(pbr.baseColorTexture),
    normal: imageUri(m.normalTexture),
    normalScale: m.normalTexture?.scale ?? 1,
    mr: imageUri(pbr.metallicRoughnessTexture),
    occ: imageUri(m.occlusionTexture),
    bcf: pbr.baseColorFactor ?? [1, 1, 1, 1],
    mf: pbr.metallicFactor ?? 1,
    rf: pbr.roughnessFactor ?? 1,
    emissive: m.emissiveFactor ?? [0, 0, 0],
    alphaMode: m.alphaMode ?? 'OPAQUE',
    doubleSided: !!m.doubleSided,
    transmission: !!m.extensions?.KHR_materials_transmission,
    transform: tt,
  });
}

const extraDir = path.join(SRC, 'extra');
const alphaMaps = fs.existsSync(extraDir)
  ? fs.readdirSync(extraDir).filter((f) => /(alpha|opacity)\.(png|jpg)$/i.test(f)).map((f) => ({
    file: path.join(extraDir, f),
    prefix: f.replace(/\.(png|jpg)$/i, '').replace(/_?(alpha|opacity)$/i, ''),
  })) : [];
/** Alpha/opacity map belonging to a base-colour image: `<prefix>_alpha` pairs with `<id>_<prefix>_diff_*`. */
function findAlphaMap(baseFile) {
  if (!baseFile) return null;
  const base = path.basename(baseFile).toLowerCase();
  let best = null;
  for (const a of alphaMaps) {
    const expect = `${id}_${a.prefix ? a.prefix + '_' : ''}diff`.toLowerCase();
    if (base.startsWith(expect) && (!best || a.prefix.length > best.prefix.length)) best = a;
  }
  return best;
}
const alphaStatsCache = new Map();
async function alphaCutoutFraction(file) {
  if (!alphaStatsCache.has(file)) {
    const data = await sharp(file).resize(256, 256, { fit: 'fill' }).toColourspace('b-w').raw().toBuffer();
    let n = 0;
    for (const v of data) if (v < 128) n++;
    alphaStatsCache.set(file, n / data.length);
  }
  return alphaStatsCache.get(file);
}

// ---------------------------------------------------------------------------------------------- image helpers
const metaCache = new Map();
async function imageSize(file) {
  if (!metaCache.has(file)) { const m = await sharp(file).metadata(); metaCache.set(file, [m.width, m.height]); }
  return metaCache.get(file);
}
const pow2 = (v) => 2 ** Math.round(Math.log2(v));
async function targetSize(file, texMax, shift) {
  const [w, h] = await imageSize(file);
  const s = Math.min(1, texMax / Math.max(w, h)) / 2 ** shift;
  return [Math.max(MIN_TEX / 2, pow2(w * s)), Math.max(MIN_TEX / 2, pow2(h * s))];
}
async function loadRGB(file, w, h) {
  const { data, info: i } = await sharp(file).removeAlpha().toColourspace('srgb').resize(w, h, { fit: 'fill', kernel: 'lanczos3' }).raw().toBuffer({ resolveWithObject: true });
  if (i.channels !== 3) throw new Error(`expected 3 channels from ${file}`);
  return data;
}
async function loadGrey(file, w, h) {
  const { data } = await sharp(file).removeAlpha().toColourspace('b-w').resize(w, h, { fit: 'fill', kernel: 'lanczos3' }).raw().toBuffer({ resolveWithObject: true });
  return data;
}
/** Fill RGB of (nearly) transparent texels from their opaque neighbourhood (push-pull) to avoid dark fringes. */
function bleedColor(rgba, w, h) {
  const levels = [];
  let cw = w, ch = h;
  let cur = new Float32Array(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const a = rgba[i * 4 + 3] >= 128 ? 1 : 0;
    cur[i * 4] = rgba[i * 4] * a; cur[i * 4 + 1] = rgba[i * 4 + 1] * a; cur[i * 4 + 2] = rgba[i * 4 + 2] * a; cur[i * 4 + 3] = a;
  }
  levels.push({ d: cur, w: cw, h: ch });
  while (cw > 1 || ch > 1) {
    const nw = Math.max(1, cw >> 1), nh = Math.max(1, ch >> 1);
    const nxt = new Float32Array(nw * nh * 4);
    for (let y = 0; y < nh; y++) for (let x = 0; x < nw; x++) {
      const o = (y * nw + x) * 4;
      for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
        const sx = Math.min(cw - 1, x * 2 + dx), sy = Math.min(ch - 1, y * 2 + dy), s = (sy * cw + sx) * 4;
        nxt[o] += cur[s]; nxt[o + 1] += cur[s + 1]; nxt[o + 2] += cur[s + 2]; nxt[o + 3] += cur[s + 3];
      }
    }
    levels.push({ d: nxt, w: nw, h: nh });
    cur = nxt; cw = nw; ch = nh;
  }
  // pull: normalise each level, filling empty texels from the coarser level
  for (let l = levels.length - 1; l >= 0; l--) {
    const L = levels[l], up = levels[l + 1];
    for (let y = 0; y < L.h; y++) for (let x = 0; x < L.w; x++) {
      const o = (y * L.w + x) * 4;
      const wgt = L.d[o + 3];
      if (wgt > 0) { L.d[o] /= wgt; L.d[o + 1] /= wgt; L.d[o + 2] /= wgt; L.d[o + 3] = 1; } else if (up) {
        const s = (Math.min(up.h - 1, y >> 1) * up.w + Math.min(up.w - 1, x >> 1)) * 4;
        L.d[o] = up.d[s]; L.d[o + 1] = up.d[s + 1]; L.d[o + 2] = up.d[s + 2]; L.d[o + 3] = 1;
      }
    }
  }
  const base = levels[0].d;
  for (let i = 0; i < w * h; i++) {
    if (rgba[i * 4 + 3] < 128) { rgba[i * 4] = base[i * 4]; rgba[i * 4 + 1] = base[i * 4 + 1]; rgba[i * 4 + 2] = base[i * 4 + 2]; }
  }
}

// builders return { rgba, w, h, kind, hasAlpha }
async function buildColor(d, texMax, shift) {
  const [w, h] = await targetSize(d.base, texMax, shift);
  const rgb = await loadRGB(d.base, w, h);
  const rgba = new Uint8Array(w * h * 4);
  const alpha = d.alphaFile ? await loadGrey(d.alphaFile, w, h) : null;
  for (let i = 0; i < w * h; i++) {
    rgba[i * 4] = rgb[i * 3]; rgba[i * 4 + 1] = rgb[i * 3 + 1]; rgba[i * 4 + 2] = rgb[i * 3 + 2];
    rgba[i * 4 + 3] = alpha ? alpha[i] : 255;
  }
  if (alpha && d.mode === 'MASK') bleedColor(rgba, w, h);
  return { rgba, w, h, kind: 'color' };
}
async function buildNormal(d, texMax, shift) {
  const [w, h] = await targetSize(d.normal, texMax, shift);
  const rgb = await loadRGB(d.normal, w, h);
  const rgba = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const x = rgb[i * 3] / 127.5 - 1, y = rgb[i * 3 + 1] / 127.5 - 1, z = rgb[i * 3 + 2] / 127.5 - 1;
    const l = Math.hypot(x, y, z) || 1;
    rgba[i * 4] = Math.round((x / l + 1) * 127.5); rgba[i * 4 + 1] = Math.round((y / l + 1) * 127.5); rgba[i * 4 + 2] = Math.round((z / l + 1) * 127.5);
    rgba[i * 4 + 3] = 255;
  }
  return { rgba, w, h, kind: 'normal' };
}
async function buildORM(d, texMax, shift) {
  const [w, h] = await targetSize(d.mr, texMax, shift);
  const rgb = await loadRGB(d.mr, w, h);
  const occ = d.occ && d.occ !== d.mr ? await loadRGB(d.occ, w, h) : null;
  const isARM = /_arm_/i.test(path.basename(d.mr));
  const rgba = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    rgba[i * 4] = occ ? occ[i * 3] : (isARM || d.occ === d.mr) ? rgb[i * 3] : 255;
    rgba[i * 4 + 1] = Math.min(255, Math.round(rgb[i * 3 + 1] * d.rf));
    rgba[i * 4 + 2] = Math.min(255, Math.round(rgb[i * 3 + 2] * d.mf));
    rgba[i * 4 + 3] = 255;
  }
  return { rgba, w, h, kind: 'arm' };
}

// ---------------------------------------------------------------------------------------------- load stage
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(path.join(BUILD, 'stage.glb'));
doc.getLogger().debug = () => {};
const root = doc.getRoot();
const scene = root.listScenes()[0];

// structure checks
const lodNodes = scene.listChildren();
const lodNames = lodNodes.map((n) => n.getName());
if (lodNames.slice().sort().join() !== 'LOD0,LOD1,LOD2') throw new Error('unexpected top-level nodes: ' + lodNames.join());
for (const n of root.listNodes()) {
  const t = n.getTranslation(), r = n.getRotation(), s = n.getScale();
  const ident = t.every((v) => Math.abs(v) < 1e-7) && s.every((v) => Math.abs(v - 1) < 1e-7) && Math.abs(Math.abs(r[3]) - 1) < 1e-7;
  if (!ident) throw new Error(`node ${n.getName()} has a non-identity transform`);
  n.setTranslation([0, 0, 0]).setRotation([0, 0, 0, 1]).setScale([1, 1, 1]);
  if (n.getMesh()) n.getMesh().setName(n.getName());
}
// drop everything but POSITION / NORMAL / TEXCOORD_0
for (const mesh of root.listMeshes()) for (const prim of mesh.listPrimitives()) {
  for (const sem of prim.listSemantics()) if (!['POSITION', 'NORMAL', 'TEXCOORD_0'].includes(sem)) prim.setAttribute(sem, null);
  for (const t of prim.listTargets()) prim.removeTarget(t);
}

function bboxOf(node) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  node.traverse((n) => {
    for (const prim of n.getMesh()?.listPrimitives() ?? []) {
      const pos = prim.getAttribute('POSITION');
      const a = pos.getMinNormalized([]), b = pos.getMaxNormalized([]);
      for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], a[k]); max[k] = Math.max(max[k], b[k]); }
    }
  });
  return { min, max };
}
function trisOf(node) {
  let n = 0;
  node.traverse((c) => { for (const prim of c.getMesh()?.listPrimitives() ?? []) n += (prim.getIndices() ? prim.getIndices().getCount() : prim.getAttribute('POSITION').getCount()) / 3; });
  return n;
}
const lod0 = lodNodes.find((n) => n.getName() === 'LOD0');
const partDims = lod0.listChildren().map((c) => { const b = bboxOf(c); return Math.max(b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]); });
const largestDim = Math.max(...partDims);
// "small prop" texel budget follows the largest *part* (a set of 30 cm plants is still made of small props);
// the small file-size budget only applies when the whole asset is small.
const small = largestDim < cfg.smallProp.maxDimM;
const all = bboxOf(lod0);
const assetDim = Math.max(all.max[0] - all.min[0], all.max[1] - all.min[1], all.max[2] - all.min[2]);
const texMax = spec.texMax ?? (small ? cfg.smallProp.texMax : cat.texMax);
const maxBytes = spec.maxBytes ?? (assetDim < cfg.smallProp.maxDimM ? cfg.smallProp.maxBytes : cat.maxBytes);

// ---------------------------------------------------------------------------------------------- materials
const decisions = [];
const texSlots = new Map(); // key -> { build: (shift) => Promise<{rgba,w,h,kind}>, texture, slot, shiftBias }
function slotTexture(key, slot, build) {
  if (!texSlots.has(key)) {
    const texture = doc.createTexture(key.replace(/[^\w.-]+/g, '_')).setMimeType('image/ktx2');
    texSlots.set(key, { key, slot, build, texture, shift: 0, bytes: 0, px: [0, 0], enc: '' });
  }
  return texSlots.get(key).texture;
}
const rel = (p) => (p ? path.relative(SRC, p) : null);

for (const mat of root.listMaterials()) {
  const name = mat.getName();
  const src = srcMaterials.get(name) ?? srcMaterials.get(name.replace(/\.\d{3}$/, ''));
  if (!src) throw new Error(`material "${name}" not found in source glTF`);
  for (const ext of mat.listExtensions()) mat.setExtension(ext.extensionName, null);
  const isGlass = /glass/i.test(name) || (src.transmission && src.alphaMode === 'BLEND');
  const alphaMap = findAlphaMap(src.base);
  let mode = 'OPAQUE';
  let alphaFile = null;
  let alphaFactor = 1;
  if (isGlass) {
    mode = 'BLEND';
    if (alphaMap && (await alphaCutoutFraction(alphaMap.file)) > 0.002) alphaFile = alphaMap.file;
    else alphaFactor = src.bcf[3] < 0.999 ? src.bcf[3] : 0.3;
  } else if (alphaMap && (src.alphaMode !== 'OPAQUE' || PLANT) && (await alphaCutoutFraction(alphaMap.file)) > 0.005) {
    mode = 'MASK';
    alphaFile = alphaMap.file;
  }
  const d = { ...src, mode, alphaFile };
  mat.setAlphaMode(mode).setDoubleSided(mode !== 'OPAQUE' ? true : src.doubleSided);
  if (mode === 'MASK') mat.setAlphaCutoff(0.5);
  mat.setBaseColorFactor([src.bcf[0], src.bcf[1], src.bcf[2], mode === 'BLEND' ? alphaFactor : 1]);
  mat.setEmissiveFactor(src.emissive.map((v) => Math.min(1, v))).setEmissiveTexture(null);
  mat.setBaseColorTexture(null).setNormalTexture(null).setMetallicRoughnessTexture(null).setOcclusionTexture(null);
  if (src.base) mat.setBaseColorTexture(slotTexture(`${rel(src.base)}|${rel(alphaFile)}|${mode === 'MASK'}`, 'baseColor', (shift) => buildColor(d, texMax, shift)));
  if (src.normal) { mat.setNormalTexture(slotTexture(`${rel(src.normal)}`, 'normal', (shift) => buildNormal(d, texMax, shift))); mat.setNormalScale(src.normalScale); }
  if (src.mr) {
    const t = slotTexture(`${rel(src.mr)}|${rel(src.occ)}|${src.rf}|${src.mf}`, 'orm', (shift) => buildORM(d, texMax, shift));
    mat.setMetallicRoughnessTexture(t).setOcclusionTexture(t).setMetallicFactor(1).setRoughnessFactor(1);
  } else {
    mat.setMetallicFactor(src.mf).setRoughnessFactor(src.rf);
  }
  decisions.push({ material: name, srcAlpha: src.alphaMode, mode, glass: isGlass, base: rel(src.base), alpha: rel(alphaFile), alphaFactor, normal: rel(src.normal), mr: rel(src.mr), mf: src.mf, rf: src.rf, transform: src.transform, emissive: src.emissive });

  // bake KHR_texture_transform (tiling bark etc.) into the UVs of the primitives using this material
  if (src.transform) {
    const { offset = [0, 0], scale = [1, 1], rotation = 0 } = src.transform;
    const c = Math.cos(rotation), s = Math.sin(rotation);
    const done = new Set();
    for (const mesh of root.listMeshes()) for (const prim of mesh.listPrimitives()) {
      if (prim.getMaterial() !== mat) continue;
      let uv = prim.getAttribute('TEXCOORD_0');
      if (!uv || done.has(uv)) continue;
      const shared = uv.listParents().filter((p) => p.propertyType === PropertyType.PRIMITIVE && p.getMaterial() !== mat).length > 0;
      if (shared) { uv = uv.clone(); prim.setAttribute('TEXCOORD_0', uv); }
      const arr = new Float32Array(uv.getCount() * 2);
      for (let i = 0, el = [0, 0]; i < uv.getCount(); i++) {
        uv.getElement(i, el);
        const x = el[0] * scale[0], y = el[1] * scale[1];
        arr[i * 2] = offset[0] + c * x + s * y;
        arr[i * 2 + 1] = offset[1] - s * x + c * y;
      }
      uv.setArray(arr).setNormalized(false);
      done.add(uv);
    }
  }
}
for (const dcs of decisions) log('material', JSON.stringify(dcs));
log(`${id}: largestDim=${largestDim.toFixed(3)}m small=${small} texMax=${texMax} maxBytes=${maxBytes}`);
if (DRY) process.exit(0);

// remove the textures Blender exported, and all material extensions
for (const tex of root.listTextures()) if (![...texSlots.values()].some((s) => s.texture === tex)) tex.dispose();
for (const ext of root.listExtensionsUsed()) ext.dispose();

async function encodeSlot(slot) {
  const img = await slot.build(slot.shift);
  const { data, preset } = await encodeKTX2(img.rgba, img.w, img.h, slot.forceEtc1s ? 'normalDetailed' : img.kind);
  slot.texture.setImage(data).setMimeType('image/ktx2');
  slot.bytes = data.length; slot.px = [img.w, img.h]; slot.enc = preset.startsWith('normalSmooth') ? 'uastc' : 'etc1s';
}
for (const slot of texSlots.values()) await encodeSlot(slot);
doc.createExtension(KHRTextureBasisu).setRequired(true);

// ---------------------------------------------------------------------------------------------- geometry
await doc.transform(dedup(), prune(), weld());
// snap float positions to a power-of-two grid (≈ 1/16384 of the asset size): keeps node transforms at identity
// (no KHR_mesh_quantization position offsets/scales) while still compressing well under Meshopt.
{
  const bb = bboxOf(lod0);
  const diag = Math.hypot(bb.max[0] - bb.min[0], bb.max[1] - bb.min[1], bb.max[2] - bb.min[2]);
  const step = 2 ** Math.floor(Math.log2(diag / 16384));
  const seen = new Set();
  for (const mesh of root.listMeshes()) for (const prim of mesh.listPrimitives()) {
    const pos = prim.getAttribute('POSITION');
    if (seen.has(pos)) continue;
    seen.add(pos);
    const arr = pos.getArray();
    for (let i = 0; i < arr.length; i++) arr[i] = Math.round(arr[i] / step) * step;
    pos.setArray(arr);
  }
}
await doc.transform(
  reorder({ encoder: MeshoptEncoder, target: 'size' }),
  quantize({ pattern: /^(NORMAL|TEXCOORD_\d+)$/, quantizeNormal: 8, quantizeTexcoord: 12 }),
);
doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });

// ---------------------------------------------------------------------------------------------- size budget
let glb = await io.writeBinary(doc);
const shrinkOrder = ['normal', 'orm', 'baseColor'];
let guard = 0;
while (glb.byteLength > maxBytes && guard++ < 24) {
  // shrink the biggest texture that can still be halved (normal / ORM before colour on ties)
  const cands = [...texSlots.values()].filter((s) => Math.max(...s.px) > MIN_TEX)
    .sort((a, b) => (b.bytes - a.bytes) || (shrinkOrder.indexOf(a.slot) - shrinkOrder.indexOf(b.slot)));
  if (!cands.length) break;
  // a UASTC normal map first falls back to ETC1S at the same resolution, only then loses resolution
  if (cands[0].enc === 'uastc') cands[0].forceEtc1s = true; else cands[0].shift++;
  await encodeSlot(cands[0]);
  glb = await io.writeBinary(doc);
}
const overBudget = glb.byteLength > maxBytes;
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT + '.tmp', glb);
fs.renameSync(OUT + '.tmp', OUT);

// ---------------------------------------------------------------------------------------------- validate
const vio = new NodeIO().registerExtensions([KHRTextureBasisu, EXTMeshoptCompression, KHRMeshQuantization]).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const vdoc = await vio.read(OUT);
const vroot = vdoc.getRoot();
const vscene = vroot.listScenes()[0];
const vnames = vscene.listChildren().map((n) => n.getName());
if (vnames.slice().sort().join() !== 'LOD0,LOD1,LOD2') throw new Error('validation: bad top-level nodes ' + vnames);
const tris = { source: stageMeta.sourceTris };
const vlods = {};
for (const n of vscene.listChildren()) { vlods[n.getName()] = n; tris[n.getName()] = trisOf(n); }
stageMeta.budgets.forEach((b, i) => { if (tris[`LOD${i}`] > b) throw new Error(`validation: LOD${i} has ${tris[`LOD${i}`]} tris > budget ${b}`); });
const used = vroot.listExtensionsUsed().map((e) => e.extensionName).sort();
const required = vroot.listExtensionsRequired().map((e) => e.extensionName).sort();
for (const t of vroot.listTextures()) {
  if (t.getMimeType() !== 'image/ktx2') throw new Error('validation: non-KTX2 texture ' + t.getName());
  const dec = await decodeKTX2(t.getImage());
  if (dec.levels < 2) throw new Error('validation: texture without mipmaps ' + t.getName());
}
const bbox = bboxOf(vlods.LOD0);
const r4 = (v) => +v.toFixed(4);
const vmats = vroot.listMaterials();
const texList = [];
for (const m of vmats) {
  for (const [slot, t] of [['baseColor', m.getBaseColorTexture()], ['normal', m.getNormalTexture()], ['orm', m.getMetallicRoughnessTexture()]]) {
    if (!t) continue;
    const s = [...texSlots.values()].find((x) => x.texture.getName() === t.getName());
    if (!texList.some((e) => e.name === t.getName())) texList.push({ name: t.getName(), slot, px: t.getSize(), bytes: t.getImage().byteLength, encoding: s?.enc ?? '' });
  }
}
const parts = vlods.LOD0.listChildren().map((c) => {
  const b = bboxOf(c);
  return { name: c.getName().replace(/_LOD0$/, ''), bboxMin: b.min.map(r4), bboxMax: b.max.map(r4) };
});
const entry = {
  source: `https://polyhaven.com/a/${id}`,
  authors: Object.keys(info.authors ?? {}),
  license: 'CC0-1.0',
  category: spec.category,
  file: `models/${id}.glb`,
  bytes: glb.byteLength,
  bbox: { min: bbox.min.map(r4), max: bbox.max.map(r4) },
  tris,
  materials: vmats.length,
  alphaMask: vmats.some((m) => m.getAlphaMode() === 'MASK'),
  alphaBlend: vmats.some((m) => m.getAlphaMode() === 'BLEND'),
  textures: texList.map(({ slot, px, bytes, encoding }) => ({ slot, px, bytes, encoding })),
  extensions: used,
};
if (parts.length > 1) entry.parts = parts;

// ---------------------------------------------------------------------------------------------- lite variant
// Phones and the Low tier never draw LOD0, so they get their own file: LOD1 + LOD2 only, textures at most 512 px
// (re-encoded from the sources, not from the 1024 px payloads). Same node names, materials and conventions.
{
  const LITE = OUT.replace(/\.glb$/, '.lite.glb');
  const gone = [];
  lod0.traverse((n) => gone.push(n));
  for (const n of gone) n.dispose();
  await doc.transform(prune());
  for (const slot of texSlots.values()) {
    let changed = false;
    while (Math.max(...slot.px) > 512) { slot.shift++; await encodeSlot(slot); changed = true; }
    if (changed) log(`lite ${id}: ${slot.slot} -> ${slot.px.join('x')}`);
  }
  const lglb = await io.writeBinary(doc);
  fs.writeFileSync(LITE + '.tmp', lglb);
  fs.renameSync(LITE + '.tmp', LITE);
  const ldoc = await vio.read(LITE);
  const lscene = ldoc.getRoot().listScenes()[0];
  const lnames = lscene.listChildren().map((n) => n.getName()).sort().join();
  if (lnames !== 'LOD1,LOD2') throw new Error('validation: lite file has nodes ' + lnames);
  const ltris = {};
  for (const n of lscene.listChildren()) ltris[n.getName()] = trisOf(n);
  if (ltris.LOD1 !== tris.LOD1 || ltris.LOD2 !== tris.LOD2) throw new Error(`validation: lite triangle counts differ ${JSON.stringify(ltris)}`);
  let lpx = 0;
  for (const t of ldoc.getRoot().listTextures()) {
    const dec = await decodeKTX2(t.getImage());
    if (dec.levels < 2) throw new Error('validation: lite texture without mipmaps ' + t.getName());
    lpx = Math.max(lpx, ...t.getSize());
  }
  if (lpx > 512) throw new Error('validation: lite texture larger than 512 px');
  // Not worth a second file when it saves less than a tenth (small props whose LOD0 is already LOD1).
  if (lglb.byteLength > glb.byteLength * 0.9) { fs.rmSync(LITE, { force: true }); log(`OK ${id} lite: skipped (${(lglb.byteLength / 1024).toFixed(0)} KB, no real saving)`); }
  else {
    entry.lite = { file: `models/${id}.lite.glb`, bytes: lglb.byteLength, texMaxPx: lpx };
    log(`OK ${id} lite: ${(lglb.byteLength / 1024).toFixed(0)} KB tris ${ltris.LOD1}/${ltris.LOD2} tex<=${lpx}`);
  }
}
if (overBudget) entry.overBudget = { bytes: glb.byteLength, maxBytes };
updateManifest((m) => { m.models[id] = entry; });
fs.writeFileSync(path.join(BUILD, 'post.json'), JSON.stringify({ entry, decisions, required, maxBytes, texMax, small }, null, 1));
log(`OK ${id}: ${(glb.byteLength / 1024).toFixed(0)} KB (budget ${(maxBytes / 1024).toFixed(0)}) tris ${tris.LOD0}/${tris.LOD1}/${tris.LOD2} (src ${tris.source}) mats ${vmats.length} tex ${texList.map((t) => `${t.slot}:${t.px[0]}:${t.encoding}:${(t.bytes / 1024).toFixed(0)}k`).join(' ')} ext ${required.join('+')}${overBudget ? ' OVER BUDGET' : ''}`);

// ---------------------------------------------------------------------------------------------- preview copy
// A plain GLB (PNG textures decoded from the final KTX2 payloads, no Meshopt) that Blender can import, so the
// sanity renders show exactly what ships.
if (previewDir) {
  for (const t of vroot.listTextures()) {
    const dec = await decodeKTX2(t.getImage());
    const png = await sharp(Buffer.from(dec.data), { raw: { width: dec.width, height: dec.height, channels: 4 } }).png({ compressionLevel: 3 }).toBuffer();
    t.setImage(png).setMimeType('image/png');
  }
  await vdoc.transform(dequantize());
  for (const ext of vroot.listExtensionsUsed()) ext.dispose();
  fs.mkdirSync(previewDir, { recursive: true });
  await new NodeIO().write(path.join(previewDir, `${id}.glb`), vdoc);
}

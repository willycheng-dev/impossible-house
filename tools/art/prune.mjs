#!/usr/bin/env node
// Drop library assets the game does not place, so the shipped build carries only what is drawn.
//   ART_USAGE_OUT=usage.json npx vitest run tests/art-assets.test.ts && node tools/art/prune.mjs usage.json [--dry]
// Removes the ids from tools/art/assets.json (so a rebuild does not bring them back), their files under
// public/art/ and their manifest entries. Sources stay in the assets-src/ cache.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, updateManifest, readManifest } from './manifest.mjs';

const [usageFile, flag] = process.argv.slice(2);
if (!usageFile) { console.error('usage: node tools/art/prune.mjs <usage.json> [--dry]'); process.exit(2); }
const dry = flag === '--dry';
const usage = JSON.parse(fs.readFileSync(usageFile, 'utf8'));
const usedModels = new Set(Object.keys(usage.models)), usedTex = new Set(Object.keys(usage.textures));
if (usedModels.size < 10 || usedTex.size < 10) throw new Error('usage report looks empty; refusing to prune');

const ART = path.join(ROOT, 'public/art');
const inside = (p) => { const r = path.relative(ART, p); if (!r || r.startsWith('..') || path.isAbsolute(r)) throw new Error('outside public/art: ' + p); return p; };
const man = readManifest();
const dropModels = Object.keys(man.models).filter((id) => !usedModels.has(id));
const dropTex = Object.keys(man.textures).filter((id) => !usedTex.has(id));
let freed = 0;
const size = (p) => { try { const s = fs.statSync(p); return s.isDirectory() ? fs.readdirSync(p).reduce((n, f) => n + size(path.join(p, f)), 0) : s.size; } catch { return 0; } };
for (const id of dropModels) {
  for (const rel of [man.models[id].file, man.models[id].lite?.file]) {
    if (!rel) continue;
    const f = inside(path.join(ART, rel));
    freed += size(f);
    if (!dry) fs.rmSync(f, { force: true });
  }
}
for (const id of dropTex) {
  if (!/^[A-Za-z0-9_]+$/.test(id)) throw new Error('unexpected texture id ' + id);
  const d = inside(path.join(ART, 'tex', id));
  freed += size(d);
  if (!dry) fs.rmSync(d, { recursive: true, force: true });
}
if (!dry) {
  updateManifest((m) => { for (const id of dropModels) delete m.models[id]; for (const id of dropTex) delete m.textures[id]; });
  const cfgFile = path.join(ROOT, 'tools/art/assets.json'), cfg = JSON.parse(fs.readFileSync(cfgFile, 'utf8'));
  cfg.textures = cfg.textures.filter((id) => usedTex.has(id));
  for (const id of Object.keys(cfg.models)) if (!usedModels.has(id)) delete cfg.models[id];
  fs.writeFileSync(cfgFile, JSON.stringify(cfg, null, 2) + '\n');
}
console.log(`${dry ? 'would remove' : 'removed'} ${dropModels.length} models, ${dropTex.length} texture sets, ${(freed / 1e6).toFixed(1)} MB`);
console.log('models:', dropModels.join(' ') || '-');
console.log('textures:', dropTex.join(' ') || '-');

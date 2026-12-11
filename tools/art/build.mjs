#!/usr/bin/env node
// Entry point: regenerate public/art from assets-src (run `npm run art:fetch` first).
// Usage: node tools/art/build.mjs [--only textures|sky|models] [--jobs N] [--skip-stage] [--preview-dir DIR] [id ...]
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const cfg = JSON.parse(fs.readFileSync(path.join(HERE, 'assets.json'), 'utf8'));
const args = process.argv.slice(2);
if (args.includes('--help') || args.includes('-h')) {
  console.log(`Art asset pipeline (Poly Haven CC0 -> public/art). Id lists, categories and budgets: tools/art/assets.json

Full rebuild from scratch:
  pip3 install bpy scipy pillow numpy      # Blender 5.x as a Python module (Python 3.13)
  npm ci                                   # gltf-transform, meshoptimizer, sharp, ktx2-encoder (pinned)
  npm run art:fetch                        # = python3 -I tools/art/fetch.py   -> assets-src/ (cache, git-ignored)
  npm run art:build                        # = node tools/art/build.mjs        -> public/art/ + manifest.json
  npm run art:previews                     # optional: Cycles sanity renders + contact sheets -> assets-src/.preview/

Usage: node tools/art/build.mjs [options] [id ...]
  --only textures|sky|models   build one section only (default: all three)
  --jobs N                     parallel workers for textures and non-tree models (default 3; trees run one at a time)
  --skip-stage                 reuse assets-src/.build/<id>/stage.glb (re-run only materials / textures / compression)
  --preview-dir DIR            also write decoded (no meshopt, PNG textures) GLBs for tools/art/render_preview.py
  id ...                       restrict to these texture / model ids

Per model: assets-src/.build/<id>/{stage.log,post.log}. Sub-steps (see tools/art/README.md):
  python3 -I tools/art/build_models.py <id>      Blender stage: import, re-origin, LOD0-2 -> stage.glb
  node tools/art/post_model.mjs <id>             materials, KTX2, meshopt, size budget, validation, manifest entry
  python3 -I tools/art/render_preview.py --closeup <glbDir> <outDir> <tree id>   trunk close-up renders`);
  process.exit(0);
}
const take = (flag) => { const i = args.indexOf(flag); if (i < 0) return null; const v = args[i + 1]; args.splice(i, 2); return v; };
const flag = (f) => { const i = args.indexOf(f); if (i < 0) return false; args.splice(i, 1); return true; };
const only = take('--only');
const jobs = +(take('--jobs') ?? 3);
const previewDir = take('--preview-dir');
const skipStage = flag('--skip-stage'); // reuse assets-src/.build/<id>/stage.glb (texture-only rebuild)
const ids = args;
const PY = process.env.PYTHON ?? 'python3';

function run(cmd, argv, { stdin, quiet } = {}) {
  return new Promise((resolve) => {
    const p = spawn(cmd, argv, { cwd: ROOT, stdio: [stdin ? 'pipe' : 'ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { err += d; if (!quiet) process.stderr.write(d); });
    if (stdin) p.stdin.end(stdin);
    p.on('exit', (code) => resolve({ code, out, err }));
  });
}

const failures = [];
if (!only || only === 'textures') {
  const r = await run(process.execPath, [path.join(HERE, 'build_textures.mjs'), '--jobs', String(jobs), ...ids]);
  if (r.code) failures.push('textures');
}
if ((!only || only === 'sky') && !ids.length) {
  const r = await run(PY, ['-I', path.join(HERE, 'build_sky.py')]);
  if (r.code) failures.push('sky');
  else await run(process.execPath, [path.join(HERE, 'manifest_set.mjs'), 'sky'], { stdin: r.out });
}
if (!only || only === 'models') {
  const list = Object.keys(cfg.models).filter((id) => !ids.length || ids.includes(id));
  async function buildModel(id) {
    const t = Date.now();
    const stage = path.join(ROOT, 'assets-src/.build', id, 'stage.glb');
    if (!(skipStage && fs.existsSync(stage))) {
      const r = await run(PY, ['-I', path.join(HERE, 'build_models.py'), id], { quiet: true });
      fs.mkdirSync(path.dirname(stage), { recursive: true });
      fs.writeFileSync(path.join(path.dirname(stage), 'stage.log'), r.out + r.err);
      if (r.code || !r.out.includes('STAGE_OK')) { failures.push(id); console.error(`FAILED ${id} (blender stage) – see assets-src/.build/${id}/stage.log`); return; }
    }
    const r2 = await run(process.execPath, [path.join(HERE, 'post_model.mjs'), id, ...(previewDir ? ['--preview-dir', previewDir] : [])], { quiet: true });
    fs.writeFileSync(path.join(path.dirname(stage), 'post.log'), r2.out + r2.err);
    const ok = r2.err.split('\n').filter((l) => l.startsWith('OK ')).reverse().join('  |  ');
    if (r2.code || !ok) { failures.push(id); console.error(`FAILED ${id} (post) – ${r2.err.trim().split('\n').slice(-3).join(' | ')}`); return; }
    console.error(`${ok}  [${((Date.now() - t) / 1000).toFixed(0)}s]`);
  }
  // small assets in parallel, trees one at a time (memory)
  const light = list.filter((id) => cfg.models[id].category !== 'tree');
  const heavy = list.filter((id) => cfg.models[id].category === 'tree');
  let next = 0;
  await Promise.all(Array.from({ length: Math.max(1, jobs) }, async () => { while (next < light.length) await buildModel(light[next++]); }));
  for (const id of heavy) await buildModel(id);
}
console.error(failures.length ? `DONE with failures: ${failures.join(', ')}` : 'DONE');
process.exit(failures.length ? 1 : 0);

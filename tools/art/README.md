# Art asset pipeline

Everything under `public/art/` is generated from [Poly Haven](https://polyhaven.com) assets (all CC0-1.0) by the
scripts in this folder. The id lists, categories and budgets live in one file: `assets.json`.

```
npm run art:fetch      # download sources into assets-src/ (git-ignored cache; skips what is already there)
npm run art:build      # textures + sky + models -> public/art/ and public/art/manifest.json
npm run art:previews   # optional: Cycles sanity renders + contact sheets into assets-src/.preview/
```

Partial runs: `node tools/art/build.mjs --only textures|sky|models [--jobs N] [--skip-stage] [id ...]`
(`--skip-stage` reuses the Blender output in `assets-src/.build/<id>/stage.glb`, i.e. re-runs only the
material/texture/compression step).

## Outputs

| Path | What |
| --- | --- |
| `public/art/tex/<id>/{color,normal,arm}[_512].ktx2` | tiling PBR sets, 1024² and 512², KTX2/Basis with mipmaps. `normal` is OpenGL (+Y), `arm` = AO (R) / roughness (G) / metalness (B). Real-world tile size is `sizeM` in the manifest. |
| `public/art/hdri/<id>_1k.hdr` | Radiance RGBE environment maps, as downloaded |
| `public/art/sky/<id>.webp` | 4096×2048 equirect LDR sky (exposure + extended Reinhard on linear data, sRGB) |
| `public/art/models/<id>.glb` | one asset per file, top-level nodes `LOD0`, `LOD1`, `LOD2` sharing materials/textures |
| `public/art/models/<id>.lite.glb` | the same asset for phones and the Low tier: `LOD1` and `LOD2` only, textures re-encoded from the sources at 512 px or less. Written when it is at least 10 % smaller; listed as `lite` in the manifest |
| `public/art/manifest.json` | index of all of the above (sizes, bboxes, triangle counts, authors, licences) |

### Loading the GLBs (three.js)

Required glTF extensions: `KHR_texture_basisu` (KTX2Loader + Basis transcoder) and `EXT_meshopt_compression`
(MeshoptDecoder). `KHR_mesh_quantization` is used (not required) for normals / UVs only; **positions are float32
and every node transform is identity**, so geometries can be reused directly (instancing, merging).

Model conventions: +Y up, metres, real-world scale, origin at the centre of the footprint with the lowest point
at y = 0. Meshes are named `<part>_LOD<n>`; assets that are *sets* (plant variants, rock sets) list their parts
with bounding boxes in the manifest (`parts`). Materials are plain metallic-roughness PBR: `baseColor` (sRGB),
`normal`, and one ORM texture bound to both `occlusionTexture` and `metallicRoughnessTexture`. Foliage uses
`alphaMode: MASK` (cutoff 0.5, double sided); glass panes use `alphaMode: BLEND` (`alphaBlend: true` in the manifest).

## Steps

1. `fetch.py` – Poly Haven API (`/info`, `/files`), 1k resolution; models get their glTF + includes plus any
   alpha / opacity maps (the glTF exports do not reference them). Only `api.polyhaven.com` and `dl.polyhaven.org`.
2. `build_textures.mjs` – sharp (resize, normal re-normalisation) + `ktx2-encoder` (Basis wasm).
   Presets are in `ktx.mjs`: colour / ARM = ETC1S q200; normals = UASTC + RDO + Zstd when the map is smooth,
   otherwise ETC1S q255. No Y flip.
3. `build_sky.py` – numpy RGBE reader + tonemap, Pillow WebP.
4. `build_models.py` (Blender `bpy`) – import, weld, bake transforms, re-origin, LODs, export `stage.glb`.
   * solid geometry: collapse decimation (UV-preserving), sharp edges taken from the source normals,
     weighted normals recomputed;
   * foliage / clutter made of many loose islands (leaf cards, modelled leaves, twigs, pebbles): islands are
     collapsed to a small per-LOD floor, then a deterministic, spatially stratified subset is deleted and the
     survivors are scaled up about their centres (area compensation) so canopies keep their volume;
   * alpha-tested leaves whose outline comes from the texture (checked against the alpha map) are replaced by one
     quad per island (an affine UV→3D fit spanning the island's UV box) when that keeps more leaves than collapsing;
   * **trees**: wood and foliage are simplified separately. Wood (bark materials; in a shared atlas the opaque,
     non-green, non-flat geometry) goes through meshoptimizer (`simplify_wood.mjs`, regular simplifier, never
     sloppy) with a hard error cap per LOD of 0.1 % / 0.25 % / 0.5 % of the tree's bbox diagonal and never more
     than 30 % of a branch's own thickness, so trunks and branches stay tubes. If the wood is still too heavy the
     thinnest twigs are removed whole; the foliage absorbs the rest of the reduction (dropped cards, survivors
     scaled up). Trees may use up to `lodsMax` (110k / 35k / 8k) instead of the nominal `lods` (70k / 25k / 7k)
     when the wood needs it or the canopy would otherwise keep fewer than 15 % of its leaves;
   * budgets apply to the whole file (sets share them across their parts); nothing is ever up-sampled and LODs
     whose budget exceeds the source reuse the same mesh data.
   * per-asset switches in `assets.json`: `excludeParts` (drop broken source parts), `splitByFootprint` (one
     source mesh holding several separate plants → one part per plant), `partsByObject` (never merge source
     objects that overlap in plan), `simplifier: "meshopt"` (target-count meshoptimizer instead of Blender's
     collapse for solids made of thin shells), `lods` / `lodsMax` / `maxBytes` overrides.
5. `post_model.mjs` (gltf-transform) – rebuilds materials from the *source* textures (alpha maps merged into
   baseColor with colour bleeding, ORM packing, texture-transform baked into UVs), KTX2 encoding, `dedup` /
   `prune` / `weld`, Meshopt, shrinks textures until the per-category size budget holds, then re-reads the
   written file (Meshopt decoder + Basis transcoder) to validate structure, triangle counts and textures, and
   updates the manifest (atomic, locked).
   `prune.mjs` removes library assets the level data no longer places (files, manifest entries and their ids in
   `assets.json`); `report.mjs` writes `docs/ASSET_MANIFEST.md`. Both take the usage report written by
   `ART_USAGE_OUT=<file> npx vitest run tests/art-assets.test.ts`.
6. `render_preview.py` – Cycles (CPU) renders of LOD0 / LOD2 from a decoded copy of the final GLB + contact sheets;
   `--closeup` renders tree trunks from 2 m away at 1.5 m height (LOD0 / LOD1).

`node tools/art/build.mjs --help` lists the full rebuild commands and options.

Downloaded files are treated as untrusted data: they stay in `assets-src/<id>/`, and the Python that reads them is
run with `python3 -I`.

## Tool versions

Python 3.13, `bpy` 5.3.1 (Blender as a module), numpy 2.5, scipy 1.18, Pillow 13 · Node 22,
`@gltf-transform/{core,extensions,functions,cli}` 4.5.1, `meshoptimizer` 1.3.0, `sharp` 0.35.6, `ktx2-encoder` 0.6.0
(exact versions are pinned in `package.json`). Python packages: `pip3 install bpy scipy pillow numpy`.

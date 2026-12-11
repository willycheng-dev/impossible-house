# Credits and licences

## Game content

- **Level layout, architecture, doors, furniture and puzzle props** – generated at start-up from the level data in `src/levels/`
  with the modelling kit in `src/render/geo.ts` and `src/render/props.ts`. Made for this project.
- **Models, tiling PBR textures, HDR environments and the sky** – [Poly Haven](https://polyhaven.com), all **CC0-1.0**
  (public domain dedication). 39 models, 21 texture sets, 2 HDRIs, 1 sky panorama. They are converted
  (LODs, Meshopt, KTX2) by `tools/art/` and shipped under `public/art/`. The full list with source links, authors, sizes and
  where each one is used is in [`docs/ASSET_MANIFEST.md`](docs/ASSET_MANIFEST.md); the same data is in `public/art/manifest.json`.
- **Symbols and labels** – inline SVG / canvas drawings written for this project (`src/render/symbols.ts`).
- **Sound** – synthesised at run time with the Web Audio API (`src/audio/audio.ts`).
- **Fonts** – the player's system fonts; no font files are bundled or downloaded.

Nothing was purchased, no paid service or API was used, and no asset of unknown origin is included.
Nothing is fetched from another host at run time. There is no analytics, advertising, login or tracking.

### Poly Haven authors

CC0 does not require attribution. Thank you all the same:

- **Amal Kumar** – clay_roof_tiles_02, dark_wooden_planks, periwinkle_plant, plastered_wall, white_stucco
- **Charles Nderitu** – watering_can_metal_01
- **Charlotte Baglioni** – floor_pavement, leafy_grass, old_stone_wall, plastered_wall_02
- **Dario Barresi** – floor_pavement
- **Dimitrios Savva** – oak_wood_planks
- **Greg Zaal** – kloofendal_43d_clear_puresky
- **James Ray Cock** – antique_ceramic_vase_01, ceramic_vase_01, ceramic_vase_02, ceramic_vase_03, flower_gazania, hanging_picture_frame_01, hanging_picture_frame_02, hanging_picture_frame_03, ornate_mirror_01, potted_plant_04, searsia_burchellii, wild_rooibos_bush, wine_barrel_01, wooden_bucket_01, wooden_crate_02, wooden_lantern_01
- **Jenelle van Heerden** – flower_gazania, herringbone_parquet, oak_veneer_01, rock_07, searsia_burchellii, walnut_veneer, wild_rooibos_bush
- **Jurita Burger** – wooden_crate_02
- **Kirill Sannikov** – Chandelier_02
- **Kless Gyzen** – rock_moss_set_01
- **Rajil Jose Macatangay** – Lantern_01
- **Rico Cilliers** – brass_vase_01, brass_vase_02, brass_vase_03, brass_vase_04, calathea_orbifolia_01, dandelion_01, fancy_picture_frame_01, fern_02, grass_bermuda_01, island_tree_02, jacaranda_tree, mantel_clock_01, pachira_aquatica_01, potted_plant_01, potted_plant_02, shrub_02, tree_small_02
- **Rob Tuytel** – brown_planks_09, calathea_orbifolia_01, cobblestone_floor_08, dandelion_01, fancy_picture_frame_01, fern_02, floor_tiles_06, floor_tiles_08, forrest_ground_01, grass_path_2, island_tree_02, jacaranda_tree, large_floor_tiles_02, marble_01, pachira_aquatica_01, white_sandstone_blocks_02
- **Sergej Majboroda** – herringbone_parquet, small_cathedral_02
- **Yann Kervran** – mantel_clock_01

## Run-time dependency (bundled into `dist/`)

| Package | Version | Licence | Use |
|---|---|---|---|
| [three](https://github.com/mrdoob/three.js) | 0.187.0 | MIT | WebGL2 renderer, math, materials, glTF / KTX2 / HDR loaders |
| [meshoptimizer](https://github.com/zeux/meshoptimizer) decoder (bundled with three) | as shipped in three 0.187.0 | MIT | decodes Meshopt-compressed model geometry |
| [Basis Universal](https://github.com/BinomialLLC/basis_universal) transcoder (bundled with three; copied to `public/art/basis/`) | as shipped in three 0.187.0 | Apache-2.0 | transcodes KTX2 textures to the GPU's format |

## Development-only dependencies (not shipped)

| Package | Version | Licence | Use |
|---|---|---|---|
| [vite](https://github.com/vitejs/vite) | 8.4.2 | MIT | dev server and production build |
| [typescript](https://github.com/microsoft/TypeScript) | 7.0.2 | Apache-2.0 | type checking |
| [vitest](https://github.com/vitest-dev/vitest) | 5.1.2 | MIT | unit tests |
| [@types/three](https://github.com/DefinitelyTyped/DefinitelyTyped) | 0.187.0 | MIT | type definitions |
| [@gltf-transform/core, extensions, functions, cli](https://github.com/donmccurdy/glTF-Transform) | 4.5.1 | MIT | art pipeline: materials, dedup, Meshopt, validation |
| [meshoptimizer](https://github.com/zeux/meshoptimizer) | 1.3.0 | MIT | art pipeline: mesh simplification and compression |
| [sharp](https://github.com/lovell/sharp) | 0.35.6 | Apache-2.0 | art pipeline: image resize and channel packing |
| [ktx2-encoder](https://github.com/gz65555/ktx2-encoder) | 0.6.0 | MIT | art pipeline: KTX2 / Basis encoding |
| [Blender as a Python module (bpy)](https://www.blender.org) | 5.3.1 | GPL-3.0-or-later | art pipeline: import, LOD generation, export (runs headless; not shipped, not linked into the game) |
| [NumPy](https://numpy.org), [SciPy](https://scipy.org), [Pillow](https://python-pillow.org) | 2.5.3, 1.18.1, 13.0.0 | BSD-3-Clause, BSD-3-Clause, MIT-CMU | art pipeline helpers |
| [playwright](https://github.com/microsoft/playwright) | preinstalled in the build environment, not a project dependency | Apache-2.0 | drives a real Chromium for the `e2e/` scripts |

Exact resolved versions of transitive packages are in `package-lock.json`.

## Techniques

- The oblique near-plane projection used for portal clipping follows Eric Lengyel, "Oblique View Frustum Depth Projection and Clipping" (Journal of Game Development, 2005). The implementation here is original.

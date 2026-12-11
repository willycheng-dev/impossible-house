# Art quality report

Build reviewed: **`a51a567-2026-12-11`**. Everything here was rendered by the game itself in a real browser and looked at;
nothing is a mock-up, an offline render passed off as the game, or an AI-generated image.

**Bottom line.** The game no longer looks like boxes and spheres: vegetation, props, textures, sky and light come from
scans, and the architecture and puzzle props are modelled with mouldings, bevels and turned profiles. It does **not** reach
the internal target of 90/100 that the brief sets, and it is not at the level of the AAA titles named there. The self-review
below scores the eight asset groups between 67 and 84. What stands between this and the target is listed under
"What is still short of the target".

## How it was reviewed

| Step | Tool | Output |
|---|---|---|
| Same 33 fixed cameras before and after (close, play height, mid, panorama, different rooms and light) | `e2e/artshots.mjs`, `e2e/artcams.json` | `before-after/` |
| Asset showcase: 24 important assets × 2 views × 4 modes (as lit in game, neutral white light, clay, wireframe) | `e2e/showcase.mjs`, `e2e/showcase.json` | `showcase/` |
| Phone profile (touch, 844×390, lite assets) from the same cameras | `SIZE=844x390 TOUCH=1 node e2e/artshots.mjs` | `mobile/` |
| Reference: path-traced Cycles renders of the shipped model files (LOD0 and LOD2, tree trunks at 2 m) | `npm run art:previews` | `reference/` |
| Triangle, draw-call, pass and frame-time counters per camera | read-only bridge | tables below, `*.json` next to the images |

The capture tools place the camera directly and therefore run on the development server. They are review tools, not
gameplay evidence; the playthrough runs in `docs/VERIFICATION.md` use the production build and ordinary input only.

Every capture was opened and inspected. Defects found that way and fixed during the work: tree trunks collapsed into flat
shards at LOD0 (wood is now simplified separately from foliage, with an error cap); picture frames half-buried in walls;
a round window drawn lying flat; parquet reading as wet; a plaster scan that looked mouldy when tinted green; a modern
poster in a period room; a shared stale shadow map.

**Reference used.** No screenshots of commercial games were copied in. The comparison basis is (a) the Cycles renders of the
same assets in `reference/`, which show what each scanned asset looks like with full path-traced light, and (b) the qualities
the brief names for its reference titles: silhouette, construction logic, material response, wear, density of secondary and
tertiary detail.

## Before and after

`before-after/*.jpg` holds all 33 pairs. Representative ones:

| Camera | What changed |
|---|---|
| `01-court-spawn`, `02-court-house-front` | sphere trees → scanned trees with real trunks; flat lawn → grass scan with tufts and flowers; box house → quoins, cornice, door case, clay tiles, lantern, gutter; flat grey wall → rubble stone with dressed piers and coping; gradient sky → HDR panorama |
| `05-court-tree-close` | cylinder trunk → bark with real form at arm's length |
| `10-hall-entry`, `13-hall-gallery-from-below` | box hall → arched glazed windows, columns with bases and capitals, oak beams on corbels, turned balusters, chandeliers, paintings, planters |
| `33-s3-box-close`, `41-m4-dial-close` | hero props: plain box and cylinder → oak box with brass caps and inlay on a moulded limestone pedestal; dial with brass rose and knob on an oak backboard |
| `43-st4-shelf-close` | box shelves → boarded shelving with scanned vases, clock, lantern, plants |

## Self-review scores

Scale from the brief: form and structure 20, geometry and silhouette 20, material and surface 20, realism and style 15,
scene integration 15, real-time performance 10. A cell marked ▼ is below 80 % of its maximum, which the brief says must be
improved further. These are my own scores from the captures named in each row; no artist or player has reviewed the game.

| Group | Form 20 | Geometry 20 | Material 20 | Realism 15 | Integration 15 | Perf. 10 | Total | Evidence | Main defects |
|---|---:|---:|---:|---:|---:|---:|---:|---|---|
| Scanned props (vases, clock, crates, barrel, lanterns, frames, mirror, chandeliers, potted plants) | 18 | 17 | 17 | 13 | 11 ▼ | 8 | **84** | `showcase/store-shelving`, `showcase/potted-plants`, `showcase/hall-chandelier-beams`, `reference/cycles-props-*` | sit on shelves and floors without dust, grounding dirt or signs of use; some LOD2 meshes degrade (barrel lid, lantern) |
| Courtyard trees and planting | 18 | 17 | 16 | 12 | 11 ▼ | 6 ▼ | **80** | `showcase/garden-tree`, `showcase/garden-raised-bed`, `showcase/hall-planter-tree`, `reference/cycles-trees.jpg` | a few detached leaf cards after simplification; four trees from three meshes repeat; trunk meets lawn with only a contact blob; heaviest part of the scene |
| Hero puzzle props (door leaves, dial, pedestal, carry box, gates, pendulum) | 16 | 15 ▼ | 13 ▼ | 10 ▼ | 12 | 9 | **75** | `showcase/prop-*`, `showcase/hall-orrery`, `showcase/exit-hall-screen` | built from profiles, not sculpted; tiling wood and plain brass with no unique baked wear, scratches or edge highlights |
| House exterior | 15 ▼ | 13 ▼ | 14 ▼ | 10 ▼ | 12 | 8 | **72** | `showcase/house-*` | roof tiles and stone courses are textures on flat planes; no baked dirt under eaves and sills beyond the shader grime |
| Great hall architecture | 15 ▼ | 14 ▼ | 13 ▼ | 10 ▼ | 12 | 8 | **72** | `showcase/hall-column`, `showcase/hall-window`, `showcase/hall-gallery-balustrade`, `before-after/10…17` | large clean plaster fields; bright, even light; little wear or history |
| Furniture (benches, tables, plinths, shelving) | 14 ▼ | 13 ▼ | 13 ▼ | 10 ▼ | 12 | 9 | **71** | `showcase/furniture-table-bench`, `showcase/display-plinth-glass`, `before-after/14, 31` | honest joinery (pegs, stretchers, turned legs) but simple; could not be swapped for scans because their colliders are gameplay |
| Garden walls, lawn, paths | 13 ▼ | 10 ▼ | 15 ▼ | 10 ▼ | 12 | 9 | **69** | `showcase/garden-bench-and-wall`, `showcase/garden-gate`, `before-after/04, 06, 07` | wall faces are flat planes: no relief in silhouette (clear in clay view); lawn soft at close range |
| Corridors and puzzle rooms | 13 ▼ | 12 ▼ | 13 ▼ | 9 ▼ | 11 ▼ | 9 | **67** | `before-after/20…53` | sparse "show-home" rooms; walls carry a picture or a mirror and little else; no storytelling clutter |

No group reaches 90. The scanned groups come close on form and material; the kit-built groups are held back on geometry
and material; integration (dirt, wear, clutter, grounding) is the common weakness.

## What is still short of the target

| Gap | What it would take | Why it was not done here |
|---|---|---|
| Kit-built architecture and props lack sculpted and baked detail | high-poly → low-poly bakes (normal, AO, curvature-driven wear) per piece, or replacing them with authored models | they are generated in code so that they match the locked colliders exactly; a bake pipeline for generated pieces was not built |
| Wall and roof relief | displacement or modelled masonry and tiles | not built |
| Wear, dirt, clutter, signs of use | decals, unique masks, more props per room | rooms were kept clear for the puzzles; a decal system does not exist in the stencil portal renderer |
| Ambient occlusion | a depth pre-pass and SSAO clipped per portal | see `docs/DECISIONS.md` §13 |
| More asset variety | further sources (Sketchfab, Fab, ambientCG) | the build environment's network policy allowed only Poly Haven; nothing was fetched from anywhere else |
| Furniture from scans | re-authoring colliders | the brief forbids changing collision |
| Verification on real hardware | a desktop GPU and a phone | none available; see performance below |

## Gameplay regression

The art upgrade changed no gameplay data (`tests/collision-lock.test.ts` compares every collider, door, socket, dial, box,
gate and spawn point with the previous release). On the art build, in a real browser with ordinary input from the title
screen: keyboard and mouse through all six chapters, multi-touch through all six chapters, Balanced quality through all six
chapters, the chapter 5 wrong-route recovery (10/10), the interface and save checks (83/83) and the layout matrix
(100 screens, 0 problems) all pass. The touch run failed in three of its first four attempts because of a timing fault in
the test driver, which was diagnosed from its trace and fixed; it then passed three times in a row. The full account,
including those failures, is in `docs/VERIFICATION.md`.

## Performance

**None of this was measured on a GPU.** The only renderer available was SwiftShader, a CPU rasteriser (4 vCPU Xeon 2.1 GHz,
headless Chromium). Its frame times are dominated by pixel count and by vertex work done on the CPU; they are useful for
comparing builds and tiers with each other and say nothing reliable about a real graphics card or phone.
**The brief's targets (desktop high quality at 60 FPS, phones at 30 FPS or better) are therefore not verified, in either direction.**

### Per-frame load, fixed cameras (all portal passes of the frame added up)

| Build / tier, window | Area | Passes | Draw calls | Triangles | Frame time (SwiftShader) |
|---|---|---:|---:|---:|---:|
| **Before** (`d01ebf1`), Auto, 1280×720 | courtyard | 1–4 | 28–107 | 16–43 k | 100–333 ms |
| | hall | 1–4 | 14–82 | 18–27 k | 50–117 ms |
| | corridors and rooms | 1–4 | 10–133 | 1–26 k | 50–83 ms |
| **After**, Auto, 1280×720 (full assets; render scale lowered by Auto) | courtyard | 1–4 | 68–254 | 256–715 k | 1050–2100 ms |
| | hall | 1–4 | 24–160 | 55–146 k | 150–433 ms |
| | corridors and rooms | 1–4 | 23–165 | 5–145 k | 117–267 ms |
| **After**, Balanced, 1280×720 (full assets, fixed scale) | courtyard | 1–4 | 68–254 | 256–623 k | 1300–1900 ms |
| | hall | 1–4 | 24–160 | 55–139 k | 417–733 ms |
| | corridors and rooms | 1–4 | 23–165 | 5–141 k | 350–700 ms |
| **After**, Low, 800×450 (lite assets, colour maps only, no shadows) | courtyard | 1–4 | 67–252 | 98–279 k | 150–217 ms |
| | hall | 1–4 | 24–160 | 53–114 k | 50–100 ms |
| | corridors and rooms | 1–4 | 23–165 | 5–94 k | 50–100 ms |
| **After**, phone profile (touch, Auto, 844×390, lite assets) | courtyard | 1–4 | 67–256 | 98–310 k | 233–550 ms |
| | hall | 1–4 | 24–162 | 53–122 k | 50–133 ms |
| | corridors and rooms | 1–4 | 30–165 | 8–117 k | 50–100 ms |

Per-camera numbers: `before-after/before-stats.json`, `before-after/after-stats.json`, `mobile/stats.json`.
For reference, the old build played at 33 ms on Low 800×450; the new one plays the same run at 67 ms median / 100 ms p95
(`docs/VERIFICATION.md`). In software the new art costs two to six times more per frame.

### Where the cost is

- **Triangles.** The courtyard went from about 40 k to 250–700 k per frame. Trees are 81–110 k triangles each at LOD0
  (35 k at LOD1, 8 k at LOD2); ground cover and beds are instanced (113 grass tufts, 28 dandelions, 20 gazanias, 33 periwinkles,
  39 ferns, 44 shrubs) and are drawn again in every portal pass that sees the courtyard. On Low and on touch devices the trees are
  always LOD2 and scatter uses its coarsest level, which brings the courtyard to 100–310 k.
- **Draw calls.** Up to 256 per frame (was 133): one per material per room shell, one per LOD mesh, one per instanced batch, times the passes.
- **Textures.** 229 GPU textures once everything has streamed in (was about 80), including 15 baked shadow maps on tiers with shadows.
  Estimated texture memory from the manifest, if the GPU keeps them block-compressed with mips (4 bits per pixel for
  opaque ETC1S, 8 for alpha and UASTC): **110–220 MB on the desktop tier, 37–73 MB on the phone tier**, plus the baked shadow
  maps on tiers that have them (about 94 MB on desktop, 44 MB on touch devices, as measured for the previous release). A GPU
  with no supported compressed format would hold RGBA at four to eight times the texture figure. These are estimates, not
  measurements; the desktop figure is high for a browser game and is the first thing to cut if memory is a problem
  (halve prop textures, drop shadow-map size).
- **Shading.** Balanced and Auto sample colour, normal and ARM maps plus the image-based light; Low samples colour only.

### Download

| Profile | Until the title screen is released (courtyard + hall) | Everything |
|---|---:|---:|
| Desktop (full models, 1024² textures) | 33.0 MB in 81 files (cut off by the 45 s cap in this environment; the complete first stage is a little larger) | 53.4 MB in 112 files |
| Phone / Low (lite models, 512² textures) | 20.6 MB in 97 files | 24.8 MB in 112 files |

Of which: program 1.0 MB, Basis transcoder 0.6 MB, HDR environments and sky 2.7 MB. Sizes are as served by the preview
server with no HTTP compression (KTX2 and Meshopt payloads are already compressed; the JS and the two `.hdr` files would shrink
further behind gzip or brotli). Measured with `node e2e/loadsize.mjs`. The old build was 0.73 MB in three files; the earlier
8 MB download target is not met.

### Known performance risks, unmeasured

- A phone drawing the courtyard through two door levels pushes around 300 k triangles with alpha-tested foliage. Whether that
  holds 30 FPS on a mid-range phone is unknown.
- Auto quality still only changes render scale and door depth. It does not react to vertex load; a device that is slow
  for that reason should be set to Low.
- While rooms stream in, each arriving model is decoded on the main thread and each room re-bakes its shadow map once.
  Under software rendering this showed up as long frames for the first 100–220 s of a session; on a GPU it should be
  short hitches, but that was not observed.
- Next levers if a real device is too slow: thin the bed planting on Low, merge the per-room model draws, impostors for the
  backdrop trees, and a smaller first stage (hall models after the title screen).


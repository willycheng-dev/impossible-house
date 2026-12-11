# Decisions

Only choices that constrain later work. Each entry: what, why, limits.

## 1. Coordinates and door frames

- Y is up. Every room lives in **its own coordinate frame**; rooms are never placed in one shared world. Overlapping or impossible layouts are therefore free.
- A door endpoint is `{ room, pos, q }`: `pos` is the centre of the sill, `q` is a number of quarter turns about +Y. Endpoint-local +Z is the normal pointing **into the owning room**; walls occupy local z ∈ [0, 0.12] and the portal plane sits on the outer wall face.
- All doors are upright, 1.2 × 2.2 m, and rotate only in quarter turns, so transforms are exact (no accumulated floating error) — `rotQ` in `src/core/math.ts` swaps components instead of using sin/cos.
- Player forward is `(−sin yaw, 0, −cos yaw)`.
- Limit: no tilted, scaled or free-angle doors. The spec fixes doors this way; lifting it would need quaternions in `math.ts` and a general oblique clip in the renderer (the renderer already uses matrices, the simulation does not).

## 2. One portal transform for everything

- `T(A→B) = B · Ry(π) · A⁻¹`, implemented once as `xfBetween(a, b)` (`src/core/math.ts`) and exposed as `world.xf(endpointId)`.
- The same function moves the camera for rendering, the player and held box when they cross, velocity and yaw (`xfDir`, `xfYaw` – directions rotate, never translate), colliders borrowed from the room behind a door, reach/aim rays and audio events.
- `tests/portalMath.test.ts` checks it against independently written expected values (hand-computed points, round trips, composition), not against itself.

## 3. Portal rendering: stencil recursion with an oblique near plane

- Rooms are drawn straight to the canvas. A portal is a stencilled, scissored window; the partner room is drawn inside it with the camera moved through `T`. Depth-first, stencil value = recursion level (`src/render/portalRenderer.ts`).
- The partner door plane becomes the near plane of that pass (Lengyel's oblique projection), so geometry between the virtual camera and the door can never show. No per-pixel `discard`, no global clipping plane.
- Why not render-to-texture: no texture resolution to manage, exact parallax, tone mapping applied once, no feedback loop, far less memory on phones. Cost: every nested view is a full draw of that room, bounded by the pass budget.
- Budgets per quality tier (depth = nested doors, passes = portal views per frame): Auto 3 / 12, Balanced 2 / 8, Low 2 / 5. Portals are skipped when off-screen, behind opaque structure (sampled occlusion test) or smaller than a few pixels; anything cut by the budget is filled with a soft haze of the destination's ambient colour rather than black.
- The near-plane distance is clamped to the camera near (0.03 m) so depth precision stays sane when the eye is inside the threshold; the 0.12 m wall thickness plus the player radius keeps the eye from reaching the plane itself.
- A straddling box is drawn in both rooms with a local clipping plane at the door; it is still one object (see 5).

## 4. Physics: small deterministic kinematic solver, no engine

- Fixed 60 Hz step (`FixedClock`, max 5 steps per frame, backlog dropped), render interpolation between the last two ticks.
- The player is a vertical cylinder against axis-aligned boxes; boxes are cubes. `world.collidersNear(room, region)` returns the room's own colliders plus the part of the neighbouring room that lies beyond any passable door close by, already expressed in the local frame. Nothing else ever leaks between rooms.
- Crossing is detected by the swept segment of the body centre against the opening (`crossesOpening`), so it works at any angle, backwards, and at any frame rate. On crossing, position/velocity/yaw go through `T` in the same tick; there is no intermediate state.
- Why: quarter-turn rooms make an AABB solver exact and tiny, the simulation runs headless in Node for tests (the same bot plays the unit tests and the real browser), and there is no WASM to ship. Limit: no slopes, no rotating bodies, no stacking.

## 5. Carried boxes: one authoritative object

- A box is `{ room, pos, phase }` with `phase ∈ free | held | latched | recovering`. There are never two boxes; views through doors show the same object.
- While held, the box rides a collision-limited boom from the player's chest along the view direction. Its room is derived each tick: if the boom tip is beyond a passable door plane the box is stored in the partner room through `T`. The box can therefore go through before the player and come back.
- It cannot be put down inside a threshold. A box that falls out of its room goes to `recovering` and returns to its stand; the pause menu offers the same recovery by hand at any time, and resetting the chapter restores it too.
- Turning a dial requires empty hands (prevents carrying a box through a door that is about to move).

## 6. Switching door pairings is one transaction

- `requestSwitch` (`src/core/routing.ts`): validate → refuse if any affected threshold is occupied by the player or a box → close shutters → `world.applyPairs(remove, add)` swaps **both directions of every affected pair at once** → reopen. A refused request changes nothing and tells the player why.
- `applyPairs` builds the next map and validates it (symmetric, no endpoint used twice) before committing.
- `src/core/validate.ts` checks every level's data at start-up and in tests: endpoints on walls, every mode's pairs legal, spawn points clear.

## 7. Chapter 5 is proven free of dead ends

- `tests/chapter5.test.ts` runs a breadth-first search over the abstract puzzle state (player location, box location/holder, both dials, latch) using the same pairing table as the game and asserts that the exit is reachable from every reachable state, and that the shortest solution needs ≥ 14 moves. Bot runs cover the standard route and four wrong routes.

## 8. Saves

- `localStorage` key `impossible-house.save.v1` (settings in `impossible-house.settings.v1`); `?profile=name` appends `.name` so tests never touch a player's real save.
- A save is a snapshot of a finished tick: schema + content version, progress, dial modes, box states, player pose. A checkpoint is taken when something worth keeping changed (or every 8 s) **and** the moment is stable: player on the ground, hands empty, ≥ 0.75 m from every door, boxes at rest, no shutter or gate moving (`Sim.stable`). It is written to storage then and again on `pagehide`.
- `parseSave` never throws and validates against the current world (rooms exist, positions inside room bounds, latched boxes on their sockets, pairings re-derived from dial modes rather than stored). Outcomes: `ok`, `salvaged` (old or partly invalid: keep completed chapters, restart the current one, tell the player), `corrupt` (start fresh, tell the player), or storage unavailable (play continues, a notice says progress will not be kept).
- Pairings are **not** stored; they are recomputed from controller modes, so a save cannot describe a half-switched door.

## 9. Input

- Desktop: Pointer Lock when the browser grants it, otherwise drag-to-look on the canvas (same code path, different scale). `Esc`/`P` pause; `Esc` is ignored for 350 ms after the browser itself released the lock so one key press does not pause and resume.
- Touch: left 45 % of the screen = floating walk stick, the rest = look, separate Use/Hint/Pause buttons ≥ 48 px, independent pointer ids, `pointercancel`/blur release everything.
- Automated browser runs use the drag-look path, because headless Chromium cannot synthesise relative mouse motion under pointer lock; the lock path has its own check with a synthetic `mousemove`. With CDP touch, a finger must be lifted with a `touchEnd` naming it.

## 10. Quality tiers

| | pixel ratio cap | sun shadows | environment light | portal depth / passes | notes |
|---|---|---|---|---|---|
| Auto | 2 (1.5 on touch devices) | yes | yes | 3 / 12 (2 / 8 on touch devices) | render scale 1.0 → 0.55 in 0.15 steps from the median of ≥ 90 frames over ≥ 3 s (down above 24 ms, up below 13.5 ms); depth drops to 2 below scale 0.75 |
| Balanced | 1.5 | yes | yes | 2 / 8 | fixed |
| Low | 1 (render scale 0.8 on touch devices) | no | hemisphere only | 2 / 5 | if chosen before start-up the canvas is created without MSAA |

Sun shadows are static: one depth map per room, baked once at start-up or when shadows are switched on (2048² for the hall and courtyard – 1024² on touch devices – and 512² for the small rooms), then selected per room by swapping uniforms. Moving things (the box, the player) get a blob shadow instead. Switching shadows off disposes every map; `e2e/ui.mjs` checks that repeated quality changes return to the same texture count.

Changing quality resizes the drawing buffer only; the world and progress are untouched. Every tier keeps two levels of doors, which is all the puzzles need.

## 11. Assets and audio

- **Level layout, architecture and puzzle props** are generated from level data at start-up, now with a small modelling kit
  (`src/render/geo.ts`: bevelled boxes, swept moulding profiles, lathe-turned profiles, tubes, extruded outlines) instead of
  raw boxes and cylinders. Box UVs are in world metres so scanned textures keep their real scale on every piece.
- **Vegetation, props, textures, sky and light probes** are Poly Haven CC0 scans, converted by `tools/art/` and streamed from
  `public/art/` (see section 13). Same origin, relative paths: sub-path hosting still works. The game needs the network
  until the last room has streamed in; after that nothing more is requested.
- Sounds are synthesised with Web Audio. System font stack (no web fonts); Traditional Chinese uses the platform's CJK font.

## 12. Test bridge

- `window.__ih` exists only in dev or with `?bridge=1`. It is **read-only** (state, endpoint frames, renderer statistics, build id). The bots play with real key, mouse and touch events; nothing in the bridge can move the player or set progress.

## 13. Art pipeline and rendering of the art

**Rule that protects the game:** art never changes the simulation. Colliders, doors, sockets and dials are locked by
`tests/collision-lock.test.ts` to the data of the previous release (commit `d01ebf1`). Scanned props are therefore placed
only on or inside volumes that already had a collider, flat against walls, or as walk-through ground cover. Furniture the
player bumps into or puts the box on (benches, tables, plinths, shelving) stays kit-built to the exact collider.

**Sources, in the order the brief asks for:** scans and game-ready assets first (Poly Haven, CC0 — the only asset host the
build environment was allowed to reach), kit-built geometry second, plain primitives only for shapes that are plain
(glass panes, contact-shadow quads). Nothing bought, no paid API, nothing of unknown origin.

**Pipeline (`tools/art/`, repeatable):** fetch → Blender (`bpy`, headless) import, weld, re-origin, three LODs → gltf-transform
(materials rebuilt from the source maps, ORM packing, KTX2 / Basis, Meshopt) → validation by reading the written file back →
`public/art/manifest.json`. Trees simplify wood and foliage separately so trunks stay tubes. Each model also gets a *lite*
file (LOD1 + LOD2, textures ≤ 512 px) for phones and the Low tier. `prune.mjs` drops what the levels do not place;
`report.mjs` writes `docs/ASSET_MANIFEST.md`.

**Run time:**
- `AssetStore` loads KTX2 textures, Meshopt GLBs and HDRIs with at most four requests in flight; the courtyard and hall load
  before the title screen is released (bounded at 45 s), the other rooms stream in chapter order.
- Placed models are `THREE.LOD`s; ground cover and backdrop trees are `InstancedMesh` batches. Room shells stay merged per material.
- Image-based light from two HDRIs (sky outdoors with the sun disc clamped, a stone interior indoors) through PMREM; the sun
  itself stays a directional light with the per-room baked shadow map from section 10. The visible sky is a panorama drawn
  by the portal background pass, so it is correct through doors.
- Foliage: alpha-tested with alpha-to-coverage under MSAA, wind in the vertex shader scaled by height, and a thin-leaf
  transmission term for back-lit leaves.
- Exterior masonry and lawn get a world-space tonal variation and ground-level grime in the shader, so large tiled
  surfaces do not read as a repeat.
- Tone mapping is the Khronos PBR Neutral curve with sRGB output. There is **no bloom, depth of field, fog or vignette**: nothing is
  available to hide a weak model behind.
- **No screen-space ambient occlusion.** Portals are drawn by stencil recursion straight into the back buffer; SSAO needs a
  resolved depth buffer for the whole frame and a blur pass, which would have to be clipped per portal. Contact shading is
  authored instead: strips along wall bases, blobs under furniture and pots, AO maps on scanned assets.

**Tiers:**

| | models | tiling textures | detail maps | LOD distances | scatter |
|---|---|---|---|---|---|
| Auto / High, desktop | full files | 1024² | colour + normal + ARM | ×1.0 | LOD1, full count |
| Balanced, desktop | full files | 1024² | colour + normal + ARM | ×0.7 | LOD1, full count |
| Low (chosen before start-up) | lite files | 512² | colour only | ×0.5, never LOD0, trees always LOD2 | coarsest level, backdrop halved |
| Touch devices, any tier | lite files | 512² | as the tier says | never LOD0, trees always LOD2 | coarsest level, backdrop halved |

Which files a session downloads is decided at start-up; switching tier in the settings changes everything else at once and
the file set on the next load.

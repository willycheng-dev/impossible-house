# Verification

What was actually run, on what, and what came out. Three kinds of statement are kept apart:
**passed** (ran here, result shown), **not verified** (the environment could not do it) and **known issues**.

- Build verified: **`a51a567-2026-12-11`** – the art-upgrade release (the id is compiled into the bundle and shown in the F3 overlay; every result file records it). The previous release was `7dcc334`; its figures are quoted below where a comparison helps.
- Date: 2026-12-11.
- Everything in sections 1–6 ran against the **production build** served by `npm run preview`, not the dev server.
- The art itself (before/after, asset showcase, self-review scores, per-tier load) is reported in [`docs/art/QUALITY_REPORT.md`](art/QUALITY_REPORT.md).
- Test scripts were adjusted after the build was made, because they assumed the frame rate of the old, much lighter scene. The game build was not changed by any of this; the scripts are in the commit after `a51a567`.
  - Boot waits: 30 s → 240 s (start-up takes about 48 s under software rendering now).
  - Two interface checks waited a fixed wall-clock time for something that takes game time; they now wait on game state.
  - The touch driver: see "Touch playthrough failures" below.

### Touch playthrough failures on this build, and their cause

The multi-touch playthrough **failed in three of its first four full runs** on this build, always at the same step of chapter 3: the bot, carrying the box, was to walk 1.1 m to a spot 0.6 m in front of a door and stop; instead it walked through the door, and the next route step then reported "player is in m3, door is in s3".

The driver's own trace of a failing run shows why. One bot step sends several touch events and then reads the game state. In that step the driver pushed the walk stick first and afterwards lifted and re-placed the look finger (it had run out of room on the screen): five events, each of which waits for the page, at 50–80 ms a frame. The step lasted 47 game ticks instead of the usual 3–10, and the player walked 1.35 m at full speed before the bot looked again. Whether the look finger needed re-placing on exactly that step depended on small timing differences, which is why one run passed and three did not. On the old build frames were short enough for this not to matter.

This is a fault of the test driver, not of the game: touch input code is identical to the previous release, and what the game did (keep walking while the stick was held) is correct. The fix is in `e2e/touchDriver.mjs`: the look finger is handled first and the stick is pushed last, immediately before the state is read; on a step where the look finger has to be re-placed, the stick is released for that step; and the last short steps up to a spot use a gentle push of the analog stick. After the fix the full touch run **passed three times in a row**. The earlier failures are kept on record here rather than replaced by the passes.

## Test environment (and its limits)

| | |
|---|---|
| Machine | cloud container, 4 vCPU Intel Xeon 2.1 GHz, 15 GB RAM, **no GPU** |
| Browser | Chromium 158.0.8127.88 (Playwright headless shell) |
| Graphics | **software rendering**: ANGLE → Vulkan → SwiftShader (CPU rasteriser) |
| Node | 22.23.5 |

Consequences: frame times below measure a CPU rasteriser and say nothing reliable about real GPUs. Only one browser engine was available. No physical phone, no real mouse, no speakers.

## 1. Logic and geometry (Vitest) — passed

`npm test` → **12 files, 65 tests, all pass** (≈ 6 s).

| File | What it proves |
|---|---|
| `portalMath.test.ts` | quarter-turn rotations and `T(A→B)` against hand-written expected values; all sixteen orientation combinations map the front of A onto the back of B without mirroring; A→B→A is the identity; headings and velocities turn with positions; crossing detection (frontal, oblique, on the plane, outside the jambs, sliding along the wall) |
| `traversal.test.ts` | walking through frontally, obliquely, backwards and strafing; straight back out returns to the same place; no flicker on the threshold; walls beside a door still collide; closed doors do not pass; every fixed doorway in the game walks both ways |
| `carry.test.ts` | exactly one box on every tick of a full playthrough; it goes through a doorway ahead of the player and cannot be put down in one; rests on tables and floors; comes home if it leaves the playable space or on request |
| `routing.test.ts` | both directions of every affected pair switch in the same tick; repeated requests are ignored mid-switch; refused (and nothing changes) when the player or a box is in an affected doorway or the box is in hand; a rejected transaction leaves the old pairing intact; the way home stays locked until chapter 5 is done |
| `chapter5.test.ts` | standard route, three wrong routes, dials turned after latching, chapter reset from a tangled state, and a **breadth-first search over every reachable puzzle state showing the exit is always reachable** (shortest solution ≥ 14 moves) |
| `playthrough.test.ts` | the shared bot finishes all six chapters in the headless simulation with invariants checked every tick (pair table symmetric and exclusive, controlled doors match their dial, one instance of each box in a real room, player inside the room) |
| `save.test.ts` | every checkpoint of a full playthrough restores to exactly the same world; the game can be finished from saves made mid-chapter 4 and 5; damaged data never throws; other schema versions are not loaded as current but finished chapters are kept; salvaged progress is playable; resetting one chapter leaves the others untouched |
| `clock.test.ts` | same ticks per second at 30/60/90/120/144 Hz; long stalls are dropped; a doorway crossing gives the same result at any display rate |
| `collision-lock.test.ts` | **the art upgrade changed no gameplay data**: every room's colliders, doors, sockets, dials, boxes, gates and spawn points are compared with a fixture taken from the previous release (`d01ebf1`) and must be identical |
| `art-assets.test.ts` | every model and texture set the levels place exists in `public/art/manifest.json` (including named variants); no sphere or cone stand-ins remain in the playable rooms |
| `world.test.ts`, `i18n.test.ts` | level data validation; both languages have identical key sets, every key used in code exists, every hint stage has three tiers in both languages, no Simplified characters |

## 2. Real browser, ordinary input, from the title screen — passed

All runs start from a clean, isolated save profile, press **Start** on the title screen, and send only real keyboard, mouse or touch events. Game state is read through the read-only bridge (`?bridge=1`); the production build exposes no writable handle (checked in `e2e/ui.mjs`).

| Run | Command | Result |
|---|---|---|
| Keyboard + mouse, all six chapters | `npm run e2e` (Low, 800×450) | **PASS** – 27 929 ticks, 574 s (was 224 s: the scene is heavier, see section 5). Includes walking back out to the courtyard and in again in chapter 1, end screen, reload → Continue restores a finished game, chapter select replays chapter 3 alone, Start over wipes everything |
| Multi-touch, all six chapters | `npm run e2e:touch` (Low, 844×390) | **PASS, after the driver fix described above** – three consecutive full runs: 18 376–19 503 ticks, 367–389 s (was 165 s), 251–268 bot steps with two fingers down at once. Before the fix: 1 pass in 4 full runs |
| Balanced quality, all six chapters | `npm run e2e:evidence` (Balanced, 640×360, screenshots at 1280×720) | **PASS** – 36 608 ticks, 1 518 s (was 389 s). The first attempt on this build completed the game and then stopped at the reload step, because the script waited 30 s for a start-up that takes about 48 s here; with the wait raised the whole run passes. Its screenshots are `docs/evidence/desktop/` |
| Chapter 5 mistake and recovery | `npm run e2e:recovery` | **PASS 10/10** – chapters 1–4 by normal play, then both dials set before fetching the box: arrives on the pedestal side, glass blocks the box, the three hints shown are the ones for this exact situation (`c5.needPickup`), mistake undone on foot, chapter completed |
| Interface, saves, failures | `npm run e2e:ui` | **83/83 checks in 11 tests** – see below. (The first run on this build scored 80/83; the three misses were wall-clock assumptions in the script, described in the header, and pass once the script waits on game state instead) |
| Layout matrix | `npm run e2e:layout` | see section 4 |

`e2e:ui` covers: language switch is immediate, complete and survives reload; pause/settings/quality/language changes do not move the player or lose progress; hints reveal one tier at a time and follow the current step; chapter reset, reload → Continue at the checkpoint, New game; corrupt, outdated and unavailable storage (clear notice, no crash); no WebGL 2 → readable message; lost graphics context → notice with Reload and progress kept; losing focus releases held keys; real Pointer Lock engages on Start, turns the view, and releasing it pauses; the build runs from `/games/impossible-house/` with no request outside that path; audio context starts only after Start, footsteps trigger sounds, mute works; once the art has finished streaming, repeated chapter resets leave geometry, texture and shader counts unchanged, and repeated quality cycles do not grow them (a tier that draws a different level of detail uploads those meshes the first time, then never again); Balanced bakes one shadow map per room and Low frees them.

The spec's ten-step acceptance walk (§16.1) maps onto these runs: steps 1–6, 8–10 are the keyboard/mouse and touch playthroughs; step 7 is the standard chapter 5 route inside them plus the recovery run.

## 3. Visual checks — passed (looked at, not just generated)

Screenshots in `docs/evidence/` were taken by the runs above from build `a51a567` and each was opened and inspected. The art review captures (33 fixed cameras before and after, 24-asset showcase in four modes, phone profile) are in `docs/art/` and described in `docs/art/QUALITY_REPORT.md`.

| File | Shows |
|---|---|
| `desktop/01-ch1-house-from-courtyard.png` | the small house from outside with the Great Hall visible through its door, and the hall's far door visible through that (door within a door) |
| `desktop/02-ch1-inside-hall.png` | inside the hall |
| `desktop/03-ch2-gallery-looking-back.png` | the same hall from the upper gallery reached by the right-turn corridor |
| `desktop/04-ch3-two-doors.png` | two doors into the same room; the one box visible through the left door |
| `desktop/05-ch3-box-across-threshold.png` | the held box across a threshold, with the "Not in a doorway" refusal |
| `desktop/06-ch5-dial-before.png`, `07-ch5-dial-after.png` | chapter 5 dial α and the same door before/after re-pairing |
| `desktop/08-ch6-home-door.png` | the last door re-paired to the courtyard |
| `desktop/09-end-screen.png`, `10-chapter-select.png` | end screen and chapter replay list |
| `mobile/touch-play-844x390-*.png` | the touch playthrough itself: stick, Use button, hint and pause buttons over real play, and its end screen |
| `mobile/layout-*.png` | touch HUD in landscape and portrait, hints, pause, settings, end screen (English and 繁體中文) |
| `desktop-ui/` | title, pause, hints, settings and end screen at 1440×900 / 1280×720; the no-WebGL2, lost-context and damaged-save messages |
| `recovery/` | chapter 5 on the wrong side of the glass, with the hints for that situation |
| `gameplay-ch3.mp4` | real recorded play, see section 6 |

Checked by eye: door interiors line up with the frame at every angle seen (no swimming), nothing from behind a door leaks into its view, the box is cut cleanly at the door plane, nested doors render, sun patches fall through the actual windows and skylights of each room.

## 4. Layout matrix — passed

`npm run e2e:layout`: 1440×900, 1280×720, 844×390 (touch, DPR 2), 390×844 (touch, DPR 2) × English/繁體中文 × title, settings, HUD, hints, pause, chapter list, confirm dialog, rotation mid-game, Continue screen, end screen and its dialogs. For every screen an in-page audit checks: nothing off-screen or overlapping, touch targets ≥ 48 px (≥ 32 px with a mouse), no clipped text, no page scroll, canvas fills the viewport. Result: **100 screens checked, 0 problems** (`docs/evidence/layout-report.json`). All screenshots are written to `e2e/out/layout/` (git-ignored); a selection is in `docs/evidence/mobile/` and `docs/evidence/desktop-ui/`. On the two desktop sizes the last few steps to the end screen are walked in a 640×360 window (software rendering is too slow to steer in a large one) and the window is resized back before the end screen is checked.

Device emulation here means viewport, DPR and touch events only.

## 5. Performance — measured, on software rendering only

Whole-frame counters include **every portal pass** of the frame (the renderer adds them up before reporting).
The art upgrade made every frame heavier; the previous release's figures are in the right-hand column.

| Run | Internal resolution | Frame time median / p95 | Previous release |
|---|---|---|---|
| Low, 800×450 (lite assets) | 800×450 | 66.7 / 100 ms – 3 000 most recent frames of a full playthrough | 33.3 / 33.4 ms |
| Low, touch 844×390 (lite assets) | 675×312 (scale 0.8) | 49.9 / 66.7–83.4 ms – three full playthroughs | 16.7 / 33.4 ms |
| Balanced, 640×360 (full assets) | 640×360 | 149.9 / 283.4 ms – 7 119 frames, full playthrough | 50 / 66.7 ms |
| Balanced, 1280×720 (full assets) | 1280×720 | 417–1 950 ms at the eight evidence scenes (12 frames timed per scene after resizing) | 167–267 ms |

Heaviest frames sampled while playing the Balanced run (every 20th bot step, all chapters): **5 portal passes** (hall, 219 calls, 362 850 triangles), **235 draw calls** (courtyard, 462 502 triangles), **467 746 triangles** (hall looking out, 2 passes). On the Low mouse run the worst sampled frame was 4 passes / 241 calls / 231 587 triangles. Scene by scene (Balanced, 1280×720): house from courtyard 3 passes / 241 calls / 481 908 triangles / 1 950 ms; hall 5 / 204 / 153 894 / 683 ms; gallery 2 / 199 / 420 766 / 700 ms; two doors 4 / 157 / 61 806 / 417 ms; box across threshold 3 / 142 / 112 932 / 567 ms; chapter 5 dial before 2 / 51 / 16 437 / 467 ms, after 2 / 61 / 24 066 / 467 ms; home door 2 / 131 / 398 489 / 600 ms. Full data: `docs/evidence/desktop/result.json`. Fixed-camera tables for every tier and for the phone profile are in `docs/art/QUALITY_REPORT.md`.

Resources: no render-to-texture targets for portals (stencil rendering). At the end of a whole game the renderer held 475 geometries / 176 textures / 47 shader programs on Low and 515 / 299 / 44 on Balanced (was about 210 / 80). Balanced holds 15 static shadow maps as before; Low holds none. Once the art has streamed in, counts are unchanged by further chapter resets and do not grow over repeated quality cycles (`e2e:ui`). GPU texture memory was **not measured**; the estimate from the manifest is 110–220 MB on the desktop tier and 37–73 MB on the phone tier, plus shadow maps (`docs/art/QUALITY_REPORT.md`).

Download (measured with `node e2e/loadsize.mjs` against the preview server, no HTTP compression): desktop profile 33.0 MB in 81 files before the title screen is released and 53.4 MB in 112 files for everything; phone/Low profile 20.6 MB in 97 files and 24.8 MB in 112 files. The program itself is one HTML, one CSS and one JS (950 KB, 270 KB gzipped). **The spec's 8 MB download target is no longer met** (the old build was 0.73 MB); this is the cost of scanned assets and is recorded as a decision in `docs/DECISIONS.md` §13.

**What these numbers do and do not show.** SwiftShader does vertex work and rasterisation on four CPU cores, so the new art (ten to fifteen times the triangles, three texture samples per pixel instead of none) costs two to six times more per frame here. The targets (≈ 60 FPS on a desktop GPU at high quality, ≥ 30 FPS on a real phone) are **not verified in either direction**: no GPU was available, and none of the frame times above may be read as device performance. What is verified: the tiers differ as designed (Low and touch devices load lite models and 512² textures, never draw LOD0, and skip detail maps and shadows; fixed cameras show the courtyard at 98–310 k triangles on those tiers against 256–715 k on desktop), every tier keeps two levels of doors, and the per-frame cost is bounded (≤ 5 passes, ≤ 256 draw calls, ≤ 0.72 M triangles at any fixed camera or sampled play frame).

Because the fixed-step clock runs at most five ticks per frame, frames longer than 83 ms play in slow motion. Under software rendering that is most of the Balanced run and parts of the Low run, which is why the playthroughs take 2.5–4 times as long as on the previous release although the bot walks the same route in about the same number of ticks.

## 6. Video

`docs/evidence/gameplay-ch3.mp4` – real play recorded by the browser (Playwright video capture of a Low-quality keyboard/mouse run at 960×540 on build `a51a567`), a 58-second cut made with ffmpeg and otherwise unedited. It shows chapter 3: the same room seen through two doors, walking through one, picking the box up and carrying it through a doorway. Six frames of the clip were extracted and looked at. Low quality draws colour maps only and no shadows, and the capture is of a software-rendered run playing in slow motion, so neither its look nor its pace is what a GPU on Auto would show; the stills in `docs/evidence/desktop/` and `docs/art/` show the full-quality art. The previous release's clip (`gameplay-ch3-ch4.mp4`) was removed.

## 7. Private preview page

A **private** claude.ai artifact (visible to its owner only; nothing public was created) was published for the previous release and **still shows that release** (`7dcc334`, the old art). It was not updated: the artifact host serves only a fixed list of file types, and the new build needs `.glb`, `.ktx2` and `.hdr` files, which it refuses. The attempt published nothing. The art-upgrade build is therefore delivered as `release/impossible-house-dist.zip` (static files for any ordinary web host) and through `npm run preview`.

## 8. Not verified (environment limits)

- **Any real GPU**, desktop or phone: frame rate, thermal behaviour, driver quirks (MSAA with stencil, float depth textures for shadows — if a shadow map cannot be created the game turns shadows off rather than draw wrong ones, but that path was only exercised by code reading).
- **Physical phones/tablets**: touch was driven through Chrome DevTools touch events at phone viewport sizes; real iOS Safari and Android Chrome, their safe areas, address-bar resizing and audio unlock were not tested.
- **Other engines**: Firefox and WebKit were not installed in this environment. Only Chromium ran.
- **Real mouse under Pointer Lock**: the lock engages and a synthetic `mousemove` with `movementX` turns the view; full playthroughs used the drag-to-look fallback because headless Chromium cannot produce relative motion while locked. Mouse feel and sensitivity defaults are untested by a human hand.
- **Sound by ear**: the audio graph is created, running and triggered by events; nobody has listened to it.
- **GPU memory and loading on a real connection**: texture memory is an estimate from file metadata; download sizes are measured, download time over a real network is not.
- **An artist's or player's judgement of the art**: the scores in `docs/art/QUALITY_REPORT.md` are a self-review from captures.
- **A human first-time player**: all playthroughs are by a bot following the intended route (plus scripted wrong routes). Puzzle clarity, hint wording and pacing have not been tested with people.

## 9. Known issues

- The art does not reach the brief's internal target of 90/100 (self-review 67–84 by asset group); the gaps and what they would take are listed in `docs/art/QUALITY_REPORT.md`.
- Download grew from 0.7 MB to 25 MB (phone/Low) or 53 MB (desktop) for the whole game; the title screen is released after the courtyard and hall have loaded or after 45 s, whichever is first. Under software rendering the cap is what ends the wait (start-up takes about 48 s here) because model decoding competes with slow frames; on a GPU it should be the download that decides, but that was not observed.
- Rooms that arrive after the title screen swap in while you play: each arriving model is decoded on the main thread and its room re-bakes its shadow map once. Here that showed as long frames during the first 100–220 s of a session.
- Auto quality only lowers/raises render scale and door depth. It does not switch shadows off and does not react to vertex load; a slow device should pick Low. The lite asset set is chosen once at start-up (touch device, or Low already saved); switching to Low later keeps the full files that are already loaded.
- Start-up always bakes the shadow maps once before the saved quality setting is applied, so a device set to Low does that work and then discards it.
- In software rendering the game runs in slow motion whenever a frame takes longer than 83 ms; the Balanced full run therefore plays at 640×360 and only resizes to 1280×720 for the screenshots.
- The browser bots act once per "step" and a step is as long as the page takes to accept their input, so on a slow renderer they steer coarsely. This caused the touch failures described at the top; the same would apply to any new route step that stops close in front of a door.

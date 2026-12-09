# Verification

What was actually run, on what, and what came out. Three kinds of statement are kept apart:
**passed** (ran here, result shown), **not verified** (the environment could not do it) and **known issues**.

- Build verified: **`7dcc334-2026-12-09`** (the id is compiled into the bundle and shown in the F3 overlay; every result file records it).
- Date: 2026-12-09.
- Everything below ran against the **production build** served by `npm run preview`, not the dev server.

## Test environment (and its limits)

| | |
|---|---|
| Machine | cloud container, 4 vCPU Intel Xeon 2.1 GHz, 15 GB RAM, **no GPU** |
| Browser | Chromium 158.0.8127.88 (Playwright headless shell) |
| Graphics | **software rendering**: ANGLE → Vulkan → SwiftShader (CPU rasteriser) |
| Node | 22.23.5 |

Consequences: frame times below measure a CPU rasteriser and say nothing reliable about real GPUs. Only one browser engine was available. No physical phone, no real mouse, no speakers.

## 1. Logic and geometry (Vitest) — passed

`npm test` → **10 files, 60 tests, all pass** (≈ 5 s).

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
| `world.test.ts`, `i18n.test.ts` | level data validation; both languages have identical key sets, every key used in code exists, every hint stage has three tiers in both languages, no Simplified characters |

## 2. Real browser, ordinary input, from the title screen — passed

All runs start from a clean, isolated save profile, press **Start** on the title screen, and send only real keyboard, mouse or touch events. Game state is read through the read-only bridge (`?bridge=1`); the production build exposes no writable handle (checked in `e2e/ui.mjs`).

| Run | Command | Result |
|---|---|---|
| Keyboard + mouse, all six chapters | `npm run e2e` (Low, 800×450) | **PASS** – 12 863 ticks, 224 s. Includes walking back out to the courtyard and in again in chapter 1, end screen, reload → Continue restores a finished game, chapter select replays chapter 3 alone, Start over wipes everything |
| Multi-touch, all six chapters | `npm run e2e:touch` (Low, 844×390) | **PASS** – 9 376 ticks, 165 s, 777 steps with two fingers down (walk stick + look), Use button tapped by a third finger; same post-game checks |
| Balanced quality, all six chapters | `npm run e2e:evidence` (Balanced, 640×360, screenshots at 1280×720) | **PASS** – 21 329 ticks, 389 s; produced `docs/evidence/desktop/` |
| Chapter 5 mistake and recovery | `npm run e2e:recovery` | **PASS 10/10** – chapters 1–4 by normal play, then both dials set before fetching the box: arrives on the pedestal side, glass blocks the box, the three hints shown are the ones for this exact situation (`c5.needPickup`), mistake undone on foot, chapter completed |
| Interface, saves, failures | `npm run e2e:ui` | **83/83 checks in 11 tests** – see below |
| Layout matrix | `npm run e2e:layout` | see section 4 |

`e2e:ui` covers: language switch is immediate, complete and survives reload; pause/settings/quality/language changes do not move the player or lose progress; hints reveal one tier at a time and follow the current step; chapter reset, reload → Continue at the checkpoint, New game; corrupt, outdated and unavailable storage (clear notice, no crash); no WebGL 2 → readable message; lost graphics context → notice with Reload and progress kept; losing focus releases held keys; real Pointer Lock engages on Start, turns the view, and releasing it pauses; the build runs from `/games/impossible-house/` with no request outside that path; audio context starts only after Start, footsteps trigger sounds, mute works; repeated chapter resets and quality switches return to identical geometry/texture/shader counts; Balanced bakes one shadow map per room and Low frees them.

The spec's ten-step acceptance walk (§16.1) maps onto these runs: steps 1–6, 8–10 are the keyboard/mouse and touch playthroughs; step 7 is the standard chapter 5 route inside them plus the recovery run.

## 3. Visual checks — passed (looked at, not just generated)

Screenshots in `docs/evidence/` were taken by the runs above from build `7dcc334` and each was opened and inspected.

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
| `gameplay-ch3-ch4.mp4` | real recorded play, see section 6 |

Checked by eye: door interiors line up with the frame at every angle seen (no swimming), nothing from behind a door leaks into its view, the box is cut cleanly at the door plane, nested doors render, sun patches fall through the actual windows and skylights of each room.

## 4. Layout matrix — passed

`npm run e2e:layout`: 1440×900, 1280×720, 844×390 (touch, DPR 2), 390×844 (touch, DPR 2) × English/繁體中文 × title, settings, HUD, hints, pause, chapter list, confirm dialog, rotation mid-game, Continue screen, end screen and its dialogs. For every screen an in-page audit checks: nothing off-screen or overlapping, touch targets ≥ 48 px (≥ 32 px with a mouse), no clipped text, no page scroll, canvas fills the viewport. Result: **100 screens checked, 0 problems** (`docs/evidence/layout-report.json`). All screenshots are written to `e2e/out/layout/` (git-ignored); a selection is in `docs/evidence/mobile/` and `docs/evidence/desktop-ui/`. On the two desktop sizes the last few steps to the end screen are walked in a 640×360 window (software rendering is too slow to steer in a large one) and the window is resized back before the end screen is checked.

Device emulation here means viewport, DPR and touch events only.

## 5. Performance — measured, on software rendering only

Whole-frame counters include **every portal pass** of the frame (the renderer adds them up before reporting).

| Run | Internal resolution | Frame time median / p95 | Notes |
|---|---|---|---|
| Low, 800×450 | 800×450 | 33.3 / 33.4 ms | 3 000 most recent frames of a full playthrough |
| Low, touch 844×390 | 675×312 (scale 0.8) | 16.7 / 33.4 ms | full playthrough |
| Balanced, 640×360 | 640×360 | 50 / 66.7 ms | 6 592 frames, full playthrough |
| Balanced, 1280×720 | 1280×720 | 167–267 ms at the eight evidence scenes | 12 frames timed per scene after resizing |

Heaviest frames sampled while playing (every 20th bot step, all chapters, three full runs): **5 portal passes**, **139 draw calls**, **52 299 triangles**. Doors beyond the depth limit are drawn as a soft haze instead of being recursed into; that happened for one door in two of the heaviest Balanced frames. Scene by scene (Balanced): house from courtyard 3 passes / 101 calls / 41 215 triangles; hall 5 / 118 / 30 841; gallery 2 / 78 / 39 687; two doors 4 / 133 / 12 603; box across threshold 3 / 62 / 24 087; chapter 5 dial 2 / 39 / 6 805; home door 2 / 60 / 34 875. Full data: `docs/evidence/desktop/result.json`.

Resources: no render-to-texture targets for portals (stencil rendering). Balanced holds 15 static shadow maps (2 × 2048², 13 × 512²; ≈ 94 MB including the colour attachments three.js allocates; ≈ 44 MB on touch devices where the big two are 1024²); Low holds none. Texture/geometry/shader counts are unchanged by six further chapter resets and by three rounds of quality switching; after a whole game, a chapter replay and Start over the counts are below the end-of-game figures.

Download: one HTML (1.4 KB), one CSS (10.7 KB), one JS (724 KB, 195 KB gzipped). Nothing else is requested — well inside the 8 MB target.

**What these numbers do and do not show.** A CPU rasteriser is fill-rate bound, which is why frame time tracks resolution so closely. The spec's targets (≈ 60 FPS at 1080p on desktop, ≥ 30 FPS on a real phone) are **not verified**: no GPU was available. What is verified is that the cost per frame is bounded and small in GPU terms (≤ 5 passes, ≤ 139 draw calls, ≈ 50 k triangles), that Low really is cheaper than Balanced (same view of the hall through the house door at 800×450, 60 frames each: **Low 33 ms, Balanced 83 ms**; Auto started at 83 ms and had already stepped its render scale down to 0.85 within the sample), and that every tier keeps two levels of doors.

## 6. Video

`docs/evidence/gameplay-ch3-ch4.mp4` – real play recorded by the browser (Playwright video capture of the Low-quality keyboard/mouse run at 960×540, build `7dcc334`), cut to under a minute with ffmpeg and otherwise unedited. It shows looking through doors, walking through them, and carrying the box through. The capture is of a software-rendered run, so its frame rate is that of the CPU rasteriser.

## 7. Private preview page

The verified `dist/` (build `7dcc334`) is also published as a **private** claude.ai artifact (visible to its owner only; nothing public was created). Checked in the artifact viewer: the page's own JS and CSS load and run under the viewer's content security policy with no errors. The check environment has WebGL switched off, so there the game showed its own "needs WebGL 2" message — the 3D view inside the viewer frame is **not verified**; in a normal browser with WebGL 2 it is expected to start as it does from `npm run preview`. Inside that frame Pointer Lock may be refused (the game then uses drag-to-look) and local storage may be unavailable (the game then says progress will not be kept).

## 8. Not verified (environment limits)

- **Any real GPU**, desktop or phone: frame rate, thermal behaviour, driver quirks (MSAA with stencil, float depth textures for shadows — if a shadow map cannot be created the game turns shadows off rather than draw wrong ones, but that path was only exercised by code reading).
- **Physical phones/tablets**: touch was driven through Chrome DevTools touch events at phone viewport sizes; real iOS Safari and Android Chrome, their safe areas, address-bar resizing and audio unlock were not tested.
- **Other engines**: Firefox and WebKit were not installed in this environment. Only Chromium ran.
- **Real mouse under Pointer Lock**: the lock engages and a synthetic `mousemove` with `movementX` turns the view; full playthroughs used the drag-to-look fallback because headless Chromium cannot produce relative motion while locked. Mouse feel and sensitivity defaults are untested by a human hand.
- **Sound by ear**: the audio graph is created, running and triggered by events; nobody has listened to it.
- **A human first-time player**: all playthroughs are by a bot following the intended route (plus scripted wrong routes). Puzzle clarity, hint wording and pacing have not been tested with people.

## 9. Known issues

- Start-up always bakes the shadow maps once before the saved quality setting is applied, so a device set to Low does that work and then discards it (a fraction of a second on a GPU).
- Auto quality only lowers/raises render scale and door depth; it never switches shadows off by itself. A slow device should pick Low.
- The bot plays the game at its own pace; in software rendering at 1280×720 the game runs in slow motion (the fixed-step clock caps at 5 ticks per frame), which is why the Balanced full run plays at 640×360 and only resizes to 1280×720 for the screenshots.

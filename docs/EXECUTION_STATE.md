# Execution state

Single source of truth for picking the work up again. Updated 2026-12-09.

## Where things are

- Project: this repository (`impossible-house/`), branch `main`, no remote configured. Nothing has been deployed or published publicly. A private preview of the verified build exists as a claude.ai artifact (owner-only): <https://claude.ai/artifact/Wvd7kJQQyJ6RtJxxSQCDVS>; `release/` (git-ignored) holds `impossible-house-dist.zip`, `impossible-house-source.zip` and the preview files.
- Verified build: **`7dcc334-2026-12-09`** (`npm run build` at commit `7dcc334`; later commits touch only `docs/`, `e2e/`, `tests/`). The id is shown in the F3 overlay and written into every `result.json`.
- User changes in the tree: none (everything here was produced by this task).

## Stage

Stages A–F of the spec are done: foundation → seamless portal core → first full loop → all six chapters → visual/sound/mobile polish → verification and delivery.

Gates passed: unit tests; full keyboard+mouse playthrough; full multi-touch playthrough; Balanced-quality playthrough; chapter 5 wrong-route recovery; interface/save/failure checks; layout matrix; production build from a sub-path; evidence screenshots and video.

Not passed because the environment cannot do them (see `VERIFICATION.md` §8): real GPU frame rates, physical phones, Firefox/WebKit, real mouse under Pointer Lock, listening to the audio, a human first-time player.

## What is playable

The whole game: title → six chapters → end screen → keep exploring / replay any chapter / start over. English and 繁體中文, desktop and touch, three quality tiers, three-tier hints, chapter reset, box recall, autosave with recovery from bad saves.

## Core contracts (do not break)

1. Rooms have their own frames; a door is `{ room, pos, q }`; `T(A→B) = B · Ry(π) · A⁻¹` is the only way anything moves between rooms — `src/core/math.ts` (`xfBetween`), `src/core/world.ts` (`xf`).
2. One authoritative box; its room is derived, never duplicated — `src/core/carry.ts`.
3. Pairings change only through `world.applyPairs` inside `requestSwitch` — `src/core/routing.ts`.
4. Fixed 60 Hz simulation that runs without a browser — `src/core/sim.ts`, `src/core/clock.ts`.
5. Renderer reads the world and never writes it; portals are stencil windows with an oblique near plane — `src/render/portalRenderer.ts`, `src/render/view.ts`.
6. Saves are validated snapshots of a stable tick; pairings are recomputed from dial modes — `src/core/save.ts`.
7. The verification bridge is read-only; bots use real input — `src/diag/bridge.ts`, `e2e/`.

Entry points: `src/main.ts` (app, screens, loop), `src/levels/` (all level data), `e2e/route.mjs` (the intended solution, shared by unit and browser runs), `docs/DECISIONS.md`.

## Open defects

None blocking. Known issues are listed in `VERIFICATION.md` §9. The most useful one to fix next: start-up bakes shadow maps before the saved quality is applied.
Reproduce: set quality to Low, reload with `?bridge=1`, read `__ih.stats().memory.geometries` on the first frame (211 instead of ≈ 88: every room was drawn once for a shadow map that is then discarded).

## Last verification (all on build `7dcc334`, production preview)

| Command | Result |
|---|---|
| `npm run typecheck` | clean |
| `npm test` | 60/60 |
| `npm run build` | ok – 724 KB JS (195 KB gzip) |
| `npm run e2e` | PASS – 224 s |
| `npm run e2e:touch` | PASS – 165 s |
| `npm run e2e:recovery` | PASS 10/10 |
| `npm run e2e:ui` | 83/83 |
| `npm run e2e:layout` | 100 screens, 0 problems |
| `npm run e2e:evidence` | PASS – 389 s |

Not run: anything on real hardware or another browser engine.

## Evidence

- `docs/evidence/desktop/` – Balanced 1280×720 screenshots + `result.json` (timeline, per-scene counters, frame times).
- `docs/evidence/mobile/` – touch playthrough shots and touch UI at 844×390 and 390×844, both languages, plus `touch-playthrough.json`.
- `docs/evidence/desktop-ui/` – menus and failure messages; `docs/evidence/layout-report.json` – the full layout audit.
- `docs/evidence/recovery/` – chapter 5 wrong route + `result.json`.
- `docs/evidence/gameplay-ch3-ch4.mp4` – 58 s of recorded play.
- All from build `7dcc334`. If rooms, doors, lighting or UI change, re-run `npm run e2e:evidence`, `npm run e2e:touch`, `npm run e2e:layout` and replace the files.

## Next three actions

1. Open `dist/` on a real desktop GPU and a real phone, turn on F3, and record frame times in Auto/Balanced/Low for the hall-from-courtyard view and chapter 3; write them into `VERIFICATION.md` §5.
2. Play once by hand with a mouse (Pointer Lock) and once on a phone; note anything about sensitivity defaults, hint wording or audio levels.
3. Skip the constructor's shadow bake when the saved quality is Low (`GameView` constructor → let `setQuality` do the first bake), rebuild, re-run `npm run e2e:ui` and `npm run e2e`.

## How to run

```bash
npm ci
```

```bash
npm run build
```

```bash
npm run preview
```

Then open <http://127.0.0.1:4173/>. Browser checks need the preview running and Playwright with Chromium available to Node (`e2e/pw.mjs` loads the globally installed one). In a container without a GPU they run on SwiftShader; expect the timings in `VERIFICATION.md`.

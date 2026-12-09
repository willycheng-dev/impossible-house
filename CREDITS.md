# Credits and licences

## Game content

All game content in this repository was made for this project and ships inside the code:

- **Geometry** – generated at start-up from the level data in `src/levels/`.
- **Textures** – drawn procedurally onto canvases (`src/render/materials.ts`, `src/render/symbols.ts`).
- **Sound** – synthesised at run time with the Web Audio API (`src/audio/audio.ts`).
- **Fonts** – the player's system fonts; no font files are bundled or downloaded.
- **Icons and symbols** – inline SVG / canvas drawings written for this project.

No third-party images, models, audio, fonts or textures are used, and nothing is fetched from another host at run time. There is no analytics, advertising, login or tracking.

## Run-time dependency (bundled into `dist/`)

| Package | Version | Licence | Use |
|---|---|---|---|
| [three](https://github.com/mrdoob/three.js) | 0.187.0 | MIT | WebGL2 renderer, math, materials |

## Development-only dependencies (not shipped)

| Package | Version | Licence | Use |
|---|---|---|---|
| [vite](https://github.com/vitejs/vite) | 8.4.2 | MIT | dev server and production build |
| [typescript](https://github.com/microsoft/TypeScript) | 7.0.2 | Apache-2.0 | type checking |
| [vitest](https://github.com/vitest-dev/vitest) | 5.1.2 | MIT | unit tests |
| [@types/three](https://github.com/DefinitelyTyped/DefinitelyTyped) | 0.187.0 | MIT | type definitions |
| [playwright](https://github.com/microsoft/playwright) | preinstalled in the build environment, not a project dependency | Apache-2.0 | drives a real Chromium for the `e2e/` scripts |

Exact resolved versions of transitive packages are in `package-lock.json`.

## Techniques

- The oblique near-plane projection used for portal clipping follows Eric Lengyel, "Oblique View Frustum Depth Projection and Clipping" (Journal of Game Development, 2005). The implementation here is original.

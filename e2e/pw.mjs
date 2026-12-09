// Playwright is provided by the environment (global install); resolve it the CommonJS way so
// the project does not need its own copy.
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
export const { chromium, devices } = require('playwright');
/** Software-GL flags so WebGL2 works in a headless container without a GPU. */
export const GL_ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];

import { execSync } from 'node:child_process';
import { defineConfig } from 'vite';

const build = (() => {
  try { return execSync('git rev-parse --short HEAD').toString().trim(); } catch { return 'nogit'; }
})() + '-' + new Date().toISOString().slice(0, 10);

// Relative base so the production build works from the site root or any sub-path.
export default defineConfig({
  base: './',
  define: { __BUILD__: JSON.stringify(build) },
  build: { target: 'es2022', chunkSizeWarningLimit: 900 },
  // IH_STATIC=1 serves the sources without file watching or hot reload, so long capture runs are not interrupted by edits.
  server: { host: '127.0.0.1', port: 5173, ...(process.env.IH_STATIC ? { hmr: false, watch: null } : {}) },
  test: { include: ['tests/**/*.test.ts'], environment: 'node' },
} as never);

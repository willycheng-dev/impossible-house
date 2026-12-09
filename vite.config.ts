import { defineConfig } from 'vite';

// Relative base so the production build works from the site root or any sub-path.
export default defineConfig({
  base: './',
  build: { target: 'es2022', chunkSizeWarningLimit: 900 },
  server: { host: '127.0.0.1', port: 5173 },
  test: { include: ['tests/**/*.test.ts'], environment: 'node' },
} as never);

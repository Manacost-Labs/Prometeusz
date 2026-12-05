import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import { serveFolder } from './dev/serve-folder.ts';

// The asset pack lives outside every repository (it holds files of the game client): HP_ASSETS_DIR names the folder
// with current.json and <build>/. The dev server serves it at the same path as the site will.
const assetsDir = resolve(process.env['HP_ASSETS_DIR'] ?? 'D:\\HeartLens-main\\hs-assets');
const fixturesDir = resolve(fileURLToPath(new URL('../hpr/test/fixtures/', import.meta.url)));

export default defineConfig({
  server: {
    port: 5173,
    proxy: {
      // ?id=<id>: the site's API, so a shared replay plays locally as it will on the site.
      '/api': { target: 'https://hearthpulse.net', changeOrigin: true, secure: true },
    },
  },
  plugins: [
    // As on the site: current.json is checked on every load, files under <build>/ never change.
    serveFolder('/replay-assets', assetsDir, path => (path === 'current.json' ? 'no-cache' : 'public, max-age=3600')),
    serveFolder('/fixtures', fixturesDir, () => 'no-cache'),
  ],
  test: {
    include: ['test/**/*.test.ts'],
  },
});

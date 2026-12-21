import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import { serveFolder } from './dev/serve-folder.ts';

// The asset pack lives outside every repository (it holds files of the game client): HP_ASSETS_DIR names the folder
// with current.json and <build>/. The dev server serves it at the same path as the site will.
const assetsDir = resolve(process.env['HP_ASSETS_DIR'] ?? 'D:\\HeartLens-main\\hs-assets');
// Until the pack has its `scene` section the scene reads the R3D export at /scene-data/ (docs/scene.md of P4a), as the
// dev server of packages/scene serves it: HP_SCENE_DIR.
const sceneDir = resolve(process.env['HP_SCENE_DIR']
  ?? 'D:\\HeartLens-main\\reference\\tasks\\TASK-2026-12-05-web-replay-player\\research-3d\\out\\scenes');
const fixturesDir = resolve(fileURLToPath(new URL('../hpr/test/fixtures/', import.meta.url)));

export default defineConfig({
  // The build is app.html (the Hearthpulse app's page, docs/player.md "In the Hearthpulse app"): relative addresses,
  // so it works under any path the app's local server or a site gives it.
  base: './',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false,
    // One page; the scene is most of it and is needed at once.
    chunkSizeWarningLimit: 1500,
    rolldownOptions: {
      input: {
        app: fileURLToPath(new URL('./app.html', import.meta.url)),
        boot: fileURLToPath(new URL('./src/load/boot.ts', import.meta.url)),
      },
    },
  },
  server: {
    port: 5173,
    proxy: {
      // ?id=<id>: the site's API, so a shared replay plays locally as it will on the site.
      '/api': { target: 'https://hearthpulse.net', changeOrigin: true, secure: true },
    },
  },
  plugins: [
    {
      name: 'early-pack',
      // Run the same module the player imports as soon as its smaller graph arrives.
      // Both scripts remain part of the page load, including the host message bridge.
      transformIndexHtml(html, { bundle }) {
        const boot = Object.values(bundle ?? {}).find(chunk => chunk.type === 'chunk' && chunk.isEntry && chunk.name === 'boot');
        if (!boot) return html;
        // This tag precedes the page's referrer meta. Keep replay URLs out of asset requests.
        const attrs = { type: 'module', src: './' + boot.fileName, crossorigin: true, async: true, referrerpolicy: 'no-referrer' };
        return [{ tag: 'script', attrs, injectTo: 'head-prepend' }];
      },
    },
    // As on the site: current.json is checked on every load, files under <build>/ never change.
    serveFolder('/replay-assets', assetsDir, path => (path === 'current.json' ? 'no-cache' : 'public, max-age=3600')),
    serveFolder('/scene-data', sceneDir, () => 'no-cache'),
    serveFolder('/fixtures', fixturesDir, () => 'no-cache'),
  ],
  test: {
    include: ['test/**/*.test.ts'],
  },
});

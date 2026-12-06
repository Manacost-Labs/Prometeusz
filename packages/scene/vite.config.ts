// Dev server of the package's own page (dev.html): serves the asset pack, the R3D scene export and the hpr fixtures
// from outside git. HP_ASSETS_DIR - the pack root with current.json (default D:\HeartLens-main\hs-assets);
// HP_SCENE_DIR - the scene export until the pack has its `scene` section (docs/scene.md); HP_REPLAY_DIR - a folder with
// copies of real replays, served at /local-replays/ (never the app's own replays folder).
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import { serve } from './dev/serve.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const ASSETS = process.env.HP_ASSETS_DIR ?? 'D:/HeartLens-main/hs-assets';
const SCENES = process.env.HP_SCENE_DIR
  ?? 'D:/HeartLens-main/reference/tasks/TASK-2026-12-05-web-replay-player/research-3d/out/scenes';
const FIXTURES = resolve(here, '../hpr/test/fixtures');
const REPLAYS = process.env.HP_REPLAY_DIR;

function localFiles(): Plugin {
  return {
    name: 'hp-local-files',
    configureServer(server) {
      server.middlewares.use(serve('/replay-assets/', ASSETS));
      server.middlewares.use(serve('/scene-data/', SCENES));
      server.middlewares.use(serve('/fixtures/', FIXTURES));
      if (REPLAYS) server.middlewares.use(serve('/local-replays/', REPLAYS));
    },
  };
}

export default defineConfig({
  root: here,
  plugins: [localFiles()],
  server: { port: 5174, strictPort: false, open: false, fs: { allow: [resolve(here, '..')] } },
});

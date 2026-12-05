// Dev server of the package's own page (dev.html): serves the asset pack, the R3D scene export and the hpr fixtures
// from outside git. HP_ASSETS_DIR - the pack root with current.json (default D:\HeartLens-main\hs-assets);
// HP_SCENE_DIR - the scene export until the pack has its `scene` section (docs/scene.md); HP_REPLAY_DIR - a folder with
// copies of real replays, served at /local-replays/ (never the app's own replays folder).
import { createReadStream, statSync } from 'node:fs';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Connect, type Plugin } from 'vite';

const here = fileURLToPath(new URL('.', import.meta.url));
const ASSETS = process.env.HP_ASSETS_DIR ?? 'D:/HeartLens-main/hs-assets';
const SCENES = process.env.HP_SCENE_DIR
  ?? 'D:/HeartLens-main/reference/tasks/TASK-2026-12-05-web-replay-player/research-3d/out/scenes';
const FIXTURES = resolve(here, '../hpr/test/fixtures');
const REPLAYS = process.env.HP_REPLAY_DIR;

const TYPES: Record<string, string> = {
  '.json': 'application/json', '.webp': 'image/webp', '.png': 'image/png', '.glb': 'model/gltf-binary',
  '.bin': 'application/octet-stream', '.fnt': 'text/plain; charset=utf-8', '.hpr': 'application/octet-stream',
};

function serve(prefix: string, root: string): Connect.NextHandleFunction {
  const base = resolve(root);
  return (req, res, next) => {
    const url = req.url ?? '';
    if (!url.startsWith(prefix)) { next(); return; }
    const rel = decodeURIComponent(url.slice(prefix.length).split('?')[0] ?? '');
    // The pack's dot folders (.cache, a staging build) are never served (docs/assets.md).
    if (rel.split('/').some((part) => part.startsWith('.'))) { res.statusCode = 404; res.end(); return; }
    const file = resolve(base, rel);
    if (file !== base && !file.startsWith(base + sep)) { res.statusCode = 403; res.end(); return; }
    let size: number;
    try {
      const st = statSync(file);
      if (!st.isFile()) throw new Error('not a file');
      size = st.size;
    } catch {
      res.statusCode = 404;
      res.end();
      return;
    }
    res.setHeader('Content-Type', TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream');
    res.setHeader('Content-Length', String(size));
    res.setHeader('Cache-Control', 'no-cache');
    createReadStream(file).pipe(res);
  };
}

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

import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

// The asset pack lives outside every repository (it holds files of the game client): HP_ASSETS_DIR names the folder
// with current.json and <build>/. The dev server serves it at the same path as the site will.
const assetsDir = resolve(process.env['HP_ASSETS_DIR'] ?? 'D:\\HeartLens-main\\hs-assets');
const fixturesDir = resolve(fileURLToPath(new URL('../hpr/test/fixtures/', import.meta.url)));

const types: Record<string, string> = {
  '.json': 'application/json; charset=utf-8',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ktx2': 'image/ktx2',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.bin': 'application/octet-stream',
  '.fnt': 'text/plain; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
};

/** Serves the files under `root` at `prefix`; a path that leaves `root` or names no file is a 404. */
function serveFolder(prefix: string, root: string, cache: (path: string) => string): Plugin {
  const handle = async (req: IncomingMessage, res: ServerResponse, next: () => void): Promise<void> => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      next();
      return;
    }

    const relative = decodeURIComponent(url.pathname).replace(/^\/+/, '');
    const file = resolve(root, relative);
    if (relative === '' || !file.startsWith(root + sep)) {
      res.statusCode = 404;
      res.end();
      return;
    }

    try {
      const info = await stat(file);
      if (!info.isFile()) throw new Error('not a file');
      res.setHeader('Content-Type', types[extname(file).toLowerCase()] ?? 'application/octet-stream');
      res.setHeader('Content-Length', info.size);
      res.setHeader('Cache-Control', cache(relative));
      if (req.method === 'HEAD') {
        res.end();
        return;
      }

      createReadStream(file).pipe(res);
    } catch {
      res.statusCode = 404;
      res.end();
    }
  };

  return {
    name: `serve-folder${prefix.replaceAll('/', '-')}`,
    configureServer(server) {
      server.middlewares.use(prefix, (req, res, next) => {
        void handle(req, res, next);
      });
    },
  };
}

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

import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname, resolve, sep } from 'node:path';
import { pipeline, type Readable } from 'node:stream';
import type { Plugin } from 'vite';

// The dev server's static folders: the asset pack (HP_ASSETS_DIR) and the hpr fixtures.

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

/**
 * The file a request path names under `root`, or undefined: nothing outside `root`, and no part of the path that
 * starts with a dot (`..`, and the pack's own `.cache`, `.staging`, which docs/assets.md keeps unserved).
 */
export function servedPath(root: string, pathname: string): { file: string; relative: string } | undefined {
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return undefined;
  }

  const parts = decoded.split(/[\\/]+/).filter(part => part.length > 0);
  if (parts.length === 0 || parts.some(part => part.startsWith('.') || part.includes(':') || part.includes('\0'))) {
    return undefined;
  }

  const base = resolve(root);
  const file = resolve(base, ...parts);
  return file.startsWith(base + sep) ? { file, relative: parts.join('/') } : undefined;
}

/**
 * GET and HEAD of the files under `root`; anything else under the prefix is a 404. A read error ends the response
 * instead of the dev server, and a request the browser drops closes its file (`open` is for tests).
 */
export function folderHandler(root: string, cache: (relative: string) => string,
  open: (file: string) => Readable = createReadStream) {
  return async (req: IncomingMessage, res: ServerResponse, next: () => void): Promise<void> => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      next();
      return;
    }

    const served = servedPath(root, new URL(req.url ?? '/', 'http://localhost').pathname);
    try {
      if (!served) throw new Error('not served');
      const info = await stat(served.file);
      if (!info.isFile()) throw new Error('not a file');
      res.setHeader('Content-Type', types[extname(served.file).toLowerCase()] ?? 'application/octet-stream');
      res.setHeader('Content-Length', info.size);
      res.setHeader('Cache-Control', cache(served.relative));
      if (req.method === 'HEAD') {
        res.end();
        return;
      }

      pipeline(open(served.file), res, () => undefined);
    } catch {
      res.statusCode = 404;
      res.end();
    }
  };
}

/** Serves the files under `root` at `prefix` of the dev server. */
export function serveFolder(prefix: string, root: string, cache: (relative: string) => string): Plugin {
  const handle = folderHandler(root, cache);
  return {
    name: `serve-folder${prefix.replaceAll('/', '-')}`,
    configureServer(server) {
      server.middlewares.use(prefix, (req, res, next) => {
        void handle(req, res, next);
      });
    },
  };
}

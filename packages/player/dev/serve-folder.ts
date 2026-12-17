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

// The pack keeps `<file>.br` and `<file>.gz` beside its JSON and meshes (docs/assets.md, `precompressed`), as a
// static host serves them with brotli_static / gzip_static: Brotli first, then gzip.
const encodings = [{ token: 'br', suffix: '.br' }, { token: 'gzip', suffix: '.gz' }] as const;

/** The content codings an Accept-Encoding header takes: each token without `;q=0`, lower case. */
export function acceptedEncodings(header: string | string[] | undefined): Set<string> {
  const accepted = new Set<string>();
  for (const item of (Array.isArray(header) ? header.join(',') : header ?? '').split(',')) {
    const [token = '', ...params] = item.split(';').map(part => part.trim().toLowerCase());
    const q = params.find(param => param.startsWith('q='));
    if (token && !(q && Number(q.slice(2)) === 0)) accepted.add(token);
  }
  return accepted;
}

async function fileSize(file: string): Promise<number | undefined> {
  try {
    const info = await stat(file);
    return info.isFile() ? info.size : undefined;
  } catch {
    return undefined;
  }
}

/**
 * GET and HEAD of the files under `root`; anything else under the prefix is a 404. A file with a compressed copy
 * beside it goes as that copy when the request accepts its coding (`Content-Encoding`, `Vary: Accept-Encoding`), so
 * the first view on the dev server costs what it costs on the host. A read error ends the response instead of the
 * dev server, and a request the browser drops closes its file (`open` is for tests).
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
      const size = await fileSize(served.file);
      if (size === undefined) throw new Error('not a file');
      const copies: { file: string; size: number; coding: string }[] = [];
      for (const { token, suffix } of encodings) {
        const copySize = await fileSize(served.file + suffix);
        if (copySize !== undefined) copies.push({ file: served.file + suffix, size: copySize, coding: token });
      }
      const accepted = acceptedEncodings(req.headers['accept-encoding']);
      const chosen = copies.find(copy => accepted.has(copy.coding));
      res.setHeader('Content-Type', types[extname(served.file).toLowerCase()] ?? 'application/octet-stream');
      res.setHeader('Content-Length', chosen?.size ?? size);
      res.setHeader('Cache-Control', cache(served.relative));
      if (chosen) res.setHeader('Content-Encoding', chosen.coding);
      // Vite's CORS middleware may have said Vary: Origin already.
      const vary = res.getHeader('Vary');
      if (copies.length > 0) res.setHeader('Vary', vary === undefined ? 'Accept-Encoding' : `${String(vary)}, Accept-Encoding`);
      if (req.method === 'HEAD') {
        res.end();
        return;
      }

      pipeline(open(chosen?.file ?? served.file), res, () => undefined);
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
    // `vite preview` (the built page) gets the same folders, so the build can be timed as it ships.
    configurePreviewServer(server) {
      server.middlewares.use(prefix, (req, res, next) => {
        void handle(req, res, next);
      });
    },
  };
}

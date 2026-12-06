// Static files of the dev server (vite.config.ts): one folder outside git under one URL prefix.
import { createReadStream, statSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname, isAbsolute, relative, resolve, sep } from 'node:path';

const TYPES: Record<string, string> = {
  '.json': 'application/json', '.webp': 'image/webp', '.png': 'image/png', '.glb': 'model/gltf-binary',
  '.bin': 'application/octet-stream', '.fnt': 'text/plain; charset=utf-8', '.hpr': 'application/octet-stream',
};

type Handler = (req: IncomingMessage, res: ServerResponse, next: () => void) => void;

function refuse(res: ServerResponse, status: number): void {
  res.statusCode = status;
  res.end();
}

/**
 * Serves `root` at `prefix`. The path is checked after it is resolved, so a separator in any spelling (`%5C` on
 * Windows) cannot reach outside the folder or into a dot folder (.cache, a staging build; docs/assets.md).
 */
export function serve(prefix: string, root: string): Handler {
  const base = resolve(root);
  return (req, res, next) => {
    const url = req.url ?? '';
    if (!url.startsWith(prefix)) {
      next();
      return;
    }
    let rel: string;
    try {
      rel = decodeURIComponent(url.slice(prefix.length).split('?')[0] ?? '');
    } catch {
      refuse(res, 400);
      return;
    }
    const file = resolve(base, rel);
    const inside = relative(base, file);
    if (inside === '' || isAbsolute(inside) || inside.split(sep).some((part) => part.startsWith('.'))) {
      refuse(res, 404);
      return;
    }
    let size: number;
    try {
      const st = statSync(file);
      if (!st.isFile()) throw new Error('not a file');
      size = st.size;
    } catch {
      refuse(res, 404);
      return;
    }
    res.setHeader('Content-Type', TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream');
    res.setHeader('Content-Length', String(size));
    res.setHeader('Cache-Control', 'no-cache');
    const stream = createReadStream(file);
    stream.on('error', () => {
      if (!res.headersSent) res.statusCode = 500;
      res.end();
    });
    stream.pipe(res);
  };
}

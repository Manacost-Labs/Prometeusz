import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import { afterAll, describe, expect, it } from 'vitest';
import { serve } from '../dev/serve.ts';

const root = mkdtempSync(join(tmpdir(), 'hp-serve-'));
mkdirSync(join(root, '.cache'));
mkdirSync(join(root, 'ui'));
writeFileSync(join(root, '.cache', 'x'), 'staging');
writeFileSync(join(root, 'ui', 'gold.png'), 'png');
writeFileSync(join(root, '..', `${root.split(/[\\/]/).pop() ?? ''}-secret`), 'secret');

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
  rmSync(`${root}-secret`, { force: true });
});

/** The status the handler answers `url` with, and the body. */
function ask(url: string): Promise<{ status: number; body: string; passed: boolean }> {
  return new Promise((done) => {
    const chunks: Buffer[] = [];
    const res = new Writable({
      write(chunk: Buffer, _enc, cb) {
        chunks.push(chunk);
        cb();
      },
    }) as Writable & { statusCode: number; setHeader: () => void };
    res.statusCode = 200;
    res.setHeader = () => undefined;
    const end = res.end.bind(res);
    res.end = ((...args: Parameters<typeof end>) => {
      const r = end(...args);
      done({ status: res.statusCode, body: Buffer.concat(chunks).toString(), passed: false });
      return r;
    }) as typeof res.end;
    serve('/replay-assets/', root)({ url } as unknown as IncomingMessage, res as unknown as ServerResponse, () => {
      done({ status: 0, body: '', passed: true });
    });
  });
}

describe('dev server: files of the folder and nothing else (review m8)', () => {
  it('serves a file of the pack', async () => {
    expect(await ask('/replay-assets/ui/gold.png')).toEqual({ status: 200, body: 'png', passed: false });
  });

  it('never a dot folder, in any spelling of the separator', async () => {
    for (const url of ['/replay-assets/.cache/x', '/replay-assets/%5C.cache%5Cx', '/replay-assets/ui%5C..%5C.cache%5Cx', '/replay-assets/%2Ecache/x']) {
      expect((await ask(url)).status, url).toBe(404);
    }
  });

  it('never outside the folder', async () => {
    const name = `${root.split(/[\\/]/).pop() ?? ''}-secret`;
    for (const url of [`/replay-assets/../${name}`, `/replay-assets/%2E%2E/${name}`, `/replay-assets/..%5C${name}`, '/replay-assets/%E0%A4%A']) {
      const r = await ask(url);
      expect(r.status, url).toBeGreaterThanOrEqual(400);
      expect(r.body, url).toBe('');
    }
  });

  it('other prefixes go on to the next handler', async () => {
    expect((await ask('/scene-data/x.json')).passed).toBe(true);
  });
});

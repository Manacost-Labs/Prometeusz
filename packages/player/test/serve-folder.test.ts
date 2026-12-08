// The dev server serves the pack's files and nothing else: not its service folders (`.cache`, `.staging`, any name
// starting with a dot, docs/assets.md), not a path out of the folder.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Readable } from 'node:stream';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { brotliCompressSync, gzipSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { acceptedEncodings, folderHandler, servedPath } from '../dev/serve-folder.ts';

describe('which paths are served', () => {
  const root = join(tmpdir(), 'hp-pack');

  it.each([
    ['/current.json', 'current.json'],
    ['/37.2.0.258741/manifest.json', '37.2.0.258741/manifest.json'],
    ['/37.2.0.258741/art/BG19_010.webp', '37.2.0.258741/art/BG19_010.webp'],
    ['//37.2.0.258741//cards.json', '37.2.0.258741/cards.json'],
  ])('%s → %s', (path, relative) => {
    expect(servedPath(root, path)?.relative).toBe(relative);
  });

  it.each([
    '/', '', '/.cache/art.json', '/.staging/37.2.0.258741/manifest.json', '/37.2.0.258741/.cache/x.webp',
    '/37.2.0.258741/art/.hidden.webp', '/../secret.txt', '/37.2/../../secret.txt', '/%2e%2e/secret.txt',
    '/%2E%2Ecache/x', '/a%2f..%2f..%2fsecret.txt', '/a\\..\\..\\secret.txt', '/C:/Windows/win.ini', '/x%00.json', '/%E0%A4%A',
  ])('%s is not served', path => {
    expect(servedPath(root, path)).toBeUndefined();
  });
});

describe('the dev server on a pack with service folders', () => {
  let dir = '';
  let server: Server;
  let base = '';

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'hp-serve-'));
    const pack = join(dir, 'pack');
    mkdirSync(join(pack, '1.0'), { recursive: true });
    mkdirSync(join(pack, '.cache'));
    mkdirSync(join(pack, '.staging', '1.0'), { recursive: true });
    writeFileSync(join(pack, 'current.json'), '{"build":"1.0"}');
    writeFileSync(join(pack, '1.0', 'manifest.json'), '{"schema":1}');
    writeFileSync(join(pack, '.cache', 'hsjson.json'), '{}');
    writeFileSync(join(pack, '.staging', '1.0', 'manifest.json'), '{}');
    writeFileSync(join(dir, 'secret.txt'), 'outside');
    const handle = folderHandler(pack, relative => (relative === 'current.json' ? 'no-cache' : 'public, max-age=3600'));
    server = createServer((req, res) => {
      void handle(req, res, () => {
        res.statusCode = 405;
        res.end();
      });
    });
    await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await new Promise(done => server.close(done));
    rmSync(dir, { recursive: true, force: true });
  });

  it('serves the pack\'s files with their type and caching', async () => {
    const current = await fetch(`${base}/current.json`);
    const manifest = await fetch(`${base}/1.0/manifest.json`);

    expect(current.status).toBe(200);
    expect(await current.json()).toEqual({ build: '1.0' });
    expect(current.headers.get('cache-control')).toBe('no-cache');
    expect(manifest.headers.get('content-type')).toContain('application/json');
    expect(manifest.headers.get('cache-control')).toBe('public, max-age=3600');
  });

  it.each(['/.cache/hsjson.json', '/.staging/1.0/manifest.json', '/%2e%2e/secret.txt', '/1.0', '/missing.json'])(
    '%s → 404', async path => {
      expect((await fetch(`${base}${path}`)).status).toBe(404);
    });

  it('only GET and HEAD', async () => {
    expect((await fetch(`${base}/current.json`, { method: 'HEAD' })).status).toBe(200);
    expect((await fetch(`${base}/current.json`, { method: 'POST' })).status).toBe(405);
  });
});

describe('the pack\'s compressed copies', () => {
  // As a host with brotli_static / gzip_static serves the `.br` and `.gz` the pipeline writes beside each JSON and
  // mesh (docs/assets.md, `precompressed`): the first view on the dev server costs what it costs there.
  const json = JSON.stringify({ cards: Array.from({ length: 50 }, (_, i) => `BG${i}`) });
  const mesh = Buffer.alloc(4096, 7);
  let dir = '';
  let server: Server;
  let port = 0;

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'hp-coded-'));
    mkdirSync(join(dir, 'scene', 'mesh'), { recursive: true });
    writeFileSync(join(dir, 'cards.json'), json);
    writeFileSync(join(dir, 'cards.json.br'), brotliCompressSync(json));
    writeFileSync(join(dir, 'cards.json.gz'), gzipSync(json));
    writeFileSync(join(dir, 'scene', 'mesh', 'a.bin'), mesh);
    writeFileSync(join(dir, 'scene', 'mesh', 'a.bin.gz'), gzipSync(mesh));
    writeFileSync(join(dir, 'plain.json'), '{}');
    const handle = folderHandler(dir, () => 'public, max-age=3600');
    server = createServer((req, res) => {
      if (req.url?.startsWith('/scene/')) res.setHeader('Vary', 'Origin'); // as Vite's CORS middleware does
      void handle(req, res, () => undefined);
    });
    await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
    port = (server.address() as AddressInfo).port;
  });

  afterAll(async () => {
    await new Promise(done => server.close(done));
    rmSync(dir, { recursive: true, force: true });
  });

  /** The raw answer, not decoded (fetch would undo the coding). */
  function get(path: string, acceptEncoding?: string, method = 'GET') {
    return new Promise<{ headers: Record<string, string | string[] | undefined>; body: Buffer }>((done, fail) => {
      const headers = acceptEncoding === undefined ? {} : { 'Accept-Encoding': acceptEncoding };
      request({ host: '127.0.0.1', port, path, method, headers }, response => {
        const chunks: Buffer[] = [];
        response.on('data', (chunk: Buffer) => chunks.push(chunk));
        response.on('end', () => { done({ headers: response.headers, body: Buffer.concat(chunks) }); });
      }).on('error', fail).end();
    });
  }

  it.each([
    ['gzip, deflate, br, zstd', 'br'],
    ['gzip', 'gzip'],
    ['br;q=0, gzip;q=0.5', 'gzip'],
    ['BR', 'br'],
  ])('Accept-Encoding: %s → %s', async (accept, coding) => {
    const { headers, body } = await get('/cards.json', accept);

    expect(headers['content-encoding']).toBe(coding);
    expect(headers['vary']).toBe('Accept-Encoding');
    expect(headers['content-type']).toContain('application/json');
    expect(headers['cache-control']).toBe('public, max-age=3600');
    expect(Number(headers['content-length'])).toBe(body.length);
    expect(body.equals(Buffer.from(coding === 'br' ? brotliCompressSync(json) : gzipSync(json)))).toBe(true);
  });

  it.each([undefined, 'identity', 'br;q=0, gzip;q=0'])('Accept-Encoding: %s → the file as it is', async accept => {
    const { headers, body } = await get('/cards.json', accept);

    expect(headers['content-encoding']).toBeUndefined();
    expect(headers['vary']).toBe('Accept-Encoding');
    expect(body.toString()).toBe(json);
  });

  it('a mesh with only a gzip copy goes as gzip to a client of br and gzip; a file without copies has no Vary',
    async () => {
      const coded = await get('/scene/mesh/a.bin', 'br, gzip');
      const plain = await get('/plain.json', 'br, gzip');

      expect(coded.headers['content-encoding']).toBe('gzip');
      expect(coded.headers['vary']).toBe('Origin, Accept-Encoding');
      expect(coded.headers['content-type']).toBe('application/octet-stream');
      expect(coded.body.equals(gzipSync(mesh))).toBe(true);
      expect(plain.headers['content-encoding']).toBeUndefined();
      expect(plain.headers['vary']).toBeUndefined();
    });

  it('HEAD says the coded length and coding without a body', async () => {
    const { headers, body } = await get('/cards.json', 'br', 'HEAD');

    expect(headers['content-encoding']).toBe('br');
    expect(Number(headers['content-length'])).toBe(brotliCompressSync(json).length);
    expect(body.length).toBe(0);
  });

  it('the browser reads the JSON itself', async () => {
    const response = await fetch(`http://127.0.0.1:${port}/cards.json`);

    expect(response.headers.get('content-encoding')).not.toBeNull();
    expect(await response.json()).toEqual(JSON.parse(json));
  });

  it('a q of 0 refuses a coding', () => {
    expect([...acceptedEncodings('gzip;q=0, br; q=0.8, deflate')]).toEqual(['br', 'deflate']);
    expect([...acceptedEncodings(undefined)]).toEqual([]);
  });
});

describe('a file stream that fails or is dropped', () => {
  async function serveWith(open: (file: string) => Readable): Promise<{ base: string; close: () => Promise<void> }> {
    const dir = mkdtempSync(join(tmpdir(), 'hp-stream-'));
    writeFileSync(join(dir, 'big.bin'), 'x');
    const handle = folderHandler(dir, () => 'no-cache', open);
    const server = createServer((req, res) => { void handle(req, res, () => undefined); });
    await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
    return {
      base: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
      close: async () => {
        server.closeAllConnections();
        await new Promise(done => server.close(done));
        rmSync(dir, { recursive: true, force: true });
      },
    };
  }

  it('a read error ends that response; the server keeps serving', async () => {
    let calls = 0;
    const { base, close } = await serveWith(() => new Readable({
      read() {
        calls++;
        this.destroy(new Error('EBUSY: the pipeline replaced the build'));
      },
    }));
    try {
      await expect(fetch(`${base}/big.bin`).then(r => r.arrayBuffer())).rejects.toThrow();
      await expect(fetch(`${base}/big.bin`).then(r => r.arrayBuffer())).rejects.toThrow();
      expect(calls).toBe(2);
    } finally {
      await close();
    }
  });

  it('a request the browser drops closes the file', async () => {
    const opened: Readable[] = [];
    const { base, close } = await serveWith(() => {
      const stream = new Readable({ read() { this.push(Buffer.alloc(64 * 1024)); } });
      opened.push(stream);
      return stream;
    });
    try {
      const abort = new AbortController();
      const response = await fetch(`${base}/big.bin`, { signal: abort.signal });
      await response.body?.getReader().read();
      abort.abort();
      const stream = opened[0];
      if (!stream) throw new Error('no stream');
      // pipeline destroys it with ERR_STREAM_PREMATURE_CLOSE: wait for 'close', whatever error came first.
      if (!stream.destroyed) await new Promise(done => stream.once('close', done));
      expect(stream.destroyed).toBe(true);
    } finally {
      await close();
    }
  });
});

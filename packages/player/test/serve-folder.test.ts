// The dev server serves the pack's files and nothing else: not its service folders (`.cache`, `.staging`, any name
// starting with a dot, docs/assets.md), not a path out of the folder.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { folderHandler, servedPath } from '../dev/serve-folder.ts';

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

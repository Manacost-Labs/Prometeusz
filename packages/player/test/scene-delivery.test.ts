import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { prefetchScene } from '../src/load/pack.ts';
import type { Fetch } from '../src/load/source.ts';

const page = 'https://site.test/replay/';
const file = 'scene/scene.json';
const baseUrl = '/replay-assets/build/';
const url = 'https://site.test' + baseUrl + file;
const json = new TextEncoder().encode('{"scene":"поле"}');
const hash = createHash('sha256').update(json).digest('hex');
const scene = { file, sha256: hash };
const precompressed = { files: ['*.json'], suffixes: ['.br', '.gz'] };
const pack = { baseUrl, manifest: { scene, precompressed } };
const compressed = () => new Response(new Uint8Array(gzipSync(json)));

function interrupted(): Response {
  return new Response(new ReadableStream<Uint8Array>({
    start(c) { c.enqueue(json.slice(0, 4)); },
    pull(c) { c.error(new TypeError('interrupted response body')); },
  }));
}

describe('a web scene interrupted in transit', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it.each([
    ['gzip', compressed], ['already decoded gzip', () => new Response(json)],
  ] as const)('uses the advertised %s at the original URL when the response stream breaks', async (_, backup) => {
    const get = vi.fn<Fetch>(path => Promise.resolve(path === url ? interrupted() : backup()));
    const reads = prefetchScene(pack, get, page);
    expect(await reads.get(url)).toEqual(json);
    expect([...reads.keys()]).toEqual([url]);
    expect(get.mock.calls.map(args => args[0])).toEqual([url, url + '.gz']);
  });

  it('resolves a stalled request through the copy without extending the original deadline', async () => {
    vi.useFakeTimers();
    try {
      const get = vi.fn<Fetch>(path => path === url ? new Promise<Response>(() => {}) : Promise.resolve(new Response(json)));
      const reads = prefetchScene(pack, get, page);
      await vi.advanceTimersByTimeAsync(10_000);
      expect(get.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
      expect(await reads.get(url)).toEqual(json);
      expect(get).toHaveBeenCalledTimes(2);
    } finally { vi.useRealTimers(); }
  });

  it.each([
    ['mismatched hash', () => new Response('{"scene":"another"}')],
    ['missing copy', () => new Response(null, { status: 404 })],
    ['truncated gzip', () => new Response(Uint8Array.of(31, 139, 8))],
    ['interrupted copy', interrupted],
    ['declared over the limit', () => new Response('xx', { headers: { 'Content-Length': '33554433' } })],
    ['inflates over the limit', () => {
      const gzip = new Uint8Array(gzipSync(json));
      new DataView(gzip.buffer).setUint32(gzip.length - 4, 33_554_433, true);
      return new Response(gzip);
    }],
  ] as const)('keeps the normal scene read available if the copy fails (%s)', async (_, backup) => {
    const get = vi.fn<Fetch>(path => path === url ? Promise.reject(new TypeError('offline')) : Promise.resolve(backup()));
    expect(await prefetchScene(pack, get, page).get(url)).toBeNull();
    expect(get.mock.calls.map(args => args[0])).toEqual([url, url + '.gz']);
  });

  it('does not request a copy on success, missing files or an oversized response', async () => {
    for (const response of [new Response(json), new Response(null, { status: 404 }),
      new Response('xx', { headers: { 'Content-Length': '33554433' } })]) {
      const get = vi.fn<Fetch>(() => Promise.resolve(response));
      await prefetchScene(pack, get, page).get(url);
      expect(get.mock.calls.map(args => args[0])).toEqual([url]);
    }
  });

  it.each(['scene/scene.json?version=old.json', 'scene/scene.json#section.json'])(
    'does not append .gz inside a query or a fragment in %s', async path => {
      const get = vi.fn<Fetch>(() => Promise.resolve(interrupted()));
      const manifest = { scene: { ...scene, file: path }, precompressed };
      await Promise.all(prefetchScene({ baseUrl, manifest }, get, page).values());
      expect(get).toHaveBeenCalledTimes(1);
    });

  it('only follows declared in-pack copies with a usable digest and decoder on HTTPS', async () => {
    const get = vi.fn<Fetch>(() => Promise.resolve(interrupted()));
    const read = async (manifest: object, location = page) => {
      const calls = get.mock.calls.length;
      await Promise.all(prefetchScene({ baseUrl, manifest }, get, location).values());
      expect(get.mock.calls.length).toBe(calls + 1);
    };
    await read(pack.manifest, 'http://127.0.0.1:8000/');
    await read({ scene });
    await read({ scene, precompressed: { ...precompressed, suffixes: ['.br'] } });
    await read({ scene, precompressed: { ...precompressed, files: ['*.bin'] } });
    await read({ scene: { file }, precompressed });
    await read({ scene: { file, sha256: 'invalid' }, precompressed });
    vi.stubGlobal('DecompressionStream', undefined);
    await read(pack.manifest);
  });
});

import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { prefetchScene } from '../src/load/pack.ts';
import type { Fetch } from '../src/load/source.ts';

const page = 'https://site.test/replay/';
const prefix = 'https://site.test/replay-assets/b/';
const data = Uint8Array.of(1, 2, 3, 4, 5);
const sha256 = createHash('sha256').update(data).digest('hex');
const file = 'scene/meshes.' + sha256.slice(0, 8) + '.bin';
const original = prefix + file;
const index = { 'scene/mesh/a.bin': [0, 3], 'scene/mesh/b.bin': [3, 2] };
const meshPack = { file, sha256, index };
const scene = { file: 'scene/scene.json', meshPack };
const precompressed = { files: ['*.json', 'scene/meshes.*.bin'], suffixes: ['.br', '.gz'] };
const pack = { baseUrl: '/replay-assets/b/', manifest: { scene, precompressed } };
const gz = (bytes = data) => new Response(new Uint8Array(gzipSync(bytes)));

describe('the early mesh download', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it('starts while the scene description is pending and hands the scene the original bytes at its own URL', async () => {
    const asked: string[] = [];
    let finish!: (response: Response) => void;
    const source = new Promise<Response>(resolve => { finish = resolve; });
    const server: Fetch = url => {
      asked.push(url);
      return url.endsWith('.json') ? source : Promise.resolve(gz());
    };
    const reads = prefetchScene(pack, server, page);
    try {
      expect(asked).toEqual([prefix + scene.file, original + '.gz']);
      expect(await reads.get(original)).toEqual(data);
      expect(reads.has(original + '.gz')).toBe(false);
    } finally { finish(new Response('{}')); }
  });

  it('accepts a host that has already decoded the advertised copy, after checking its digest', async () => {
    const reads = prefetchScene(pack, () => Promise.resolve(new Response(data)), page);
    expect(await reads.get(original)).toEqual(data);
  });

  it.each([
    ['missing', () => new Response(null, { status: 404 })],
    ['decoded but wrong file', () => new Response(new Uint8Array(5))],
    ['wrong bytes of the right size', () => gz(Uint8Array.of(1, 2, 3, 4, 6))],
    ['short', () => gz(data.slice(0, 4))],
    ['inflates past the last mesh', () => gz(new Uint8Array(512 * 1024))],
    ['truncated gzip', () => new Response(Uint8Array.of(31, 139, 8))],
  ] as const)('leaves the normal mesh loader in charge when the copy is %s', async (_label, response) => {
    const reads = prefetchScene(pack, () => Promise.resolve(response()), page);
    expect(await reads.get(original)).toBeNull();
  });

  it('does not request a companion file for a local player, an older pack or an unverified path', () => {
    const net = vi.fn<Fetch>(() => Promise.resolve(new Response('{}')));
    prefetchScene(pack, net, 'http://127.0.0.1:8000/');
    prefetchScene({ ...pack, manifest: { scene } }, net, page);
    prefetchScene({ ...pack, manifest: { scene, precompressed: { ...precompressed, suffixes: ['.br'] } } }, net, page);
    prefetchScene({ ...pack, manifest: { scene, precompressed: { ...precompressed, files: ['*.json'] } } }, net, page);
    for (const bad of [{ file: '../outside.bin' }, { file: file + '?x' }, { file: 'https://other.test/x.bin' }, { sha256: '' },
      { index: {} }, { index: { '../x': [0, 4] } }, { index: { 'scene/a.bin': [64 * 1024 * 1024, 1] } }]) {
      prefetchScene({ ...pack, manifest: { precompressed, scene: { ...scene, meshPack: { ...meshPack, ...bad } } } }, net, page);
    }
    vi.stubGlobal('DecompressionStream', undefined);
    prefetchScene(pack, net, page);
    expect(net.mock.calls.map(args => args[0]).every(name => name.endsWith('scene/scene.json'))).toBe(true);
  });
});

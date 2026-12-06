import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchBytes, HEADERS_MS, STALL_MS } from '../src/fetch.ts';
import { PackError, readPack } from '../src/pack.ts';
import { loadKit } from '../src/render/kit.ts';

const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

/** A body that sends `first` and then nothing more. */
function stalled(first: string): ReadableStream<Uint8Array> {
  let sent = false;
  return new ReadableStream<Uint8Array>({
    pull: (c) => new Promise<void>((done) => {
      if (!sent) {
        sent = true;
        c.enqueue(new TextEncoder().encode(first));
        done();
      }
    }),
  });
}

describe("the scene's own downloads have the player's deadlines (review m13)", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it(`the scene section without response headers for ${String(HEADERS_MS)} ms: createScene's kit rejects with PackError`, async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    let aborted = 0;
    vi.stubGlobal('fetch', (_url: string, init?: RequestInit) => {
      init?.signal?.addEventListener('abort', () => { aborted++; });
      return new Promise<Response>(() => undefined);
    });
    const pack = readPack('/replay-assets/b/', { scene: { file: 'scene/scene.json', fsm: { file: 'scene/fsm.json' } } }, 'http://localhost/');
    const kit = loadKit(pack.scene, {}, pack.base);
    const settled = vi.fn();
    kit.then(settled, settled);
    await vi.advanceTimersByTimeAsync(HEADERS_MS - 1);
    expect(settled).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await expect(kit).rejects.toBeInstanceOf(PackError);
    expect(aborted).toBeGreaterThan(0);
  });

  it(`a body that stops for ${String(STALL_MS)} ms rejects; the R3D export that stalls is a PackError`, async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    vi.stubGlobal('fetch', () => Promise.resolve(new Response(stalled('{"meshes":'))));
    const bytes = fetchBytes('http://localhost/x.bin');
    const caught = expect(bytes).rejects.toThrow(/no data/);
    await vi.advanceTimersByTimeAsync(STALL_MS + 5);
    await caught;

    const pack = readPack('/replay-assets/b/', {}, 'http://localhost/');
    expect(pack.scene.kind).toBe('r3d');
    const kit = loadKit(pack.scene, {}, pack.base);
    const failed = expect(kit).rejects.toBeInstanceOf(PackError);
    await vi.advanceTimersByTimeAsync(STALL_MS + 5);
    await failed;
  });

  it('more bytes than allowed reject, declared or sent (cards.json cap, review N9)', async () => {
    vi.stubGlobal('fetch', () => Promise.resolve(new Response('x'.repeat(20), { headers: { 'content-length': '20' } })));
    await expect(fetchBytes('http://localhost/cards.json', 10)).rejects.toThrow(/at most 10/);
    vi.stubGlobal('fetch', () => Promise.resolve(new Response(stalled('y'.repeat(20)))));
    await expect(fetchBytes('http://localhost/cards.json', 10)).rejects.toThrow(/more than 10/);
    vi.stubGlobal('fetch', () => Promise.resolve(new Response('ok')));
    expect(new TextDecoder().decode(await fetchBytes('http://localhost/cards.json', 10))).toBe('ok');
    await tick();
  });
});

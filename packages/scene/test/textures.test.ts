import { describe, expect, it } from 'vitest';
import { artUrl, renderUrl, type PackInfo } from '../src/pack.ts';
import { aheadUrls, PRELOAD_STEPS, StepScenes, TEXTURE_CAPACITY, textureUrls } from '../src/scene.ts';
import { TextureCache, type TextureSource } from '../src/textures.ts';
import { fixtureReplay } from './fixtures.ts';

/** A loader stub: records requests and disposals; `fail` URLs reject. */
class Stub implements TextureSource<string> {
  readonly requested: string[] = [];
  readonly disposed: string[] = [];
  readonly fail = new Set<string>();

  load(url: string): Promise<string> {
    this.requested.push(url);
    return this.fail.has(url) ? Promise.reject(new Error('404')) : Promise.resolve(`tex:${url}`);
  }

  dispose(texture: string): void {
    this.disposed.push(texture);
  }
}

describe('texture cache (AC14)', () => {
  it('keeps at most 256 textures and evicts the least recently used one', async () => {
    const stub = new Stub();
    const cache = new TextureCache(stub, TEXTURE_CAPACITY);
    expect(TEXTURE_CAPACITY).toBe(256);
    for (let i = 0; i < 256; i++) await cache.get(`u${i}`);
    expect(cache.size).toBe(256);
    // u0 is used again, so u1 becomes the oldest.
    expect(cache.peek('u0')).toBe('tex:u0');
    await cache.get('u256');
    expect(cache.size).toBe(256);
    expect(cache.has('u0')).toBe(true);
    expect(cache.has('u1')).toBe(false);
    expect(stub.disposed).toEqual(['tex:u1']);
    await cache.get('u257');
    expect(stub.disposed).toEqual(['tex:u1', 'tex:u2']);
  });

  it('loads a URL once, and a failed one is not asked again', async () => {
    const stub = new Stub();
    stub.fail.add('bad');
    const cache = new TextureCache(stub, 4);
    await Promise.all([cache.get('a'), cache.get('a')]);
    expect(stub.requested).toEqual(['a']);
    expect(await cache.get('bad')).toBeNull();
    expect(cache.hasFailed('bad')).toBe(true);
    expect(await cache.get('bad')).toBeNull();
    expect(stub.requested).toEqual(['a', 'bad']);
    expect(cache.has('bad')).toBe(false);
  });

  it('a texture evicted while loading is disposed when it arrives', async () => {
    let release: (v: string) => void = () => undefined;
    const disposed: string[] = [];
    const cache = new TextureCache<string>({
      load: (url) => (url === 'slow' ? new Promise((r) => { release = r; }) : Promise.resolve(url)),
      dispose: (t) => { disposed.push(t); },
    }, 1);
    const slow = cache.get('slow');
    await cache.get('fast');
    release('slow-tex');
    await slow;
    expect(disposed).toContain('slow-tex');
    expect(cache.keys()).toEqual(['fast']);
  });
});

describe('preloading the next steps (AC14)', () => {
  const pack: Pick<PackInfo, 'base' | 'artPattern' | 'artAlias' | 'artMissing'> = {
    base: 'http://localhost/replay-assets/build/',
    artPattern: 'art/{cardId}.webp',
    artAlias: { BG_GOLDEN_G: 'BG_GOLDEN' },
    artMissing: new Set(['BG_MISSING']),
  };
  const golden = (id: string): string => `${id}_G`;
  const replay = fixtureReplay('battlegrounds-steps');
  const steps = new StepScenes(replay);

  it('asks for the textures of the 3 steps after the shown one, and only those', () => {
    const i = 4;
    const urls = aheadUrls(steps, i, pack, golden);
    const expected = new Set<string>();
    for (let k = i + 1; k <= i + PRELOAD_STEPS; k++) for (const u of textureUrls(steps.snapshot(k), pack, golden)) expected.add(u);
    expect(new Set(urls)).toEqual(expected);
    expect(PRELOAD_STEPS).toBe(3);
    const stub = new Stub();
    const cache = new TextureCache(stub, TEXTURE_CAPACITY);
    cache.preload(urls);
    expect(new Set(stub.requested)).toEqual(expected);
  });

  it('portraits come from the pack, hand and choice cards from the site CDN', () => {
    const i = replay.steps.findIndex((s) => s.frame.cards.some((c) => c.zone === 'HAND'));
    const urls = textureUrls(steps.snapshot(i), pack, golden);
    const hand = replay.steps[i]?.frame.cards.find((c) => c.zone === 'HAND');
    expect(urls).toContain(renderUrl(hand?.cardId ?? ''));
    expect(urls).toContain(artUrl(pack, 'TB_BaconShopBob'));
    for (const u of urls) {
      const host = new URL(u).host;
      expect(['localhost', 'cdn.hearthpulse.net']).toContain(host);
    }
  });

  it('a card that shares another card\'s picture asks for that file', () => {
    expect(artUrl(pack, 'BG_GOLDEN_G')).toBe('http://localhost/replay-assets/build/art/BG_GOLDEN.webp');
    expect(artUrl(pack, 'BG_OTHER')).toBe('http://localhost/replay-assets/build/art/BG_OTHER.webp');
  });

  it('a card the pack lists as missing is not asked for', () => {
    const s = steps.snapshot(1);
    const first = Object.values(s.objects).find((o) => o.kind === 'minion');
    if (!first) throw new Error('no minion');
    const withMissing = { ...s, objects: { ...s.objects, [first.key]: { ...first, cardId: 'BG_MISSING' } } };
    expect(textureUrls(withMissing, pack, golden).some((u) => u.includes('BG_MISSING'))).toBe(false);
  });
});

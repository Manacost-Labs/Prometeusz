import { describe, expect, it } from 'vitest';
import { artUrl, cdnRenderUrl, isCardPicture, isRenderUrl, manacostRenderUrl, readPack, renderUrls, type PackInfo, type PackRenders } from '../src/pack.ts';
import { aheadUrls, PRELOAD_RENDER_STEPS, PRELOAD_STEPS, StepScenes, TEXTURE_CAPACITY, textureUrls } from '../src/scene.ts';
import { TextureCache, type TextureSource } from '../src/textures.ts';
import { fixtureReplay } from './fixtures.ts';
import { ART_MARK, constructedPack, retiredOut } from '../src/constructed/looks.ts';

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
  const pack: Pick<PackInfo, 'base' | 'artPattern' | 'artAlias' | 'artMissing' | 'renders'> = {
    base: 'http://localhost/replay-assets/build/',
    artPattern: 'art/{cardId}.webp',
    artAlias: { BG_GOLDEN_G: 'BG_GOLDEN' },
    artMissing: new Set(['BG_MISSING']),
    renders: {
      pattern: 'renders/{lang}/{cardId}.webp',
      missing: { ru: new Set(['BG_NO_RENDER', 'BG_PLACEHOLDER']), en: new Set(['BG_PLACEHOLDER']) },
      cdnPlaceholder: new Set(['BG_PLACEHOLDER']),
    },
  };
  const golden = (id: string): string => `${id}_G`;
  const replay = fixtureReplay('battlegrounds-steps');
  const steps = new StepScenes(replay);

  it('keeps hand thumbnails, missing portraits and speculative requests on the configured image host', () => {
    const cardImageBase = 'http://localhost/private/cards/';
    const host = { ...pack, cardImageBase, renders: null };
    const custom = constructedPack(host, () => false, () => null, () => 'MINION');
    const card = 'LOOT_013';
    const url = `${cardImageBase}${card}/thumb.webp`;
    expect(custom.artOf?.(card)).toBe(`${url}${ART_MARK}MINION`);
    expect(renderUrls(custom, card, 'ru')).toEqual([url]);
    expect(isRenderUrl(custom, url)).toBe(true);
    const i = replay.steps.findIndex((step) => step.frame.cards.some((c) => c.zone === 'HAND'));
    const urls = textureUrls(steps.snapshot(i), host, golden, 'ru');
    expect(urls.some(u => u.startsWith(cardImageBase))).toBe(true);
    expect(urls.every(u => new URL(u).host === 'localhost')).toBe(true);
  });

  it('asks for the textures of the 3 steps after the shown one and the card renders of the 12, and only those', () => {
    const i = 4;
    const urls = aheadUrls(steps, i, pack, golden, 'ru');
    const expected = new Set<string>();
    for (let k = i + 1; k <= i + PRELOAD_STEPS; k++) for (const u of textureUrls(steps.snapshot(k), pack, golden, 'ru')) expected.add(u);
    const near = expected.size;
    for (let k = i + PRELOAD_STEPS + 1; k <= Math.min(i + PRELOAD_RENDER_STEPS, steps.count - 1); k++) {
      for (const u of textureUrls(steps.snapshot(k), pack, golden, 'ru')) if (isRenderUrl(pack, u)) expected.add(u);
    }
    expect(new Set(urls)).toEqual(expected);
    // A slow host has the time of 12 steps, and what the next 3 need is asked for first.
    expect(expected.size).toBeGreaterThan(near);
    expect(urls.slice(near).every((u) => isRenderUrl(pack, u))).toBe(true);
    expect(PRELOAD_STEPS).toBe(3);
    expect(PRELOAD_RENDER_STEPS).toBe(12);
    const stub = new Stub();
    const cache = new TextureCache(stub, TEXTURE_CAPACITY);
    cache.preload(urls);
    expect(new Set(stub.requested)).toEqual(expected);
  });

  it('hand cards preload the Manacost render in Russian, the pack\'s own in English', () => {
    const i = replay.steps.findIndex((s) => s.frame.cards.some((c) => c.zone === 'HAND'));
    const hand = replay.steps[i]?.frame.cards.find((c) => c.zone === 'HAND');
    const id = hand?.golden ? golden(hand.cardId) : hand?.cardId ?? '';
    const urls = textureUrls(steps.snapshot(i), pack, golden, 'ru');
    expect(urls).toContain(manacostRenderUrl(id));
    expect(urls).toContain(artUrl(pack, 'TB_BaconShopBob'));
    expect(urls.every((u) => ['localhost', 'api.hs-manacost.ru'].includes(new URL(u).host))).toBe(true);
    const en = textureUrls(steps.snapshot(i), pack, golden, 'en');
    expect(en).toContain(`http://localhost/replay-assets/build/renders/en/${id}.webp`);
    expect(en.every((u) => new URL(u).host === 'localhost')).toBe(true);
  });

  it('the CDN is the fallback: a render the pack lists as missing, a pack built without renders', () => {
    expect(renderUrls(pack, 'BG_OTHER', 'ru')).toEqual([manacostRenderUrl('BG_OTHER'), 'http://localhost/replay-assets/build/renders/ru/BG_OTHER.webp', cdnRenderUrl('BG_OTHER')]);
    expect(renderUrls(pack, 'BG_NO_RENDER', 'ru')).toEqual([manacostRenderUrl('BG_NO_RENDER'), cdnRenderUrl('BG_NO_RENDER')]);
    expect(renderUrls({ ...pack, renders: null }, 'BG_OTHER', 'ru')).toEqual([manacostRenderUrl('BG_OTHER'), cdnRenderUrl('BG_OTHER')]);
    expect(cdnRenderUrl('BG_OTHER')).toBe('https://cdn.hearthpulse.net/api/card-image/BG_OTHER/thumb.webp');
  });

  it('asks no public source for an English face: their renders are Russian', () => {
    const file = 'http://localhost/replay-assets/build/renders/en/BG_OTHER.webp';
    for (const premium of [0, 1, 2, 3]) expect(renderUrls(pack, 'BG_OTHER', 'en', premium)).toEqual([file]);
    expect(renderUrls(pack, 'BG_OTHER', 'en', 0, true)).toEqual([file]);
    // Not in the pack: no face rather than one in another language.
    expect(renderUrls(pack, 'BG_PLACEHOLDER', 'en')).toEqual([]);
    expect(renderUrls({ ...pack, renders: null }, 'BG_OTHER', 'en')).toEqual([]);
    // The host's own server draws what it likes.
    const cardImageBase = 'http://localhost/private/cards/';
    expect(renderUrls({ ...pack, renders: null, cardImageBase }, 'BG_OTHER', 'en')).toEqual([`${cardImageBase}BG_OTHER/thumb.webp`]);
  });

  it('the API is first even with a pack manifest that lists only some renders', () => {
    const withApi = { ...pack, renders: { ...(pack.renders as PackRenders), api: new Set(['BG_NO_RENDER', 'BG_PLACEHOLDER', 'TB_BaconUps_080', 'BG_OTHER']) } };
    expect(renderUrls(withApi, 'BG_NO_RENDER', 'ru')).toEqual([manacostRenderUrl('BG_NO_RENDER'), cdnRenderUrl('BG_NO_RENDER')]);
    expect(renderUrls(withApi, 'BG_PLACEHOLDER', 'ru')).toEqual([manacostRenderUrl('BG_PLACEHOLDER')]);
    // Keep both offline and legacy fallbacks.
    expect(renderUrls(withApi, 'BG_OTHER', 'ru')).toEqual([manacostRenderUrl('BG_OTHER'), 'http://localhost/replay-assets/build/renders/ru/BG_OTHER.webp', cdnRenderUrl('BG_OTHER')]);
    expect(manacostRenderUrl('BG_NO_RENDER')).toBe('https://api.hs-manacost.ru/v1/renders/BG_NO_RENDER/normal_512.webp');
    expect(manacostRenderUrl('TB_BaconUps_080')).toBe('https://api.hs-manacost.ru/v1/renders/TB_BaconUps_080/golden_512.webp');
    expect(manacostRenderUrl('BG19_010_G')).toBe('https://api.hs-manacost.ru/v1/renders/BG19_010_G/golden_512.webp');
    expect(renderUrls(withApi, 'BG19_010_G', 'ru').slice(0, 2)).toEqual([
      manacostRenderUrl('BG19_010_G'), 'https://api.hs-manacost.ru/v1/renders/BG19_010_G/normal_512.webp',
    ]);
    expect(isRenderUrl(pack, manacostRenderUrl('BG_A'))).toBe(true);
    expect(readPack('http://localhost/b/', { renders: { pattern: 'renders/{lang}/{cardId}.webp', api: { cards: ['BG_A', 7] } } }, 'http://localhost/').renders?.api)
      .toEqual(new Set(['BG_A']));
  });

  it('a card the CDN has only a placeholder for gets no CDN address (QA P2c Q3)', () => {
    expect(renderUrls(pack, 'BG_PLACEHOLDER', 'ru')).toEqual([manacostRenderUrl('BG_PLACEHOLDER')]);
    const placeholderOnly = { pattern: 'renders/{lang}/{cardId}.webp', missing: { ru: new Set<string>(), en: new Set<string>() }, cdnPlaceholder: new Set(['BG_PLACEHOLDER']) };
    expect(renderUrls({ ...pack, renders: placeholderOnly }, 'BG_PLACEHOLDER', 'ru'))
      .toEqual([manacostRenderUrl('BG_PLACEHOLDER'), 'http://localhost/replay-assets/build/renders/ru/BG_PLACEHOLDER.webp']);
    expect(textureUrls(steps.snapshot(1), pack, golden, 'ru').some((u) => u.includes('BG_PLACEHOLDER'))).toBe(false);
  });

  it('renders of the pack and of the CDN are decoded smaller; portraits are not (review P2c m8)', () => {
    expect(isRenderUrl(pack, 'http://localhost/replay-assets/build/renders/ru/BG_A.webp')).toBe(true);
    expect(isRenderUrl(pack, cdnRenderUrl('BG_A'))).toBe(true);
    expect(isRenderUrl(pack, artUrl(pack, 'BG_A'))).toBe(false);
    expect(isRenderUrl({ ...pack, renders: null }, 'http://localhost/replay-assets/build/renders/ru/BG_A.webp')).toBe(false);
  });

  it("the CDN's bare art (a square) is not a card: the stand-in takes its place; the pack's pictures always count", () => {
    const cdn = cdnRenderUrl('BG36_345');
    expect(isCardPicture(cdn, 360, 360)).toBe(false);
    expect(isCardPicture(cdn.replace('thumb', 'full'), 512, 512)).toBe(false);
    expect(isCardPicture(cdn, 0, 0)).toBe(false);
    for (const [w, h] of [[360, 497], [360, 546], [404, 558], [375, 518], [512, 776]] as const) expect(isCardPicture(cdn, w, h)).toBe(true);
    expect(isCardPicture('http://localhost/replay-assets/build/art/BG36_345.webp', 512, 512)).toBe(true);
    expect(isCardPicture('http://localhost/replay-assets/build/renders/ru/BG36_345.webp', 512, 512)).toBe(true);
    // A host that serves the CDN under its own address (QA P2c Q4, review m5): the check follows that base.
    expect(isCardPicture('/api/card-image/BG36_345/full.webp', 512, 512, '/api/card-image/')).toBe(false);
    expect(isCardPicture('/api/card-image/BG36_345/full.webp', 404, 558, '/api/card-image/')).toBe(true);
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
    expect(textureUrls(withMissing, pack, golden, 'ru').some((u) => u.includes('BG_MISSING'))).toBe(false);
  });
});

describe('a Battlegrounds card gone from the game since the replay (no 404, review 17.12)', () => {
  const pack: Pick<PackInfo, 'base' | 'artPattern' | 'artAlias' | 'artMissing' | 'renders'> = {
    base: 'http://localhost/replay-assets/build/',
    artPattern: 'art/{cardId}.webp',
    artAlias: { BG_ALIAS: 'BG_KNOWN' },
    artMissing: new Set(),
    renders: { pattern: 'renders/{lang}/{cardId}.webp', missing: { ru: new Set(), en: new Set() }, cdnPlaceholder: new Set() },
  };
  const known = new Set(['BG_KNOWN', 'TB_BaconUps_001']);
  const read = retiredOut(pack, (id) => known.has(id));

  it('its render and a Battlegrounds-only portrait come from the CDN; a collectible card keeps its portrait', () => {
    expect(renderUrls(read, 'BGS_019', 'ru')).toEqual([manacostRenderUrl('BGS_019'), cdnRenderUrl('BGS_019')]);
    expect(renderUrls(read, 'AT_121', 'ru')).toEqual([manacostRenderUrl('AT_121'), cdnRenderUrl('AT_121')]);
    expect(read.artMissing.has('BGS_019')).toBe(false);
    expect(read.artOf?.('BGS_019')).toBe(`${cdnRenderUrl('BGS_019')}${ART_MARK}MINION`);
    expect(read.artOf?.('AT_121')).toBe(artUrl(pack, 'AT_121'));
    expect(read.artMissing.has('AT_121')).toBe(false);
  });

  it('crops retired cards at the configured host, skips its known placeholders and never replaces an alias', () => {
    const id = 'TB_BaconShop_HP_039';
    if (!pack.renders) throw new Error('test pack has no renders');
    const withPlaceholder = { ...pack, renders: { ...pack.renders, cdnPlaceholder: new Set([id]) } };
    const defaults = retiredOut(withPlaceholder, () => false);
    expect(defaults.artMissing.has(id)).toBe(true);
    const cardImageBase = 'http://localhost/local/cards/';
    const proxy = retiredOut({ ...withPlaceholder, cardImageBase, artAlias: { BG24_006: 'BG_KNOWN' } },
      () => false, () => 'HERO_POWER');
    expect(proxy.artMissing.has(id)).toBe(false);
    expect(proxy.artOf?.(id)).toBe(`${cdnRenderUrl(id, cardImageBase)}${ART_MARK}HERO_POWER`);
    expect(proxy.artOf?.('BG24_006')).toBe(artUrl(pack, 'BG_KNOWN'));
  });

  it('a card the pack knows (or names by an alias) is asked of the pack as before', () => {
    expect(renderUrls(read, 'BG_KNOWN', 'ru')[1]).toBe('http://localhost/replay-assets/build/renders/ru/BG_KNOWN.webp');
    expect(read.artMissing.has('TB_BaconUps_001') || read.artMissing.has('BG_ALIAS')).toBe(false);
    // An alias is a portrait's file: the card still has no render in the pack.
    expect(renderUrls(read, 'BG_ALIAS', 'ru')).toEqual([manacostRenderUrl('BG_ALIAS'), cdnRenderUrl('BG_ALIAS')]);
  });
});

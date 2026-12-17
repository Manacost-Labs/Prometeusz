import { afterEach, describe, expect, it, vi } from 'vitest';
import { cardAt, cardStats, objectAt, outline } from '../src/hit.ts';
import { project } from '../src/layout.ts';
import type { Obj } from '../src/model.ts';
import { PackError, readPack } from '../src/pack.ts';
import { loadKit } from '../src/render/kit.ts';
import { Playback } from '../src/playback.ts';
import type { CreateScene } from '../src/index.ts';
import { CARDS_HEADERS_MS, CARDS_STALL_MS, createScene, resolveCards, StepScenes } from '../src/scene.ts';
import { fixtureReplay } from './fixtures.ts';

const W = 1600;
const H = 900;

describe('cardAt: the card under a point (full-card preview)', () => {
  const replay = fixtureReplay('battlegrounds-steps');
  const steps = new StepScenes(replay);
  const shop = replay.steps.findIndex((s) => s.frame.kind === 'TurnStart' && s.frame.cards.some((c) => c.zone === 'HAND'));
  const state = steps.snapshot(shop >= 0 ? shop : 5);
  const objects = Object.values(state.objects);
  const center = (o: Obj): [number, number] => project([o.x, o.y + o.lift, o.z], W, H);

  it('finds each minion, hero, Bob and hand card at its center', () => {
    const picked = objects.filter((o) => ['minion', 'hero', 'bob', 'hand', 'spell'].includes(o.kind));
    expect(picked.length).toBeGreaterThan(3);
    for (const o of picked) {
      const [x, y] = center(o);
      expect(objectAt(objects, x, y, W, H)?.key, o.key).toBe(o.key);
    }
  });

  it('nothing at an empty spot of the table or outside every outline', () => {
    expect(objectAt(objects, 20, 20, W, H)).toBeNull();
    expect(objectAt(objects, 1250, 500, W, H)).toBeNull();
  });

  it('a card above another (a choice over the table) wins', () => {
    const minion = objects.find((o) => o.kind === 'minion');
    if (!minion) throw new Error('no minion');
    const lifted: Obj = { ...minion, key: 'choice:0', kind: 'choice', cardId: 'BG25_001', y: minion.y + 3.6 };
    const [x, y] = center(minion);
    const [l, t, r, b] = outline(lifted, W, H);
    expect(x >= l && x <= r && y >= t && y <= b).toBe(true);
    expect(objectAt([...objects, lifted], x, y, W, H)?.key).toBe('choice:0');
  });

  it('a card fading out is not picked', () => {
    const minion = objects.find((o) => o.kind === 'minion');
    if (!minion) throw new Error('no minion');
    const [x, y] = center(minion);
    expect(objectAt([{ ...minion, alpha: 0.2 }], x, y, W, H)).toBeNull();
  });
});

describe('cardAt: the card and its outline in CSS px of the canvas', () => {
  const replay = fixtureReplay('battlegrounds-steps');
  const steps = new StepScenes(replay);
  const state = steps.snapshot(13);
  const objects = Object.values(state.objects);
  // A 16:9 frame letterboxed at (100, 50) device px in a canvas of devicePixelRatio 2.
  const frame = { x: 100, y: 50, w: W, h: H, ratio: 2 };
  const golden = (id: string): string => `${id}_G`;
  const css = (o: Obj): [number, number] => {
    const [x, y] = center(o);
    return [(frame.x + x) / frame.ratio, (frame.y + y) / frame.ratio];
  };
  const center = (o: Obj): [number, number] => project([o.x, o.y + o.lift, o.z], W, H);

  it('answers the card id with the outline around the point', () => {
    const minion = objects.find((o) => o.kind === 'minion' && !o.golden);
    if (!minion) throw new Error('no minion');
    const [x, y] = css(minion);
    const spot = cardAt(objects, x, y, frame, golden);
    expect(spot?.cardId).toBe(minion.cardId);
    expect(spot).toMatchObject({ kind: 'minion', side: minion.side });
    if (!spot) return;
    expect(x).toBeGreaterThan(spot.left);
    expect(x).toBeLessThan(spot.left + spot.width);
    expect(y).toBeGreaterThan(spot.top);
    expect(y).toBeLessThan(spot.top + spot.height);
    const [l, t, r, b] = outline(minion, W, H);
    expect(spot.width).toBeCloseTo((r - l) / 2, 6);
    expect(spot.height).toBeCloseTo((b - t) / 2, 6);
    expect(spot.left).toBeCloseTo((frame.x + l) / 2, 6);
  });

  it('a golden minion answers its golden card; the tavern buttons and the fields around the frame answer nothing', () => {
    const minion = objects.find((o) => o.kind === 'minion');
    if (!minion) throw new Error('no minion');
    const gold: Obj = { ...minion, golden: true };
    const [x, y] = css(minion);
    expect(cardAt([gold], x, y, frame, golden)?.cardId).toBe(`${minion.cardId}_G`);
    const button = objects.find((o) => o.kind === 'button');
    if (!button) throw new Error('no button');
    const [bx, by] = css(button);
    expect(cardAt([button], bx, by, frame, golden)).toBeNull();
    expect(cardAt(objects, 10, 10, frame, golden)).toBeNull();
  });

  it('a buffed or damaged minion brings its live stats for the preview; one as printed, none (owner 17.12)', () => {
    const minion = objects.find((o) => o.kind === 'minion');
    if (!minion) throw new Error('no minion');
    const [x, y] = css(minion);
    const plain: Obj = { ...minion, attackTone: 'plain', healthTone: 'plain' };
    expect(cardAt([plain], x, y, frame, golden)?.stats).toBeUndefined();
    const buffed: Obj = { ...minion, attack: 24, health: 3, attackTone: 'buffed', healthTone: 'damaged', golden: true };
    expect(cardAt([buffed], x, y, frame, golden)?.stats).toEqual({ attack: 24, health: 3, attackTone: 'buffed', healthTone: 'damaged', golden: true });
    expect(cardStats({ ...buffed, kind: 'spell' })).toBeUndefined();
    expect(cardStats({ ...buffed, kind: 'hand', cardId: '' })).toBeUndefined();
  });

  it('a hero card is `hero`, never a render: the offered heroes, Bob, our hero, the tiles; not a minion or a spell (P4f, P4s)', () => {
    // The pack has no render of a hero card; the CDN's is the Constructed card (a mana gem, no text): the owner's bug
    // P4f, still under the cursor on the hero choice and on Bob until P4s.
    const offered = Object.values(steps.snapshot(0).objects).filter((o) => o.cardId !== '');
    expect(offered.map((o) => `${o.kind}:${o.cardId}`)).toEqual(['screen:BG22_HERO_305', 'screen:TB_BaconShop_HERO_01']);
    const shop = Object.values(steps.snapshot(1).objects);
    const pick = (kind: Obj['kind']): Obj => {
      const o = shop.find((ob) => ob.kind === kind && ob.cardId !== '');
      if (!o) throw new Error(`no ${kind}`);
      return o;
    };
    const cases: [Obj, boolean][] = [
      ...offered.map((o): [Obj, boolean] => [o, true]),
      [pick('bob'), true], [pick('hero'), true], [pick('leader'), true],
      [pick('minion'), false], [pick('spell'), false], [pick('heroPower'), false],
    ];
    for (const [o, hero] of cases) {
      const [x, y] = css(o);
      const spot = cardAt([o], x, y, frame, golden);
      expect(spot?.cardId, o.key).toBe(o.golden ? golden(o.cardId) : o.cardId);
      expect(spot?.hero, o.key).toBe(hero);
    }
  });
});

describe('setReducedMotion: a change of prefers-reduced-motion while playing', () => {
  const replay = fixtureReplay('battlegrounds-steps');
  const steps = new StepScenes(replay);
  const attack = replay.steps.findIndex((s) => s.frame.kind === 'Attack');

  it('ends a running animation at its snapshot, and later steps show at once', async () => {
    let now = 0;
    const p = new Playback(steps, false, () => now);
    const done = p.show(attack, true, 1);
    now = 100;
    p.tick(now);
    expect(p.animating).toBe(true);
    expect(p.state).not.toBe(steps.snapshot(attack));
    p.setReducedMotion(true);
    await done;
    expect(p.animating).toBe(false);
    expect(p.state).toBe(steps.snapshot(attack));
    await p.show(attack + 1, true, 1);
    expect(p.animating).toBe(false);
    expect(p.state).toBe(steps.snapshot(attack + 1));
    expect(p.marksAlpha(true)).toBe(1);
  });

  it('turned off again, steps animate', () => {
    let now = 0;
    const p = new Playback(steps, true, () => now);
    p.setReducedMotion(false);
    void p.show(attack, true, 2);
    expect(p.animating).toBe(true);
    now = steps.timeline(attack).duration / 2 + 1;
    p.tick(now);
    expect(p.animating).toBe(false);
    // The frame it ends in draws its last moment; the frame after it, its snapshot (P4o).
    p.tick(now + 16);
    expect(p.state).toBe(steps.snapshot(attack));
  });
});

describe('SceneOptions.cards: cards.json the player loaded', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });
  const pack = { base: 'http://localhost/replay-assets/b/', cardsFile: 'cards.json' };

  it('is used as given: no second download', async () => {
    let fetched = 0;
    vi.stubGlobal('fetch', () => { fetched++; return Promise.resolve(new Response('{}')); });
    const given = { BG26_146: { attack: 2, health: 2, golden: 'BG26_146_G', mechanics: [] } };
    expect(await resolveCards(given, pack)).toBe(given);
    expect(fetched).toBe(0);
  });

  it('without it cards.json of the pack is read; a value that is not an object is a PackError', async () => {
    const urls: string[] = [];
    vi.stubGlobal('fetch', (url: string) => { urls.push(url); return Promise.resolve(new Response('{"X":{"attack":1,"health":1,"golden":null,"mechanics":[]}}')); });
    expect(Object.keys(await resolveCards(undefined, pack))).toEqual(['X']);
    expect(urls).toEqual(['http://localhost/replay-assets/b/cards.json']);
    await expect(resolveCards('cards', pack)).rejects.toBeInstanceOf(PackError);
  });

  it('null: the player could not load it; the scene does not fetch it and has no card data (no names)', async () => {
    let fetched = 0;
    vi.stubGlobal('fetch', () => { fetched++; return Promise.resolve(new Response('{}')); });
    expect(await resolveCards(null, pack)).toEqual({});
    expect(fetched).toBe(0);
  });

  describe('absent: the scene fetches it with the player\'s deadlines', () => {
    afterEach(() => {
      vi.useRealTimers();
    });
    const slow = (chunks: string[], everyMs: number, thenHang = false): ReadableStream<Uint8Array> => {
      let i = 0;
      return new ReadableStream<Uint8Array>({
        pull: (c) => new Promise<void>((done) => {
          if (i >= chunks.length) {
            if (!thenHang) c.close();
            if (!thenHang) done();
            return;
          }
          setTimeout(() => { c.enqueue(new TextEncoder().encode(chunks[i++])); done(); }, i === 0 ? 0 : everyMs);
        }),
      });
    };

    it(`no response headers within ${String(CARDS_HEADERS_MS)} ms is a PackError`, async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      let aborted = false;
      vi.stubGlobal('fetch', (_url: string, init: RequestInit) => {
        init.signal?.addEventListener('abort', () => { aborted = true; });
        return new Promise<Response>(() => undefined);
      });
      const result = resolveCards(undefined, pack);
      const settled = vi.fn();
      result.then(settled, settled);
      await vi.advanceTimersByTimeAsync(CARDS_HEADERS_MS - 1);
      expect(settled).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      await expect(result).rejects.toBeInstanceOf(PackError);
      expect(aborted).toBe(true);
    });

    it(`a body that stops for ${String(CARDS_STALL_MS)} ms is a PackError; a slow body that keeps coming is read`, async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      vi.stubGlobal('fetch', () => Promise.resolve(new Response(slow(['{"X":', '{"attack":1'], 1000, true))));
      const stalled = resolveCards(undefined, pack);
      const caught = expect(stalled).rejects.toBeInstanceOf(PackError);
      await vi.advanceTimersByTimeAsync(1000 + CARDS_STALL_MS + 10);
      await caught;

      const parts = ['{"X":', '{"attack":1,', '"health":1,', '"golden":null,', '"mechanics":[]}}'];
      vi.stubGlobal('fetch', () => Promise.resolve(new Response(slow(parts, CARDS_STALL_MS - 1000))));
      const steady = resolveCards(undefined, pack);
      await vi.advanceTimersByTimeAsync(parts.length * CARDS_STALL_MS);
      expect(Object.keys(await steady)).toEqual(['X']);
    });
  });

  it('cards.json that does not load, is not JSON or is a list is a PackError (review m6)', async () => {
    for (const reply of [
      () => Promise.reject(new TypeError('Failed to fetch')),
      () => Promise.resolve(new Response('[', { status: 200 })),
      () => Promise.resolve(new Response('[]', { status: 200 })),
      () => Promise.resolve(new Response('gone', { status: 404 })),
    ]) {
      vi.stubGlobal('fetch', reply);
      await expect(resolveCards(undefined, pack)).rejects.toBeInstanceOf(PackError);
    }
  });
});

describe('CreateScene: the type of createScene for the player', () => {
  it('is exported from the package', () => {
    const make: CreateScene = createScene;
    expect(make).toBe(createScene);
  });
});

describe('PackError: the pack could not be read', () => {
  it('is an Error the player can tell by instanceof and by name', () => {
    const e = new PackError('pack: texture did not load', { cause: new Error('404') });
    expect(e).toBeInstanceOf(Error);
    expect(e).toBeInstanceOf(PackError);
    expect(e.name).toBe('PackError');
    expect(e.message).toBe('pack: texture did not load');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('a manifest that is not an object', () => {
    expect(() => readPack('/replay-assets/b/', 42, 'http://localhost/')).toThrow(PackError);
    try {
      readPack('/replay-assets/b/', null, 'http://localhost/');
    } catch (e) {
      expect(e).toBeInstanceOf(Error);
      expect((e as Error).name).toBe('PackError');
    }
  });

  it('a scene section that does not load', async () => {
    vi.stubGlobal('fetch', () => Promise.resolve(new Response('missing', { status: 404 })));
    const pack = readPack('/replay-assets/b/', { scene: { file: 'scene/scene.json', fsm: { file: 'scene/fsm.json' } } }, 'http://localhost/');
    expect(pack.scene.kind).toBe('section');
    await expect(loadKit(pack.scene, {}, pack.base)).rejects.toBeInstanceOf(PackError);
  });

  it('a scene without a minion or a tavern board', async () => {
    const empty = { boards: { tavern: { transforms: [], nodes: [] }, combat: { transforms: [], nodes: [] } }, actors: {}, spells: {}, meshes: [], materials: [], textures: [] };
    vi.stubGlobal('fetch', () => Promise.resolve(new Response(JSON.stringify(empty), { status: 200 })));
    const pack = readPack('/replay-assets/b/', { scene: { file: 'scene/scene.json' } }, 'http://localhost/');
    await expect(loadKit(pack.scene, {}, pack.base)).rejects.toThrow(/no minion template/);
  });
});

// createScene's failure paths without WebGL: the view and the kit are replaced through `createSceneWith`, images load
// through a stand-in <img> the test answers. What a rejected createScene does to the canvas (review M5), late pictures
// after it (m15, QA Q9), a pack-error before anyone listened (m14).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseReplay, type BgReplay } from '@hearthpulse/hpr';
import type { ReplayScene, SceneOptions } from '../src/index.ts';
import type { Obj, SceneState } from '../src/model.ts';
import { PREVIEW_KEY } from '../src/constructed/preview.ts';
import { project } from '../src/layout.ts';
import type { ScreenKit } from '../src/screens/kit.ts';
import { previewObject } from '../src/screens/objects.ts';
import { TEXT } from '../src/screens/text.ts';
import { CARD_DATA } from '../src/manacost.ts';
import { CARD_IMAGE_BASE, MANACOST_RENDER_BASE, manacostRenderUrl, PackError } from '../src/pack.ts';
import type { ActorContext } from '../src/render/actors.ts';
import { readPortraits } from '../src/render/portraits.ts';
import { boardTurnAt, crossfadeAlpha } from '../src/choreo.ts';
import { createSceneWith, FX_WAIT_MS, neededTemplates, PRIME_WAIT_MS, SCRUB_REST_MS, SHOW_WAIT_MS, StepScenes, type SceneDeps, type SceneViewPart } from '../src/scene.ts';
import { CALM_MS } from '../src/pacer.ts';
import { boardGroup } from '../src/render/needs.ts';
import { KIND_MS, PAUSE, VIDEO } from '../src/timings.ts';
import { fixtureReplay, synthetic } from './fixtures.ts';

const BASE = 'http://localhost/replay-assets/b/';
const BOARD = `${BASE}scene/tex/board.webp`;
const LATER = `${BASE}scene/tex/later.webp`;
const ART = `${BASE}art/`;

/** Stand-in <img> elements by URL; the test fires their load or error. */
class Images {
  readonly byUrl = new Map<string, { fire(kind: 'load' | 'error', size?: { width: number; height: number }): void }>();

  element(): unknown {
    const byUrl = this.byUrl;
    const listeners = new Map<string, (this: unknown, e: unknown) => void>();
    const img = {
      width: 1, height: 1,
      addEventListener: (kind: string, fn: (this: unknown, e: unknown) => void) => { listeners.set(kind, fn); },
      removeEventListener: (kind: string) => { listeners.delete(kind); },
      set src(url: string) {
        byUrl.set(url, { fire: (kind, size) => {
          if (size) Object.assign(img, size);
          listeners.get(kind)?.call(img, { type: kind });
        } });
      },
    };
    return img;
  }

  fire(url: string, kind: 'load' | 'error', size?: { width: number; height: number }): void {
    const img = this.byUrl.get(url);
    if (!img) throw new Error(`no image asked for ${url}`);
    img.fire(kind, size);
  }
}

/** A view that records what the scene does to it; it asks for the table textures as the real boards do. */
function fakeView(log: { disposed: boolean[]; uploads: number }, extra: string[] = []): SceneDeps['view'] {
  return (_canvas: HTMLCanvasElement, ctx: ActorContext): SceneViewPart => {
    for (const url of [BOARD, ...extra]) ctx.tex({ url, scale: [1, 1], offset: [0, 0], clamp: [false, false] });
    return {
      renderer: { initTexture: () => { log.uploads++; }, info: { programs: [] } },
      warmUp: () => Promise.resolve(),
      resize: () => undefined,
      draw: () => undefined,
      frameBox: () => ({ x: 0, y: 0, w: 1600, h: 900, ratio: 1 }),
      screenOf: () => [0, 0],
      dispose: (lose = true) => { log.disposed.push(lose); },
    } as unknown as SceneViewPart;
  };
}

const kit: SceneDeps['kit'] = () => Promise.resolve({ boards: { tavern: [], combat: [] }, templates: {}, ensure: () => Promise.resolve() });
const canvas = { get ownerDocument() { return document; }, addEventListener: () => undefined, removeEventListener: () => undefined } as unknown as HTMLCanvasElement;
const options = (): SceneOptions & { replay: BgReplay } => ({
  pack: { baseUrl: BASE, manifest: {} }, replay: fixtureReplay('battlegrounds-steps'), lang: 'ru',
  reducedMotion: true, marks: false, cards: null,
});

let images: Images;
const metadata = new Set<string>();

beforeEach(() => {
  images = new Images();
  metadata.clear();
  vi.stubGlobal('fetch', (url: string) => {
    metadata.add(url);
    return Promise.resolve(new Response('{}'));
  });
  const element = (name: string): unknown => (name === 'img'
    ? images.element()
    : { getContext: (kind: string) => (kind.startsWith('webgl') ? { getExtension: () => null } : null), width: 0, height: 0 });
  vi.stubGlobal('document', {
    createElement: element, createElementNS: (_ns: string, name: string) => element(name),
    addEventListener: () => undefined, removeEventListener: () => undefined,
  });
  vi.stubGlobal('requestAnimationFrame', () => 0);
  vi.stubGlobal('cancelAnimationFrame', () => undefined);
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** Lets the scene ask for its images, then answers `table` for the board texture. */
async function start(deps: SceneDeps, table: 'load' | 'error'): Promise<ReplayScene> {
  const scene = createSceneWith(canvas, options(), deps);
  const outcome = scene.then(() => 'resolved', (e: unknown) => e);
  await vi.advanceTimersByTimeAsync(0);
  images.fire(BOARD, table);
  await vi.advanceTimersByTimeAsync(2500);
  const result = await outcome;
  if (result !== 'resolved') throw result;
  return scene;
}

describe('a rejected createScene keeps the canvas; dispose() loses it (review M5)', () => {
  it('a table texture fails: PackError, the view freed without losing the context; the same canvas then works', async () => {
    const first = { disposed: [] as boolean[], uploads: 0 };
    await expect(start({ kit, view: fakeView(first) }, 'error')).rejects.toBeInstanceOf(PackError);
    expect(first.disposed).toEqual([false]);

    const second = { disposed: [] as boolean[], uploads: 0 };
    const scene = await start({ kit, view: fakeView(second) }, 'load');
    expect(second.disposed).toEqual([]);
    scene.dispose();
    expect(second.disposed).toEqual([true]);
  });

  it('the warm-up fails after the renderer was made: the same error, the view freed without losing the context', async () => {
    const log = { disposed: [] as boolean[], uploads: 0 };
    const make = fakeView(log);
    const view: SceneDeps['view'] = (c, ctx) => ({ ...make(c, ctx), warmUp: () => Promise.reject(new Error('shader')) });
    await expect(createSceneWith(canvas, options(), { kit, view })).rejects.toThrow('shader');
    expect(log.disposed).toEqual([false]);
  });

  it('a card picture of the rejected scene that comes late never reaches the renderer (review m15, QA Q9)', async () => {
    const first = { disposed: [] as boolean[], uploads: 0 };
    await expect(start({ kit, view: fakeView(first) }, 'error')).rejects.toBeInstanceOf(PackError);
    const cards = [...images.byUrl.keys()].filter((u) => u !== BOARD);
    expect(cards.length).toBeGreaterThan(0);
    const before = first.uploads;
    for (const url of cards) images.fire(url, 'load');
    await vi.advanceTimersByTimeAsync(0);
    expect(first.uploads).toBe(before);
  });
});

describe('a required texture that fails before anyone listens (review m14)', () => {
  it('reaches the first pack-error subscriber, once', async () => {
    const log = { disposed: [] as boolean[], uploads: 0 };
    const scene = await start({ kit, view: fakeView(log, [LATER]) }, 'load');
    images.fire(LATER, 'error');
    const first = vi.fn();
    const second = vi.fn();
    scene.on('pack-error', first);
    scene.on('pack-error', second);
    await vi.advanceTimersByTimeAsync(0);
    expect(first).toHaveBeenCalledTimes(1);
    expect(first).toHaveBeenCalledWith(LATER);
    expect(second).not.toHaveBeenCalled();
    scene.dispose();
  });
});

describe('the frame loop of createScene (QA P4c risk 2, P4o: the frame a step ends in is drawn)', () => {
  it('the frame a step ends on draws its last moment; the next draws the snapshot, and a step after a pause starts from it', async () => {
    const frames: ((now: number) => void)[] = [];
    vi.stubGlobal('requestAnimationFrame', (cb: (now: number) => void) => { frames.push(cb); return frames.length; });
    let now = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    const log = { disposed: [] as boolean[], uploads: 0 };
    const drawn: SceneState[] = [];
    const make = fakeView(log);
    const view: SceneDeps['view'] = (c, ctx) => ({ ...make(c, ctx), draw: (s: SceneState) => { drawn.push(s); } });
    const o = { ...options(), reducedMotion: false };
    const created = createSceneWith(canvas, o, { kit, view });
    await vi.advanceTimersByTimeAsync(0);
    images.fire(BOARD, 'load');
    await vi.advanceTimersByTimeAsync(2500);
    const scene = await created;
    const debug = (scene as unknown as { debug: { state(): SceneState } }).debug;
    const steps = new StepScenes(o.replay);
    // A step of a combat whose step before breaks a shield or hits: what a carry would change.
    const i = o.replay.steps.findIndex((s, k) => k > 0 && s.frame.kind === 'Attack' && o.replay.steps[k - 1]?.frame.kind === 'Attack');
    expect(i).toBeGreaterThan(0);
    const tick = (at: number): void => { now = at; frames.at(-1)?.(at); };
    void scene.show(i - 1, { animate: true, speed: 1 });
    tick(1);
    const before = drawn.length;
    tick(steps.duration(i - 1) + 2);
    // The step just ended: the frame draws its last moment, with what it hands on (no frame stands still, P4o).
    expect(drawn.length).toBe(before + 1);
    tick(steps.duration(i - 1) + 20);
    expect(drawn.length).toBe(before + 2);
    const still = (s: SceneState): unknown => Object.values(s.objects).map((ob) => [ob.key, ob.splat, ob.shield]);
    expect(still(debug.state())).toEqual(still(steps.snapshot(i - 1)));
    // After that frame the next step starts from the table on screen, without the carry.
    void scene.show(i, { animate: true, speed: 1 });
    tick(steps.duration(i - 1) + 21);
    expect(still(debug.state())).toEqual(still(steps.snapshot(i - 1)));
    scene.dispose();
  });
});

describe('a square picture from the CDN is bare art, not a card (QA P2c R2)', () => {
  it('through createSceneWith: missing-art for that card, the picture never goes to the GPU', async () => {
    const frames: ((now: number) => void)[] = [];
    vi.stubGlobal('requestAnimationFrame', (cb: (now: number) => void) => { frames.push(cb); return frames.length; });
    let now = 0;
    /** Pictures go to the GPU one a frame: enough frames for all that wait. */
    const draw = (): void => { for (let k = 0; k < 10; k++) frames.at(-1)?.(now += 16); };
    const log = { disposed: [] as boolean[], uploads: 0 };
    let ctx: ActorContext | null = null;
    const make = fakeView(log);
    const scene = await start({ kit, view: (c, x) => { ctx = x; return make(c, x); } }, 'load');
    const missing: string[] = [];
    scene.on('missing-art', (id) => { missing.push(id); });
    // Simulate unavailable Manacost renders. The actors then ask the CDN for those cards.
    for (const url of [...images.byUrl.keys()]) {
      if (!url.startsWith(MANACOST_RENDER_BASE)) continue;
      images.fire(url, 'error');
      await vi.advanceTimersByTimeAsync(0);
      (ctx as ActorContext | null)?.render(url.slice(MANACOST_RENDER_BASE.length).split('/')[0] as string);
    }
    const cdn = [...images.byUrl.keys()].filter((u) => u.startsWith(CARD_IMAGE_BASE));
    expect(cdn.length).toBeGreaterThan(1);
    const [url, other] = cdn as [string, string];
    draw();
    const before = log.uploads;
    images.fire(url, 'load', { width: 360, height: 360 });
    await vi.advanceTimersByTimeAsync(0);
    draw();
    // The actor asks for the card render: the stand-in, and the event once.
    const id = url.slice(CARD_IMAGE_BASE.length).split('/')[0] as string;
    (ctx as ActorContext | null)?.render(id);
    await vi.advanceTimersByTimeAsync(0);
    draw();
    expect(missing).toEqual([id]);
    expect(log.uploads).toBe(before);
    // A card picture (taller than wide) from the same CDN does go to the GPU.
    images.fire(other, 'load', { width: 404, height: 558 });
    await vi.advanceTimersByTimeAsync(0);
    draw();
    expect(log.uploads).toBe(before + 1);
    scene.dispose();
  });
});

describe('the board turn cross-fades only while a step plays (review P4d m1, m3)', () => {
  it('a playing turn gives the view the old table\'s opacity by the step\'s time; a jump and reduced motion give 0; the kit gets neededTemplates', async () => {
    const frames: ((now: number) => void)[] = [];
    vi.stubGlobal('requestAnimationFrame', (cb: (now: number) => void) => { frames.push(cb); return frames.length; });
    let now = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    const fades: number[] = [];
    const make = fakeView({ disposed: [], uploads: 0 });
    const view: SceneDeps['view'] = (c, ctx) => ({ ...make(c, ctx), draw: (...a: unknown[]) => { fades.push(a[4] as number); } });
    let wanted: unknown = null;
    const spyKit: SceneDeps['kit'] = (...a) => { wanted = a[3]; return kit(...a); };
    const o = { ...options(), reducedMotion: false };
    const created = createSceneWith(canvas, o, { kit: spyKit, view });
    await vi.advanceTimersByTimeAsync(0);
    images.fire(BOARD, 'load');
    await vi.advanceTimersByTimeAsync(2500);
    const scene = await created;
    expect([...(wanted as Set<string>)].sort()).toEqual([...neededTemplates(o.replay)].sort());
    const steps = new StepScenes(o.replay);
    const i = o.replay.steps.findIndex((s) => s.frame.kind === 'CombatStart');
    const turn = boardTurnAt(steps.timeline(i)) as number;
    const tick = (at: number): number => { now = at; frames.at(-1)?.(at); return fades.at(-1) ?? NaN; };
    void scene.show(i, { animate: true, speed: 1 });
    tick(1);
    expect(tick(turn + 1 + 20)).toBeCloseTo(crossfadeAlpha(20), 1);
    expect(tick(turn + 1 + VIDEO.boardFade + 5)).toBe(0);
    void scene.show(i, { animate: false, speed: 1 });
    expect(tick(5000)).toBe(0);
    scene.setReducedMotion(true);
    void scene.show(i, { animate: true, speed: 1 });
    tick(5001);
    expect(tick(5001 + turn + 20)).toBe(0);
    scene.dispose();
  });

  it("the last frames of the step before a turn are kept for its cross-fade: at x4 the swap comes before the turn's first frame (P4n)", async () => {
    const frames: ((now: number) => void)[] = [];
    vi.stubGlobal('requestAnimationFrame', (cb: (now: number) => void) => { frames.push(cb); return frames.length; });
    let now = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    const kept: boolean[] = [];
    const make = fakeView({ disposed: [], uploads: 0 });
    const view: SceneDeps['view'] = (c, ctx) => ({ ...make(c, ctx), draw: (...a: unknown[]) => { kept.push(a[6] === true); } });
    const o = { ...options(), reducedMotion: false };
    const created = createSceneWith(canvas, o, { kit, view });
    await vi.advanceTimersByTimeAsync(0);
    images.fire(BOARD, 'load');
    await vi.advanceTimersByTimeAsync(2500);
    const scene = await created;
    const steps = new StepScenes(o.replay);
    const i = o.replay.steps.findIndex((s) => s.frame.kind === 'CombatStart');
    const d = steps.duration(i - 1);
    const tick = (at: number): boolean => { now = at; frames.at(-1)?.(at); return kept.at(-1) ?? false; };
    void scene.show(i - 1, { animate: true, speed: 4 });
    tick(1);
    // Speed 4: the step's last 50 ms of the screen are kept, not before.
    expect(tick(1 + (d - 4 * 80) / 4)).toBe(false);
    expect(tick(1 + (d - 4 * 30) / 4)).toBe(true);
    // A still step before the turn (a run that starts on it): its frame is kept too; one before another step is not.
    void scene.show(i - 1, { animate: false, speed: 4 });
    expect(tick(5000)).toBe(true);
    void scene.show(i, { animate: false, speed: 4 });
    expect(tick(5100)).toBe(boardTurnAt(steps.timeline(i + 1)) !== null);
    scene.dispose();
  });
  it('a played seek into a turn draws the table before the swap first (kept), then the frame with its cross-fade (the shots, P4n)', async () => {
    const frames: ((now: number) => void)[] = [];
    vi.stubGlobal('requestAnimationFrame', (cb: (now: number) => void) => { frames.push(cb); return frames.length; });
    const draws: { board: string; fade: number; turning: boolean }[] = [];
    const make = fakeView({ disposed: [], uploads: 0 });
    const view: SceneDeps['view'] = (c, ctx) => ({ ...make(c, ctx), draw: (...a: unknown[]) => {
      draws.push({ board: (a[0] as { board: string }).board, fade: a[4] as number, turning: a[6] === true });
    } });
    const o = { ...options(), reducedMotion: false };
    const created = createSceneWith(canvas, o, { kit, view });
    await vi.advanceTimersByTimeAsync(0);
    images.fire(BOARD, 'load');
    await vi.advanceTimersByTimeAsync(2500);
    const scene = await created;
    const steps = new StepScenes(o.replay);
    const i = o.replay.steps.findIndex((s) => s.frame.kind === 'CombatStart');
    const turn = boardTurnAt(steps.chained(i)) as number;
    const debug = (scene as unknown as { debug: { seek(i: number, t: number, played: boolean): void; draw(): void } }).debug;
    draws.length = 0;
    debug.seek(i, turn + 30, true);
    debug.draw();
    expect(draws).toEqual([
      { board: 'tavern', fade: 0, turning: true },
      { board: 'combat', fade: crossfadeAlpha(30), turning: false },
    ]);
    // Past the fade, or not played: one frame without it.
    draws.length = 0;
    debug.seek(i, turn + VIDEO.boardFade + 1, true);
    debug.draw();
    debug.seek(i, turn + 30, false);
    debug.draw();
    expect(draws.map((d) => d.fade)).toEqual([0, 0]);
    scene.dispose();
  });
});

describe('pictures to the GPU and the particles in the frame loop (QA K3b, the last round)', () => {
  it('pictures that arrive together go to the GPU one a frame, after its draw (risk 2)', async () => {
    const frames: ((now: number) => void)[] = [];
    vi.stubGlobal('requestAnimationFrame', (cb: (now: number) => void) => { frames.push(cb); return frames.length; });
    const log = { disposed: [] as boolean[], uploads: 0 };
    const scene = await start({ kit, view: fakeView(log) }, 'load');
    const frame = (): void => { frames.at(-1)?.(0); };
    // What was queued before (the table) goes first.
    for (let k = 0; k < 5; k++) frame();
    const base = log.uploads;
    const cards = [...images.byUrl.keys()].filter((u) => u !== BOARD && !u.startsWith(CARD_IMAGE_BASE)).slice(0, 3);
    expect(cards.length).toBe(3);
    for (const url of cards) images.fire(url, 'load', { width: 256, height: url.startsWith(MANACOST_RENDER_BASE) ? 380 : 256 });
    await vi.advanceTimersByTimeAsync(0);
    expect(log.uploads).toBe(base);
    frame();
    expect(log.uploads).toBe(base + 1);
    frame();
    expect(log.uploads).toBe(base + 2);
    frame();
    frame();
    expect(log.uploads).toBe(base + 3);
    scene.dispose();
  });

  it('a pack without particles.json: a combat end with damage does not wait for the stars (m13)', async () => {
    const replay = synthetic([
      'E 1 L PLAY 0 TB_BaconShop_HERO_01 HERO HEALTH=30', 'T 1 10', 'F 1 20', 'E 6 O PLAY 0 BG20_HERO_102 HERO HEALTH=30',
      'E 7 O PLAY 1 BG26_146 MINION ATK=3 HEALTH=3 TECH_LEVEL=1', 'f LOSS 5 0', 'V 1 DAMAGE 5', 'X 7', 'X 6', 'T 2 60',
    ]);
    const scene = createSceneWith(canvas, { ...options(), replay }, { kit, view: fakeView({ disposed: [], uploads: 0 }) });
    await vi.advanceTimersByTimeAsync(0);
    images.fire(BOARD, 'load');
    await vi.advanceTimersByTimeAsync(2500);
    const ready = await scene;
    const i = replay.steps.findIndex((s) => s.frame.kind === 'CombatEnd');
    expect(ready.durationOf(i)).toBe(KIND_MS.CombatEnd + PAUSE);
    expect(new StepScenes(replay).duration(i)).toBeGreaterThan(KIND_MS.CombatEnd + PAUSE);
    ready.dispose();
  });

  it("the effects' loader gets the pack's clip index from the manifest, whatever the kit hands over (review P4h M2)", async () => {
    const asked: string[] = [];
    const debris = {
      prefab: 'Card_Play_Hero_EndGame_Lose_Impact', length: 1, runLength: 1, span: 1, systems: [], materials: [],
      transforms: [{ path: 'R', parent: -1, p: [0, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1] }, { path: 'R/D', parent: 0, p: [0, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1] }],
      nodes: [{ path: 'R/D', t: 1, mesh: 'm', mats: [], visible: true }],
      ops: [{ t: 0, op: 'anim', node: 'R/D', name: 'HeroExplode', clip: 'HeroExplode.1' }],
    };
    const body = (url: string): unknown => (url.endsWith('particles.json') ? { version: 1, effects: { 'hero.death': debris } }
      : url.endsWith('index.json') ? { version: 1, instances: {} } : {});
    vi.stubGlobal('fetch', (url: string) => {
      asked.push(url);
      return Promise.resolve(new Response(JSON.stringify(body(url)), { headers: { 'content-type': 'application/json' } }));
    });
    const replay = synthetic([
      'E 1 L PLAY 0 TB_BaconShop_HERO_01 HERO HEALTH=30', 'T 1 10', 'F 1 20', 'E 6 O PLAY 0 BG20_HERO_102 HERO HEALTH=30',
      'E 7 O PLAY 1 BG26_146 MINION ATK=3 HEALTH=3 TECH_LEVEL=1', 'f WIN 0 35', 'V 6 DAMAGE 35', 'Y 6', 'X 7', 'T 2 60',
    ]);
    const manifest = { scene: { file: 'scene/scene.json', particles: { file: 'scene/particles.json' }, clipFiles: { file: 'scene/clips/index.json' } } };
    // A kit whose section carries nothing but its pools.
    const sectionKit: SceneDeps['kit'] = () => Promise.resolve({
      boards: { tavern: [], combat: [] }, templates: {}, ensure: () => Promise.resolve(),
      section: { boards: { tavern: { transforms: [], nodes: [] }, combat: { transforms: [], nodes: [] } }, actors: {}, spells: {}, meshes: [], materials: [], textures: [] },
    });
    const created = createSceneWith(canvas, { ...options(), replay, pack: { baseUrl: BASE, manifest } }, { kit: sectionKit, view: fakeView({ disposed: [], uploads: 0 }) });
    created.catch(() => undefined);
    await vi.advanceTimersByTimeAsync(0);
    images.fire(BOARD, 'load');
    await vi.advanceTimersByTimeAsync(2500);
    (await created).dispose();
    expect(asked).toContain(`${BASE}scene/clips/index.json`);
  });

  it('leaves particle-only textures off the network while motion is reduced and fetches them when it returns', async () => {
    const particles = { version: 1, effects: { 'hero.death': {
      length: 1, systems: [], materials: [{ tex: 'impact' }], transforms: [],
    } } };
    vi.stubGlobal('fetch', (url: string) => Promise.resolve(new Response(JSON.stringify(url.endsWith('particles.json') ? particles : {}))));
    const replay = synthetic([
      'E 1 L PLAY 0 TB_BaconShop_HERO_01 HERO HEALTH=30', 'T 1 10', 'F 1 20', 'E 6 O PLAY 0 BG20_HERO_102 HERO HEALTH=30',
      'E 7 O PLAY 1 BG26_146 MINION ATK=3 HEALTH=3 TECH_LEVEL=1', 'f LOSS 5 0', 'V 1 DAMAGE 5', 'X 7', 'X 6', 'T 2 60',
    ]);
    const manifest = { scene: { file: 'scene/scene.json', particles: { file: 'scene/particles.json' } } };
    const sectionKit: SceneDeps['kit'] = () => Promise.resolve({
      boards: { tavern: [], combat: [] }, templates: {}, ensure: () => Promise.resolve(),
      section: { boards: { tavern: { transforms: [], nodes: [] }, combat: { transforms: [], nodes: [] } }, actors: {}, spells: {},
        meshes: [], materials: [], textures: [{ id: 'impact', file: 'scene/tex/impact.webp' }] },
    });
    const created = createSceneWith(canvas, { ...options(), replay, pack: { baseUrl: BASE, manifest } },
      { kit: sectionKit, view: fakeView({ disposed: [], uploads: 0 }) });
    await vi.advanceTimersByTimeAsync(0);
    images.fire(BOARD, 'load');
    await vi.advanceTimersByTimeAsync(3000);
    const scene = await created;
    const url = BASE + 'scene/tex/impact.webp';
    try {
      expect(images.byUrl.has(url)).toBe(false);
      scene.setReducedMotion(false);
      await vi.advanceTimersByTimeAsync(250);
      expect(images.byUrl.has(url)).toBe(true);
      images.fire(url, 'load');
    } finally { scene.dispose(); }
  });

  it('a particles.json that never comes holds the first step at most 1 s past the kit (m4, AC8)', async () => {
    vi.stubGlobal('fetch', () => new Promise<never>(() => undefined));
    let warmed = -1;
    const make = fakeView({ disposed: [], uploads: 0 });
    const view: SceneDeps['view'] = (c, ctx) => ({ ...make(c, ctx), warmUp: () => { warmed = Date.now(); return Promise.resolve(); } });
    const o = { ...options(), pack: { baseUrl: BASE, manifest: { scene: { particles: { file: 'scene/particles.json' } } } } };
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    const t0 = Date.now();
    const created = createSceneWith(canvas, o, { kit, view });
    created.catch(() => undefined);
    await vi.advanceTimersByTimeAsync(FX_WAIT_MS - 1);
    expect(warmed).toBe(-1);
    await vi.advanceTimersByTimeAsync(1);
    expect(warmed - t0).toBe(FX_WAIT_MS);
    images.fire(BOARD, 'load');
    await vi.advanceTimersByTimeAsync(2500);
    (await created).dispose();
  });
});

describe('the card under the cursor of a Constructed game', () => {
  it('English: drawn by the scene, no public render asked for; Russian: left to the render', async () => {
    const parsed = parseReplay(readFileSync(new URL('../../hpr/test/fixtures/synthetic-constructed.hpr', import.meta.url), 'utf8'));
    if (!parsed.ok || parsed.replay.kind !== 'constructed') throw new Error('not a Constructed replay');
    const { replay } = parsed;
    const i = replay.steps.findIndex((s) => s.frame.cards.some((c) => c.zone === 'PLAY' && c.type === 'MINION'));
    const card = (type: string): object => ({ type, cardClass: 'NEUTRAL', cost: 2, name: { ru: 'Карта', en: 'Card' } });
    const standardCards = Object.fromEntries(replay.steps.flatMap((s) => s.frame.cards).filter((c) => c.cardId).map((c) => [c.cardId, card(c.type)]));
    const std: SceneDeps['kit'] = (...a) => kit(...a).then((k) => ({ ...k, templates: { 'std:board': { parts: [], anchors: {} } } }));
    for (const lang of ['en', 'ru'] as const) {
      images = new Images();
      const overs: (Obj | null)[] = [];
      const make = fakeView({ disposed: [], uploads: 0 });
      const view: SceneDeps['view'] = (c, ctx) => ({ ...make(c, ctx), draw: (...a: unknown[]) => { overs.push(a[5] as Obj | null); } });
      const o: SceneOptions = { ...options(), replay, lang, pack: { baseUrl: BASE, manifest: { standard: { board: 'standard' } } }, standardCards };
      const created = createSceneWith(canvas, o, { kit: std, view });
      await vi.advanceTimersByTimeAsync(0);
      images.fire(BOARD, 'load');
      await vi.advanceTimersByTimeAsync(2500);
      const scene = await created;
      void scene.show(i, { animate: false, speed: 1 });
      await vi.advanceTimersByTimeAsync(SHOW_WAIT_MS);
      const debug = (scene as unknown as { debug: { state(): SceneState; draw(): void } }).debug;
      const minion = Object.values(debug.state().objects).find((ob) => ob.kind === 'minion') as Obj;
      const [x, y] = project([minion.x, minion.y, minion.z], 1600, 900);
      const drawn = lang === 'en';
      expect(scene.cardAt(x, y)).toMatchObject({ cardId: minion.cardId, hero: drawn });
      expect(scene.previewHero({ x, y })).toBe(drawn);
      debug.draw();
      expect(overs.at(-1)?.key ?? null).toBe(drawn ? PREVIEW_KEY : null);
      scene.previewHero(null);
      debug.draw();
      expect(overs.at(-1) ?? null).toBeNull();
      const publicRenders = [...images.byUrl.keys()].filter((u) => u.startsWith(MANACOST_RENDER_BASE) || (u.startsWith(CARD_IMAGE_BASE) && !u.includes('#')));
      if (drawn) expect(publicRenders).toEqual([]);
      else expect(publicRenders.length).toBeGreaterThan(0);
      scene.dispose();
    }
  });
});

describe('the hero card under the cursor (P4f)', () => {
  it('drawn by the scene over its state for a hero, never for another card; a pack without the actor gives none', async () => {
    const overs: unknown[] = [];
    const make = fakeView({ disposed: [], uploads: 0 });
    const view: SceneDeps['view'] = (c, ctx) => ({ ...make(c, ctx), draw: (...a: unknown[]) => { overs.push(a[5]); } });
    const screens = {
      hero: { parts: [], ribbon: [], locked: [], frames: {}, plate: [], health: [], reroll: [], token: [], armor: [] }, banner: null, confirm: null, place: {},
      placeHero: [], placeHeroFrames: {}, corners: [], cornerPaths: { tavern: [], combat: [] }, clips: new Map(), turnSign: null, endTurn: null,
      choiceBanner: null, choiceHide: null,
    } as unknown as ScreenKit;
    const withCard: SceneDeps['kit'] = (...a) => kit(...a).then((k) => ({ ...k, screens }));
    const o = options();
    const i = o.replay.steps.findIndex((s) => s.frame.kind === 'Attack');
    const point = (s: SceneState, test: (ob: Obj) => boolean): { x: number; y: number } => {
      const ob = Object.values(s.objects).find(test) as Obj;
      const [x, y] = project([ob.x, ob.y, ob.z], 1600, 900);
      return { x, y };
    };
    for (const [deps, card] of [[{ kit, view }, false], [{ kit: withCard, view }, true]] as const) {
      const scene = await start(deps, 'load');
      await scene.show(i, { animate: false, speed: 1 });
      const debug = (scene as unknown as { debug: { state(): SceneState; draw(): void } }).debug;
      const state = debug.state();
      expect(scene.previewHero(point(state, (ob) => ob.kind === 'hero' && ob.side === 'O'))).toBe(card);
      debug.draw();
      const over = overs.at(-1) as Obj | null;
      expect(over?.kind ?? null).toBe(card ? 'screen' : null);
      if (card) expect(over?.cardId).toBe(Object.values(state.objects).find((ob) => ob.kind === 'hero' && ob.side === 'O')?.cardId);
      expect(scene.previewHero(point(state, (ob) => ob.kind === 'minion'))).toBe(false);
      debug.draw();
      expect(overs.at(-1)).toBeNull();
      if (card) {
        expect(scene.previewHero(point(state, (ob) => ob.kind === 'leader'))).toBe(true);
        expect(scene.previewHero(null)).toBe(false);
      }
      scene.dispose();
    }
  });

  it('an offered hero of the hero choice and Bob are hero cards: no render for the player, no card drawn (P4s)', async () => {
    // Before P4s the player showed the CDN's Constructed card for them (owner's bug P4f: a mana gem, no text).
    const overs: (Obj | null)[] = [];
    const make = fakeView({ disposed: [], uploads: 0 });
    const view: SceneDeps['view'] = (c, ctx) => ({ ...make(c, ctx), draw: (...a: unknown[]) => { overs.push(a[5] as Obj | null); } });
    const screens = {
      hero: { parts: [], ribbon: [], locked: [], frames: {}, plate: [], health: [], reroll: [], token: [], armor: [] }, banner: null, confirm: null, place: {},
      placeHero: [], placeHeroFrames: {}, corners: [], cornerPaths: { tavern: [], combat: [] }, clips: new Map(), turnSign: null, endTurn: null,
      choiceBanner: null, choiceHide: null,
    } as unknown as ScreenKit;
    const withCard: SceneDeps['kit'] = (...a) => kit(...a).then((k) => ({ ...k, screens }));
    const scene = await start({ kit: withCard, view }, 'load');
    const debug = (scene as unknown as { debug: { state(): SceneState; draw(): void } }).debug;
    const cases: [number, (ob: Obj) => boolean][] = [[0, (ob) => ob.kind === 'screen' && ob.cardId !== ''], [1, (ob) => ob.kind === 'bob']];
    for (const [i, test] of cases) {
      await scene.show(i, { animate: false, speed: 1 });
      const ob = Object.values(debug.state().objects).find(test);
      if (!ob) throw new Error(`nothing to point at in step ${String(i)}`);
      const [x, y] = project([ob.x, ob.y + ob.lift, ob.z], 1600, 900);
      expect(scene.cardAt(x, y)).toMatchObject({ cardId: ob.cardId, hero: true });
      expect(scene.previewHero({ x, y })).toBe(false);
      debug.draw();
      expect(overs.at(-1) ?? null).toBeNull();
    }
    scene.dispose();
  });

  it('comes in and goes out over 120 ms from x0.9 as the other previews, at once under reduced motion (review P4f m8)', async () => {
    let now = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    const overs: (Obj | null)[] = [];
    const make = fakeView({ disposed: [], uploads: 0 });
    const view: SceneDeps['view'] = (c, ctx) => ({ ...make(c, ctx), draw: (...a: unknown[]) => { const o = a[5] as Obj | null; overs.push(o ? { ...o } : null); } });
    const screens = {
      hero: { parts: [], ribbon: [], locked: [], frames: {}, plate: [], health: [], reroll: [], token: [], armor: [] }, banner: null, confirm: null, place: {},
      placeHero: [], placeHeroFrames: {}, corners: [], cornerPaths: { tavern: [], combat: [] }, clips: new Map(), turnSign: null, endTurn: null,
      choiceBanner: null, choiceHide: null,
    } as unknown as ScreenKit;
    const withCard: SceneDeps['kit'] = (...a) => kit(...a).then((k) => ({ ...k, screens }));
    const o = { ...options(), reducedMotion: false };
    const created = createSceneWith(canvas, o, { kit: withCard, view });
    await vi.advanceTimersByTimeAsync(0);
    images.fire(BOARD, 'load');
    await vi.advanceTimersByTimeAsync(2500);
    const scene = await created;
    const i = o.replay.steps.findIndex((s) => s.frame.kind === 'Attack');
    await scene.show(i, { animate: false, speed: 1 });
    const debug = (scene as unknown as { debug: { state(): SceneState; draw(): void } }).debug;
    const hero = Object.values(debug.state().objects).find((ob) => ob.kind === 'hero' && ob.side === 'O') as Obj;
    const [x, y] = project([hero.x, hero.y, hero.z], 1600, 900);
    const at = (t: number): Obj | null => { now = t; debug.draw(); return overs.at(-1) ?? null; };
    now = 1000;
    scene.previewHero({ x, y });
    const full = previewObject(hero).scale;
    expect(at(1000)?.alpha).toBe(0);
    expect(at(1060)?.alpha).toBeCloseTo(0.5, 6);
    expect(at(1060)?.scale).toBeCloseTo(full * 0.95, 6);
    expect(at(1120)?.alpha).toBe(1);
    expect(at(1500)?.scale).toBeCloseTo(full, 6);
    now = 2000;
    scene.previewHero(null);
    expect(at(2060)?.alpha).toBeCloseTo(0.5, 6);
    expect(at(2120)).toBeNull();
    scene.setReducedMotion(true);
    now = 3000;
    scene.previewHero({ x, y });
    expect(at(3000)?.alpha).toBe(1);
    scene.previewHero(null);
    expect(at(3000)).toBeNull();
    scene.dispose();
  });

  it('shows once the pictures of its words have loaded, or after 300 ms without them (QA P4f)', async () => {
    let now = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    const overs: (Obj | null)[] = [];
    const make = fakeView({ disposed: [], uploads: 0 });
    const view: SceneDeps['view'] = (c, ctx) => ({ ...make(c, ctx), draw: (...a: unknown[]) => { const o = a[5] as Obj | null; overs.push(o ? { ...o } : null); } });
    const screens = {
      hero: { parts: [], ribbon: [], locked: [], frames: {}, plate: [], health: [], reroll: [], token: [], armor: [] }, banner: null, confirm: null, place: {},
      placeHero: [], placeHeroFrames: {}, corners: [], cornerPaths: { tavern: [], combat: [] }, clips: new Map(), turnSign: null, endTurn: null,
      choiceBanner: null, choiceHide: null,
    } as unknown as ScreenKit;
    const withCard: SceneDeps['kit'] = (...a) => kit(...a).then((k) => ({ ...k, screens }));
    const base = options();
    const i = base.replay.steps.findIndex((s) => s.frame.kind === 'Attack');
    const objects = Object.values(new StepScenes(base.replay).snapshot(i).objects);
    const hero = objects.find((ob) => ob.kind === 'hero' && ob.side === 'O') as Obj;
    // A tile of another hero, whose name's picture never comes.
    const tile = objects.find((ob) => ob.kind === 'leader' && ob.cardId !== hero.cardId) as Obj;
    const keys = [TEXT.name(hero.cardId.replace(/_SKIN_[A-Z0-9]+$/, '')), TEXT.health(hero.health), ...(hero.armor > 0 ? [TEXT.armor(hero.armor)] : [])];
    const never = TEXT.name(tile.cardId.replace(/_SKIN_[A-Z0-9]+$/, ''));
    const strings = Object.fromEntries([...keys, never].map((k) => [k, { ru: { file: `text/ru/${k}.webp`, size: [1, 0.3] } }]));
    const o = { ...base, reducedMotion: false, pack: { baseUrl: BASE, manifest: { text: { strings } } } };
    const created = createSceneWith(canvas, o, { kit: withCard, view });
    await vi.advanceTimersByTimeAsync(0);
    images.fire(BOARD, 'load');
    await vi.advanceTimersByTimeAsync(2500);
    const scene = await created;
    await scene.show(i, { animate: false, speed: 1 });
    const debug = (scene as unknown as { debug: { draw(): void } }).debug;
    const at = (t: number): Obj | null => { now = t; debug.draw(); return overs.at(-1) ?? null; };
    const [x, y] = project([hero.x, hero.y, hero.z], 1600, 900);
    now = 1000;
    expect(scene.previewHero({ x, y })).toBe(true);
    expect(at(1000)).toBeNull();
    expect(at(1100)).toBeNull();
    for (const k of keys) images.fire(`${BASE}text/ru/${k}.webp`, 'load', { width: 64, height: 16 });
    await vi.advanceTimersByTimeAsync(0);
    expect(at(1150)?.alpha).toBe(0);
    expect(at(1270)?.alpha).toBe(1);
    // Another hero whose pictures never come: shown 300 ms after it was asked for.
    scene.previewHero(null);
    now = 2000;
    const [tx, ty] = project([tile.x, tile.y, tile.z], 1600, 900);
    expect(scene.previewHero({ x: tx, y: ty })).toBe(true);
    expect(at(2299)).toBeNull();
    expect(at(2300)?.alpha).toBe(0);
    scene.dispose();
  });
});

describe('frames, textures and the preload of createScene (P4g)', () => {
  /** rAF callbacks the scene asked for, run as a 60 Hz display would until `until` or until it asks for none. */
  function display(): { frames: ((now: number) => void)[]; clock: { now: number }; runTo(until: number): void } {
    const frames: ((now: number) => void)[] = [];
    const clock = { now: 0 };
    vi.stubGlobal('requestAnimationFrame', (cb: (now: number) => void) => { frames.push(cb); return frames.length; });
    vi.spyOn(performance, 'now').mockImplementation(() => clock.now);
    return {
      frames, clock,
      runTo(until) {
        while (frames.length > 0 && clock.now < until) {
          clock.now += 1000 / 60;
          frames.shift()?.(clock.now);
        }
      },
    };
  }

  it('a still table draws at 30 frames a second, stops asking for frames after CALM_MS; a command wakes it', async () => {
    const d = display();
    const drawn: number[] = [];
    const make = fakeView({ disposed: [], uploads: 0 });
    const view: SceneDeps['view'] = (c, ctx) => ({ ...make(c, ctx), draw: () => { drawn.push(d.clock.now); } });
    const created = createSceneWith(canvas, { ...options(), reducedMotion: false }, { kit, view });
    await vi.advanceTimersByTimeAsync(0);
    images.fire(BOARD, 'load');
    await vi.advanceTimersByTimeAsync(2500);
    const scene = await created;
    d.runTo(CALM_MS + 5000);
    expect(d.frames).toHaveLength(0);
    expect(d.clock.now).toBeLessThan(CALM_MS + 100);
    const second = drawn.filter((t) => t >= 2000 && t < 3000).length;
    expect(second).toBeGreaterThanOrEqual(29);
    expect(second).toBeLessThanOrEqual(31);
    const before = drawn.length;
    d.clock.now = CALM_MS + 60_000;
    scene.resize(800, 450, 1);
    expect(d.frames).toHaveLength(1);
    d.runTo(d.clock.now + 100);
    expect(drawn.length).toBeGreaterThan(before);
    scene.dispose();
  });

  it('dragged along the timeline (a still step a frame), the steps ahead are asked for once it rests', async () => {
    const d = display();
    const o = options();
    const created = createSceneWith(canvas, o, { kit, view: fakeView({ disposed: [], uploads: 0 }) });
    await vi.advanceTimersByTimeAsync(0);
    images.fire(BOARD, 'load');
    await vi.advanceTimersByTimeAsync(2500);
    const scene = await created;
    const debug = (scene as unknown as { debug: { textureUrls(i: number): string[] } }).debug;
    const ahead = (i: number): Set<string> => new Set([1, 2, 3].flatMap((k) => (i + k < scene.stepCount ? debug.textureUrls(i + k) : [])));
    // A portrait's key is its card's address in the card API; what is asked for first is the pack's art.
    const asked = (): Set<string> => new Set([...images.byUrl.keys()].map((u) => (u.startsWith(ART) ? CARD_DATA + u.slice(ART.length, -5) : u)));
    // A drag passes `mid` on its way from `first` to `last`; only `mid`'s steps ahead tell whether it preloaded.
    const n = scene.stepCount;
    const [first, mid, last] = [1, Math.floor(n / 2), n - 5];
    const midOnly = [...ahead(mid)].filter((u) => !ahead(first).has(u) && !ahead(last).has(u) && !asked().has(u));
    expect(midOnly.length).toBeGreaterThan(0);
    d.clock.now = 10_000;
    void scene.show(first, { animate: false, speed: 1 });
    expect([...ahead(first)].every((u) => asked().has(u))).toBe(true);
    d.clock.now += 16;
    void scene.show(mid, { animate: false, speed: 1 });
    d.clock.now += 16;
    void scene.show(last, { animate: false, speed: 1 });
    expect([...ahead(last)].some((u) => !asked().has(u))).toBe(true);
    await vi.advanceTimersByTimeAsync(SCRUB_REST_MS);
    expect([...ahead(last)].every((u) => asked().has(u))).toBe(true);
    expect(midOnly.some((u) => asked().has(u))).toBe(false);
    scene.dispose();
  });

  it('a picture that never comes holds a step at most SHOW_WAIT_MS (M1 of the P4g review): then it plays without it', async () => {
    const d = display();
    const NEVER = `${BASE}scene/tex/never.webp`;
    const make = fakeView({ disposed: [], uploads: 0 });
    const view: SceneDeps['view'] = (c, ctx) => {
      ctx.lazy?.(boardGroup('combat')).tex({ url: NEVER, scale: [1, 1], offset: [0, 0], clamp: [false, false] });
      return make(c, ctx);
    };
    const o = { ...options(), reducedMotion: false };
    const created = createSceneWith(canvas, o, { kit, view });
    await vi.advanceTimersByTimeAsync(0);
    images.fire(BOARD, 'load');
    await vi.advanceTimersByTimeAsync(2500);
    const scene = await created;
    const debug = (scene as unknown as { debug: { state(): SceneState } }).debug;
    const steps = new StepScenes(o.replay);
    const combat = o.replay.steps.findIndex((_, k) => steps.snapshot(k).board === 'combat');
    let shown = false;
    const showing = scene.show(combat, { animate: true, speed: 1 }).then(() => { shown = true; });
    await vi.advanceTimersByTimeAsync(SHOW_WAIT_MS - 1);
    expect(debug.state().board).toBe('tavern');
    await vi.advanceTimersByTimeAsync(1);
    d.runTo(d.clock.now + steps.duration(combat) + 100);
    await showing;
    expect(shown).toBe(true);
    expect(debug.state().board).toBe('combat');
    scene.dispose();
  });

  it('the combat table loads after the first step; a step on it waits for its textures, a later command takes over', async () => {
    display();
    const COMBAT = `${BASE}scene/tex/combat.webp`;
    const make = fakeView({ disposed: [], uploads: 0 });
    const view: SceneDeps['view'] = (c, ctx) => {
      ctx.lazy?.(boardGroup('combat')).tex({ url: COMBAT, scale: [1, 1], offset: [0, 0], clamp: [false, false] });
      return make(c, ctx);
    };
    const o = options();
    const created = createSceneWith(canvas, o, { kit, view });
    await vi.advanceTimersByTimeAsync(0);
    expect(images.byUrl.has(COMBAT)).toBe(false);
    images.fire(BOARD, 'load');
    await vi.advanceTimersByTimeAsync(2500);
    const scene = await created;
    await vi.advanceTimersByTimeAsync(1);
    // After the first step, in the background.
    expect(images.byUrl.has(COMBAT)).toBe(true);
    const debug = (scene as unknown as { debug: { state(): SceneState } }).debug;
    const steps = new StepScenes(o.replay);
    const combat = o.replay.steps.findIndex((_, k) => steps.snapshot(k).board === 'combat');
    const tavern = o.replay.steps.findIndex((_, k) => k > 0 && steps.snapshot(k).board === 'tavern');
    const before = debug.state();
    let shown = false;
    const showing = scene.show(combat, { animate: false, speed: 1 }).then(() => { shown = true; });
    await vi.advanceTimersByTimeAsync(0);
    expect(shown).toBe(false);
    expect(debug.state()).toBe(before);
    images.fire(COMBAT, 'load');
    await showing;
    expect(debug.state().board).toBe('combat');
    // A step still waiting is taken over by the next command: it resolves, and never shows later.
    const again = createSceneWith(canvas, o, { kit, view });
    await vi.advanceTimersByTimeAsync(0);
    images.fire(BOARD, 'load');
    await vi.advanceTimersByTimeAsync(2500);
    const other = await again;
    await vi.advanceTimersByTimeAsync(1);
    const otherDebug = (other as unknown as { debug: { state(): SceneState } }).debug;
    const waiting = other.show(combat, { animate: false, speed: 1 });
    await other.show(tavern, { animate: false, speed: 1 });
    await waiting;
    expect(otherDebug.state()).toEqual(steps.snapshot(tavern));
    scene.dispose();
    other.dispose();
  });

  it('a step that waits for its textures says so (waiting start/end, QA P4g Q2); dispose() during a wait resolves the step', async () => {
    display();
    const COMBAT = `${BASE}scene/tex/combat.webp`;
    const make = fakeView({ disposed: [], uploads: 0 });
    const view: SceneDeps['view'] = (c, ctx) => {
      ctx.lazy?.(boardGroup('combat')).tex({ url: COMBAT, scale: [1, 1], offset: [0, 0], clamp: [false, false] });
      return make(c, ctx);
    };
    const o = options();
    const steps = new StepScenes(o.replay);
    const combat = o.replay.steps.findIndex((_, k) => steps.snapshot(k).board === 'combat');
    const tavern = o.replay.steps.findIndex((_, k) => k > 0 && steps.snapshot(k).board === 'tavern');
    const open = async () => {
      const created = createSceneWith(canvas, o, { kit, view });
      await vi.advanceTimersByTimeAsync(0);
      images.fire(BOARD, 'load');
      await vi.advanceTimersByTimeAsync(2500);
      const scene = await created;
      const heard: string[] = [];
      scene.on('waiting', (detail) => { heard.push(detail); });
      return { scene, heard };
    };
    const a = await open();
    await a.scene.show(tavern, { animate: false, speed: 1 });
    expect(a.heard).toEqual([]);
    const showing = a.scene.show(combat, { animate: false, speed: 1 });
    expect(a.heard).toEqual(['start']);
    // A second command on a step that still waits: one wait, not two.
    const again = a.scene.show(combat, { animate: false, speed: 1 });
    expect(a.heard).toEqual(['start']);
    await showing;
    images.fire(COMBAT, 'load');
    await again;
    expect(a.heard).toEqual(['start', 'end']);
    await a.scene.show(tavern, { animate: false, speed: 1 });
    expect(a.heard).toEqual(['start', 'end']);
    a.scene.dispose();
    // A command whose textures are there takes over a wait: it ends at once.
    const b = await open();
    const waits = b.scene.show(combat, { animate: false, speed: 1 });
    await b.scene.show(tavern, { animate: false, speed: 1 });
    await waits;
    expect(b.heard).toEqual(['start', 'end']);
    // Disposed during a wait: the step resolves, nothing is drawn later.
    let shown = false;
    const pending = b.scene.show(combat, { animate: false, speed: 1 }).then(() => { shown = true; });
    b.scene.dispose();
    await vi.advanceTimersByTimeAsync(0);
    expect(shown).toBe(true);
    await pending;
    await vi.advanceTimersByTimeAsync(SHOW_WAIT_MS);
    expect((b.scene as unknown as { debug: { state(): SceneState } }).debug.state()).toEqual(steps.snapshot(tavern));
    expect(b.heard).toEqual(['start', 'end', 'start']);
  });
});

describe('the frame loop off screen, in a hidden page, after a draw that throws, and the actors built ahead (P4g, review m3)', () => {
  /** rAF callbacks run as a 60 Hz display would; a callback that throws is caught, as the browser would log it. */
  function display(): { frames: ((now: number) => void)[]; clock: { now: number }; runTo(until: number): number } {
    const frames: ((now: number) => void)[] = [];
    const clock = { now: 0 };
    vi.stubGlobal('requestAnimationFrame', (cb: (now: number) => void) => { frames.push(cb); return frames.length; });
    vi.spyOn(performance, 'now').mockImplementation(() => clock.now);
    return {
      frames, clock,
      runTo(until) {
        let thrown = 0;
        while (frames.length > 0 && clock.now < until) {
          clock.now += 1000 / 60;
          try {
            frames.shift()?.(clock.now);
          } catch {
            thrown++;
          }
        }
        return thrown;
      },
    };
  }

  async function ready(c: HTMLCanvasElement, view: SceneDeps['view'], reducedMotion = false): Promise<ReplayScene> {
    const created = createSceneWith(c, { ...options(), reducedMotion }, { kit, view });
    await vi.advanceTimersByTimeAsync(0);
    images.fire(BOARD, 'load');
    await vi.advanceTimersByTimeAsync(2500);
    return created;
  }

  it('a draw that throws (e092e0a) does not stop a playing step; frames stop after CALM_MS as usual', async () => {
    const d = display();
    let broken = false;
    const make = fakeView({ disposed: [], uploads: 0 });
    const view: SceneDeps['view'] = (c, ctx) => ({ ...make(c, ctx), draw: () => { if (broken) throw new Error('scene broke'); } });
    const scene = await ready(canvas, view);
    const steps = new StepScenes(options().replay);
    const i = options().replay.steps.findIndex((s, k) => k > 0 && s.frame.kind === 'Attack');
    broken = true;
    let shown = false;
    const showing = scene.show(i, { animate: true, speed: 1 }).then(() => { shown = true; });
    const thrown = d.runTo(d.clock.now + steps.duration(i) + 100);
    await showing;
    expect(shown).toBe(true);
    expect(thrown).toBeGreaterThan(0);
    d.runTo(d.clock.now + CALM_MS + 5000);
    expect(d.frames).toHaveLength(0);
    scene.dispose();
  });

  it('off screen nothing is drawn and a playing step ends on time; back on screen and back in a shown page it draws', async () => {
    const d = display();
    let observed: ((entries: { isIntersecting: boolean }[]) => void) | null = null;
    vi.stubGlobal('IntersectionObserver', class {
      constructor(cb: (entries: { isIntersecting: boolean }[]) => void) { observed = cb; }
      observe(): void { /* the test says when */ }
      disconnect(): void { observed = null; }
    });
    const listeners = new Map<string, () => void>();
    const doc = {
      createElement: (name: string) => document.createElement(name),
      visibilityState: 'visible',
      addEventListener: (k: string, f: () => void) => { listeners.set(k, f); },
      removeEventListener: (k: string) => { listeners.delete(k); },
    };
    const own = { addEventListener: () => undefined, removeEventListener: () => undefined, ownerDocument: doc } as unknown as HTMLCanvasElement;
    let draws = 0;
    const make = fakeView({ disposed: [], uploads: 0 });
    const scene = await ready(own, (c, ctx) => ({ ...make(c, ctx), draw: () => { draws++; } }));
    const steps = new StepScenes(options().replay);
    const i = options().replay.steps.findIndex((s, k) => k > 0 && s.frame.kind === 'Attack');
    (observed as ((entries: { isIntersecting: boolean }[]) => void) | null)?.([{ isIntersecting: false }]);
    let shown = false;
    const showing = scene.show(i, { animate: true, speed: 1 }).then(() => { shown = true; });
    const before = draws;
    d.runTo(d.clock.now + steps.duration(i) + 100);
    await showing;
    expect(shown).toBe(true);
    expect(draws).toBe(before);
    (observed as ((entries: { isIntersecting: boolean }[]) => void) | null)?.([{ isIntersecting: true }]);
    d.runTo(d.clock.now + 100);
    expect(draws).toBeGreaterThan(before);
    // A hidden page: a resize draws nothing until the page shows again.
    doc.visibilityState = 'hidden';
    listeners.get('visibilitychange')?.();
    const hidden = draws;
    scene.resize(800, 450, 1);
    d.runTo(d.clock.now + 500);
    expect(draws).toBe(hidden);
    doc.visibilityState = 'visible';
    listeners.get('visibilitychange')?.();
    d.runTo(d.clock.now + 100);
    expect(draws).toBeGreaterThan(hidden);
    scene.dispose();
    expect(observed).toBeNull();
    expect(listeners.size).toBe(0);
  });

  /** A view whose first draws wait until the test lets them go: `plan` in three slices, `prime` as often as it is asked. */
  function priming(sliced: () => void = () => undefined): { view: SceneDeps['view']; log: { slices: number; modes: string[]; cold: boolean; draws: boolean; disposed: boolean[] } } {
    const log = { slices: 0, modes: [] as string[], cold: true, draws: false, disposed: [] as boolean[] };
    const make = fakeView({ disposed: log.disposed, uploads: 0 });
    const view: SceneDeps['view'] = (c, ctx) => (({
      ...make(c, ctx),
      *plan() { for (let k = 0; k < 3; k++) { log.slices++; sliced(); yield; } },
      order: () => undefined,
      unprimed: () => log.cold,
      prime: (mode: string) => { log.modes.push(mode); if (log.draws) log.cold = false; },
    }));
    return { view, log };
  }

  it('a step waits for the first draws of its looks, PRIME_WAIT_MS at most; a pause, a seek and dispose() during the wait end it', async () => {
    const d = display();
    const { view, log } = priming();
    const scene = await ready(canvas, view);
    const debug = (scene as unknown as { debug: { state(): SceneState } }).debug;
    const steps = new StepScenes(options().replay);
    await vi.advanceTimersByTimeAsync(10);
    d.runTo(d.clock.now + 100);
    expect(log.slices).toBe(3);
    expect(new Set(log.modes)).toEqual(new Set(['still']));
    const settled = (showing: Promise<unknown>): { done: boolean } => {
      const s = { done: false };
      void showing.then(() => { s.done = true; });
      return s;
    };

    // Taken over by a still step (what a pause and a seek are): the played one resolves at once and never shows.
    const played = settled(scene.show(5, { animate: true, speed: 1 }));
    await vi.advanceTimersByTimeAsync(0);
    expect(debug.state()).toEqual(steps.snapshot(0));
    d.runTo(d.clock.now + 20);
    expect(log.modes.at(-1)).toBe('wait');
    await scene.show(2, { animate: false, speed: 1 });
    await vi.advanceTimersByTimeAsync(PRIME_WAIT_MS + 1);
    expect(played.done).toBe(true);
    expect(debug.state()).toEqual(steps.snapshot(2));

    // Its looks are drawn: the step starts with the frame that sees it.
    const soon = settled(scene.show(3, { animate: true, speed: 1 }));
    log.draws = true;
    d.runTo(d.clock.now + 20);
    await vi.advanceTimersByTimeAsync(0);
    d.runTo(d.clock.now + steps.duration(3) + 100);
    await vi.advanceTimersByTimeAsync(0);
    expect(soon.done).toBe(true);

    // They never come: it starts without them.
    Object.assign(log, { cold: true, draws: false });
    const late = settled(scene.show(4, { animate: true, speed: 1 }));
    await vi.advanceTimersByTimeAsync(PRIME_WAIT_MS - 1);
    d.runTo(d.clock.now + steps.duration(4) + 100);
    await vi.advanceTimersByTimeAsync(0);
    expect(late.done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    d.runTo(d.clock.now + steps.duration(4) + 100);
    await vi.advanceTimersByTimeAsync(0);
    expect(late.done).toBe(true);

    // Reduced motion switched on meanwhile: the step shows its end at once.
    const cut = settled(scene.show(5, { animate: true, speed: 1 }));
    scene.setReducedMotion(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(cut.done).toBe(true);
    expect(debug.state()).toEqual(steps.snapshot(5));
    scene.setReducedMotion(false);

    const last = settled(scene.show(6, { animate: true, speed: 1 }));
    scene.dispose();
    await vi.advanceTimersByTimeAsync(1);
    expect(last.done).toBe(true);
    expect(log.disposed).toEqual([true]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('dispose() before the looks are all found stops the search and leaves no timer', async () => {
    display();
    const { view, log } = priming(() => { if (log.slices === 2) queueMicrotask(() => { scene?.dispose(); }); });
    let scene: ReplayScene | null = null;
    void createSceneWith(canvas, { ...options(), reducedMotion: false }, { kit, view }).then((made) => { scene = made; });
    await vi.advanceTimersByTimeAsync(0);
    images.fire(BOARD, 'load');
    await vi.runAllTimersAsync();
    expect(log).toMatchObject({ slices: 2, disposed: [true] });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('under reduced motion no look is searched for or drawn, until motion returns', async () => {
    const d = display();
    const { view, log } = priming();
    const scene = await ready(canvas, view, true);
    d.runTo(d.clock.now + 200);
    expect(log).toMatchObject({ slices: 0, modes: [] });
    scene.setReducedMotion(false);
    await vi.advanceTimersByTimeAsync(10);
    expect(log.slices).toBe(3);
    scene.dispose();
  });

  it('a played step keeps the actors built for it and for the next one, and builds the next one\'s in idle time', async () => {
    const d = display();
    const prepared: string[] = [];
    let keep: ((key: string) => boolean) | null = null;
    const make = fakeView({ disposed: [], uploads: 0 });
    const view: SceneDeps['view'] = (c, ctx) => ({
      ...make(c, ctx),
      prepare: (o: Obj) => { prepared.push(o.key); return true; },
      dropAhead: (k: (key: string) => boolean) => { keep = k; },
    });
    const scene = await ready(canvas, view);
    const steps = new StepScenes(options().replay);
    const i = options().replay.steps.findIndex((s, k) => k > 0 && s.frame.kind === 'Attack');
    prepared.length = 0;
    void scene.show(i, { animate: true, speed: 1 });
    const next = Object.keys(steps.snapshot(i + 1).objects);
    const now = Object.keys(steps.snapshot(i).objects);
    const keeps = keep as ((key: string) => boolean) | null;
    expect(keeps).not.toBeNull();
    expect([...now, ...next].every((k) => keeps?.(k))).toBe(true);
    expect(keeps?.('no-such-object')).toBe(false);
    // One actor an idle period (without requestIdleCallback, a timer each).
    await vi.advanceTimersByTimeAsync(100);
    expect(prepared.sort()).toEqual([...next].sort());
    // A still step (a seek, a step key): the next one's too, which Play plays (P4o).
    const keys = (k: number): string[] => Object.keys(steps.snapshot(k).objects).sort();
    prepared.length = 0;
    d.clock.now = 10_000;
    void scene.show(i + 2, { animate: false, speed: 1 });
    await vi.advanceTimersByTimeAsync(100);
    expect(prepared.sort()).toEqual(keys(i + 3));
    // Not while dragging along the timeline (still steps less than SCRUB_REST_MS apart): once it rests.
    prepared.length = 0;
    d.clock.now += 16;
    void scene.show(i + 3, { animate: false, speed: 1 });
    d.clock.now += 16;
    void scene.show(i + 4, { animate: false, speed: 1 });
    await vi.advanceTimersByTimeAsync(10);
    expect(prepared).toEqual([]);
    await vi.advanceTimersByTimeAsync(SCRUB_REST_MS + 100);
    expect(prepared.sort()).toEqual(keys(i + 5));
    scene.dispose();
  });
});

describe("the pictures asked for ahead are the ones the kit's actors draw (P4s)", () => {
  it("asks for the tavern spell's art and for the art the tile draws; a tile of the pool asks for none", async () => {
    const view = fakeView({ disposed: [], uploads: 0 });
    const art = (id: string): string => `https://api.hs-manacost.ru/v1/cards/${id}`;
    const urls = async (deps: SceneDeps): Promise<string[]> => {
      const scene = await start(deps, 'load');
      const list = (scene as unknown as { debug: { textureUrls(i: number): string[] } }).debug.textureUrls(1);
      scene.dispose();
      return list;
    };
    // Step 1 of the fixture: the tavern spell BG28_897 in Bob's row, the tiles of BG20_HERO_102 and TB_BaconShop_HERO_50.
    const flat = await urls({ kit, view });
    expect(flat).toContain(manacostRenderUrl('BG28_897'));
    expect(flat).toEqual(expect.arrayContaining([art('BG20_HERO_102'), art('TB_BaconShop_HERO_50')]));
    const portraits = readPortraits({ version: 1, cards: {
      BG20_HERO_102: { from: 'leaderboard', art: 'BG_TILE_ART', st: [1, 1, 0, 0] },
      TB_BaconShop_HERO_50: { from: 'historyTile', tex: 'pool', st: [1, 1, 0, 0] },
    } });
    if (!portraits) throw new Error('portraits.json not read');
    const template = { parts: [], anchors: {} };
    const pool = { url: `${BASE}scene/tex/pool.webp`, scale: [1, 1], offset: [0, 0], clamp: [true, true] } as const;
    const actors: SceneDeps['kit'] = (...a) => kit(...a).then((k) => ({
      ...k, templates: { bobSpell: template, leaderTile: template }, portraits, poolTexture: (id: string) => (id === 'pool' ? pool : null),
    }));
    const drawn = await urls({ kit: actors, view });
    expect(drawn).toContain(art('BG28_897'));
    expect(drawn).toContain(art('BG_TILE_ART'));
    expect(drawn.some((u) => u.startsWith(CARD_IMAGE_BASE))).toBe(false);
    expect(drawn).not.toContain(art('BG20_HERO_102'));
    expect(drawn).not.toContain(art('TB_BaconShop_HERO_50'));
  });
});

describe('a portrait whose source fails', () => {
  const ID = 'BG26_146';
  const API_ART = 'https://api.kolodahearthstone.com/uploads/art/BG26_146.jpg?v=1';

  /** The scene with an actor asking for the portrait of `ID`; `answer`: what the card API says about it. */
  async function portrait(answer: () => Promise<Response>): Promise<{
    scene: ReplayScene; art: () => unknown; missing: string[]; lookups: () => number;
  }> {
    let ctx: ActorContext | null = null;
    const make = fakeView({ disposed: [], uploads: 0 });
    let lookups = 0;
    vi.stubGlobal('fetch', (url: string) => {
      if (url !== CARD_DATA + ID) return Promise.resolve(new Response('{}'));
      lookups++;
      return answer();
    });
    const scene = await start({ kit, view: (c, x) => { ctx = x; return make(c, x); } }, 'load');
    const missing: string[] = [];
    scene.on('missing-art', (id) => { missing.push(id); });
    const art = (): unknown => ctx?.art(ID);
    art();
    await vi.advanceTimersByTimeAsync(0);
    return { scene, art, missing, lookups: () => lookups };
  }

  it('the pack has it: drawn from the pack, the card API is not asked', async () => {
    const p = await portrait(() => Promise.resolve(Response.json({ data: { images: { art: API_ART } } })));
    const slot = p.art();
    images.fire(`${ART}${ID}.webp`, 'load', { width: 512, height: 512 });
    await vi.advanceTimersByTimeAsync(0);
    expect(p.art()).not.toBe(slot);
    expect(p.lookups()).toBe(0);
    expect(p.missing).toEqual([]);
    p.scene.dispose();
  });

  it("the pack fails: the card API's art takes its place", async () => {
    const p = await portrait(() => Promise.resolve(Response.json({ data: { images: { art: API_ART } } })));
    const slot = p.art();
    images.fire(`${ART}${ID}.webp`, 'error');
    await vi.advanceTimersByTimeAsync(0);
    expect(p.lookups()).toBe(1);
    images.fire(API_ART, 'load', { width: 1510, height: 2048 });
    await vi.advanceTimersByTimeAsync(0);
    expect(p.art()).not.toBe(slot);
    expect(p.missing).toEqual([]);
    p.scene.dispose();
  });

  it.each([
    ['refuses the picture (no CORS, 404)', (): Promise<Response> => Promise.resolve(Response.json({ data: { images: { art: API_ART } } })), true],
    ['does not know the card', (): Promise<Response> => Promise.resolve(new Response('{}', { status: 404 })), false],
    ['has no art of it', (): Promise<Response> => Promise.resolve(Response.json({ data: { images: {} } })), false],
    ['is down', (): Promise<Response> => Promise.reject(new TypeError('Failed to fetch')), false],
  ] as const)('every source fails, the API %s: the named stand-in and missing-art once, never the empty slot', async (_, answer, picture) => {
    const p = await portrait(answer);
    const slot = p.art();
    images.fire(`${ART}${ID}.webp`, 'error');
    await vi.advanceTimersByTimeAsync(0);
    if (picture) images.fire(API_ART, 'error');
    await vi.advanceTimersByTimeAsync(0);
    const shown = p.art();
    expect(shown).not.toBe(slot);
    expect(p.art()).toBe(shown);
    expect(p.missing).toEqual([ID]);
    p.scene.dispose();
  });
});

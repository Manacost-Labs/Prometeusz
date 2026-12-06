// `createScene` of the contract "Сцена" (TASK-2026-12-05-web-replay-player): loads the pack's objects, keeps the
// steps' snapshots and timelines, and plays a step on the animation clock. The scene at any moment is
// `sceneAt(timeline(step), t)`; without animation it is `snapshot(step)`.
import * as THREE from 'three';
import type { BgReplay } from '@hearthpulse/hpr';
import { choreograph, sceneAt, type Timeline } from './choreo.ts';
import { marks as marksOf, type Mark } from './marks.ts';
import type { Obj, SceneState } from './model.ts';
import { objectAt } from './hit.ts';
import { artUrl, PackError, readPack, renderUrl, type PackInfo } from './pack.ts';
import type { ActorContext } from './render/actors.ts';
import { loadKit } from './render/kit.ts';
import type { TexRef } from './render/materials.ts';
import { canvasDigits, Digits, parseFnt } from './render/numbers.ts';
import { SceneView } from './render/view.ts';
import { emptyState, frameContexts, probes, snapshot, type CardBook, type FrameContext } from './snapshot.ts';
import { TextureCache } from './textures.ts';
import { PART } from './timings.ts';

export interface PackRef { baseUrl: string; manifest: unknown }
export interface SceneOptions { pack: PackRef; replay: BgReplay; lang: 'ru' | 'en'; reducedMotion: boolean; marks: boolean }
export type SceneEvent = 'missing-art' | 'webgl-lost' | 'pack-error';
export interface ReplayScene {
  readonly stepCount: number;
  durationOf(step: number): number;
  /** The card under a point of the canvas (CSS px) for the full-card preview: table, hand, choice, Bob; else null. */
  cardAt(cssX: number, cssY: number): string | null;
  show(step: number, o: { animate: boolean; speed: 1 | 2 | 4 }): Promise<void>;
  setMarks(on: boolean): void;
  resize(cssWidth: number, cssHeight: number, dpr: number): void;
  on(event: SceneEvent, cb: (detail: string) => void): () => void;
  dispose(): void;
}

/** Steps whose card textures are asked for ahead of the one shown (AC14). */
export const PRELOAD_STEPS = 3;
/** Card textures kept at most (AC14). */
export const TEXTURE_CAPACITY = 256;

interface CardEntry { attack: number; health: number; golden: string | null; mechanics: string[]; name?: { ru?: string; en?: string } }

/** The steps of a replay as scenes: contexts, snapshots and timelines, built once per step and kept. */
export class StepScenes {
  readonly contexts: FrameContext[];
  private readonly snaps = new Map<number, SceneState>();
  private readonly timelines = new Map<number, Timeline>();
  private readonly durations = new Map<number, number>();
  readonly replay: BgReplay;

  constructor(replay: BgReplay, cards?: CardBook) {
    this.replay = replay;
    this.contexts = frameContexts(replay.steps, cards);
  }

  get count(): number {
    return this.replay.steps.length;
  }

  snapshot(i: number): SceneState {
    if (i < 0) return emptyState();
    let s = this.snaps.get(i);
    if (!s) {
      const step = this.replay.steps[i];
      const ctx = this.contexts[i];
      s = step && ctx ? snapshot(step.frame, ctx) : emptyState();
      this.snaps.set(i, s);
    }
    return s;
  }

  timeline(i: number): Timeline {
    let tl = this.timelines.get(i);
    if (!tl) {
      const step = this.replay.steps[i];
      if (!step) throw new RangeError(`step ${i}`);
      tl = choreograph(this.snapshot(i - 1), step, this.snapshot(i));
      this.timelines.set(i, tl);
      if (this.timelines.size > 64) this.timelines.delete(this.timelines.keys().next().value as number);
      this.durations.set(i, tl.duration);
    }
    return tl;
  }

  /** Milliseconds at x1; kept for every step (the player's timeline asks for all of them). */
  duration(i: number): number {
    return this.durations.get(i) ?? this.timeline(i).duration;
  }
}

/** Texture URLs the objects of a scene need: portraits from the pack, renders from the CDN. */
export function textureUrls(state: SceneState, pack: Pick<PackInfo, 'base' | 'artPattern' | 'artAlias' | 'artMissing'>, goldenOf: (id: string) => string): string[] {
  const out = new Set<string>();
  for (const o of Object.values(state.objects)) {
    if (!o.cardId) continue;
    if (o.kind === 'hand' || o.kind === 'choice' || o.kind === 'spell') out.add(renderUrl(o.golden ? goldenOf(o.cardId) : o.cardId));
    else if (!pack.artMissing.has(o.cardId)) out.add(artUrl(pack, o.cardId));
  }
  return [...out];
}

/** Textures of the steps after `i` (at most `PRELOAD_STEPS`), asked for while step `i` is shown (AC14). */
export function aheadUrls(steps: StepScenes, i: number, pack: Pick<PackInfo, 'base' | 'artPattern' | 'artAlias' | 'artMissing'>, goldenOf: (id: string) => string): string[] {
  const out = new Set<string>();
  for (let k = i + 1; k <= Math.min(i + PRELOAD_STEPS, steps.count - 1); k++) {
    for (const url of textureUrls(steps.snapshot(k), pack, goldenOf)) out.add(url);
  }
  return [...out];
}

function prepare(t: THREE.Texture, clamp: readonly [boolean, boolean] = [false, false]): THREE.Texture {
  t.colorSpace = THREE.NoColorSpace;
  t.wrapS = clamp[0] ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  t.wrapT = clamp[1] ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

/** The stand-in for a card without art: the dark slot and the card's name (design.md §Э1). */
function standIn(name: string, w: number, h: number, rim: boolean): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  if (g) {
    g.fillStyle = '#21160e';
    g.fillRect(0, 0, w, h);
    if (rim) {
      g.strokeStyle = '#f1d27e';
      g.lineWidth = 8;
      g.strokeRect(4, 4, w - 8, h - 8);
    }
    g.font = `700 ${Math.round(w / 9)}px system-ui, "Segoe UI", Roboto, Arial, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineJoin = 'round';
    const words = name.split(/\s+/);
    const lines: string[] = [];
    for (const word of words) {
      const last = lines[lines.length - 1];
      if (last !== undefined && g.measureText(`${last} ${word}`).width < w * 0.8) lines[lines.length - 1] = `${last} ${word}`;
      else lines.push(word);
    }
    const shown = lines.slice(0, 3);
    const lh = w / 8;
    shown.forEach((line, i) => {
      const y = h / 2 + (i - (shown.length - 1) / 2) * lh;
      g.lineWidth = 6;
      g.strokeStyle = '#050508';
      g.strokeText(line, w / 2, y);
      g.fillStyle = '#f5e7c6';
      g.fillText(line, w / 2, y);
    });
  }
  const t = new THREE.CanvasTexture(c);
  return prepare(t, [true, true]);
}

async function loadCards(pack: PackInfo): Promise<Record<string, CardEntry | undefined>> {
  if (!pack.cardsFile) return {};
  const r = await fetch(new URL(pack.cardsFile, pack.base).href);
  if (!r.ok) throw new PackError(`cards.json: HTTP ${r.status}`);
  return (await r.json()) as Record<string, CardEntry | undefined>;
}

async function loadDigits(pack: PackInfo, loader: THREE.TextureLoader): Promise<Digits> {
  if (!pack.numbers) return canvasDigits();
  try {
    const [fnt, tex] = await Promise.all([
      fetch(pack.numbers.fnt).then((r) => (r.ok ? r.text() : Promise.reject(new Error(`numbers.fnt: HTTP ${r.status}`)))),
      loader.loadAsync(pack.numbers.png),
    ]);
    tex.colorSpace = THREE.NoColorSpace;
    return new Digits(parseFnt(fnt), tex);
  } catch {
    return canvasDigits();
  }
}

/** Probed on a canvas of its own: a context made on the scene's canvas would be the one three.js gets, with the
 * default `alpha: true`, and the multiply shadows (alpha 0) would show the page through. */
function hasWebGL(): boolean {
  try {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2') ?? probe.getContext('webgl');
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    return gl !== null;
  } catch {
    return false;
  }
}

export async function createScene(canvas: HTMLCanvasElement, o: SceneOptions): Promise<ReplayScene> {
  if (!hasWebGL()) throw new Error('webgl-unavailable');
  const page = typeof location === 'undefined' ? 'http://localhost/' : location.href;
  const pack = readPack(o.pack.baseUrl, o.pack.manifest, page);
  const listeners = new Map<SceneEvent, Set<(detail: string) => void>>();
  const emit = (event: SceneEvent, detail: string): void => {
    for (const cb of listeners.get(event) ?? []) cb(detail);
  };

  const loader = new THREE.TextureLoader();
  loader.setCrossOrigin('anonymous');
  const [cards, kit, digits] = await Promise.all([
    loadCards(pack),
    loadKit(pack.scene, pack.models, pack.base),
    loadDigits(pack, loader),
  ]);
  const goldenOf = (id: string): string => cards[id]?.golden ?? id;
  const nameOf = (id: string): string => cards[id]?.name?.[o.lang] ?? cards[id]?.name?.ru ?? '';

  // Fixed textures of the kit's materials (required: `createScene` fails without them) and the pack's flat images.
  const fixed = new Map<string, THREE.Texture>();
  const fixedLoads: Promise<string | null>[] = [];
  const fixedTexture = (url: string, clamp: readonly [boolean, boolean], required = true): THREE.Texture => {
    const key = `${url}|${clamp.join()}`;
    let t = fixed.get(key);
    if (!t) {
      let done: (failed: string | null) => void = () => undefined;
      fixedLoads.push(new Promise<string | null>((r) => { done = r; }));
      const failed = (): void => {
        emit('pack-error', url);
        done(required ? url : null);
      };
      t = prepare(loader.load(url, () => { done(null); }, undefined, failed), clamp);
      fixed.set(key, t);
    }
    return t;
  };
  const images = new Map<string, THREE.Texture | null>();
  const image = (key: string): THREE.Texture | null => {
    if (!images.has(key)) {
      const url = pack.images[key];
      images.set(key, url ? fixedTexture(url, [true, true], false) : null);
    }
    return images.get(key) ?? null;
  };

  // Card textures: at most 256, the least recently used one disposed (AC14). Decoded off the main thread
  // (ImageBitmap, flipped there as TextureLoader's images are flipped on upload), so a new card does not stall a frame.
  const bitmaps = typeof createImageBitmap === 'function' ? new THREE.ImageBitmapLoader() : null;
  bitmaps?.setOptions({ imageOrientation: 'flipY', premultiplyAlpha: 'none' });
  bitmaps?.setCrossOrigin('anonymous');
  const loadCard = async (url: string): Promise<THREE.Texture> => {
    if (!bitmaps) return prepare(await loader.loadAsync(url), [true, true]);
    const t = new THREE.Texture(await bitmaps.loadAsync(url));
    t.flipY = false;
    t.needsUpdate = true;
    return prepare(t, [true, true]);
  };
  const cache = new TextureCache<THREE.Texture>({
    load: loadCard,
    dispose: (t) => {
      t.dispose();
      if (t.image instanceof ImageBitmap) t.image.close();
    },
  }, TEXTURE_CAPACITY);
  const standIns = new Map<string, THREE.Texture>();
  const reported = new Set<string>();
  const missing = (cardId: string, render: boolean): THREE.Texture => {
    if (!reported.has(cardId)) {
      reported.add(cardId);
      emit('missing-art', cardId);
    }
    return standInOf(cardId, render);
  };
  const standInOf = (cardId: string, render: boolean): THREE.Texture => {
    const key = `${render ? 'r' : 'a'}|${cardId}`;
    let t = standIns.get(key);
    if (!t) {
      t = render ? standIn(nameOf(cardId), 360, 546, true) : standIn(nameOf(cardId), 256, 256, false);
      standIns.set(key, t);
    }
    return t;
  };
  const cardTexture = (url: string, cardId: string, render: boolean): THREE.Texture => {
    if (cache.hasFailed(url)) return missing(cardId, render);
    const t = cache.peek(url);
    if (t) return t;
    if (!cache.has(url)) void cache.get(url).then((x) => { if (!x) missing(cardId, render); });
    return standInOf(cardId, render);
  };

  const ctx: ActorContext = {
    kit,
    tex: (ref: TexRef) => fixedTexture(ref.url, ref.clamp),
    digits,
    lang: o.lang,
    art: (cardId) => {
      if (!cardId) return standInOf('', false);
      return pack.artMissing.has(cardId) ? missing(cardId, false) : cardTexture(artUrl(pack, cardId), cardId, false);
    },
    render: (cardId) => (cardId ? cardTexture(renderUrl(cardId), cardId, true) : standInOf('', true)),
    image,
    goldenOf,
  };

  const view = new SceneView(canvas, ctx);
  view.warmUp(probes());
  const steps = new StepScenes(o.replay, cards);
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    emit('webgl-lost', 'context lost');
  });

  let state: SceneState = steps.count > 0 ? steps.snapshot(0) : emptyState();
  let anim: { step: number; tl: Timeline; start: number; speed: number; done: () => void } | null = null;
  let marksOn = o.marks;
  let marksSince = 0;
  let stepMarks: Mark[] = [];
  let raf = 0;
  let dirty = true;
  const clock0 = performance.now();
  const reduced = o.reducedMotion;

  const preload = (i: number): void => {
    cache.preload(aheadUrls(steps, i, pack, goldenOf));
  };
  const marksFor = (i: number): Mark[] => {
    const step = o.replay.steps[i];
    return step ? marksOf(step, steps.timeline(i)) : [];
  };
  const finish = (): void => {
    if (!anim) return;
    const done = anim.done;
    state = steps.snapshot(anim.step);
    anim = null;
    marksSince = performance.now();
    dirty = true;
    done();
  };

  const frame = (now: number): void => {
    raf = requestAnimationFrame(frame);
    if (anim) {
      const t = (now - anim.start) * anim.speed;
      if (t >= anim.tl.duration) finish();
      else state = sceneAt(anim.tl, t);
      dirty = true;
    }
    const marksAlpha = marksOn && !anim ? Math.min(1, (now - marksSince) / PART.marksIn) : 0;
    if (!dirty && reduced && (marksAlpha >= 1 || !marksOn)) return;
    dirty = false;
    view.draw(state, reduced ? 0 : (now - clock0) / 1000, stepMarks, marksAlpha);
  };
  raf = requestAnimationFrame(frame);

  // The first step's textures before the scene is shown (AC8: on screen within 3 s; then what has loaded).
  const first = steps.count > 0 ? textureUrls(steps.snapshot(0), pack, goldenOf) : [];
  const loads = await Promise.race([
    Promise.all([Promise.all(first.map((u) => cache.get(u))), Promise.all(fixedLoads)]).then(([, f]) => f),
    new Promise<null>((r) => setTimeout(() => { r(null); }, 2500)),
  ]);
  const broken = loads?.find((u) => u !== null);
  if (broken) {
    cancelAnimationFrame(raf);
    view.dispose();
    throw new PackError(`pack: texture ${broken} did not load`);
  }
  preload(0);
  stepMarks = marksFor(0);

  const scene: ReplayScene = {
    stepCount: steps.count,
    durationOf: (i) => (i >= 0 && i < steps.count ? steps.duration(i) : 0),
    cardAt(cssX, cssY) {
      const at = view.toFrame(cssX, cssY);
      if (!at) return null;
      const vp = view.viewport;
      const o = objectAt(Object.values(state.objects).filter((x) => x.kind !== 'button'), at[0], at[1], vp.w, vp.h);
      if (!o) return null;
      return o.golden ? goldenOf(o.cardId) : o.cardId;
    },
    show(i, opts) {
      finish();
      const step = Math.min(Math.max(Math.trunc(i), 0), steps.count - 1);
      if (step < 0) return Promise.resolve();
      stepMarks = marksFor(step);
      preload(step);
      if (!opts.animate || reduced) {
        state = steps.snapshot(step);
        marksSince = performance.now() - PART.marksIn;
        dirty = true;
        return Promise.resolve();
      }
      return new Promise<void>((resolve) => {
        anim = { step, tl: steps.timeline(step), start: performance.now(), speed: opts.speed, done: resolve };
      });
    },
    setMarks(on) {
      marksOn = on;
      marksSince = performance.now();
      dirty = true;
    },
    resize(w, h, dpr) {
      view.resize(w, h, dpr);
      dirty = true;
    },
    on(event, cb) {
      let set = listeners.get(event);
      if (!set) listeners.set(event, (set = new Set()));
      set.add(cb);
      return () => set.delete(cb);
    },
    dispose() {
      cancelAnimationFrame(raf);
      finish();
      view.dispose();
      cache.clear();
      for (const t of fixed.values()) t.dispose();
      for (const t of standIns.values()) t.dispose();
      listeners.clear();
    },
  };
  // For the package's dev page and the shots (and the AC25 measurements): the state on screen, objects' pixels.
  Object.defineProperty(scene, 'debug', {
    enumerable: false,
    value: {
      state: () => state,
      timeline: (i: number) => steps.timeline(i),
      screenOf: (ob: Obj) => view.screenOf(ob),
      seek(i: number, t: number) {
        finish();
        state = t >= steps.timeline(i).duration ? steps.snapshot(i) : sceneAt(steps.timeline(i), t);
        stepMarks = marksFor(i);
        dirty = true;
      },
      load: (urls: string[]) => Promise.all(urls.map((u) => cache.get(u))).then(() => undefined),
      textureUrls: (i: number) => textureUrls(steps.snapshot(i), pack, goldenOf),
      cachedUrls: () => cache.keys(),
      draw() {
        view.draw(state, reduced ? 0 : (performance.now() - clock0) / 1000, stepMarks, marksOn && !anim ? 1 : 0);
      },
    },
  });
  return scene;
}

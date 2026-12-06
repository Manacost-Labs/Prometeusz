// `createScene` of the contract "Сцена" (TASK-2026-12-05-web-replay-player): loads the pack's objects, keeps the
// steps' snapshots and timelines, and plays a step on the animation clock. The scene at any moment is
// `sceneAt(timeline(step), t)`; without animation it is `snapshot(step)`.
import * as THREE from 'three';
import type { BgReplay } from '@hearthpulse/hpr';
import { choreograph, type Timeline } from './choreo.ts';
import { cardAt, type CardSpot } from './hit.ts';
import type { Obj, SceneState } from './model.ts';
import { artUrl, PackError, readPack, renderUrl, type PackInfo } from './pack.ts';
import type { ActorContext } from './render/actors.ts';
import { disposeKit, loadKit } from './render/kit.ts';
import type { TexRef } from './render/materials.ts';
import { canvasDigits, Digits, parseFnt } from './render/numbers.ts';
import { Playback } from './playback.ts';
import { SceneView } from './render/view.ts';
import { emptyState, frameContexts, probes, snapshot, type CardBook, type FrameContext } from './snapshot.ts';
import { TextureCache } from './textures.ts';
import { CardTextures, FixedTextures } from './assets.ts';

export interface PackRef { baseUrl: string; manifest: unknown }
export interface SceneOptions {
  pack: PackRef;
  replay: BgReplay;
  lang: 'ru' | 'en';
  reducedMotion: boolean;
  marks: boolean;
  /** The pack's cards.json the player has already loaded: the scene does not fetch it again. */
  cards?: unknown;
  /** Words the scene draws, from the player's i18n (`Player.Scene.*`); defaults by `lang`. */
  strings?: { partner?: string };
}
export type SceneEvent = 'missing-art' | 'webgl-lost' | 'pack-error';
export interface ReplayScene {
  readonly stepCount: number;
  durationOf(step: number): number;
  /** The card under a point of the canvas (CSS px) and its outline there, for the full-card preview; else null. */
  cardAt(cssX: number, cssY: number): CardSpot | null;
  /** prefers-reduced-motion changed while the player runs. */
  setReducedMotion(on: boolean): void;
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

/** The dark slot of a card: with the card's name when it has no art (design.md §Э1), without while its art loads. */
function standIn(name: string | null, w: number, h: number, rim: boolean): THREE.Texture {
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
    const words = name ? name.split(/\s+/) : [];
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

type Cards = Readonly<Record<string, CardEntry | undefined>>;

/** The card data: what the player passed (SceneOptions.cards), else the pack's cards.json. */
export async function resolveCards(given: unknown, pack: Pick<PackInfo, 'base' | 'cardsFile'>): Promise<Cards> {
  if (given === undefined) return loadCards(pack);
  if (typeof given !== 'object' || given === null || Array.isArray(given)) throw new PackError('cards: not an object');
  return given as Cards;
}

async function loadCards(pack: Pick<PackInfo, 'base' | 'cardsFile'>): Promise<Cards> {
  if (!pack.cardsFile) return {};
  let data: unknown;
  try {
    const r = await fetch(new URL(pack.cardsFile, pack.base).href);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    data = await r.json();
  } catch (e) {
    throw new PackError(`cards.json: ${e instanceof Error ? e.message : String(e)}`, { cause: e });
  }
  return resolveCards(data, pack);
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
    resolveCards(o.cards, pack),
    loadKit(pack.scene, pack.models, pack.base),
    loadDigits(pack, loader),
  ]);
  const goldenOf = (id: string): string => cards[id]?.golden ?? id;
  const nameOf = (id: string): string => cards[id]?.name?.[o.lang] ?? cards[id]?.name?.ru ?? '';
  // Set once the playback exists: an arrived texture redraws the scene (it draws on demand under reduced motion).
  let redraw = (): void => undefined;
  // Set once the renderer exists: a card texture goes to the GPU when it arrives, not in the frame that shows it.
  let upload: (t: THREE.Texture) => void = () => undefined;

  // Fixed textures of the tables and actors (required) and the pack's flat images (optional, a failure is silent).
  const fixed = new FixedTextures<THREE.Texture>({
    make: (url, clamp, done) => prepare(loader.load(url, () => { done(true); }, undefined, () => { done(false); }), clamp),
    arrived: () => { redraw(); },
    fatal: (url) => { emit('pack-error', url); },
  });
  const images = new Map<string, THREE.Texture | null>();
  const image = (key: string): THREE.Texture | null => {
    if (!images.has(key)) {
      const url = pack.images[key];
      images.set(key, url ? fixed.get(url, [true, true], false) : null);
    }
    return images.get(key) ?? null;
  };

  // Card textures: at most 256, the least recently used one disposed (AC14). Decoded off the main thread
  // (ImageBitmap, flipped there as TextureLoader's images are flipped on upload), so a new card does not stall a frame.
  const bitmaps = typeof createImageBitmap === 'function' ? new THREE.ImageBitmapLoader() : null;
  bitmaps?.setOptions({ imageOrientation: 'flipY', premultiplyAlpha: 'none' });
  bitmaps?.setCrossOrigin('anonymous');
  const loadCard = async (url: string): Promise<THREE.Texture> => {
    let t: THREE.Texture;
    if (bitmaps) {
      t = new THREE.Texture(await bitmaps.loadAsync(url));
      t.flipY = false;
      t.needsUpdate = true;
    } else {
      t = await loader.loadAsync(url);
    }
    prepare(t, [true, true]);
    upload(t);
    return t;
  };
  const freeTexture = (t: THREE.Texture): void => {
    t.dispose();
    if (t.image instanceof ImageBitmap) t.image.close();
  };
  const cache = new TextureCache<THREE.Texture>({ load: loadCard, dispose: freeTexture }, TEXTURE_CAPACITY);
  const cardTextures = new CardTextures<THREE.Texture>({
    cache,
    artUrl: (id) => artUrl(pack, id),
    renderUrl,
    artMissing: pack.artMissing,
    standIn: (name, render) => (render ? standIn(name, 360, 546, true) : standIn(name, 256, 256, false)),
    nameOf,
    arrived: () => { redraw(); },
    missing: (id) => { emit('missing-art', id); },
    dispose: freeTexture,
  });

  const ctx: ActorContext = {
    kit,
    tex: (ref: TexRef) => fixed.get(ref.url, ref.clamp, true),
    digits,
    lang: o.lang,
    partnerWord: o.strings?.partner ?? (o.lang === 'en' ? 'Partner' : 'Напарник'),
    art: (cardId) => cardTextures.art(cardId),
    render: (cardId) => cardTextures.render(cardId),
    image,
    goldenOf,
  };

  const releaseAssets = (): void => {
    cache.clear();
    cardTextures.dispose();
    for (const t of fixed.all()) t.dispose();
    digits.texture.dispose();
    disposeKit(kit);
  };
  let view: SceneView;
  try {
    view = new SceneView(canvas, ctx);
  } catch {
    releaseAssets();
    throw new Error('webgl-unavailable');
  }
  upload = (t) => { view.renderer.initTexture(t); };
  let steps: StepScenes;
  try {
    view.warmUp(probes());
    steps = new StepScenes(o.replay, cards);
  } catch (e) {
    view.dispose();
    releaseAssets();
    throw e;
  }
  const onLost = (e: Event): void => {
    e.preventDefault();
    emit('webgl-lost', 'context lost');
  };
  canvas.addEventListener('webglcontextlost', onLost);

  const playback = new Playback(steps, o.reducedMotion, () => performance.now());
  redraw = () => { playback.dirty = true; };
  let marksOn = o.marks;
  let raf = 0;
  const clock0 = performance.now();
  const release = (): void => {
    cancelAnimationFrame(raf);
    playback.finish();
    canvas.removeEventListener('webglcontextlost', onLost);
    view.dispose();
    releaseAssets();
    listeners.clear();
  };

  const preload = (i: number): void => {
    cache.preload(aheadUrls(steps, i, pack, goldenOf));
  };
  const draw = (now: number): void => {
    const reduced = playback.reducedMotion;
    view.draw(playback.state, reduced ? 0 : (now - clock0) / 1000, playback.marks, playback.marksAlpha(marksOn));
  };
  const frame = (now: number): void => {
    raf = requestAnimationFrame(frame);
    const changed = playback.tick(now);
    // Under reduced motion idle effects stand still: draw only when something changed or marks still fade in.
    if (!changed && playback.reducedMotion && (playback.marksAlpha(marksOn) >= 1 || !marksOn)) return;
    playback.dirty = false;
    draw(now);
  };
  raf = requestAnimationFrame(frame);

  // The first step's textures before the scene is shown (AC8: on screen within 3 s; then what has loaded).
  const first = steps.count > 0 ? textureUrls(steps.snapshot(0), pack, goldenOf) : [];
  const broken = await Promise.race([
    Promise.all(first.map((u) => cache.get(u))).then(() => fixed.settled()),
    new Promise<null>((r) => setTimeout(() => { r(null); }, 2500)),
  ]);
  if (broken) {
    release();
    throw new PackError(`pack: texture ${broken} did not load`);
  }
  preload(0);

  const scene: ReplayScene = {
    stepCount: steps.count,
    durationOf: (i) => (i >= 0 && i < steps.count ? steps.duration(i) : 0),
    cardAt: (cssX, cssY) => cardAt(Object.values(playback.state.objects), cssX, cssY, view.frameBox(), goldenOf),
    show(i, opts) {
      const shown = playback.show(i, opts.animate, opts.speed);
      preload(Math.min(Math.max(Math.trunc(i), 0), steps.count - 1));
      return shown;
    },
    setMarks(on) {
      marksOn = on;
      playback.dirty = true;
    },
    setReducedMotion(on) {
      playback.setReducedMotion(on);
    },
    resize(w, h, dpr) {
      view.resize(w, h, dpr);
      playback.dirty = true;
    },
    on(event, cb) {
      let set = listeners.get(event);
      if (!set) listeners.set(event, (set = new Set()));
      set.add(cb);
      return () => set.delete(cb);
    },
    dispose() {
      release();
    },
  };
  // For the package's dev page and the shots (and the AC25 measurements): the state on screen, objects' pixels.
  Object.defineProperty(scene, 'debug', {
    enumerable: false,
    value: {
      state: () => playback.state,
      timeline: (i: number) => steps.timeline(i),
      screenOf: (ob: Obj) => view.screenOf(ob),
      seek: (i: number, t: number) => { playback.seek(i, t); },
      load: (urls: string[]) => Promise.all(urls.map((u) => cache.get(u))).then(() => undefined),
      textureUrls: (i: number) => textureUrls(steps.snapshot(i), pack, goldenOf),
      cachedUrls: () => cache.keys(),
      draw: () => { draw(performance.now()); },
    },
  });
  return scene;
}

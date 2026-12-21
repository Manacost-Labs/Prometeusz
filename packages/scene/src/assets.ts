// Textures the scene asks for while it draws: the fixed ones of the tables and actors (required: a failure is
// fatal, `pack-error`) and the pack's flat images (optional: a failure is silent), and the card textures (portraits
// and renders) through the LRU cache. Loading is injected so all of it is tested without a browser.
import { isCardPicture } from './pack.ts';
import type { TextureCache, TextureSource } from './textures.ts';

/**
 * Whether images may be decoded as ImageBitmap with `imageOrientation` and `premultiplyAlpha`: the condition three.js
 * itself uses (GLTFLoader): not without `createImageBitmap`, not in Safari before 17 or Firefox before 98, where
 * those options are not applied (review m12). Elsewhere TextureLoader.
 */
export function imageBitmapsWork(userAgent: string, hasCreateImageBitmap: boolean): boolean {
  if (!hasCreateImageBitmap) return false;
  const safari = /^((?!chrome|android).)*safari/i.test(userAgent);
  const safariVersion = Number(/Version\/(\d+)/.exec(userAgent)?.[1] ?? -1);
  if (safari && safariVersion < 17) return false;
  const firefox = /Firefox\/(\d+)\./.exec(userAgent);
  if (firefox && Number(firefox[1]) < 98) return false;
  return true;
}

/**
 * The card textures' source refusing the CDN's bare art (a square where a card is upright, `isCardPicture`): the load
 * fails, so the next source or the stand-in follows, and the picture never reaches the GPU.
 */
export function refusingBareArt<T>(source: TextureSource<T>, size: (t: T) => { width: number; height: number },
  cdnBase: string): TextureSource<T> {
  return {
    load: async (url) => {
      const t = await source.load(url);
      const { width, height } = size(t);
      if (isCardPicture(url, width, height, cdnBase)) return t;
      source.dispose(t);
      throw new Error(`${url}: the bare art, not a card`);
    },
    dispose: (t) => { source.dispose(t); },
  };
}

/** A card id the scene puts into a URL: letters, digits and `_` only (ids come from the replay file; review N5). */
export function validCardId(cardId: string): boolean {
  return /^[A-Za-z0-9_]+$/.test(cardId);
}

export interface FixedHooks<T> {
  /** The texture of `url`, its picture not loaded yet. */
  make(url: string, clamp: readonly [boolean, boolean]): T;
  /**
   * Loads the picture into `texture`: `done(true)` when it arrived, `done(false)` when it failed, `done(false, true)`
   * when it missed its deadline (slow, not broken; it may still arrive and call `done(true)`).
   */
  fill(url: string, texture: T, done: (ok: boolean, late?: boolean) => void): void;
  /** A texture arrived: the scene has to be drawn again (it draws on demand under reduced motion). */
  arrived(): void;
  /** A required texture failed: the pack is unusable (contract: `pack-error`). */
  fatal(url: string): void;
  /** A texture missed its deadline: drawn without it for now (contract: `missing-art`). */
  late(url: string): void;
}

interface FixedItem<T> {
  texture: T;
  url: string;
  required: boolean;
  /** Settles when the picture arrived (null) or failed (the URL when required, else null); null until asked for. */
  load: Promise<string | null> | null;
  done: boolean;
}

/**
 * Fixed textures by URL and wrap mode, each loaded once. `ref` makes a texture without loading its picture (P4g: what
 * the warm-up compiles and what later steps show), `load` asks for pictures by key, `get` does both.
 */
export class FixedTextures<T> {
  private readonly items = new Map<string, FixedItem<T>>();
  private readonly loads: Promise<string | null>[] = [];
  private readonly hooks: FixedHooks<T>;
  private firstFailed: string | null = null;

  constructor(hooks: FixedHooks<T>) {
    this.hooks = hooks;
  }

  /** The key of a texture for `load` and `loaded`. */
  static key(url: string, clamp: readonly [boolean, boolean]): string {
    return `${url}|${clamp.join()}`;
  }

  get(url: string, clamp: readonly [boolean, boolean], required: boolean): T {
    const t = this.ref(url, clamp, required);
    void this.start(FixedTextures.key(url, clamp));
    return t;
  }

  /** The texture; its picture is loaded once `load` or `get` asks for it. */
  ref(url: string, clamp: readonly [boolean, boolean], required: boolean): T {
    const key = FixedTextures.key(url, clamp);
    let item = this.items.get(key);
    if (!item) {
      item = { texture: this.hooks.make(url, clamp), url, required, load: null, done: false };
      this.items.set(key, item);
    }
    return item.texture;
  }

  /** Asks for the pictures of these keys; the first required one that failed, else null. */
  async load(keys: Iterable<string>): Promise<string | null> {
    const waits: Promise<string | null>[] = [];
    for (const key of keys) {
      const w = this.start(key);
      if (w) waits.push(w);
    }
    const results = await Promise.all(waits);
    return results.find((u) => u !== null) ?? null;
  }

  /** Whether the pictures of these keys have all arrived or failed (a key never made counts as arrived). */
  loaded(keys: Iterable<string>): boolean {
    for (const key of keys) {
      const item = this.items.get(key);
      if (item && !item.done) return false;
    }
    return true;
  }

  private start(key: string): Promise<string | null> | null {
    const item = this.items.get(key);
    if (!item) return null;
    if (item.load) return item.load;
    let settle: (failed: string | null) => void = () => undefined;
    item.load = new Promise<string | null>((r) => { settle = r; });
    this.loads.push(item.load);
    const { url, required } = item;
    this.hooks.fill(url, item.texture, (ok, late = false) => {
      item.done = true;
      if (ok) {
        this.hooks.arrived();
      } else if (late) {
        this.hooks.late(url);
      } else if (required) {
        this.firstFailed ??= url;
        this.hooks.fatal(url);
      }
      settle(ok || late || !required ? null : url);
    });
    return item.load;
  }

  /** The first required URL that failed so far, without waiting (review m14). */
  get failed(): string | null {
    return this.firstFailed;
  }

  /** Waits for every load started so far; the first required URL that failed, else null. */
  async settled(): Promise<string | null> {
    const results = await Promise.all(this.loads);
    return results.find((u) => u !== null) ?? null;
  }

  all(): T[] {
    return [...this.items.values()].map((i) => i.texture);
  }
}

export interface CardHooks<T> {
  cache: TextureCache<T>;
  artUrl: (cardId: string) => string;
  /** Where a card's render may come from, in order (the pack, then the site's CDN); the next is asked when one fails. */
  renderUrls: (cardId: string, premium: number) => readonly string[];
  /** The pack has no art for these cards: not asked for. */
  artMissing: ReadonlySet<string>;
  /** Only request a portrait after a failed hand render if the pack can serve it locally. */
  hasLocalArt?(cardId: string): boolean;
  /** Null name while loading. Copy a portrait into the stand-in before the cache can evict it. */
  standIn(name: string | null, render: boolean, portrait?: T): T;
  nameOf(cardId: string): string;
  arrived(): void;
  missing(cardId: string): void;
  dispose(t: T): void;
}

/** Named stand-ins kept at most (cards without art); the least recently used one is disposed. */
export const STAND_IN_CAPACITY = 64;

/**
 * Card portraits and renders as the actors ask for them every frame: the loaded texture, the shared dark slot while
 * it loads, or the named stand-in when no source has it. URLs are built once per card.
 */
export class CardTextures<T> {
  private readonly hooks: CardHooks<T>;
  private readonly urls = new Map<string, string>();
  private readonly renderChains = new Map<string, readonly string[]>();
  private readonly named = new Map<string, T>();
  private readonly reported = new Set<string>();
  /** URLs loading whose arrival this object waits for, whoever started the load (preload, the first step). */
  private readonly watched = new Set<string>();
  private loading: { art: T | null; render: T | null } = { art: null, render: null };
  private closed = false;
  private held = false;

  constructor(hooks: CardHooks<T>) {
    this.hooks = hooks;
  }

  art(cardId: string): T {
    if (!cardId) return this.slot(false);
    if (this.hooks.artMissing.has(cardId) || !validCardId(cardId)) return this.missing(cardId, false);
    return this.texture(this.url('a', cardId, this.hooks.artUrl), cardId, false);
  }

  render(cardId: string, premium = 0): T {
    if (!cardId) return this.slot(true);
    if (!validCardId(cardId)) return this.missing(cardId, true);
    const chain = this.chain(cardId, premium);
    const url = chain.find((u) => !this.hooks.cache.hasFailed(u));
    if (url === undefined) return this.missing(cardId, true);
    return this.texture(url, cardId, true, url === chain[chain.length - 1]);
  }

  /** No source has the card's render, or there is none to ask (a language without public renders). */
  renderFailed(cardId: string, premium: number): boolean {
    return validCardId(cardId) && this.chain(cardId, premium).every((url) => this.hooks.cache.hasFailed(url));
  }

  private chain(cardId: string, premium: number): readonly string[] {
    const key = `${cardId}|${String(premium)}`;
    let chain = this.renderChains.get(key);
    if (chain === undefined) this.renderChains.set(key, (chain = this.hooks.renderUrls(cardId, premium)));
    return chain;
  }

  /**
   * While held (a drag along the timeline shows a step a frame), a picture not asked for yet is not asked for: the
   * dark slot stays until the drag rests and the scene draws again (P4g, R6 finding 6).
   */
  hold(on: boolean): void {
    if (on === this.held) return;
    this.held = on;
    if (!on && !this.closed) this.hooks.arrived();
  }

  /** Named stand-ins alive now (bounded by `STAND_IN_CAPACITY`). */
  get standIns(): number {
    return this.named.size;
  }

  dispose(): void {
    this.closed = true;
    for (const t of this.named.values()) this.hooks.dispose(t);
    this.named.clear();
    for (const t of [this.loading.art, this.loading.render]) if (t) this.hooks.dispose(t);
    this.loading = { art: null, render: null };
  }

  private url(kind: string, cardId: string, make: (id: string) => string): string {
    const key = `${kind}|${cardId}`;
    let u = this.urls.get(key);
    if (u === undefined) this.urls.set(key, (u = make(cardId)));
    return u;
  }

  /** `last`: no other source follows, so a failed load gives the stand-in; otherwise the next frame asks the next. */
  private texture(url: string, cardId: string, render: boolean, last = true): T {
    const { cache } = this.hooks;
    if (cache.hasFailed(url)) return this.missing(cardId, render);
    const t = cache.peek(url);
    if (t) return t;
    this.watch(url, cardId, render, last);
    return this.slot(render);
  }

  /** Redraw even if the preload already started this request. A failed portrait must also clear the loading slot. */
  private watch(url: string, cardId: string, render: boolean, last: boolean): void {
    if (this.held || this.watched.has(url)) return;
    this.watched.add(url);
    void this.hooks.cache.get(url).then((x) => {
      this.watched.delete(url);
      if (this.closed) return;
      // missing() redraws on the first failure only. The hand and the board can share this portrait.
      if (x || !last || this.reported.has(cardId)) this.hooks.arrived();
      else this.missing(cardId, render);
    });
  }

  private slot(render: boolean): T {
    const key = render ? 'render' : 'art';
    let t = this.loading[key];
    if (!t) {
      t = this.hooks.standIn(null, render);
      this.loading[key] = t;
    }
    return t;
  }

  private missing(cardId: string, render: boolean): T {
    if (!this.reported.has(cardId)) {
      this.reported.add(cardId);
      this.hooks.missing(cardId);
      this.hooks.arrived();
    }
    const key = `${render ? 'r' : 'a'}|${cardId}`;
    let t = this.named.get(key);
    if (t) {
      this.named.delete(key);
    } else {
      let portrait: T | undefined;
      if (render && validCardId(cardId) && !this.hooks.artMissing.has(cardId) && this.hooks.hasLocalArt?.(cardId)) {
        const url = this.url('a', cardId, this.hooks.artUrl);
        const { cache } = this.hooks;
        if (!cache.hasFailed(url)) {
          portrait = cache.peek(url) ?? undefined;
          if (!portrait) {
            this.watch(url, cardId, true, true);
            return this.slot(true);
          }
        }
      }
      t = this.hooks.standIn(this.hooks.nameOf(cardId) || '?', render, portrait);
      while (this.named.size >= STAND_IN_CAPACITY) {
        const oldest = this.named.keys().next().value as string;
        const old = this.named.get(oldest);
        this.named.delete(oldest);
        if (old) this.hooks.dispose(old);
      }
    }
    this.named.set(key, t);
    return t;
  }
}

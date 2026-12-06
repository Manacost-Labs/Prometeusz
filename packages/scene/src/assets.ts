// Textures the scene asks for while it draws: the fixed ones of the tables and actors (required: a failure is
// fatal, `pack-error`) and the pack's flat images (optional: a failure is silent), and the card textures (portraits
// and renders) through the LRU cache. Loading is injected so all of it is tested without a browser.
import type { TextureCache } from './textures.ts';

export interface FixedHooks<T> {
  /** Starts a load: `done(true)` when the image arrived, `done(false)` when it failed. */
  make(url: string, clamp: readonly [boolean, boolean], done: (ok: boolean) => void): T;
  /** A texture arrived: the scene has to be drawn again (it draws on demand under reduced motion). */
  arrived(): void;
  /** A required texture failed: the pack is unusable (contract: `pack-error`). */
  fatal(url: string): void;
}

/** Fixed textures by URL and wrap mode, each loaded once. */
export class FixedTextures<T> {
  private readonly items = new Map<string, T>();
  private readonly loads: Promise<string | null>[] = [];
  private readonly hooks: FixedHooks<T>;

  constructor(hooks: FixedHooks<T>) {
    this.hooks = hooks;
  }

  get(url: string, clamp: readonly [boolean, boolean], required: boolean): T {
    const key = `${url}|${clamp.join()}`;
    let t = this.items.get(key);
    if (!t) {
      let settle: (failed: string | null) => void = () => undefined;
      this.loads.push(new Promise<string | null>((r) => { settle = r; }));
      t = this.hooks.make(url, clamp, (ok) => {
        if (ok) this.hooks.arrived();
        else if (required) this.hooks.fatal(url);
        settle(ok || !required ? null : url);
      });
      this.items.set(key, t);
    }
    return t;
  }

  /** Waits for every load started so far; the first required URL that failed, else null. */
  async settled(): Promise<string | null> {
    const results = await Promise.all(this.loads);
    return results.find((u) => u !== null) ?? null;
  }

  all(): IterableIterator<T> {
    return this.items.values();
  }
}

export interface CardHooks<T> {
  cache: TextureCache<T>;
  artUrl: (cardId: string) => string;
  renderUrl: (cardId: string) => string;
  /** The pack has no art for these cards: not asked for. */
  artMissing: ReadonlySet<string>;
  /** The stand-in: the dark slot, with the card's name when the art is missing (design.md §Э1), without while loading. */
  standIn(name: string | null, render: boolean): T;
  nameOf(cardId: string): string;
  arrived(): void;
  missing(cardId: string): void;
  dispose(t: T): void;
}

/** Named stand-ins kept at most (cards without art); the least recently used one is disposed. */
export const STAND_IN_CAPACITY = 64;

/**
 * Card portraits and renders as the actors ask for them every frame: the loaded texture, the shared dark slot while
 * it loads, or the named stand-in when it has none. URLs are built once per card.
 */
export class CardTextures<T> {
  private readonly hooks: CardHooks<T>;
  private readonly urls = new Map<string, string>();
  private readonly named = new Map<string, T>();
  private readonly reported = new Set<string>();
  private loading: { art: T | null; render: T | null } = { art: null, render: null };

  constructor(hooks: CardHooks<T>) {
    this.hooks = hooks;
  }

  art(cardId: string): T {
    if (!cardId) return this.slot(false);
    if (this.hooks.artMissing.has(cardId)) return this.missing(cardId, false);
    return this.texture(this.url('a', cardId, this.hooks.artUrl), cardId, false);
  }

  render(cardId: string): T {
    if (!cardId) return this.slot(true);
    return this.texture(this.url('r', cardId, this.hooks.renderUrl), cardId, true);
  }

  /** Named stand-ins alive now (bounded by `STAND_IN_CAPACITY`). */
  get standIns(): number {
    return this.named.size;
  }

  dispose(): void {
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

  private texture(url: string, cardId: string, render: boolean): T {
    const { cache } = this.hooks;
    if (cache.hasFailed(url)) return this.missing(cardId, render);
    const t = cache.peek(url);
    if (t) return t;
    if (!cache.has(url)) {
      void cache.get(url).then((x) => {
        if (x) this.hooks.arrived();
        else this.missing(cardId, render);
      });
    }
    return this.slot(render);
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
      t = this.hooks.standIn(this.hooks.nameOf(cardId), render);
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

// Card textures (portraits, card renders) by URL: at most `capacity` kept, the least recently used one evicted and
// disposed (AC14). Loading is injected, so the cache is tested without a browser (`test/textures.test.ts`).

export interface TextureSource<T> {
  load(url: string): Promise<T>;
  dispose(texture: T): void;
}

interface Entry<T> {
  promise: Promise<T | null>;
  value: T | null;
}

export class TextureCache<T> {
  /** Insertion order is use order: the first key is the least recently used. */
  private readonly entries = new Map<string, Entry<T>>();
  private readonly failed = new Set<string>();

  private readonly source: TextureSource<T>;
  readonly capacity: number;

  constructor(source: TextureSource<T>, capacity = 256) {
    this.source = source;
    this.capacity = capacity;
  }

  get size(): number {
    return this.entries.size;
  }

  /** URLs in use order, oldest first. */
  keys(): string[] {
    return [...this.entries.keys()];
  }

  has(url: string): boolean {
    return this.entries.has(url);
  }

  /** A URL whose load failed: not asked again. */
  hasFailed(url: string): boolean {
    return this.failed.has(url);
  }

  /** The texture if it has loaded; marks it as used. */
  peek(url: string): T | null {
    const e = this.entries.get(url);
    if (!e) return null;
    this.touch(url, e);
    return e.value;
  }

  /** Loads (once) and marks as used; resolves to null when the load fails. */
  get(url: string): Promise<T | null> {
    const e = this.entries.get(url);
    if (e) {
      this.touch(url, e);
      return e.promise;
    }
    if (this.failed.has(url)) return Promise.resolve(null);
    const entry: Entry<T> = { value: null, promise: Promise.resolve(null) };
    entry.promise = this.source.load(url).then(
      (t) => {
        if (this.entries.get(url) === entry) entry.value = t;
        else this.source.dispose(t);
        return t;
      },
      () => {
        this.failed.add(url);
        if (this.entries.get(url) === entry) this.entries.delete(url);
        return null;
      },
    );
    this.entries.set(url, entry);
    this.evict();
    return entry.promise;
  }

  /** Asks for textures ahead of time (the next steps' cards) without waiting for them. */
  preload(urls: Iterable<string>): void {
    for (const url of urls) {
      if (!this.entries.has(url) && !this.failed.has(url)) void this.get(url);
    }
  }

  clear(): void {
    for (const e of this.entries.values()) if (e.value) this.source.dispose(e.value);
    this.entries.clear();
  }

  private touch(url: string, e: Entry<T>): void {
    this.entries.delete(url);
    this.entries.set(url, e);
  }

  private evict(): void {
    while (this.entries.size > this.capacity) {
      const oldest = this.entries.keys().next().value as string;
      const e = this.entries.get(oldest);
      this.entries.delete(oldest);
      if (e?.value) this.source.dispose(e.value);
    }
  }
}

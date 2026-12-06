// The scene's events (contract "Сцена": `on('missing-art' | 'webgl-lost' | 'pack-error', cb)`). A `pack-error` that
// came before anyone subscribed is kept for the first subscriber (review m14): the player subscribes only after
// `createScene` resolved.

export type SceneEvent = 'missing-art' | 'webgl-lost' | 'pack-error';

export class SceneEvents {
  private readonly listeners = new Map<SceneEvent, Set<(detail: string) => void>>();
  private unheard: string | null = null;

  emit(event: SceneEvent, detail: string): void {
    const set = this.listeners.get(event);
    if (event === 'pack-error' && !set?.size) this.unheard ??= detail;
    for (const cb of set ?? []) cb(detail);
  }

  /** Subscribes; the first `pack-error` subscriber also gets, after a microtask, the one nobody heard. */
  on(event: SceneEvent, cb: (detail: string) => void): () => void {
    let set = this.listeners.get(event);
    if (!set) this.listeners.set(event, (set = new Set()));
    set.add(cb);
    if (event === 'pack-error' && this.unheard !== null) {
      const detail = this.unheard;
      this.unheard = null;
      queueMicrotask(() => { if (set.has(cb)) cb(detail); });
    }
    return () => set.delete(cb);
  }

  clear(): void {
    this.listeners.clear();
    this.unheard = null;
  }
}

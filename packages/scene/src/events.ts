// The scene's events (contract "Сцена": `on('missing-art' | 'webgl-lost' | 'pack-error' | 'waiting', cb)`). A
// `pack-error` that came before anyone subscribed is kept for the first subscriber (review m14): the player subscribes
// only after `createScene` resolved. `waiting`: `start` when a step waits for its textures, `end` when it no longer
// does (QA P4g Q2: the player shows its loading card past 300 ms).

export type SceneEvent = 'missing-art' | 'webgl-lost' | 'pack-error' | 'waiting';

function kept(event: SceneEvent, detail: string): boolean {
  return event === 'pack-error' || (event === 'missing-art' && detail.startsWith('particles:'));
}

export class SceneEvents {
  private readonly listeners = new Map<SceneEvent, Set<(detail: string) => void>>();
  /** The event nobody heard yet, by kind: a `pack-error`, a failure of the particles (`missing-art` `particles: …`). */
  private readonly unheard = new Map<SceneEvent, string>();

  emit(event: SceneEvent, detail: string): void {
    const set = this.listeners.get(event);
    if (kept(event, detail) && !set?.size) this.unheard.set(event, this.unheard.get(event) ?? detail);
    for (const cb of set ?? []) cb(detail);
  }

  /** Subscribes; the first `pack-error` subscriber also gets, after a microtask, the one nobody heard. */
  on(event: SceneEvent, cb: (detail: string) => void): () => void {
    let set = this.listeners.get(event);
    if (!set) this.listeners.set(event, (set = new Set()));
    set.add(cb);
    const detail = this.unheard.get(event);
    if (detail !== undefined) {
      this.unheard.delete(event);
      queueMicrotask(() => { if (set.has(cb)) cb(detail); });
    }
    return () => set.delete(cb);
  }

  clear(): void {
    this.listeners.clear();
    this.unheard.clear();
  }
}

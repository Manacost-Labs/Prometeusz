// The moment of the played steps a frame shows, for what goes on past a step's own tracks: the gold's coins, a table's
// light after its turn, the shakes. A pure function of the steps and the clock, as the effects are (`playingAt`): the
// same moment looks the same however it was reached, and a still step has none of it (its snapshot).
import type { Timeline } from '../choreo.ts';
import type { FxAt, FxClock } from '../fx/index.ts';
import type { GlobalProp } from '../model.ts';

export interface Moment {
  readonly clock: FxClock;
  readonly steps: { timeline(i: number): Timeline; duration(i: number): number };
  /** The effects playing in the frame: the first `count` of `effects`. */
  readonly effects: readonly FxAt[];
  readonly count: number;
}

/** A change of a field of the scene, `since` ms (x1) before the frame. */
export interface Change<T> { readonly from: T; readonly to: T; readonly since: number }

/** The changes of `prop` less than `within` ms before the moment, over the steps played right on to it; the latest first. */
export function changesOf<T>(m: Pick<Moment, 'clock' | 'steps'> | null, prop: GlobalProp, within: number): Change<T>[] {
  const out: Change<T>[] = [];
  if (!m) return out;
  let at = m.clock.t;
  for (let i = m.clock.step; i >= Math.max(m.clock.from, 0); i--) {
    if (i < m.clock.step) {
      const duration = m.steps.duration(i);
      if (at > within) break;
      at += duration;
    }
    for (const tr of m.steps.timeline(i).tracks) {
      const since = at - tr.start;
      if (tr.key === '' && tr.prop === prop && since >= 0 && since < within) out.push({ from: tr.from as T, to: tr.to as T, since });
    }
  }
  return out.sort((a, b) => a.since - b.since);
}

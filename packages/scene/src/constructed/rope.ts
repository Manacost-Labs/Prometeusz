// The rope of a Constructed turn: how much of it has burnt at each moment of a step. Logic alone: the pack has no rope
// yet, nothing draws it. The file has the turn's clock (`CnFrame.rope` as the step began, a `rope` change where the rope
// lit and ahead of each next step); what is drawn at a moment is a function of the step and the time, so a step played
// backwards or sought into is the same.
import { ropeBurns, ROPE_SECONDS, type CnRope, type CnStep } from '@hearthpulse/hpr';

/** The rope at a moment of a step: the share burnt, 0 as it lights to 1 at the turn's limit; null: no rope. */
export interface RopeKey { at: number; burnt: number | null }

/** The share burnt by the turn's clock. A turn shorter than the rope starts with a part of it gone. */
export function ropeBurnt(rope: CnRope): number | null {
  if (!ropeBurns(rope)) return null;
  return Math.min(1, Math.max(0, 1 - (rope.limit - rope.elapsed) / ROPE_SECONDS));
}

/**
 * The rope's keys over a step of `duration` ms, the first at 0. The file orders the changes and does not time them: a
 * `rope` change stands as far into the step as the share of the step's other changes ahead of it (допущение), so the one
 * ahead of the next step is at the end, where that step's own `rope` goes on from it.
 */
export function ropeKeys(step: Pick<CnStep, 'frame' | 'changes'>, duration: number): readonly RopeKey[] {
  const { rope } = step.frame;
  const keys: RopeKey[] = [{ at: 0, burnt: rope ? ropeBurnt(rope) : null }];
  const all = step.changes.filter((c) => c.kind !== 'rope').length;
  const ropes = step.changes.length - all;
  let others = 0, n = 0;
  for (const c of step.changes) {
    if (c.kind !== 'rope') {
      others++;
      continue;
    }
    n++;
    // A step with nothing but the rope: its changes lie evenly, the last at the end.
    const share = all > 0 ? others / all : ropes > 1 ? (n - 1) / (ropes - 1) : 1;
    keys.push({ at: share * duration, burnt: ropeBurnt(c) });
  }
  return keys;
}

/**
 * The share burnt at `t` ms: it burns evenly from one key to the next. A rope that lights, goes out or gets time back
 * does so at its key.
 */
export function ropeAt(keys: readonly RopeKey[], t: number): number | null {
  let a = keys[0];
  for (const b of keys) {
    if (b.at <= t) {
      a = b;
      continue;
    }
    if (!a || a.burnt === null || b.burnt === null || b.burnt <= a.burnt) break;
    return a.burnt + ((b.burnt - a.burnt) * (Math.max(t, 0) - a.at)) / (b.at - a.at);
  }
  return a?.burnt ?? null;
}

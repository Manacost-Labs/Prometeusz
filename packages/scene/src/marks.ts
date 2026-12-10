import type { Timeline } from './choreo.ts';

// Our step marks (design.md §П3): not the game's, drawn over the scene on pause and under reduced motion, off by
// default. Built from the step's actor and target and the hits of its timeline.

export type Mark =
  | { kind: 'actor'; key: string }
  | { kind: 'target'; key: string; attack: boolean }
  | { kind: 'arrow'; from: string; to: string; attack: boolean }
  | { kind: 'damage'; key: string; value: number };

/** A step of either kind: its kind, actor and target. */
export interface MarkedStep {
  frame: { kind: string; actor?: { id: number }; target?: { id: number } };
}

export function marks(step: MarkedStep, tl: Timeline): Mark[] {
  const out: Mark[] = [];
  const exists = (key: string): boolean => key in tl.next.objects || key in tl.prev.objects;
  const { frame } = step;
  const attack = frame.kind === 'Attack';
  const actor = frame.actor ? `c${frame.actor.id}` : null;
  const target = frame.target ? `c${frame.target.id}` : null;
  if (actor && exists(actor)) out.push({ kind: 'actor', key: actor });
  if (target && exists(target) && target !== actor) {
    out.push({ kind: 'target', key: target, attack });
    if (actor && exists(actor)) out.push({ kind: 'arrow', from: actor, to: target, attack });
  }
  for (const tr of tl.tracks) {
    if (tr.lane === 'damage' && tr.prop === 'splatValue' && typeof tr.to === 'number' && tr.to > 0) {
      out.push({ kind: 'damage', key: tr.key, value: tr.to });
    }
  }
  return out;
}

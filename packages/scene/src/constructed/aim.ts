// What a play, a hero power or a location was aimed at (`P n t`, `U n t`; docs/hpr.md `playDetails`): the arrow and the
// target's ring drawn over the scene while the step plays, up to its impact, with the marks of `../marks.ts`. A step
// without a target (none recorded, a card back) has no aim.
import type { CnFrame } from '@hearthpulse/hpr';
import type { Aim } from '../choreo.ts';
import type { Mark } from '../marks.ts';
import type { SceneState } from '../model.ts';

/** The arrow's fade in and out (ms at x1). */
export const AIM_FADE = 120;

/** The key of the card aimed at, when the table has it. */
export function aimTarget(frame: CnFrame, prev: SceneState, next: SceneState): string | null {
  if (frame.kind !== 'Play' && frame.kind !== 'HeroPower' && frame.kind !== 'Use') return null;
  if (!frame.target || frame.target.cardId === '') return null;
  const key = `c${String(frame.target.id)}`;
  return key in prev.objects || key in next.objects ? key : null;
}

/**
 * Where the arrow starts: the card itself when it stands on the table (a minion's battlecry, a hero power, a location),
 * else the hero who played it (a spell never lies on the table).
 */
export function aimSource(frame: CnFrame, prev: SceneState, next: SceneState): string | null {
  const actor = frame.actor ? `c${String(frame.actor.id)}` : '';
  for (const s of [next, prev]) {
    const o = s.objects[actor];
    if (o && o.kind !== 'hand' && o.kind !== 'choice') return actor;
  }
  const hero = Object.values(prev.objects).find((o) => o.kind === 'hero' && o.side === frame.by);
  return hero?.key ?? null;
}

/**
 * The step's aim shown from `start` to `end`; null without a target. A play at its own source has only the ring. It is
 * drawn as an attack's marks are, a red arrow and crosshairs: the client's own target arrow is red whatever the play.
 */
export function aimOf(frame: CnFrame, prev: SceneState, next: SceneState, start: number, end: number): Aim | null {
  const to = aimTarget(frame, prev, next);
  if (to === null) return null;
  const from = aimSource(frame, prev, next);
  const list: Mark[] = [{ kind: 'target', key: to, attack: true }];
  if (from !== null && from !== to) list.push({ kind: 'arrow', from, to, attack: true });
  return { marks: list, start, end };
}

/** The aim's opacity `t` ms into its step: 0 outside of it. */
export function aimAlpha(aim: Aim | undefined, t: number): number {
  if (!aim || t < aim.start || t >= aim.end) return 0;
  return Math.min(1, (t - aim.start) / AIM_FADE, (aim.end - t) / AIM_FADE);
}

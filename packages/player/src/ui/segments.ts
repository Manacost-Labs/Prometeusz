import type { BgFrame, Phase } from '@hearthpulse/hpr';
import type { Texts } from '../i18n/index.ts';
import { of, type NameOf } from './caption.ts';

// The timeline's spans, as on the app's match page (MatchPage.BuildBattlegroundsSpans): the hero choice, each tavern
// by turn, each combat with its result, the end.

export interface Segment {
  first: number;
  last: number;
  phase: Phase;
  turn: number;
  /** A combat's result; none when the combat has no end (a cut-off recording). */
  result?: 'WIN' | 'LOSS' | 'TIE';
  /** The tavern's turn number; empty for the others. */
  label: string;
  /** The span's tooltip, the app's `Match.Bg.Span.*`. */
  tooltip: string;
}

export function segmentsOf(frames: readonly BgFrame[], t: Texts, name: NameOf): Segment[] {
  const segments: Segment[] = [];
  let first = 0;
  for (let i = 1; i <= frames.length; i++) {
    const head = frames[first];
    const next = frames[i];
    if (head === undefined) break;
    if (next !== undefined && next.phase === head.phase && next.turn === head.turn) continue;

    const last = frames[i - 1] ?? head;
    const span = frames.slice(first, i);
    const opponent = span.flatMap(f => of(f, 'O', 'PLAY', 'HERO')).at(0);
    const hero = opponent ? name(opponent.cardId) : t.t('Match.Opponent');
    const result = head.phase === 'Combat' && last.kind === 'CombatEnd' ? last.result ?? 'TIE' : undefined;
    segments.push({
      first: head.index,
      last: last.index,
      phase: head.phase,
      turn: head.turn,
      ...(result && { result }),
      label: head.phase === 'Shop' ? String(head.turn) : '',
      tooltip: tooltipOf(head, last, result, hero, t),
    });
    first = i;
  }

  return segments;
}

function tooltipOf(head: BgFrame, last: BgFrame, result: Segment['result'], hero: string, t: Texts): string {
  switch (head.phase) {
    case 'Shop': return t.t('Match.Bg.Span.Shop', head.turn, last.tier);
    case 'Combat': return combatTooltip(head, last, result, hero, t);
    case 'End': return t.t('Match.Bg.Action.End', t.place(last.place));
    case 'Start': return t.t('Match.Bg.Title.Start');
  }
}

function combatTooltip(head: BgFrame, last: BgFrame, result: Segment['result'], hero: string, t: Texts): string {
  switch (result) {
    case undefined: return t.t('Match.Bg.Span.Combat', head.turn, hero);
    case 'WIN': return t.t('Match.Bg.Span.CombatWon', head.turn, hero, last.dealt);
    case 'LOSS': return t.t('Match.Bg.Span.CombatLost', head.turn, hero, last.taken);
    case 'TIE': return t.t('Match.Bg.Span.CombatTie', head.turn, hero);
  }
}

/**
 * The timeline's value for a screen reader: the step, and on any step of a combat with a result that result too
 * («Ход 3 · бой против: … · поражение, урон по вам 5»), so it is not carried by colour alone (design.md §П2).
 */
export function timelineValueText(spoken: string, segments: readonly Segment[], step: number): string {
  const segment = segments[segmentAt(segments, step)];
  return segment?.phase === 'Combat' && segment.result ? `${spoken}. ${segment.tooltip}` : spoken;
}

export function segmentAt(segments: readonly Segment[], step: number): number {
  const i = segments.findIndex(s => step >= s.first && step <= s.last);
  return i < 0 ? 0 : i;
}

/**
 * Ctrl+←/→: the first step of the segment before or after the current one; past the last segment the last step,
 * before the first the first step.
 */
export function segmentTarget(segments: readonly Segment[], step: number, direction: -1 | 1, lastStep: number): number {
  const at = segmentAt(segments, step) + direction;
  if (at < 0) return 0;
  return segments[at]?.first ?? lastStep;
}

import type { BgFrame, Phase } from '@hearthpulse/hpr';
import type { Texts } from '../i18n/index.ts';
import type { ReadyTurn } from '../app-query.ts';
import { of, type NameOf } from './caption.ts';

// The timeline's spans, as on the app's match page (MatchPage.BuildBattlegroundsSpans): the hero choice, each tavern
// by turn, each combat with its result, the end. Over them: the turns (a tavern and its combat) and the eliminations.

/** A Battlegrounds phase, or a stretch of a Constructed game (P4r): the mulligan, a side's turn, the end. */
export type SegmentPhase = Phase | 'Mulligan' | 'Turn';

export interface Segment {
  first: number;
  last: number;
  phase: SegmentPhase;
  turn: number;
  /** Constructed: whose turn (`L` ours). */
  side?: 'L' | 'O';
  /** Constructed: the cards the side played in its turn, by name (a card back: «карта»). */
  played?: string[];
  /** A combat's result; none when the combat has no end (a cut-off recording). */
  result?: 'WIN' | 'LOSS' | 'TIE';
  /** The tavern's turn number; empty for the others. */
  label: string;
  /** The span's tooltip, the app's `Match.Bg.Span.*`. */
  tooltip: string;
  /**
   * The opponent's hero of the turn's combat; a tavern takes it from its turn's combat, as the game shows the next
   * opponent in the tavern (design.md, «Скрытая информация», decision of 06.12).
   */
  opponent?: string;
  /** Our health and armor on the leaderboard at the combat's last step. */
  health?: { health: number; armor: number };
  /** A tavern's tier at its last step. */
  tier?: number;
  /** The end's place. */
  place?: number;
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
    const me = last.leaderboard.find(l => l.local);
    segments.push({
      first: head.index,
      last: last.index,
      phase: head.phase,
      turn: head.turn,
      ...(result && { result }),
      label: head.phase === 'Shop' ? String(head.turn) : '',
      tooltip: tooltipOf(head, last, result, hero, t),
      ...(head.phase === 'Combat' && opponent && { opponent: hero }),
      ...(head.phase === 'Combat' && result && me && { health: { health: me.health, armor: me.armor } }),
      ...(head.phase === 'Shop' && { tier: last.tier }),
      ...(head.phase === 'End' && { place: last.place }),
    });
    first = i;
  }

  // A tavern's opponent is the one of its turn's combat (the segment right after it).
  for (const [i, s] of segments.entries()) {
    const combat = segments[i + 1];
    if (s.phase === 'Shop' && combat?.phase === 'Combat' && combat.turn === s.turn && combat.opponent) {
      s.opponent = combat.opponent;
    }
  }

  return segments;
}

/** The look of a span or a list item: a phase, a combat by its result ('open' without one), a Constructed turn by side. */
export function kindOf(segment: Segment): string {
  if (segment.phase === 'Mulligan') return 'start';
  if (segment.phase === 'Turn') return segment.side === 'O' ? 'theirs' : 'ours';
  if (segment.phase !== 'Combat') return segment.phase.toLowerCase();
  const result: Record<string, string> = { WIN: 'won', LOSS: 'lost', TIE: 'tie' };
  return segment.result ? result[segment.result] ?? 'open' : 'open';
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

/** A turn: its tavern and its combat; the hero choice and the end are turns of their own. */
export interface Turn {
  kind: 'start' | 'turn' | 'end';
  turn: number;
  first: number;
  last: number;
  segments: Segment[];
}

export function turnsOf(segments: readonly Segment[]): Turn[] {
  const turns: Turn[] = [];
  for (const segment of segments) {
    const kind = segment.phase === 'Start' || segment.phase === 'Mulligan' ? 'start' : segment.phase === 'End' ? 'end' : 'turn';
    const open = turns.at(-1);
    if (open && open.kind === kind && open.turn === segment.turn) {
      open.last = segment.last;
      open.segments.push(segment);
    } else {
      turns.push({ kind, turn: segment.turn, first: segment.first, last: segment.last, segments: [segment] });
    }
  }

  return turns;
}

export function turnAt(turns: readonly Turn[], step: number): number {
  const i = turns.findIndex(s => step >= s.first && step <= s.last);
  return i < 0 ? 0 : i;
}

/**
 * Shift+←/→ (the ‹ › of the turn): back goes to the start of the current turn, or from there to the turn before, as a
 * player's "previous chapter"; forward goes to the next turn's start, past the last one the last step.
 */
export function turnTarget(turns: readonly Turn[], step: number, direction: -1 | 1, lastStep: number): number {
  const at = turnAt(turns, step);
  const turn = turns[at];
  if (direction < 0) {
    if (turn && step > turn.first) return turn.first;
    return turns[at - 1]?.first ?? 0;
  }

  return turns[at + 1]?.first ?? lastStep;
}

/** "Ход 4 · Бой · соперник: …": where the step is, the line of the turn navigator. */
export function whereOf(segment: Segment | undefined, t: Texts, short: boolean): string {
  if (!segment) return '';
  switch (segment.phase) {
    case 'Start': return t.t('Player.Phase.Start');
    case 'Mulligan': return t.t('Player.Phase.Mulligan');
    case 'Turn': return t.t('Player.Where.Turn', segment.turn, t.t(segment.side === 'O' ? 'Player.Cn.Theirs' : 'Player.Cn.Yours'));
    case 'End':
      if (segment.place === undefined) return t.t('Player.Where.CnEnd', t.t(resultKey(segment.result)));
      return t.t('Player.Where.End', t.place(segment.place));
    case 'Shop':
    case 'Combat': {
      const phase = t.t(segment.phase === 'Shop' ? 'Player.Phase.Shop' : 'Player.Phase.Combat');
      return !short && segment.opponent
        ? t.t('Player.Where.Against', segment.turn, phase, segment.opponent)
        : t.t('Player.Where.Turn', segment.turn, phase);
    }
  }
}

/** The shortest line of where the step is, for a panel with almost no room: "Ход 5", or the phase's one word. */
export function whereTinyOf(segment: Segment | undefined, t: Texts): string {
  if (!segment) return '';
  switch (segment.phase) {
    case 'Start': return t.t('Player.Phase.Start');
    case 'Mulligan': return t.t('Player.Phase.Mulligan');
    case 'End': return t.t('Player.Phase.End');
    case 'Turn':
    case 'Shop':
    case 'Combat': return t.t('Player.Turns.Turn', segment.turn);
  }
}

/** The word of a result: a combat's, or a Constructed game's at its end. */
export function resultKey(result: Segment['result']): 'Match.Action.Won' | 'Match.Action.Lost' | 'Match.Action.Tied' {
  return result === 'WIN' ? 'Match.Action.Won' : result === 'LOSS' ? 'Match.Action.Lost' : 'Match.Action.Tied';
}

/** Heroes the leaderboard shows dead from this step on (an elimination, as the game shows it). */
export interface Elimination {
  step: number;
  heroes: string[];
}

/** Our own hero is named as ours: «Гафф из оазиса (вы)». */
export function eliminationsOf(frames: readonly BgFrame[], name: NameOf, t: Texts): Elimination[] {
  const out: Elimination[] = [];
  // By hero: a row's slot follows the places and changes during the game.
  let dead = new Set<string>();
  for (const f of frames) {
    // A step before the leaderboard is known says nothing about who is out.
    if (f.leaderboard.length === 0) continue;
    const now = new Set(f.leaderboard.filter(l => l.dead).map(l => l.heroCardId));
    const heroes = f.leaderboard.filter(l => l.dead && !dead.has(l.heroCardId))
      .map(l => (l.local ? t.t('Player.Turns.You', name(l.heroCardId)) : name(l.heroCardId)));
    if (heroes.length > 0) out.push({ step: f.index, heroes });
    dead = now;
  }

  return out;
}

/**
 * The turns as the host's own turn scale needs them (`hp-replay-ready`). Battlegrounds: a tavern and its combat, with
 * the combat's result. Constructed: each side's turn on its own, with whose it is.
 */
export function readyTurnsOf(turns: readonly Turn[], constructed: boolean): ReadyTurn[] {
  if (constructed) {
    return turns.flatMap(t => t.segments.map(s => ({
      turn: t.turn, firstStep: s.first, lastStep: s.last, kind: t.kind,
      side: t.kind === 'turn' && s.side ? (s.side === 'O' ? 'opposing' as const : 'friendly' as const) : null,
    })));
  }
  return turns.map(t => {
    const combat = t.segments.find(s => s.phase === 'Combat');
    return {
      turn: t.turn, firstStep: t.first, lastStep: t.last, kind: t.kind, side: null,
      ...(combat && { combatStep: combat.first }), ...(combat?.result && { result: combat.result }),
    };
  });
}

import type { BgCard, BgFrame, Side } from '@hearthpulse/hpr';
import type { Texts } from '../i18n/index.ts';

// What a step says, built as the app's match page builds it (MatchPage.Battlegrounds: BgTitle, BgAction, BgDetail),
// with the app's strings.

export type NameOf = (cardId: string) => string;

/** Names in the interface language from the pack, then the site's (Russian) names, then "Unknown card". */
export function nameResolver(t: Texts, packNames: Record<string, string>, siteNames: Record<string, string>): NameOf {
  return cardId => own(packNames, cardId) ?? own(siteNames, cardId) ?? t.t('Player.Card.Unknown');
}

/** A string the table itself holds: not `toString` of Object, not a value of another type from the site's JSON. */
function own(table: Record<string, unknown>, key: string): string | undefined {
  const value = Object.hasOwn(table, key) ? table[key] : undefined;
  return typeof value === 'string' ? value : undefined;
}

export interface Caption {
  /**
   * "Ход 7 · таверна · Вы купили: Мурлок-налётчик. Вы: здоровье 28, броня 5" — the board told in words (the name of its
   * canvas): the moment, what happened in it, the heroes' health.
   */
  line: string;
  /**
   * "Вы купили: Мурлок-налётчик" — the action and its detail, beside the turn navigator that names turn, phase and the
   * combat's opponent: a combat's start says only "Начало боя", not the opponent again (P4q).
   */
  action: string;
  /** The same beside the narrow navigator ("Ход 4 · Бой", no opponent): a combat's start names the opponent. */
  actionNarrow: string;
  /** "Шаг 34 / 368 · ход 7". */
  position: string;
  /** "Шаг 34 / 368": the position beside the turn navigator, which carries the turn. */
  stepPosition: string;
  /** "34 / 368". */
  positionShort: string;
  /** "Шаг 34 из 368, ход 7. Таверна · …" — the screen reader's sentence. */
  spoken: string;
  /** "Ход 7, таверна, шаг 34 из 368" — the timeline's value: where the step is, without what happens in it. */
  place: string;
}

/** A hero's health for the board's description; null for a hero not seen on this step. */
export interface Vitals { health: number; armor: number }

/** The description of the board: the moment and the action, then ours and the opponent's health. */
export function boardLine(moment: string, ours: Vitals | null | undefined, theirs: Vitals | null | undefined, t: Texts): string {
  const told = (who: 'Player.Scene.You' | 'Match.Opponent', hero: Vitals | null | undefined): string[] => {
    if (!hero) return [];
    const health = Math.max(hero.health, 0);
    return [hero.armor > 0 ? t.t('Player.Scene.HealthArmor', t.t(who), health, hero.armor) : t.t('Player.Scene.Health', t.t(who), health)];
  };
  return [moment, ...told('Player.Scene.You', ours), ...told('Match.Opponent', theirs)].join('. ');
}

/** The timeline's value: "Ход 9, ваш ход, шаг 12 из 26"; without a turn "Муллиган, шаг 2 из 26". */
export function placeOf(turn: number, phase: string, step: number, count: number, t: Texts): string {
  return turn > 0 ? t.t('Player.Timeline.At', turn, phase, step, count) : t.t('Player.Timeline.AtNoTurn', phase, step, count);
}

export function captionOf(frame: BgFrame, count: number, t: Texts, name: NameOf): Caption {
  const action = actionOf(frame, t, name);
  const detail = detailOf(frame, t, name);
  const join = (...parts: string[]): string => parts.filter(p => p.length > 0).join(' · ');
  const said = join(t.t(phaseKey(frame)), action, detail);
  const n = frame.index + 1;
  const withTurn = frame.turn > 0;
  const inTurn = frame.phase === 'Shop' || frame.phase === 'Combat';
  return {
    line: boardLine(join(titleOf(frame, t), action, detail), frame.leaderboard.find(l => l.local) ?? of(frame, 'L', 'PLAY', 'HERO').at(-1),
      frame.phase === 'Combat' ? of(frame, 'O', 'PLAY', 'HERO').at(-1) : null, t),
    action: join(frame.kind === 'CombatStart' ? t.t('Player.Caption.CombatStart') : action, detail),
    actionNarrow: join(action, detail),
    stepPosition: t.t('Player.PositionNoTurn', n, count),
    position: withTurn ? t.t('Player.Position', n, count, frame.turn) : t.t('Player.PositionNoTurn', n, count),
    positionShort: t.t('Player.PositionShort', n, count),
    spoken: withTurn ? t.t('Player.PositionSpoken', n, count, frame.turn, said) : t.t('Player.PositionSpokenNoTurn', n, count, said),
    place: placeOf(inTurn ? frame.turn : 0, inTurn ? t.t(`Player.Timeline.${frame.phase as 'Shop' | 'Combat'}`) : t.t(phaseKey(frame)), n, count, t),
  };
}

function phaseKey(frame: BgFrame): 'Player.Phase.Start' | 'Player.Phase.Shop' | 'Player.Phase.Combat' | 'Player.Phase.End' {
  return `Player.Phase.${frame.phase}`;
}

function titleOf(frame: BgFrame, t: Texts): string {
  switch (frame.phase) {
    case 'Shop': return t.t('Match.Bg.Title.Shop', frame.turn);
    case 'Combat': return t.t('Match.Bg.Title.Combat', frame.turn);
    case 'End': return t.t('Match.Bg.Title.End');
    case 'Start': return t.t('Match.Bg.Title.Start');
  }
}

/** One line for a step: "You bought Alleycat", "Combat against Reno". */
export function actionOf(f: BgFrame, t: Texts, name: NameOf): string {
  const actor = f.actor ? name(f.actor.cardId) : '';
  const aimed = f.target ? t.t('Match.Action.Target', actor, name(f.target.cardId)) : actor;
  switch (f.kind) {
    case 'Choice':
      return f.choice && f.choice.picked.length > 0
        ? t.t('Match.Action.Picked', f.choice.picked.map(name).join(', '))
        : t.t('Match.Action.Offered');
    case 'TurnStart': return t.t('Match.Bg.Action.TavernOpens');
    case 'Buy': return t.t('Match.Bg.Action.Buy', actor);
    case 'Pass': return f.actor ? t.t('Player.Duos.Pass', actor) : t.t('Player.Duos.PassUnknown');
    case 'Receive': return f.actor ? t.t('Player.Duos.Receive', actor) : t.t('Player.Duos.ReceiveUnknown');
    case 'Sell': return t.t('Match.Bg.Action.Sell', actor);
    case 'Play': return t.t('Match.Action.YouPlayed', aimed);
    case 'HeroPower':
    case 'Use': return t.t('Match.Action.YouUsed', aimed);
    case 'Refresh': return t.t('Match.Bg.Action.Refresh');
    case 'Upgrade': return t.t('Match.Bg.Action.Upgrade', f.tier);
    case 'Freeze':
      return t.t(of(f, 'B').some(c => c.frozen) ? 'Match.Bg.Action.Freeze' : 'Match.Bg.Action.Unfreeze');
    case 'Move': return t.t('Match.Bg.Action.Move', actor);
    case 'Trigger': return t.t('Match.Bg.Action.Trigger', actor);
    case 'CombatStart': {
      const hero = of(f, 'O', 'PLAY', 'HERO').at(-1);
      return t.t('Match.Bg.Action.CombatStart', hero ? name(hero.cardId) : t.t('Match.Opponent'));
    }
    case 'Attack':
      return f.target ? t.t('Match.Action.Attacked', actor, name(f.target.cardId)) : t.t('Match.Action.AttackedNoTarget', actor);
    case 'Deaths':
      return t.t('Match.Bg.Action.Deaths', f.cards.filter(c => c.dying).map(c => name(c.cardId)).join(', '));
    case 'CombatEnd':
      return t.t(f.result === 'WIN' ? 'Match.Action.Won' : f.result === 'LOSS' ? 'Match.Action.Lost' : 'Match.Action.Tied');
    case 'End': return t.t('Match.Bg.Action.End', t.place(f.place));
    case 'Start': return '';
  }
}

/** What else the step tells: the combat's damage, a move's slots, the options not picked. */
function detailOf(f: BgFrame, t: Texts, name: NameOf): string {
  if (f.kind === 'CombatEnd' && f.result === 'WIN' && f.dealt > 0) return t.t('Match.Bg.Detail.Dealt', f.dealt);
  if (f.kind === 'CombatEnd' && f.result === 'LOSS' && f.taken > 0) return t.t('Match.Bg.Detail.Taken', f.taken);
  if (f.kind === 'Move' && f.movedFrom > 0 && f.actor && f.actor.position !== f.movedFrom) {
    return t.t('Match.Bg.Detail.Position', f.movedFrom, f.actor.position);
  }

  if (f.kind === 'Choice' && f.choice && f.choice.picked.length > 0) {
    const others = [...f.choice.options];
    for (const picked of f.choice.picked) {
      const i = others.indexOf(picked);
      if (i >= 0) others.splice(i, 1);
    }

    if (others.length > 0) return t.t('Match.Detail.Over', others.map(name).join(', '));
  }

  return '';
}

/** The step's cards of one side and zone (and card types), left to right. */
export function of(f: BgFrame, side: Side, zone?: string, ...types: string[]): BgCard[] {
  return f.cards
    .filter(c => c.side === side && (zone === undefined || c.zone === zone) && (types.length === 0 || types.includes(c.type)))
    .sort((a, b) => a.position - b.position || a.id - b.id);
}

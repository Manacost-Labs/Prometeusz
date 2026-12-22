import type { CnCard, CnFrame, CnReplay, CnResult, CnSide } from '@hearthpulse/hpr';
import type { TextKey, Texts } from '../i18n/index.ts';
import { boardLine, placeOf, type Caption, type NameOf } from './caption.ts';
import type { Segment } from './segments.ts';

// A Constructed game in the player (P4r): its timeline's spans (the mulligan, each side's turn, the end), what each step
// says, and the match line (mode and format). Only what the file holds as the player saw it: the opponent's card backs
// are "a card", never a name.

const join = (...parts: string[]): string => parts.filter(p => p.length > 0).join(' · ');

/** A Constructed result as a combat's (the timeline's colours). */
export function resultOf(result: CnResult | undefined): Segment['result'] {
  return result === 'WON' ? 'WIN' : result === 'LOST' || result === 'CONCEDED' ? 'LOSS' : 'TIE';
}

/** The name of a card shown, a card back as "a card". */
function nameOf(card: CnCard | undefined, t: Texts, name: NameOf): string {
  if (!card) return '';
  return card.cardId === '' ? t.t('Player.Cn.Card') : name(card.cardId);
}

/** The spans: the mulligan (the game's start with it), each side's turn from its start, the end. */
export function segmentsOfConstructed(frames: readonly CnFrame[], t: Texts, name: NameOf): Segment[] {
  const segments: Segment[] = [];
  const keyOf = (f: CnFrame): string => (f.kind === 'End' ? 'end' : f.mulligan ? 'mulligan' : `${String(f.turn)}:${f.active ?? ''}`);
  let first = 0;
  for (let i = 1; i <= frames.length; i++) {
    const head = frames[first];
    if (head === undefined) break;
    const next = frames[i];
    if (next !== undefined && keyOf(next) === keyOf(head)) continue;
    const last = frames[i - 1] ?? head;
    const span = frames.slice(first, i);
    if (head.kind === 'End') {
      const result = resultOf(head.result);
      segments.push({ first: head.index, last: last.index, phase: 'End', turn: head.playerTurn, ...(result && { result }), label: '',
        tooltip: t.t('Player.Where.CnEnd', t.t(endKey(head.result))) });
    } else if (head.mulligan) {
      segments.push({ first: head.index, last: last.index, phase: 'Mulligan', turn: 0, label: '', tooltip: t.t('Player.Phase.Mulligan') });
    } else {
      const side = head.active === 'O' ? 'O' : 'L';
      const played = span.filter(f => f.kind === 'Play' && f.by === side && f.actor).map(f => nameOf(f.actor, t, name));
      const who = t.t(side === 'O' ? 'Player.Cn.Theirs' : 'Player.Cn.Yours');
      segments.push({
        first: head.index, last: last.index, phase: 'Turn', turn: head.playerTurn, side, played,
        label: String(head.playerTurn),
        tooltip: join(t.t('Player.Where.Turn', head.playerTurn, who),
          played.length > 0 ? t.t('Player.Cn.Played', played.join(', ')) : t.t('Player.Cn.NothingPlayed')),
      });
    }
    first = i;
  }

  return segments;
}

function endKey(result: CnResult | undefined): TextKey {
  switch (result) {
    case 'WON': return 'Match.Action.Won';
    case 'LOST': return 'Match.Action.Lost';
    case 'CONCEDED': return 'Player.Cn.Conceded';
    case 'TIED':
    case undefined: return 'Match.Action.Tied';
  }
}

/** A step of no turn: the mulligan, the end. */
const withoutTurn = (f: CnFrame): boolean => f.kind === 'End' || f.mulligan;

/** "Ход 4 · Ваш ход", "Муллиган", "Конец игры". */
function titleOf(f: CnFrame, t: Texts): string {
  if (f.kind === 'End') return t.t('Player.Phase.End');
  if (f.mulligan) return t.t('Player.Phase.Mulligan');
  return t.t('Player.Where.Turn', f.playerTurn, t.t(f.active === 'O' ? 'Player.Cn.Theirs' : 'Player.Cn.Yours'));
}

/** One line for a step: "Вы сыграли: …", "Соперник сыграл карту", "… атакует: …". */
export function actionOfConstructed(f: CnFrame, t: Texts, name: NameOf): string {
  const ours = f.by !== 'O';
  const actor = nameOf(f.actor, t, name);
  const aimed = f.target ? t.t('Match.Action.Target', actor, nameOf(f.target, t, name)) : actor;
  switch (f.kind) {
    case 'Start': return t.t('Player.Cn.Start');
    case 'Mulligan': return mulliganLine(f, t, name);
    case 'TurnStart': return t.t(ours ? 'Player.Cn.Yours' : 'Player.Cn.Theirs');
    case 'Play':
      if (ours) return t.t('Match.Action.YouPlayed', aimed);
      if (f.actor?.cardId === '') return t.t(f.actor.zone === 'SECRET' ? 'Player.Cn.TheyPlayedSecret' : 'Player.Cn.TheyPlayedHidden');
      return t.t('Player.Cn.TheyPlayed', aimed);
    case 'HeroPower':
    case 'Use': return t.t(ours ? 'Match.Action.YouUsed' : 'Player.Cn.TheyUsed', aimed);
    case 'Attack':
      return f.target ? t.t('Match.Action.Attacked', actor, nameOf(f.target, t, name)) : t.t('Match.Action.AttackedNoTarget', actor);
    case 'Choice':
      return f.choice && f.choice.picked.length > 0
        ? t.t('Match.Action.Picked', f.choice.picked.map(name).join(', '))
        : t.t('Match.Action.Offered');
    case 'End': return t.t(endKey(f.result));
  }
}

/** The mulligan's step: what was kept and replaced, then the new cards (by our hand's replay ids). */
function mulliganLine(f: CnFrame, t: Texts, name: NameOf): string {
  const offer = f.offer;
  if (!offer) return t.t('Player.Phase.Mulligan');
  const card = (id: number): string => {
    const c = f.cards.find(x => x.id === id);
    return c ? name(c.cardId) : '';
  };
  if (offer.stage === 'deal') {
    return offer.received.length > 0 ? t.t('Player.Cn.MulliganDealt', offer.received.map(card).join(', ')) : t.t('Player.Cn.MulliganKeptAll');
  }

  const replaced = new Set(offer.replaced);
  const kept = offer.offered.filter(id => !replaced.has(id)).map(card);
  const gone = offer.offered.filter(id => replaced.has(id)).map(card);
  if (gone.length === 0) return t.t('Player.Cn.MulliganKeptAll');
  return join(kept.length > 0 ? t.t('Player.Cn.MulliganKept', kept.join(', ')) : '', t.t('Player.Cn.MulliganReplaced', gone.join(', ')));
}

/** The options of a Discover not picked. */
function detailOf(f: CnFrame, t: Texts, name: NameOf): string {
  if (f.kind !== 'Choice' || !f.choice || f.choice.picked.length === 0) return '';
  const others = [...f.choice.options];
  for (const picked of f.choice.picked) {
    const i = others.indexOf(picked);
    if (i >= 0) others.splice(i, 1);
  }

  return others.length > 0 ? t.t('Match.Detail.Over', others.map(name).join(', ')) : '';
}

export function captionOfConstructed(frame: CnFrame, count: number, t: Texts, name: NameOf): Caption {
  const action = actionOfConstructed(frame, t, name);
  const detail = detailOf(frame, t, name);
  const hero = (side: CnSide): CnCard | undefined => frame.cards.find(c => c.side === side && c.zone === 'PLAY' && c.type === 'HERO');
  const inTurn = withoutTurn(frame) ? 0 : frame.playerTurn;
  // The position names the turn; the sentence, whose it is.
  const said = join(inTurn > 0 ? t.t(frame.active === 'O' ? 'Player.Cn.Theirs' : 'Player.Cn.Yours') : titleOf(frame, t),
    frame.kind === 'TurnStart' ? '' : action, detail);
  const n = frame.index + 1;
  const withTurn = frame.playerTurn > 0;
  // A turn's start beside the turn line says only whose turn it is, which that line says already.
  const own = frame.kind === 'TurnStart' ? '' : join(action, detail);
  return {
    line: boardLine(join(titleOf(frame, t), own), hero('L'), hero('O'), t),
    action: own,
    actionNarrow: own,
    stepPosition: t.t('Player.PositionNoTurn', n, count),
    position: withTurn ? t.t('Player.Position', n, count, frame.playerTurn) : t.t('Player.PositionNoTurn', n, count),
    positionShort: t.t('Player.PositionShort', n, count),
    spoken: withTurn ? t.t('Player.PositionSpoken', n, count, frame.playerTurn, said) : t.t('Player.PositionSpokenNoTurn', n, count, said),
    place: placeOf(inTurn, inTurn > 0 ? t.t(frame.active === 'O' ? 'Player.Timeline.Theirs' : 'Player.Timeline.Yours') : titleOf(frame, t), n, count, t),
  };
}

/** "Рейтинговая · Стандарт", "Арена": the header's mode and the format where the player picked one (the app's rule). */
export function matchLine(replay: CnReplay, t: Texts): string {
  const summary = replay.header.summary ?? {};
  const str = (v: unknown): string => (typeof v === 'string' ? v : '');
  const gameType = str(summary['gameType']);
  const mode = str(summary.mode);
  const format = str(summary['format']);
  const modeKey: TextKey | null = gameType === 'GT_UNDERGROUND_ARENA' ? 'Player.Mode.UndergroundArena'
    : gameType === 'GT_ARENA' || mode === 'Arena' ? 'Player.Mode.Arena'
      // The app's "Brawl": the Tavern Brawl and the fireside ones (Tracking/GameRecords.cs).
      : gameType === 'GT_TAVERNBRAWL' || gameType.startsWith('GT_FSG_BRAWL') || mode === 'Brawl' ? 'Player.Mode.Brawl'
      : gameType === 'GT_RANKED' || mode === 'Ranked' ? 'Player.Mode.Ranked'
        : gameType === 'GT_CASUAL' || mode === 'Casual' ? 'Player.Mode.Casual'
          : gameType === 'GT_VS_FRIEND' || mode === 'Friendly' ? 'Player.Mode.Friendly' : null;
  const picked = modeKey === 'Player.Mode.Ranked' || modeKey === 'Player.Mode.Casual' || modeKey === 'Player.Mode.Friendly';
  const formatKey: TextKey | null = !picked ? null : format === 'FT_STANDARD' ? 'Player.Format.Standard'
    : format === 'FT_WILD' ? 'Player.Format.Wild' : format === 'FT_CLASSIC' ? 'Player.Format.Classic'
      : format === 'FT_TWIST' ? 'Player.Format.Twist' : null;
  return join(t.t(modeKey ?? 'Player.Mode.Constructed'), formatKey ? t.t(formatKey) : '');
}

/** The step of the game's end, and whether we won (the end card of the player until P2l's end screen). */
export function endOf(frame: CnFrame | undefined): CnResult | null {
  return frame?.kind === 'End' ? frame.result ?? null : null;
}

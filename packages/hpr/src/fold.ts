// Port of BattlegroundsMatchReplay.Folder (Hearthpulse, src/Hearthpulse.Core/Replay/BattlegroundsMatchReplay.cs,
// commit 24688087 of P1; the owner's code). The frames must stay equal to the C# ones: the fixtures of parity.test.ts are
// written by Hearthpulse's BgFramesGoldenTests.
import type { BgCard, BgChange, BgChoice, BgFrame, BgLeader, BgStep, Phase, Side, StepKind } from './types.ts';

type Result = NonNullable<BgFrame['result']>;

interface CardState {
  readonly id: number;
  side: Side;
  zone: string;
  position: number;
  cardId: string;
  type: string;
  dying: boolean;
  tags: Map<string, number>;
}

/** The step a step line opens; its frame is taken when the next step line closes it. */
interface StepInfo {
  phase: Phase;
  kind: StepKind;
  turn: number;
  seconds: number;
  actorId: number;
  /** A pass takes the card from the visible hand before its X. Never recover one from an earlier step's discard. */
  passed?: BgCard;
  targetId: number;
  movedFrom: number;
  choice: BgChoice | undefined;
  result: Result | undefined;
  taken: number;
  dealt: number;
  place: number;
}

function info(phase: Phase, kind: StepKind, turn: number, seconds: number): StepInfo {
  return {
    phase, kind, turn, seconds, actorId: 0, targetId: 0, movedFrom: 0, choice: undefined, result: undefined, taken: 0,
    dealt: 0, place: 0,
  };
}

/**
 * Ceilings that keep a hostile file within memory: a frame copies every card shown and every leaderboard row. The
 * owner's real games show at most 33 cards at once; past a ceiling the replay stops there (`cut`).
 */
export const limits = {
  /** Cards shown at once. */
  shownCards: 128,
  /** Leaderboard rows (a lobby has 8). */
  leaders: 16,
  /** Cards and leaderboard rows over all frames together. */
  snapshots: 500_000,
  /** Options of one choice and picks of it (the grammar's 1 to 16 options). */
  options: 16,
  /**
   * `H` lines of one step (review P4k m1): every slot offered, then at most 16 rerolls of every slot, then the pick:
   * 16 x 18. P1b writes at most 24 (4 slots, a reroll each). Past it the line is skipped as damaged.
   */
  heroSlots: 16 * 18,
} as const;

/** Folds the event lines of a format 4–5 Battlegrounds file into steps; `cut` when a ceiling stopped it. */
export function fold(lines: readonly string[], partner = false): { steps: BgStep[]; cut: boolean } {
  return new Folder(partner).run(lines);
}

/** A step line closes the step before it with the table as it is then. A line that does not read is skipped whole. */
class Folder {
  private readonly partner: boolean;

  constructor(partner: boolean) {
    this.partner = partner;
  }

  private readonly cards = new Map<number, CardState>();
  private readonly last = new Map<number, BgCard>();
  private readonly player = new Map<string, number>();
  private readonly leaders = new Map<number, BgLeader>();
  private leaderRows: BgLeader[] | undefined;
  private readonly steps: BgStep[] = [];
  private lastChoice = -1;
  private snapshots = 0;
  private cut = false;
  private changes: BgChange[] = [];
  /** `H` lines among `changes`. */
  private heroSlots = 0;
  private action: StepInfo | null = info('Start', 'Start', 0, 0);
  private started = false;
  private phase: Phase = 'Start';
  private turn = 0;
  // Only T and F lines carry a time: every other step takes that of its tavern or combat.
  private seconds = 0;

  run(lines: readonly string[]): { steps: BgStep[]; cut: boolean } {
    for (const [index, line] of lines.entries()) {
      this.apply(line.split(' '), lines[index + 1]);
      if (this.cut) return { steps: this.steps, cut: true };
    }

    this.step(null);
    return { steps: this.steps, cut: this.cut };
  }

  private apply(t: string[], next?: string): void {
    switch (t[0]) {
      case 'T':
      case 'F': {
        const turn = int(t[1]);
        const seconds = int(t[2]);
        if (turn === undefined || seconds === undefined) return;
        const combat = t[0] === 'F';
        this.phase = combat ? 'Combat' : 'Shop';
        this.turn = turn;
        this.seconds = seconds;
        this.step(info(this.phase, combat ? 'CombatStart' : 'TurnStart', turn, seconds));
        return;
      }
      case 'f': {
        // The combat's end shows the boards as the fight left them; what the game clears up after it shows with the
        // next step.
        const result = t[1];
        const taken = int(t[2]);
        const dealt = int(t[3]);
        if (!isResult(result) || taken === undefined || dealt === undefined) return;
        this.step({ ...info('Combat', 'CombatEnd', this.turn, this.seconds), result, taken, dealt });
        this.step(null);
        return;
      }
      case 'M': {
        const word = t[1];
        const actorId = optionalId(t[2]);
        const targetId = optionalId(t[3]);
        if (word === undefined || actorId === undefined || targetId === undefined) return;
        const kind = kindOf(word);
        if (kind === 'Pass' || kind === 'Receive') {
          if (!this.partner || this.phase !== 'Shop' || t.length !== 3 || !/^(?:[1-9][0-9]{0,6}|-)$/.test(t[2] ?? '')) return;
          const move = info(this.phase, kind, this.turn, this.seconds);
          const card = this.cards.get(actorId);
          if (kind === 'Pass' && actorId > 0 && next === `X ${String(actorId)}`
            && card?.side === 'L' && card.zone === 'HAND' && CARD_ID.test(card.cardId)) {
            move.actorId = actorId;
            move.passed = toCard(card);
          } else if (kind === 'Receive' && actorId > 0 && !card && next?.startsWith(`E ${String(actorId)} L HAND `)) {
            move.actorId = actorId;
          }
          this.step(move);
          return;
        }
        const movedFrom = kind === 'Move' ? this.cards.get(actorId)?.position ?? 0 : 0;
        this.step({ ...info(this.phase, kind, this.turn, this.seconds), actorId, targetId, movedFrom });
        return;
      }
      case 'C': {
        const kind = t[1];
        const source = t[2];
        const offered = t[3];
        if (!isChoiceKind(kind) || source === undefined || offered === undefined) return;
        const options = offered.split(',').filter(o => o.length > 0);
        if (options.length > limits.options) return;
        const choice: BgChoice = source === '-'
          ? { kind, options, picked: [] }
          : { kind, sourceCardId: source, options, picked: [] };
        if (!this.started && this.action?.kind === 'Start') {
          // The hero choice opens the game: it is the first step itself.
          this.action = { ...this.action, kind: 'Choice', choice };
          this.started = true;
          return;
        }

        this.step({ ...info(this.phase, 'Choice', this.turn, this.seconds), choice });
        return;
      }
      case 'c': {
        const cardId = t[1];
        if (cardId !== undefined) this.pick(cardId);
        return;
      }
      case 'R': {
        const place = int(t[1]);
        if (place === undefined) return;
        this.phase = 'End';
        this.step({ ...info('End', 'End', this.turn, this.seconds), place });
        return;
      }
      case 'E':
        this.show(t);
        return;
      case 'X': {
        const id = int(t[1]);
        const gone = id === undefined ? undefined : this.cards.get(id);
        if (gone === undefined) return;
        this.cards.delete(gone.id);
        this.last.set(gone.id, toCard(gone));
        this.changes.push({ kind: 'leave', id: gone.id });
        return;
      }
      case 'Y': {
        const id = int(t[1]);
        const dead = id === undefined ? undefined : this.cards.get(id);
        if (dead === undefined) return;
        dead.dying = true;
        this.changes.push({ kind: 'die', id: dead.id });
        return;
      }
      case 'Z': {
        const id = int(t[1]);
        const placed = id === undefined ? undefined : this.cards.get(id);
        const position = int(t[2]);
        if (placed === undefined || position === undefined) return;
        placed.position = position;
        this.changes.push({ kind: 'move', id: placed.id, position });
        return;
      }
      case 'V':
        this.tag(t);
        return;
      case 'H': {
        // `H slot card left price lock` (P1b): no step, a change of the hero choice's step. The C# folder skips it.
        const slot = int(t[1]);
        const cardId = t[2];
        const left = small(t[3]);
        const price = small(t[4]);
        const lock = t[5];
        if (slot === undefined || slot < 1 || slot > limits.options || cardId === undefined || !CARD_ID.test(cardId)
          || left === undefined || price === undefined || (lock !== '0' && lock !== '1') || this.heroSlots >= limits.heroSlots) return;
        this.heroSlots++;
        this.changes.push({ kind: 'heroSlot', slot, cardId, left, price, locked: lock === '1' });
        return;
      }
      case 'L': {
        const slot = int(t[1]);
        const heroCardId = t[3];
        const place = int(t[4]);
        const health = int(t[5]);
        const armor = int(t[6]);
        const tier = int(t[7]);
        if (slot === undefined || heroCardId === undefined || place === undefined || health === undefined
          || armor === undefined || tier === undefined) return;
        if (!this.leaders.has(slot) && this.leaders.size >= limits.leaders) {
          this.cut = true;
          return;
        }

        const local = t[2] === 'L';
        this.leaders.set(slot, { slot, heroCardId, place, health, armor, tier, local, dead: health <= 0 });
        this.leaderRows = undefined;
        this.changes.push({ kind: 'leader', slot, heroCardId, place, health, armor, tier, local });
        return;
      }
    }
  }

  /** `E n side zone pos card type [TAG=v ...]`: the card is shown; its tags replace the ones it had. */
  private show(t: string[]): void {
    const id = int(t[1]);
    const side = t[2]?.[0];
    const zone = t[3];
    const position = int(t[4]);
    const cardId = t[5];
    const type = t[6];
    if (id === undefined || !isSide(side) || zone === undefined || position === undefined || cardId === undefined
      || type === undefined) return;
    // HPR5 records the teammate's fighting minions only, never their shop, hand or hero.
    if (side === 'P' && (!this.partner || this.action?.phase !== 'Combat' || t[2] !== 'P' || zone !== 'PLAY'
      || type !== 'MINION' || !CARD_ID.test(cardId))) return;
    const tags = new Map<string, number>();
    const shown: Record<string, number> = {};
    for (const pair of t.slice(7)) {
      const eq = pair.indexOf('=');
      if (eq > 0) {
        const name = pair.slice(0, eq);
        const value = tagValue(pair.slice(eq + 1));
        tags.set(name, value);
        shown[name] = value;
      }
    }

    const card = this.cards.get(id);
    if (card === undefined && this.cards.size >= limits.shownCards) {
      this.cut = true;
      return;
    }

    if (card === undefined) {
      this.cards.set(id, { id, side, zone, position, cardId, type, dying: false, tags });
    } else {
      // A card shown again keeps its Dying mark, as in C#.
      Object.assign(card, { side, zone, position, cardId, type, tags });
    }

    this.changes.push({ kind: 'show', id, side, zone, position, cardId, type, tags: shown });
  }

  /** `V L TAG v` (our player) or `V n TAG v` (a card shown). */
  private tag(t: string[]): void {
    const who = t[1];
    const tag = t[2];
    const raw = t[3];
    if (who === 'L') {
      if (tag === undefined || raw === undefined) return;
      const value = tagValue(raw);
      this.player.set(tag, value);
      this.changes.push({ kind: 'player', tag, value });
      return;
    }

    const id = int(who);
    const card = id === undefined ? undefined : this.cards.get(id);
    if (card === undefined || tag === undefined || raw === undefined) return;
    const value = tagValue(raw);
    card.tags.set(tag, value);
    this.changes.push({ kind: 'tag', id: card.id, tag, value });
  }

  /** A pick goes to the open choice, else to the last one (picked after other lines). */
  private pick(cardId: string): void {
    const open = this.action?.choice;
    if (this.action !== null && open !== undefined) {
      if (open.picked.length < limits.options) {
        this.action = { ...this.action, choice: { ...open, picked: [...open.picked, cardId] } };
      }

      return;
    }

    const step = this.steps[this.lastChoice];
    const done = step?.frame.choice;
    if (step !== undefined && done !== undefined && done.picked.length < limits.options) {
      step.frame = { ...step.frame, choice: { ...done, picked: [...done.picked, cardId] } };
    }
  }

  /** Closes the open step with a frame of the table as it is now, and opens `next`. */
  private step(next: StepInfo | null): void {
    this.started = true;
    const action = this.action;
    const framed = action !== null && (action.kind !== 'Start' || this.cards.size > 0);
    if (framed) {
      this.snapshots += this.cards.size + this.leaders.size;
      if (this.snapshots > limits.snapshots) {
        this.cut = true;
        return;
      }

      const frame = this.frame(action);
      if (frame.choice !== undefined) this.lastChoice = this.steps.length;
      this.steps.push({ frame, changes: this.changes });
      this.changes = [];
      this.heroSlots = 0;
    }

    // What died in the step is gone from the next one. Without a frame here (a hero killed after `f`) no frame showed
    // it dying, so its `die` is followed by a `leave`.
    for (const card of this.cards.values()) {
      if (card.dying) {
        this.cards.delete(card.id);
        this.last.set(card.id, { ...toCard(card), dying: false });
        if (!framed) this.changes.push({ kind: 'leave', id: card.id });
      } else if (card.side === 'P' && (next?.kind === 'TurnStart' || next?.kind === 'End' || next?.kind === 'CombatStart')) {
        // A missing cleanup X must not carry a teammate into another fight or into the tavern.
        this.cards.delete(card.id);
        this.changes.push({ kind: 'leave', id: card.id });
      }
    }

    this.action = next;
  }

  private frame(action: StepInfo): BgFrame {
    const cards: BgCard[] = [];
    for (const card of this.cards.values()) {
      cards.push(toCard(card));
    }

    cards.sort(byPlace);
    const actor = this.actor(action);
    const target = this.find(action.targetId);
    const resources = this.playerTag('RESOURCES');
    // Key order as the C# serializer writes it, so a JSON dump of the frames diffs cleanly against the fixtures.
    return {
      index: this.steps.length,
      turn: action.turn,
      phase: action.phase,
      kind: action.kind,
      seconds: action.seconds,
      ...(actor && { actor }),
      ...(target && { target }),
      cards,
      leaderboard: this.leaderboard().map(l => ({ ...l })),
      ...(action.choice && { choice: action.choice }),
      gold: Math.max(0, (resources + this.playerTag('TEMP_RESOURCES') - this.playerTag('RESOURCES_USED')) | 0),
      maxGold: resources,
      tier: this.playerTag('PLAYER_TECH_LEVEL'),
      ...(action.result && { result: action.result }),
      taken: action.taken,
      dealt: action.dealt,
      place: action.place,
      movedFrom: action.movedFrom,
    };
  }

  private actor(action: StepInfo): BgCard | undefined {
    if (action.kind === 'Pass') return action.passed;
    if (action.kind !== 'Receive') return this.find(action.actorId);
    const id = action.actorId;
    // Only the card shown to us in this step. A stale id is no evidence about the partner's hand.
    if (!this.changes.some(c => c.kind === 'show' && c.id === id && c.side === 'L' && c.zone === 'HAND')) return undefined;
    const card = this.find(id);
    return card?.side === 'L' && card.zone === 'HAND' && CARD_ID.test(card.cardId) ? card : undefined;
  }

  private leaderboard(): BgLeader[] {
    this.leaderRows ??= [...this.leaders.values()].sort((a, b) => a.slot - b.slot);
    return this.leaderRows;
  }

  private find(id: number): BgCard | undefined {
    if (id <= 0) return undefined;
    const card = this.cards.get(id);
    if (card !== undefined) return toCard(card);
    const gone = this.last.get(id);
    return gone && { ...gone };
  }

  private playerTag(tag: string): number {
    return this.player.get(tag) ?? 0;
  }
}

function toCard(card: CardState): BgCard {
  const tags = card.tags;
  const tag = (name: string): number => tags.get(name) ?? 0;
  const damage = tag('DAMAGE');
  const poisonous = tag('POISONOUS') > 0;
  const megaWindfury = tag('MEGA_WINDFURY') > 0;
  return {
    id: card.id,
    side: card.side,
    zone: card.zone,
    position: card.position,
    cardId: card.cardId,
    type: card.type,
    attack: tag('ATK'),
    health: (tag('HEALTH') - damage) | 0,
    damaged: damage > 0,
    armor: tag('ARMOR'),
    golden: tag('PREMIUM') > 0,
    taunt: tag('TAUNT') > 0,
    divineShield: tag('DIVINE_SHIELD') > 0,
    reborn: tag('REBORN') > 0,
    venomous: poisonous || tag('VENOMOUS') > 0,
    poisonous,
    windfury: megaWindfury || tag('WINDFURY') > 0,
    megaWindfury,
    stealth: tag('STEALTH') > 0,
    frozen: tag('FROZEN') > 0,
    tier: tag('TECH_LEVEL'),
    dying: card.dying,
  };
}

/** By side, then zone (both ordinal, as C#), then position, then id. */
function byPlace(a: BgCard, b: BgCard): number {
  if (a.side !== b.side) return a.side < b.side ? -1 : 1;
  if (a.zone !== b.zone) return a.zone < b.zone ? -1 : 1;
  return a.position - b.position || a.id - b.id;
}

function kindOf(word: string): StepKind {
  switch (word) {
    case 'BUY': return 'Buy';
    case 'PASS': return 'Pass';
    case 'RECEIVE': return 'Receive';
    case 'SELL': return 'Sell';
    case 'PLAY': return 'Play';
    case 'POWER': return 'HeroPower';
    case 'USE': return 'Use';
    case 'REFRESH': return 'Refresh';
    case 'UPGRADE': return 'Upgrade';
    case 'FREEZE': return 'Freeze';
    case 'MOVE': return 'Move';
    case 'ATTACK': return 'Attack';
    case 'DEATHS': return 'Deaths';
    default: return 'Trigger';
  }
}

function isSide(s: string | undefined): s is Side {
  return s === 'L' || s === 'B' || s === 'O' || s === 'P';
}

function isResult(s: string | undefined): s is Result {
  return s === 'WIN' || s === 'LOSS' || s === 'TIE';
}

function isChoiceKind(s: string | undefined): s is BgChoice['kind'] {
  return s === 'HERO' || s === 'DISCOVER' || s === 'TRINKET' || s === 'QUEST';
}

/** A replay id or `-` (0); a missing token is 0 as well. */
function optionalId(s: string | undefined): number | undefined {
  return s === undefined || s === '-' ? 0 : int(s);
}

/** A card id as the format writes it. */
const CARD_ID = /^[A-Za-z0-9_]{1,64}$/;

/** A small number of the grammar (`left`, `price`): 0 to 99. */
function small(s: string | undefined): number | undefined {
  const n = int(s);
  return n !== undefined && n >= 0 && n <= 99 ? n : undefined;
}

/** A tag value: what does not read as a number is 0 (`int.TryParse` in C#). */
function tagValue(s: string): number {
  return int(s) ?? 0;
}

/**
 * `int.Parse(s, NumberStyles.Integer, CultureInfo.InvariantCulture)`: optional white space around, an optional sign,
 * ASCII digits, within Int32. Undefined where C# throws.
 */
export function int(s: string | undefined): number | undefined {
  if (s === undefined) return undefined;
  let start = 0;
  let end = s.length;
  while (start < end && isWhite(s.charCodeAt(start))) start++;
  while (end > start && isWhite(s.charCodeAt(end - 1))) end--;
  let negative = false;
  const sign = s.charCodeAt(start);
  if (sign === 0x2d || sign === 0x2b) {
    negative = sign === 0x2d;
    start++;
  }

  if (start >= end) return undefined;
  let value = 0;
  for (let i = start; i < end; i++) {
    const digit = s.charCodeAt(i) - 0x30;
    if (digit < 0 || digit > 9) return undefined;
    value = value * 10 + digit;
    if (value > 0x80000000) return undefined;
  }

  if (negative) return value === 0 ? 0 : -value;
  return value > 0x7fffffff ? undefined : value;
}

function isWhite(c: number): boolean {
  return c === 0x20 || (c >= 0x09 && c <= 0x0d);
}

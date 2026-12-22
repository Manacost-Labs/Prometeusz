// The events of a Constructed game (formats 2-4) folded into steps, as Hearthpulse's `MatchReplay.ParseSeen` folds
// them (src/Hearthpulse.Core/Replay/MatchReplay.cs, the owner's code; no parity fixtures yet): a step line (`T`, `B`,
// `P`/`U` without a `B`, `A`, `C`, `R`, the mulligan's `S` lines) closes the step before it with the table as it is
// then. The post-game part (`N`, `K`) never reaches this fold: the player shows only what was seen during the game.
import { int, limits } from './fold.ts';
import type {
  CnCard, CnChange, CnChoice, CnFrame, CnMulligan, CnPlayer, CnResult, CnRope, CnSide, CnStep, CnStepKind,
} from './types.ts';

interface CardState {
  readonly id: number;
  side: CnSide;
  zone: string;
  position: number;
  cardId: string;
  type: string;
  tags: Map<string, number>;
  origin: string;
  /** The player turn it entered its zone; -1 before it was placed. */
  entered: number;
  /** Died in this step (from play to the graveyard): shown in `PLAY` for this step, gone after it. */
  dying: boolean;
}

/** The step a step line opens; its frame is taken when the next step line closes it. */
interface StepInfo {
  kind: CnStepKind;
  by: CnSide | null;
  seconds: number;
  actorId: number;
  targetId: number;
  /** The card a play's or use's target was when aimed at: the step's effects may turn it into another. */
  aimed: Pick<CnCard, 'cardId' | 'type'> | undefined;
  choice: CnChoice | undefined;
  stage: CnMulligan['stage'] | undefined;
  result: CnResult | undefined;
  /** The rope burning as the step began. */
  rope: CnRope | undefined;
}

/** Zones a frame shows. */
const SHOWN = new Set(['PLAY', 'HAND', 'SECRET']);
/** Types whose move from play to the graveyard is a death (`ReplayDeath`). */
const MORTAL = new Set(['MINION', 'WEAPON', 'LOCATION', 'HERO']);

/** The Coin, by the card ids the game gives it (GAME_005, or a skin: JAIL_COIN2, CATA_COIN6, …). */
export function isCoin(cardId: string): boolean {
  return cardId === 'GAME_005' || cardId.includes('_COIN');
}

/** The seconds before a turn's limit at which the client lights the rope (its `TurnTimer.m_RopeCapSeconds`, 37.2.2). */
export const ROPE_SECONDS = 20;

/** Whether the rope burns at this moment of a turn. */
export function ropeBurns(rope: CnRope): boolean {
  return rope.limit - rope.elapsed <= ROPE_SECONDS;
}

/** A trigger's keyword as the format writes it. */
const KEYWORD = /^[A-Z][A-Z0-9_]{0,31}$/;

/** How to read a file: `sleep` when its summary has `minionSleep` (its events carry a minion's sleep tags). */
export interface FoldOptions {
  sleep?: boolean;
  /** The summary has `liveText`: the players' spell damage tags are read (else `CnPlayer.spell` is null). */
  live?: boolean;
}

/** Folds the event lines of a Constructed file into steps; `cut` when a ceiling stopped it. */
export function foldConstructed(lines: readonly string[], options: FoldOptions = {}): { steps: CnStep[]; cut: boolean } {
  return new ConstructedFolder(options.sleep === true, options.live === true).run(lines);
}

/**
 * A minion in play asleep, the client's `EntityBase.IsAsleep` (37.2.2): SHOW_SLEEP_ZZZ_OVERRIDE, else no turn start in
 * play yet (NUM_TURNS_IN_PLAY 0), no attack this turn, no Charge or Rush, not dormant (UNTOUCHABLE) and not an
 * activatable minion. EXHAUSTED and FROZEN play no part. A card referring to AUTO_ATTACK (card data, not in the file)
 * is the one case left out.
 */
function asleep(card: CardState): boolean {
  if (card.zone !== 'PLAY' || card.type !== 'MINION' || card.dying) return false;
  const tag = (name: string): number => card.tags.get(name) ?? 0;
  if (tag('SHOW_SLEEP_ZZZ_OVERRIDE') > 0) return true;
  return tag('NUM_TURNS_IN_PLAY') === 0 && tag('NUM_ATTACKS_THIS_TURN') === 0 && tag('CHARGE') === 0
    && tag('NON_KEYWORD_CHARGE') === 0 && tag('RUSH') === 0 && tag('UNTOUCHABLE') === 0 && tag('ACTIVATABLE_MINION') === 0;
}

class ConstructedFolder {
  /** The file writes a minion's sleep tags (`FoldOptions.sleep`). */
  private readonly sleep: boolean;
  /** The file writes the players' spell damage tags (`FoldOptions.live`). */
  private readonly live: boolean;

  constructor(sleep: boolean, live: boolean) {
    this.sleep = sleep;
    this.live = live;
  }

  /** Every card met, the graveyard's too (a play's actor is there by the end of its step). */
  private readonly known = new Map<number, CardState>();
  /** The cards a frame shows (play, hands, secrets, and the ones dying in the step). */
  private readonly shown = new Map<number, CardState>();
  private readonly decks: Record<CnSide, number> = { L: 0, O: 0 };
  private readonly players: Record<CnSide, Map<string, number>> = { L: new Map(), O: new Map() };
  private readonly steps: CnStep[] = [];
  /** The last `r` of the turn, while the rope burns. */
  private rope: CnRope | undefined;
  private changes: CnChange[] = [];
  private action: StepInfo = this.info('Start', null);
  private turn = 0;
  private active: CnSide | null = null;
  private seconds = 0;
  private mulliganDone = false;
  /** A `C MULLIGAN` was the last choice: its `c` lines are the cards kept. */
  private mulliganChoice = false;
  /** Our MULLIGAN_STATE is DEALING: the replacements are dealt. */
  private dealing = false;
  private mulligan: { offered: number[]; replaced: number[]; received: number[] } | null = null;
  /** The frame of the mulligan's choice, whose `replaced` is known once the replacements are dealt. */
  private chooseFrame: CnFrame | null = null;
  /** A `B` opened a play whose `P`/`U` has not come yet. */
  private pendingPlay = false;
  private lastChoice = -1;
  private snapshots = 0;
  private cut = false;

  run(lines: readonly string[]): { steps: CnStep[]; cut: boolean } {
    for (const line of lines) {
      this.apply(line.split(' '));
      if (this.cut) return { steps: this.steps, cut: true };
    }

    this.step(null);
    if (this.chooseFrame?.offer && this.mulligan) this.chooseFrame.offer.replaced = [...this.mulligan.replaced];
    return { steps: this.steps, cut: this.cut };
  }

  private info(kind: CnStepKind, by: CnSide | null, more: Partial<StepInfo> = {}): StepInfo {
    return {
      kind, by, seconds: this.seconds, actorId: 0, targetId: 0, aimed: undefined, choice: undefined, stage: undefined, result: undefined,
      rope: this.rope,
      ...more,
    };
  }

  private get playerTurn(): number {
    return this.mulliganDone ? (this.turn + 1) >> 1 : 0;
  }

  private apply(t: string[]): void {
    switch (t[0]) {
      case 'T': {
        const turn = int(t[1]);
        const side = sideOf(t[2]);
        const seconds = int(t[3]);
        if (turn === undefined || side === undefined || seconds === undefined) return;
        this.rope = undefined;
        if (!this.mulliganDone && turn <= 1) {
          // TURN is 1 from before the mulligan: the turn really starts at MAIN_READY.
          this.turn = turn;
          this.active = side;
          this.seconds = seconds;
          return;
        }

        // A recording that picked the game up after the mulligan (a reconnect). The step it closes is of the turn before.
        this.mulliganDone = true;
        this.step(this.info('TurnStart', side, { seconds }));
        this.turn = turn;
        this.active = side;
        this.seconds = seconds;
        return;
      }
      case 'S':
        if (this.mulliganDone) return;
        if (t[1] === 'BEGIN_MULLIGAN') {
          this.step(this.info('Mulligan', 'L', { stage: 'choose' }));
        } else if (t[1] === 'MAIN_READY') {
          // The mulligan's last step is still the mulligan's (turn 0).
          this.step(this.info('TurnStart', this.active));
          this.mulliganDone = true;
          this.dealing = false;
        }

        return;
      case 'E':
        this.show(t);
        return;
      case 'X': {
        const id = int(t[1]);
        const gone = id === undefined ? undefined : this.shown.get(id);
        if (gone === undefined) return;
        this.shown.delete(gone.id);
        if (this.dealing && gone.side === 'L' && gone.zone === 'HAND' && this.mulligan) this.mulligan.replaced.push(gone.id);
        gone.zone = '';
        this.changes.push({ kind: 'leave', id: gone.id });
        return;
      }
      case 'D': {
        const side = sideOf(t[1]);
        const count = int(t[2]);
        if (side === undefined || count === undefined) return;
        this.decks[side] = count;
        this.changes.push({ kind: 'deck', side, count });
        return;
      }
      case 'Z': {
        const id = int(t[1]);
        const card = id === undefined ? undefined : this.known.get(id);
        const position = int(t[2]);
        if (card === undefined || position === undefined || card.dying) return;
        card.position = position;
        if (this.shown.has(card.id)) this.changes.push({ kind: 'move', id: card.id, position });
        return;
      }
      case 'V':
        this.tag(t);
        return;
      case 'B':
        this.step(this.info('Play', this.active));
        this.pendingPlay = true;
        return;
      case 'P':
      case 'U':
        this.play(t, t[0] === 'U');
        return;
      case 'A': {
        const actorId = optionalId(t[1]);
        const targetId = optionalId(t[2]);
        if (actorId === undefined || targetId === undefined) return;
        const by = this.known.get(actorId)?.side ?? this.active;
        this.step(this.info('Attack', by, { actorId, targetId }));
        return;
      }
      case 'C': {
        const kind = t[1];
        const source = t[2];
        const offered = t[3];
        if (kind === undefined || source === undefined || offered === undefined || !/^[A-Z_]{1,32}$/.test(kind)) return;
        const options = offered === '-' ? [] : offered.split(',').filter(o => o.length > 0);
        if (options.length > limits.options) return;
        if (kind === 'MULLIGAN') {
          this.mulliganChoice = true;
          if (!this.mulliganDone) this.mulligan = { offered: this.offered(options), replaced: [], received: [] };
          return;
        }

        this.mulliganChoice = false;
        const choice: CnChoice = source === '-' ? { kind, options, picked: [] } : { kind, sourceCardId: source, options, picked: [] };
        this.step(this.info('Choice', 'L', { choice }));
        return;
      }
      case 'c': {
        const cardId = t[1];
        if (cardId === undefined) return;
        // The mulligan's picks are the cards kept; what went back is read from the hand itself.
        if (this.mulliganChoice && !this.mulliganDone) return;
        this.pick(cardId);
        return;
      }
      case 't': {
        const id = int(t[1]);
        const card = id === undefined ? undefined : this.known.get(id);
        const keyword = t[2];
        // Never a card back's: the app writes none.
        if (card === undefined || card.cardId === '' || keyword === undefined || !KEYWORD.test(keyword)) return;
        this.changes.push({ kind: 'trigger', id: card.id, side: card.side, cardId: card.cardId, keyword });
        return;
      }
      case 'r': {
        const elapsed = int(t[1]);
        const limit = int(t[2]);
        if (elapsed === undefined || elapsed < 0 || limit === undefined || limit <= 0) return;
        const rope: CnRope = { elapsed, limit };
        this.rope = ropeBurns(rope) ? rope : undefined;
        this.changes.push({ kind: 'rope', ...rope });
        return;
      }
      case 'R': {
        const result = t[1];
        if (!isResult(result)) return;
        this.step(this.info('End', 'L', { result }));
        return;
      }
    }
  }

  /** Our hand's cards the mulligan offers (the Coin left out), left to right. */
  private offered(options: readonly string[]): number[] {
    const left = options.filter(o => !isCoin(o));
    const hand = [...this.shown.values()]
      .filter(c => c.side === 'L' && c.zone === 'HAND' && !isCoin(c.cardId))
      .sort((a, b) => a.position - b.position || a.id - b.id);
    const out: number[] = [];
    for (const card of hand) {
      const at = left.indexOf(card.cardId);
      if (at < 0) continue;
      left.splice(at, 1);
      out.push(card.id);
    }

    return out;
  }

  /** `P n target` (a card played from the hand) or `U n target` (a hero power, a location used). */
  private play(t: string[], used: boolean): void {
    const actorId = optionalId(t[1]);
    const targetId = optionalId(t[2]);
    if (actorId === undefined || targetId === undefined) return;
    const card = this.known.get(actorId);
    const kind: CnStepKind = card?.type === 'HERO_POWER' ? 'HeroPower' : used ? 'Use' : 'Play';
    const target = this.known.get(targetId);
    // A card back is no target to show: the app writes `-` for it.
    const aimed = target && target.cardId !== '' ? { cardId: target.cardId, type: target.type } : undefined;
    const info = this.info(kind, card?.side ?? this.active, { actorId, targetId: aimed ? targetId : 0, aimed });
    if (this.pendingPlay) {
      // The step began at the play's B line: fill in what was played.
      this.action = { ...info, seconds: this.action.seconds, rope: this.action.rope };
      this.pendingPlay = false;
      return;
    }

    this.step(info);
  }

  /** `E n side zone pos card type [TAG=v ...]`: every field first, so a damaged line is skipped whole. */
  private show(t: string[]): void {
    const id = int(t[1]);
    const side = sideOf(t[2]);
    const zone = t[3];
    const position = int(t[4]);
    const rawCard = t[5];
    const rawType = t[6];
    if (id === undefined || id <= 0 || side === undefined || zone === undefined || position === undefined
      || rawCard === undefined || rawType === undefined) return;
    const cardId = rawCard === '-' ? '' : rawCard;
    const type = rawType === '-' ? '' : rawType;
    const tags = new Map<string, number>();
    const written: Record<string, number> = {};
    let origin = '';
    for (const pair of t.slice(7)) {
      const eq = pair.indexOf('=');
      if (eq <= 0) continue;
      const name = pair.slice(0, eq);
      const raw = pair.slice(eq + 1);
      if (name === 'ORIGIN') {
        origin = raw;
        continue;
      }

      const value = int(raw) ?? 0;
      tags.set(name, value);
      written[name] = value;
    }

    const state = this.known.get(id);
    if (zone === 'GRAVEYARD' || !SHOWN.has(zone)) {
      if (state === undefined) {
        // Never shown before (a secret's card coming to light): known as the actor of its step, no change.
        this.known.set(id, { id, side, zone, position, cardId, type, tags, origin, entered: this.playerTurn, dying: false });
        return;
      }

      const wasShown = this.shown.has(id);
      // A card that died in this step already stands where it was.
      if (state.dying) return;
      if (wasShown && state.zone === 'PLAY' && MORTAL.has(state.type)) {
        // It died: it stands where it was for this step, with the tags it died with.
        state.dying = true;
        state.tags = tags;
        state.cardId = cardId || state.cardId;
        this.changes.push({ kind: 'die', id });
        return;
      }

      Object.assign(state, { side, zone, position, cardId, type, tags, origin });
      if (wasShown) {
        this.shown.delete(id);
        this.changes.push({ kind: 'gone', id });
      }

      return;
    }

    if (state === undefined && this.shown.size >= limits.shownCards) {
      this.cut = true;
      return;
    }

    const enteredHand = zone === 'HAND' && state?.zone !== 'HAND';
    if (state === undefined) {
      const card: CardState = { id, side, zone, position, cardId, type, tags, origin, entered: this.playerTurn, dying: false };
      this.known.set(id, card);
      this.shown.set(id, card);
    } else {
      Object.assign(state, { side, zone, position, cardId, type, tags, origin, dying: false });
      if (enteredHand) state.entered = this.playerTurn;
      this.shown.set(id, state);
    }

    if (this.dealing && enteredHand && side === 'L' && !isCoin(cardId) && this.mulligan) this.mulligan.received.push(id);
    this.changes.push({ kind: 'show', id, side, zone, position, cardId, type, tags: written });
  }

  /** `V L|O TAG v` (a player) or `V n TAG v` (a card). */
  private tag(t: string[]): void {
    const who = t[1];
    const tag = t[2];
    const raw = t[3];
    if (who === undefined || tag === undefined || raw === undefined) return;
    const side = sideOf(who);
    if (side !== undefined) {
      const value = int(raw) ?? 0;
      this.players[side].set(tag, value);
      this.changes.push({ kind: 'player', side, tag, value });
      if (side === 'L' && tag === 'MULLIGAN_STATE' && !this.mulliganDone) this.mulliganState(raw);
      return;
    }

    const id = int(who);
    const card = id === undefined ? undefined : this.known.get(id);
    // A card that died keeps the tags it died with (the game resets them in the graveyard).
    if (card === undefined || card.dying) return;
    const value = int(raw) ?? 0;
    card.tags.set(tag, value);
    if (this.shown.has(card.id)) this.changes.push({ kind: 'tag', id: card.id, tag, value });
  }

  /** DEALING: our choice is made; the step of the offer closes and the replacements' step opens. */
  private mulliganState(state: string): void {
    if (state !== 'DEALING' || this.dealing) return;
    this.dealing = true;
    if (this.action.kind === 'Mulligan' && this.action.stage === 'choose') {
      this.step(this.info('Mulligan', 'L', { stage: 'deal' }));
    }
  }

  /** A pick goes to the open choice, else to the last one (picked after other lines). */
  private pick(cardId: string): void {
    const open = this.action.choice;
    if (open !== undefined) {
      if (open.picked.length < limits.options) open.picked.push(cardId);
      return;
    }

    const done = this.steps[this.lastChoice]?.frame.choice;
    if (done !== undefined && done.picked.length < limits.options) done.picked.push(cardId);
  }

  /** Closes the open step with a frame of the table as it is now, and opens `next`. */
  private step(next: StepInfo | null): void {
    this.snapshots += this.shown.size;
    if (this.snapshots > limits.snapshots) {
      this.cut = true;
      return;
    }

    const frame = this.frame(this.action);
    if (frame.choice !== undefined) this.lastChoice = this.steps.length;
    if (frame.offer?.stage === 'choose') this.chooseFrame = frame;
    this.steps.push({ frame, changes: this.changes });
    this.changes = [];
    this.pendingPlay = false;
    // What died in the step is gone from the next one.
    for (const card of this.shown.values()) {
      if (!card.dying) continue;
      this.shown.delete(card.id);
      card.dying = false;
      card.zone = 'GRAVEYARD';
    }

    if (next !== null) this.action = next;
  }

  private frame(action: StepInfo): CnFrame {
    const cards: CnCard[] = [];
    for (const card of this.shown.values()) cards.push(toCard(card, this.sleep));
    cards.sort(byPlace);
    const actor = this.find(action.actorId);
    const found = this.find(action.targetId);
    const target = found && { ...found, ...action.aimed };
    const mulligan = this.mulligan;
    const offer: CnMulligan | undefined = action.stage !== undefined && mulligan
      ? { stage: action.stage, offered: [...mulligan.offered], replaced: [...mulligan.replaced], received: [...mulligan.received] }
      : undefined;
    return {
      index: this.steps.length,
      turn: this.turn,
      playerTurn: this.playerTurn,
      active: this.active,
      mulligan: !this.mulliganDone,
      kind: action.kind,
      by: action.by,
      seconds: action.seconds,
      ...(actor && { actor }),
      ...(target && { target }),
      cards,
      players: { L: this.player('L'), O: this.player('O') },
      ...(action.choice && { choice: { ...action.choice, picked: action.choice.picked } }),
      ...(offer && { offer }),
      ...(action.result && { result: action.result }),
      ...(action.rope && { rope: { ...action.rope } }),
    };
  }

  private player(side: CnSide): CnPlayer {
    const tags = this.players[side];
    const tag = (name: string): number => tags.get(name) ?? 0;
    return {
      deck: this.decks[side],
      mana: (tag('RESOURCES') + tag('TEMP_RESOURCES')) | 0,
      used: tag('RESOURCES_USED'),
      locked: tag('OVERLOAD_LOCKED'),
      owed: tag('OVERLOAD_OWED'),
      spell: this.live
        ? { power: tag('CURRENT_SPELLPOWER'), double: tag('SPELLPOWER_DOUBLE'), healDouble: tag('HEALING_DOUBLE') + tag('SPELL_HEALING_DOUBLE') }
        : null,
      ...((tags.get('CORPSES') ?? -1) >= 0 && { corpses: tag('CORPSES') }),
    };
  }

  private find(id: number): CnCard | undefined {
    if (id <= 0) return undefined;
    const card = this.known.get(id);
    return card && toCard(card, this.sleep);
  }
}

function toCard(card: CardState, sleep: boolean): CnCard {
  const tags = card.tags;
  const tag = (name: string): number => tags.get(name) ?? 0;
  const damage = tag('DAMAGE');
  let health = tag('HEALTH');
  if (card.type === 'WEAPON' && health === 0) health = tag('DURABILITY');
  const poisonous = tag('POISONOUS') > 0;
  const megaWindfury = tag('MEGA_WINDFURY') > 0;
  return {
    id: card.id,
    side: card.side,
    zone: card.dying ? 'PLAY' : card.zone,
    position: card.position,
    cardId: card.cardId,
    type: card.type,
    attack: tag('ATK'),
    health: (health - damage) | 0,
    damaged: damage > 0,
    armor: tag('ARMOR'),
    golden: tag('PREMIUM') > 0,
    ...(tag('PREMIUM') > 0 && { premium: tag('PREMIUM') }),
    taunt: tag('TAUNT') > 0,
    divineShield: tag('DIVINE_SHIELD') > 0,
    reborn: tag('REBORN') > 0,
    venomous: poisonous || tag('VENOMOUS') > 0,
    poisonous,
    windfury: megaWindfury || tag('WINDFURY') > 0,
    megaWindfury,
    stealth: tag('STEALTH') > 0,
    frozen: tag('FROZEN') > 0,
    tier: 0,
    dying: card.dying,
    cost: tag('COST'),
    lifesteal: tag('LIFESTEAL') > 0,
    dormant: tag('DORMANT') > 0,
    immune: tag('IMMUNE') > 0,
    silenced: tag('SILENCED') > 0,
    deathrattle: tag('DEATHRATTLE') > 0,
    asleep: sleep && asleep(card),
    questProgress: tag('QUEST_PROGRESS'),
    questTotal: tag('QUEST_PROGRESS_TOTAL'),
    script1: card.zone === 'HAND' ? tag('TAG_SCRIPT_DATA_NUM_1') : 0,
    script2: card.zone === 'HAND' ? tag('TAG_SCRIPT_DATA_NUM_2') : 0,
    origin: card.origin,
    entered: Math.max(0, card.entered),
  };
}

/** By side, then zone (both ordinal, as C#), then position, then id. */
function byPlace(a: CnCard, b: CnCard): number {
  if (a.side !== b.side) return a.side < b.side ? -1 : 1;
  if (a.zone !== b.zone) return a.zone < b.zone ? -1 : 1;
  return a.position - b.position || a.id - b.id;
}

function sideOf(s: string | undefined): CnSide | undefined {
  return s === 'L' || s === 'O' ? s : undefined;
}

function isResult(s: string | undefined): s is CnResult {
  return s === 'WON' || s === 'LOST' || s === 'TIED' || s === 'CONCEDED';
}

/** A replay id or `-` (0); a missing token is a damaged line (C# indexes past the end). */
function optionalId(s: string | undefined): number | undefined {
  return s === '-' ? 0 : int(s);
}

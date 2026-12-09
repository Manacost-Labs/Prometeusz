// The contract "@hearthpulse/hpr" of TASK-2026-12-05-web-replay-player. Frames serialize to the JSON that
// Hearthpulse's BgFramesGoldenTests writes (contract "Кадры JSON"): keys of absent optional values are left out.

/** Ours (`L`), Bob's offer (`B`), the combat opponent's (`O`), our Duos partner's in combat (`P`, format 5). */
export type Side = 'L' | 'B' | 'O' | 'P';

export type Phase = 'Start' | 'Shop' | 'Combat' | 'End';

export type StepKind = 'Start' | 'TurnStart' | 'Play' | 'HeroPower' | 'Use' | 'Attack' | 'Choice' | 'End' | 'Buy'
  | 'Sell' | 'Upgrade' | 'Refresh' | 'Freeze' | 'Move' | 'CombatStart' | 'Deaths' | 'Trigger' | 'CombatEnd';

/** A card shown after a step. */
export interface BgCard {
  id: number;
  side: Side;
  /** `PLAY`, `HAND` or `SECRET`. */
  zone: string;
  position: number;
  cardId: string;
  type: string;
  attack: number;
  /** HEALTH minus DAMAGE. */
  health: number;
  damaged: boolean;
  armor: number;
  golden: boolean;
  taunt: boolean;
  divineShield: boolean;
  reborn: boolean;
  /** POISONOUS or VENOMOUS. */
  venomous: boolean;
  /** POISONOUS itself (drawn over Venomous). */
  poisonous: boolean;
  /** WINDFURY or MEGA_WINDFURY. */
  windfury: boolean;
  /** MEGA_WINDFURY itself (drawn over Windfury). */
  megaWindfury: boolean;
  stealth: boolean;
  frozen: boolean;
  /** TECH_LEVEL: the card's tavern tier. */
  tier: number;
  /** Died in this step: shown for this step, gone from the next. */
  dying: boolean;
}

/** A leaderboard row: the hero shown, its place, health, armor and tavern tier. */
export interface BgLeader {
  slot: number;
  heroCardId: string;
  place: number;
  health: number;
  armor: number;
  tier: number;
  local: boolean;
  /** Health 0 or below. */
  dead: boolean;
}

/** Our choice: the options as offered and what was picked. */
export interface BgChoice {
  kind: 'HERO' | 'DISCOVER' | 'TRINKET' | 'QUEST';
  sourceCardId?: string;
  options: string[];
  picked: string[];
}

/** One step: what happened and every card shown after it. */
export interface BgFrame {
  index: number;
  turn: number;
  phase: Phase;
  kind: StepKind;
  /** Seconds since the game started: those of the `T` or `F` line the step follows (0 before the first). */
  seconds: number;
  /** The card the step is about (bought, sold, played, moved, the attacker, a trigger's source). */
  actor?: BgCard;
  /** The attack's defender or the play's target. */
  target?: BgCard;
  /** Ordered by side, zone, position, id. */
  cards: BgCard[];
  /** Ordered by slot. */
  leaderboard: BgLeader[];
  choice?: BgChoice;
  /** Gold left: RESOURCES + TEMP_RESOURCES - RESOURCES_USED, at least 0. */
  gold: number;
  /** The turn's gold: RESOURCES. */
  maxGold: number;
  /** Our tavern tier. */
  tier: number;
  /** The end of a combat. */
  result?: 'WIN' | 'LOSS' | 'TIE';
  taken: number;
  dealt: number;
  /** The final place (the step of the game's end). */
  place: number;
  /** A move: the minion's slot before it. */
  movedFrom: number;
}

/** One event line applied between two frames. */
export type BgChange =
  /** `E`: the card is shown; its tags replace the ones it had. */
  | { kind: 'show'; id: number; side: Side; zone: string; position: number; cardId: string; type: string;
      tags: Record<string, number> }
  /** `X`: the card left view. */
  | { kind: 'leave'; id: number }
  /** `Y`: the card died. */
  | { kind: 'die'; id: number }
  /** `Z`: the card moved to another slot. */
  | { kind: 'move'; id: number; position: number }
  /** `V n`: a tag of a card. */
  | { kind: 'tag'; id: number; tag: string; value: number }
  /** `V L`: a tag of our player (gold, tavern tier). */
  | { kind: 'player'; tag: string; value: number }
  /** `L`: a leaderboard row. */
  | { kind: 'leader'; slot: number; heroCardId: string; place: number; health: number; armor: number; tier: number;
      local: boolean }
  /**
   * `H slot card left price lock` (Hearthpulse P1b, a lobby with hero rerolls or a locked hero): slot `slot` (1-16, the
   * option's place in the `C HERO` that follows) of our hero choice shows `cardId`; `left` rerolls the slot still has,
   * `price` the number on the reroll tokens, `locked` a hero offered locked. Every slot when the choice is offered, then
   * each slot that changed at a reroll and at the pick, all before the `C HERO`: the changes of the hero choice's step.
   */
  | { kind: 'heroSlot'; slot: number; cardId: string; left: number; price: number; locked: boolean }
  /** `b` (format 6): a beat inside a combat step; 0 stands for `-`. Not produced before format 6 is read. */
  | { kind: 'beat'; beat: 'ATTACK' | 'TRIGGER' | 'POWER' | 'DEATHS'; source: number; target: number;
      keyword: string | null };

/** An `H` line: a slot of our hero choice. */
export type BgHeroSlot = Extract<BgChange, { kind: 'heroSlot' }>;

/** A frame and the lines applied after the frame before it and up to it, in file order. */
export interface BgStep {
  frame: BgFrame;
  changes: BgChange[];
}

/** The file's header line (`ReplayHeader`): only these fields; the summary keeps all of its own. */
export interface ReplayHeaderJson {
  kind: string;
  truncated?: boolean;
  events: number;
  summary?: {
    mode?: string; heroCardId?: string; placement?: number;
    /** The lobby's minion types (Battlegrounds): `BEAST`, `DEMON`, … as Hearthpulse writes them; empty when not read. */
    tribes?: string[] | null;
    /**
     * The lobby's Deity (Hearthpulse P1b): the game entity's `BACON_GLOBAL_OLD_GOD_DBID` and its card id when the app's
     * card data knows it; absent when the lobby has none or the app did not write them. A value of another form is left
     * out (the file still reads).
     */
    deityDbfId?: number;
    deityCardId?: string;
    /**
     * The file's events carry the Deity's sigil when the game shows one (Hearthpulse, written since 2026-12-09 with the
     * Battlegrounds events): no sigil line then means no medallion. Absent in an older file, which cannot tell (a
     * reader may fall back to `deityDbfId`). A value of another form is left out.
     */
    deitySigils?: boolean;
    [key: string]: unknown;
  };
}

export interface BgReplay {
  version: 4 | 5 | 6;
  header: ReplayHeaderJson;
  /** The game hit the event cap, a combat the step cap, or the file a ceiling of this package; it stops there. */
  truncated: boolean;
  steps: BgStep[];
}

export type ParseError = 'NOT_A_REPLAY' | 'UNSUPPORTED_FORMAT' | 'NOT_BATTLEGROUNDS' | 'NO_STEPS' | 'TOO_LARGE';

export type ParseResult = { ok: true; replay: BgReplay } | { ok: false; error: ParseError };

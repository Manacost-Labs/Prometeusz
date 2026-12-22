// The contract "@hearthpulse/hpr" of TASK-2026-12-05-web-replay-player. Frames serialize to the JSON that
// Hearthpulse's BgFramesGoldenTests writes (contract "Кадры JSON"): keys of absent optional values are left out.

/** Ours (`L`), Bob's offer (`B`), the combat opponent's (`O`), our Duos partner's in combat (`P`, format 5). */
export type Side = 'L' | 'B' | 'O' | 'P';

export type Phase = 'Start' | 'Shop' | 'Combat' | 'End';

export type StepKind = 'Start' | 'TurnStart' | 'Play' | 'HeroPower' | 'Use' | 'Attack' | 'Choice' | 'End' | 'Buy'
  | 'Sell' | 'Upgrade' | 'Refresh' | 'Freeze' | 'Move' | 'CombatStart' | 'Deaths' | 'Trigger' | 'CombatEnd'
  | 'Pass' | 'Receive';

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

/** An Arena run's score before and after the game of the file (`ReplayArenaScore`): 0-12 wins, 0-5 losses. */
export interface ArenaScore {
  winsBefore: number;
  lossesBefore: number;
  winsAfter: number;
  lossesAfter: number;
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
    /**
     * Constructed: the events carry the tags of a minion's sleep (Hearthpulse, written since 2026-12-17), so `asleep`
     * can be read; absent in an older file, whose minions never sleep. A value of another form is left out.
     */
    minionSleep?: boolean;
    /**
     * Constructed: the events carry a player's spell damage and doubling tags and a hand card's script data
     * (Hearthpulse, written since 2026-12-17), read as `CnPlayer.spell` and `CnCard.script1`/`script2`; absent in an
     * older file. A value of another form is left out.
     */
    liveText?: boolean;
    /**
     * Battlegrounds: our favorite finisher and the one that ended each combat, by turn (Hearthpulse, written since
     * 2026-12-21); absent in an older file. Read `finishers` with `finishersOf`, which leaves broken entries out.
     */
    finisherId?: number | null;
    finishers?: { turn: number; id: number }[] | null;
    /**
     * Constructed: the events carry a face-up secret's `EXHAUSTED` and `SECRET_LOCKED` and a location's
     * `LOCATION_ACTION_COOLDOWN`, read from the changes (one an `E` line leaves out is 0), what a play or a use was aimed
     * at (`CnFrame.target`) and both players' `FATIGUE` (Hearthpulse, written since 2026-12-21). Absent in an older file,
     * which cannot tell and mostly has no targets. A value of another form is left out.
     */
    playDetails?: boolean;
    /**
     * The events carry what the client draws beside the cards (Hearthpulse, written since 2026-12-22). Constructed: the
     * corpse counters (`CnPlayer.corpses`), which card triggered (`trigger` changes) and the rope (`CnFrame.rope`, `rope`
     * changes). Battlegrounds: the tavern's prices (`pricesOf`). Absent in an older file: a missing counter, trigger,
     * rope or price then says nothing. A value of another form is left out.
     */
    clientFields?: boolean;
    /** Arena: the run's score (Hearthpulse, written since 2026-12-21). A value of another form is left out. */
    arena?: ArenaScore;
    /**
     * Battlegrounds Duos: the partner's hero, the card id of its leaderboard row (written since 2026-12-21). A value of
     * another form is left out.
     */
    partnerHeroCardId?: string;
    [key: string]: unknown;
  };
}

export interface BgReplay {
  /** Set by `parseReplay` (absent from `parseHpr`): tells the two kinds of `AnyReplay` apart. */
  kind?: 'battlegrounds';
  version: 4 | 5 | 6;
  header: ReplayHeaderJson;
  /** The game hit the event cap, a combat the step cap, or the file a ceiling of this package; it stops there. */
  truncated: boolean;
  steps: BgStep[];
}

export type ParseError = 'NOT_A_REPLAY' | 'UNSUPPORTED_FORMAT' | 'NOT_BATTLEGROUNDS' | 'NO_STEPS' | 'TOO_LARGE';

export type ParseResult = { ok: true; replay: BgReplay } | { ok: false; error: ParseError };

// Constructed (Standard, Wild, Arena; P4r): the events of format 2-4 folded as Hearthpulse's `MatchReplay.ParseSeen`
// folds them (`src/Hearthpulse.Core/Replay/MatchReplay.cs`): what the player saw during the game, the post-game part
// (`N`, `K` lines) left out (docs/match-replay.md, "The rule").

/** Ours (`L`) and the opponent's (`O`). */
export type CnSide = 'L' | 'O';

/** The steps of a Constructed game (`ReplayActionKind`); the mulligan has two: the offer as chosen, the new cards. */
export type CnStepKind = 'Start' | 'Mulligan' | 'TurnStart' | 'Play' | 'HeroPower' | 'Use' | 'Attack' | 'Choice' | 'End';

/** Our PLAYSTATE at the end. */
export type CnResult = 'WON' | 'LOST' | 'TIED' | 'CONCEDED';

/**
 * A card shown after a step: a `BgCard` (its keywords, stats; `tier` 0) and what Constructed adds. A card back (the
 * opponent's hand and secrets) has `cardId` '' and `type` '', no stats.
 */
export interface CnCard extends BgCard {
  /** PREMIUM, retained for the exact cosmetic finish of face-up cards. */
  premium?: number;
  side: CnSide;
  /** `PLAY`, `HAND` or `SECRET`; a card dying in the step keeps `PLAY` (and `dying`). */
  zone: string;
  cost: number;
  /** A weapon's durability left (HEALTH or DURABILITY minus DAMAGE) is `health`, as Hearthpulse reads it. */
  lifesteal: boolean;
  dormant: boolean;
  immune: boolean;
  silenced: boolean;
  /** The DEATHRATTLE tag. */
  deathrattle: boolean;
  /**
   * A minion in play that cannot attack yet, as the client draws its "Zzz" (`EntityBase.IsAsleep`): only in a file whose
   * summary has `minionSleep` (Hearthpulse, since 2026-12-17); false in older files, a card back, a dying card.
   */
  asleep: boolean;
  /** A quest's or questline's QUEST_PROGRESS and QUEST_PROGRESS_TOTAL (0 when the file does not have them). */
  questProgress: number;
  questTotal: number;
  /**
   * A face-up card in our hand: its TAG_SCRIPT_DATA_NUM_1 and _2, the numbers the game puts in its text's `{0}` and
   * `{1}` (a counter, a growing damage). 0 in a file without `liveText`, and in any other zone.
   */
  script1: number;
  script2: number;
  /** A card back in the opponent's hand: how it got there as the player saw it (`start`, `drawn`, `created`, …); else ''. */
  origin: string;
  /** The player turn it entered its zone (0: the opening hand and the mulligan). */
  entered: number;
}

/** A player's counters after a step. */
export interface CnPlayer {
  /** Cards in the deck (`D` lines). */
  deck: number;
  /** Mana crystals this turn: RESOURCES + TEMP_RESOURCES. */
  mana: number;
  /** RESOURCES_USED. */
  used: number;
  /** OVERLOAD_LOCKED: crystals locked this turn. */
  locked: number;
  /** OVERLOAD_OWED: crystals to lock next turn. */
  owed: number;
  /**
   * The spell damage a spell's `$N` gets (CURRENT_SPELLPOWER), how often it is doubled (SPELLPOWER_DOUBLE) and how
   * often a spell's healing `#N` is (HEALING_DOUBLE + SPELL_HEALING_DOUBLE). Null in a file without `liveText`: a
   * reader may add up its minions' spell damage from the card data.
   */
  spell: { power: number; double: number; healDouble: number } | null;
  /**
   * The Death Knight's corpse counter: the corpses left to spend. Absent while the client shows no counter for this
   * player, and in a file without `clientFields`.
   */
  corpses?: number;
}

/** The rope: `elapsed` seconds of a turn of `limit` have passed. */
export interface CnRope {
  elapsed: number;
  limit: number;
}

/** Our mulligan, by replay ids of our hand: the offer (the Coin left out), what went back and what came instead. */
export interface CnMulligan {
  /** `choose`: the offer as we chose it; `deal`: the new cards are in. */
  stage: 'choose' | 'deal';
  offered: number[];
  replaced: number[];
  received: number[];
}

/** Our choice (Discover and the like): the options as card ids and what was picked. */
export interface CnChoice {
  /** The file's word: `GENERAL`, `TARGET`, … */
  kind: string;
  sourceCardId?: string;
  options: string[];
  picked: string[];
}

/** One step of a Constructed game: what happened and the table after it. */
export interface CnFrame {
  index: number;
  /** The game's TURN (game turns 2N - 1 and 2N are both players' turn N); 0 before the first. */
  turn: number;
  /** The players' own turn number, (turn + 1) / 2; 0 during the mulligan. */
  playerTurn: number;
  /** Whose turn it is; null before it is known. */
  active: CnSide | null;
  /** The step belongs to the mulligan (before MAIN_READY). */
  mulligan: boolean;
  kind: CnStepKind;
  /** Who acted: the card's side, else the side to act. */
  by: CnSide | null;
  /** Seconds since the game started: those of the `T` line the step follows (0 before the first). */
  seconds: number;
  /** The card played or used, the attacker. */
  actor?: CnCard;
  /**
   * What the play or use was aimed at, or the attack's defender, after the step. A play's or use's keeps the card it was
   * when aimed at (a minion a spell turned into a Sheep names itself here). Absent for no target and for a card back.
   */
  target?: CnCard;
  /** Both sides' heroes, hero powers, weapons, minions, locations, hands and secrets; ordered by side, zone, position, id. */
  cards: CnCard[];
  players: { L: CnPlayer; O: CnPlayer };
  choice?: CnChoice;
  /** The mulligan's two steps: our offer and what became of it. */
  offer?: CnMulligan;
  /** The end: our PLAYSTATE. */
  result?: CnResult;
  /**
   * The rope as the step began: present when it was burning (`ropeBurns`). One that lit during the step is in its
   * changes. Never in a file without `clientFields`.
   */
  rope?: CnRope;
}

/** One event line applied between two frames (the rule of the BG changes). */
export type CnChange =
  /** `E`: the card is shown (or moved to another zone); its tags replace the ones it had. */
  | { kind: 'show'; id: number; side: CnSide; zone: string; position: number; cardId: string; type: string;
      tags: Record<string, number> }
  /** `X`: the card left view (into a deck, a hidden zone, set aside). */
  | { kind: 'leave'; id: number }
  /** `E` into the graveyard of a minion, weapon, location or hero in play: it died. */
  | { kind: 'die'; id: number }
  /** `E` into the graveyard of anything else (a spell that resolved), or from the hand: gone. */
  | { kind: 'gone'; id: number }
  /** `Z`: the card moved within its zone. */
  | { kind: 'move'; id: number; position: number }
  /** `V n`: a tag of a card. */
  | { kind: 'tag'; id: number; tag: string; value: number }
  /** `V L` / `V O`: a tag of a player (mana, the mulligan's state, PLAYSTATE as a number of its own: 0). */
  | { kind: 'player'; side: CnSide; tag: string; value: number }
  /** `D`: the side's deck holds `count` cards. */
  | { kind: 'deck'; side: CnSide; count: number }
  /**
   * `t n KEYWORD`: the card triggered; what follows is what it did. The client plays an effect on it by `keyword`
   * (`TRIGGER_VISUAL`, `DEATHRATTLE`, `SECRET`, `LIFESTEAL`, …). Only a card the player saw. `cardId` and `side` are its own
   * at that moment: an opponent's secret is revealed on its way to the graveyard under a new id no frame shows.
   */
  | { kind: 'trigger'; id: number; side: CnSide; cardId: string; keyword: string }
  /**
   * `r elapsed limit`: the turn's clock while the rope burns. The first of a turn is the moment it lit; then one ahead of
   * each step taken under it and one at the turn's end. `ropeBurns` is false for the one that puts it out (an away
   * player's first move gives the full limit back).
   */
  | { kind: 'rope'; elapsed: number; limit: number };

export interface CnStep {
  frame: CnFrame;
  changes: CnChange[];
}

export interface CnReplay {
  kind: 'constructed';
  version: 2 | 3 | 4;
  header: ReplayHeaderJson;
  /** The game hit the event cap or a ceiling of this package; it stops there. */
  truncated: boolean;
  steps: CnStep[];
}

/** A replay of either kind (`parseReplay`). */
export type AnyReplay = BgReplay | CnReplay;

export type ReplayResult = { ok: true; replay: AnyReplay } | { ok: false; error: ParseError };

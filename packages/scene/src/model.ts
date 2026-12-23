import type { Phase, Side } from '@hearthpulse/hpr';
import type { Badge } from './minion-marks.ts';

/** What an object on the table is drawn as. */
export type ObjKind =
  | 'minion' // Card_Play_Ally
  | 'spell' // a tavern spell in Bob's row (card render)
  | 'hero' // Card_Play_Bacon_Hero
  | 'bob' // Card_Play_Guide
  | 'heroPower' // Card_Play_HeroPower
  | 'button' // Card_Play_GameModeButton
  | 'hand' // a card in our hand (card render)
  | 'choice' // an offered card (card render)
  | 'trinket' // a trinket or quest reward (portrait)
  | 'leader' // a leaderboard tile
  | 'portal' // the Duos portal to the partner's table (BaconFX_Duos_DeckPortal)
  | 'weapon' // a Constructed weapon: its round portrait, attack and durability (P4r stand-in until P2l)
  | 'counter' // a number on a dark disc: a deck's cards, the opponent's mana (P4r stand-in until P2l)
  | 'screen' // the hero choice, the end screen, the combat table's corners (screens/)
  // The standard game on P2l's table (P4t, `constructed/actors.ts`):
  | 'location' // Card_Play_Location in a row
  | 'secret' // a secret, quest or sigil round the hero's portrait (Card_Play_Secret_<class>, Card_Play_Quest)
  | 'deck' // a deck by its thickness (BoardStandardGame's DeckStates) and its count
  | 'mana' // a side's mana: our crystals (Resource) and counter, the opponent's counter
  | 'history' // a tile of the column of played cards (HistoryTile_*, `constructed/history.ts`)
  | 'cnScreen'; // the end turn button, Your Turn, the mulligan's banner and X marks, Fatigue, victory and defeat

/** Stat colour: white, buffed above the card (green), damaged health (red). */
export type Tone = 'plain' | 'buffed' | 'damaged';

/**
 * One object of the scene at one moment. Positions are the actor root in Unity world units; the effect fields
 * (`lift` to `splatValue`) are 0 in every snapshot and only move during a step's animation.
 */
export interface Obj {
  key: string;
  kind: ObjKind;
  /** Replay id of the card, 0 for objects that are not cards of the file (Bob, buttons, choice, leaderboard). */
  id: number;
  side: Side | null;
  cardId: string;
  /** The picture of words a screen shows beside its card (`text.strings` key): the hero choice banner's minion types. */
  words?: string;
  x: number;
  y: number;
  z: number;
  scale: number;
  /** Rotation around the vertical axis, degrees. */
  rot: number;
  /** Lean about the X axis, degrees: the hero leans back as it hits (clip `HeroAttack_Attack_Friendly`). */
  tilt: number;
  /** Turn about the Z axis, degrees: a summoned minion as it drops (clip `AllyInPlaySpawn`). */
  roll: number;
  alpha: number;
  attack: number;
  health: number;
  armor: number;
  attackTone: Tone;
  healthTone: Tone;
  /** Tavern tier shown on the object (leaderboard tile, Bob's tier badge). */
  tier: number;
  /** The gold on the object's coin (render/price.ts); -1: no coin. */
  price: number;
  golden: boolean;
  premium: number;
  taunt: boolean;
  /** Divine shield: 1 whole, 0 none; between, the shield is popping. */
  shield: number;
  reborn: boolean;
  poisonous: boolean;
  venomous: boolean;
  windfury: boolean;
  stealth: boolean;
  frozen: boolean;
  deathrattle: boolean;
  /** A card that triggers (`TRIGGER_VISUAL`): the bolt under a minion (`Card_Play_Ally_Trigger_Quick`), a weapon, a location, a hero power. */
  trigger: boolean;
  /** The badge of its card's own keyword, in the bolt's place (`minion-marks.ts`); '' without one. */
  badge: Badge | '';
  /** Constructed (P2l): immune (`Card_Play_Ally_Immune` on a minion), silenced (`Card_Play_Ally_Silence`), dormant
   * (`Card_Play_Ally_Dormant`'s glass). */
  immune: boolean;
  silenced: boolean;
  dormant: boolean;
  /** Constructed (P2l): lifesteal, the heart under a minion (`Card_Play_Ally_Lifesteal_Quick`). */
  lifesteal: boolean;
  /** Constructed (P2l): elusive, can't be targeted by spells or hero powers (`Card_Play_Ally_Untargetable`). */
  elusive: boolean;
  /** Constructed (P2l): an enrage minion damaged, its rage on (`Card_Play_Ally_Enrage`). */
  enraged: boolean;
  /**
   * Constructed: a minion that cannot attack yet (hpr `CnCard.asleep`, the client's `EntityBase.IsAsleep`). Its Zzz is
   * the particles of `Card_Play_Ally_Zzz` (particles.json `std.zzz`, `constructed/fx.ts`): no mesh of its own.
   */
  asleep: boolean;
  /** A Duos partner's card in our row (format 5). */
  partner: boolean;
  /**
   * Leaderboard tile outlined red: the hero we fight in this combat, or in the tavern the last one we fought (the next
   * one's tile stands out to the right instead; recording 20.5, 9:08).
   */
  opponent: boolean;
  /** Hero power used this turn; freeze button held; leaderboard: dead; choice: picked. */
  used: boolean;
  /** Leaderboard: the place icon of the tile (1 the crown, 2-4 the numbered circles), 0 none. */
  rank: number;
  /** A Duos leaderboard by teams: the upper (1) or lower (2) hero of a team's tile; 0, a tile of its own. */
  team: 0 | 1 | 2;
  /** Leaderboard: our own tile (the blue frame). */
  ours: boolean;
  /** Leaderboard: a hero of the combat being fought (the swords on its tile). */
  fighting: boolean;
  /** Leaderboard: the hero's full health, what its health bar is measured against. */
  maxHealth: number;
  /** Raised above the table (Unity y). */
  lift: number;
  /** Scale bump: 0 rest, 1 = the clip's full grow. */
  pop: number;
  /** Glow of a source, an impact or a buff, 0..1. */
  flash: number;
  /** Death: 0 alive, 1 dissolved. */
  dissolve: number;
  /**
   * The glow of a summoned minion (`Card_Play_Ally_Spawn_Minion`), 0..1. Our rack: how many of its last crystals are still
   * being born (its counter has them already).
   */
  summon: number;
  /** The health gem's jump as damage changes its number, 0..1 (recording 881-887, 1060-1068); a new secret's rune, the
   * share left of it (P4t). */
  hurt: number;
  /** The red outline of an attacking minion, 0..1: from its rise to its impact (recording 841-880, 1058-1061). */
  outline: number;
  /**
   * A weapon's sheath doors (`Sheathe_meshes`, P4t): 0 open, 1 closed. Between, the doors play the client's clips:
   * `HeroWeapon_Sheathe` while the weapon is `used` (closing), `HeroWeapon_UnSheathe` while not (opening). A secret's
   * sheath and a location's doors the same way, by their own clips.
   */
  sheath: number;
  /** A legendary's dragon round the frame of a minion or a tavern spell (`Actor.m_eliteObject`, `Unique_Ally_Dragon`, `Unique_Ability_Dragon`): the card data's `elite`. */
  elite: boolean;
  /** Constructed: a secret that cannot go off (SECRET_LOCKED), its doors shut over it (`Card_Play_Secret_Locked`). */
  locked: boolean;
  /** Constructed: the crack of a minion whose Spellburst or Frenzy waits (`Card_Play_Ally_Spellburst`, `_Frenzy`). */
  spellburst: boolean;
  frenzy: boolean;
  /**
   * How far a change of the object's look has played, 0..1 in a straight line over its `DETAIL_MS` row (render/details.ts);
   * 1 at rest. Which change it is the look itself says: with `taunt` the shield comes, without it it breaks. Hero power:
   * the flip of `used`.
   */
  usedTurn: number;
  tauntTurn: number;
  /** The shield's birth, or without a shield its death; the pop of a combat (`shield` between 0 and 1) is not this. */
  shieldTurn: number;
  stealthTurn: number;
  rebornTurn: number;
  silenceTurn: number;
  dormantTurn: number;
  /** Spellburst's and Frenzy's end: the crack stays until it. */
  burstTurn: number;
  /** A hero's armor: the shield folds together as it comes, shakes and splits as the last of it goes (`armor` 0). */
  armorTurn: number;
  /** A hero's Windfury: the curls come one after the other, then fade; a secret's lock: it opens. */
  windfuryTurn: number;
  lockTurn: number;
  /** Bob's tier badge rung by a new tier (`BadgeSwing`). */
  tierTurn: number;
  /** The light over a Duos team's tile as it comes (`Bacon_TilePlayer_Spawn_glow`). */
  revealTurn: number;
  /** The Duos portal: a card goes in (`DETAIL_MS.pass`). */
  passTurn: number;
  /** The glow of a battlecry under its minion (`Card_Play_Ally_BattleCry`), 0..1. */
  battlecry: number;
  /** Damage splat opacity and its number. */
  splat: number;
  splatValue: number;
  /**
   * An offered hero of a hero choice whose slots were rerolled (the file's `H` lines, P1b): how the slot looked before
   * each reroll of the choice, in order (the object itself is how it looks at the pick). Absent without rerolls.
   */
  history?: readonly HeroLook[];
  /**
   * The standard game (P4t): what the frame says of the object's look beyond its card. A secret's class (the hero's,
   * for a card back), a card's type and class in the hand; a side's mana: `temp` crystals of the turn. The Duos end screen's frame: the
   * partner's hero. Absent elsewhere.
   */
  look?: string;
  /**
   * How long ago the text of a signature card began to go away, ms (0 and less: all there): the pointer's doing, never
   * the replay's. Absent: a card in the hand has none, a large one has it.
   */
  text?: number;
}

/** An offered hero's slot at one moment of the choice: the hero, its armor and its Reroll (`H slot card left price lock`). */
export interface HeroLook {
  cardId: string;
  armor: number;
  /** The number on the reroll token. */
  price: number;
  /** Rerolls the slot still has: none, its Reroll plate is empty. */
  left: number;
  locked: boolean;
}

export interface SceneState {
  phase: Phase;
  /** `standard`: P2l's table of the standard game (P4t). */
  board: 'tavern' | 'combat' | 'standard';
  gold: number;
  maxGold: number;
  tier: number;
  /** Our final place on the End step, else 0. */
  place: number;
  /** The leaderboard frame's glow, 0..1 (on from the first combat, recording 0:13.5). */
  glow: number;
  /**
   * The socket whose hero the combat's end knocked out, from its crater on ('' none): the combat table shows that
   * socket's back plate. An empty socket of a living hero (it flies out to hit) stays dark (QA P4i Q1).
   */
  crater: '' | 'L' | 'O';
  objects: Record<string, Obj>;
}

/** The changes of a look at rest, and none of the looks that are off by default: what every new object starts with. */
export const DETAILS_AT_REST = {
  elite: false, locked: false, spellburst: false, frenzy: false, usedTurn: 1, tauntTurn: 1, shieldTurn: 1, stealthTurn: 1, rebornTurn: 1,
  silenceTurn: 1, dormantTurn: 1, burstTurn: 1, armorTurn: 1, windfuryTurn: 1, lockTurn: 1, tierTurn: 1, revealTurn: 1, passTurn: 1, battlecry: 0,
} as const satisfies Partial<Obj>;

/** The changes of a look (`DETAIL_MS`), 0..1. */
type TurnProp =
  | 'usedTurn' | 'tauntTurn' | 'shieldTurn' | 'stealthTurn' | 'rebornTurn' | 'silenceTurn' | 'dormantTurn' | 'burstTurn' | 'armorTurn'
  | 'windfuryTurn' | 'lockTurn' | 'tierTurn' | 'revealTurn' | 'passTurn';

/** The fields of `Obj` a track may change. */
export type NumProp =
  | 'x' | 'y' | 'z' | 'scale' | 'rot' | 'tilt' | 'roll' | 'alpha' | 'lift' | 'pop' | 'flash' | 'dissolve' | 'shield'
  | 'splat' | 'summon' | 'hurt' | 'outline' | 'sheath' | TurnProp | 'battlecry';
export type StepProp =
  | 'kind' | 'attack' | 'health' | 'armor' | 'attackTone' | 'healthTone' | 'golden' | 'premium' | 'taunt' | 'reborn'
  | 'poisonous' | 'venomous' | 'windfury' | 'stealth' | 'frozen' | 'deathrattle' | 'trigger' | 'badge' | 'used' | 'splatValue' | 'tier'
  | 'cardId' | 'opponent' | 'rank' | 'ours' | 'fighting' | 'maxHealth' | 'immune' | 'silenced' | 'dormant' | 'lifesteal' | 'elusive' | 'enraged' | 'asleep'
  | 'elite' | 'locked' | 'spellburst' | 'frenzy' | 'price'
  // Constructed alone (`constructed/choreo.ts`): no snapshot of the Battlegrounds has one to change.
  | 'look';
export type GlobalProp = 'board' | 'gold' | 'maxGold' | 'tier' | 'place' | 'phase' | 'glow' | 'crater';

export const NUM_PROPS: readonly NumProp[] = [
  'x', 'y', 'z', 'scale', 'rot', 'tilt', 'roll', 'alpha', 'lift', 'pop', 'flash', 'dissolve', 'shield', 'splat',
  'summon', 'hurt', 'outline', 'sheath', 'usedTurn', 'tauntTurn', 'shieldTurn', 'stealthTurn', 'rebornTurn', 'silenceTurn',
  'dormantTurn', 'burstTurn', 'armorTurn', 'windfuryTurn', 'lockTurn', 'tierTurn', 'revealTurn', 'passTurn', 'battlecry',
];
export const STEP_PROPS: readonly Exclude<StepProp, 'look'>[] = [
  'kind', 'attack', 'health', 'armor', 'attackTone', 'healthTone', 'golden', 'premium', 'taunt', 'reborn', 'poisonous',
  'venomous', 'windfury', 'stealth', 'frozen', 'deathrattle', 'trigger', 'badge', 'used', 'splatValue', 'tier', 'cardId', 'opponent',
  'rank', 'ours', 'fighting', 'maxHealth', 'immune', 'silenced', 'dormant', 'lifesteal', 'elusive', 'enraged', 'asleep',
  'elite', 'locked', 'spellburst', 'frenzy', 'price',
];

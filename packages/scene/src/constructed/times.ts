// The times of the Constructed steps (`choreo.ts`, `moves.ts`, `fx.ts`).
import { PART } from '../timings.ts';

/** The Constructed steps' own times (ms at x1; калибровать by a recording of the client). */
export const CN_MS = {
  start: 600,
  /** A mulligan step: the cards to their row, the chosen marks; the replacements dealt. */
  mulligan: 700,
  turnStart: 650,
  /** A drawn card from the deck to the hand (the opponent's on P2l's table; ours comes as its lines show it). */
  draw: 450,
  /**
   * A card of ours coming into the hand (`Card_Hand_Ally_SummonIn`, a location's and a hero's alike, fsm.json): lines and
   * rays, at 0.8 s the card shows raised and comes down in 0.5 s; a spell or a weapon (`Card_Hand_Ability_SummonIn`,
   * `_Weapon_`) shows at 1.167 s in its echo. A created one is waited for as long as its condensation gathers (0.5 s),
   * the rest plays over the next step. Ждёт записи: a drawn one flies from the deck to be there as it shows.
   */
  handIn: { shown: 800, echo: 1167, down: 500, wait: 500 },
  /** The opponent's (`Card_Hidden_SummonIn`): 0.4 s, up in 0.4 s in the red glow, its rays at 0.9 s, down at 2.9 s in 0.1 s. */
  hiddenIn: { wait: 400, rise: 400, back: 2900, down: 100 },
  /** Our card from the hand to its place on the table (a secret; every card without P2l's table). */
  flight: 420,
  /**
   * Our card out of the hand (`Card_Hand_*_SummonOut`, fsm.json): the actor rises by `AllyInHandDeath` in 0.25 s in the
   * lines of `ScryLines` and is hidden at 0.8 s (a hero at 0.85 s), where its spell on the table starts.
   * Ждёт записи: over that rise it also comes to its place (in the game the player's hand has brought it there).
   */
  handRise: 250,
  handOut: 800,
  handOutHero: 850,
  /**
   * The opponent's card back out of their hand (`Card_Hidden_SummonOut`): up in 0.4 s (iTween easeOutQuad) in its red
   * glow, hidden at 0.5 s.
   */
  hiddenRise: 400,
  hiddenOut: 500,
  /** Ждёт записи: when the opponent's card shows large (code of the client): as its back is gone. */
  bigCard: 500,
  /** Ждёт записи: from one card's leaving a deck to the next one's, when a step draws several; the last leaves by `drawLast`. */
  drawNext: 150,
  drawLast: 600,
  /** The card shown large: in, held, out. */
  shownIn: 180,
  shownHold: 650,
  shownOut: 200,
  /** A hero power or a location: its flash, then its impact. */
  power: 350,
  /** A hero power, a location or a battlecry with a target: its arrow is on the table this long before the impact. */
  aim: 600,
  /** How long a damage number stays (in the game until the next action; here within the step). */
  splat: 900,
  /** From the impact to a dying minion's or location's death; a weapon's has a wait of its own. */
  deathAfter: 450,
  /** `effect:death`, `effect:std.location.death`: the clip that darkens it, its tremble, the actor hidden in the debris. */
  death: { dark: 333, shake: 500, gone: 500 },
  /** `effect:std.weapon.death`: 0.5 s of nothing, the tremble, the actor hidden. */
  weaponDeath: { wait: 500, shake: 500, gone: 1000 },
  /**
   * A hero knocked out (`Card_Play_Hero_EndGame_Lose_Impact`, `hero.death`, on ours; `Card_Play_Hero_EndGame_Win`,
   * `std.hero.win`, on the opponent's when we win; particles.json): its cracks fade in, at 0.5 s (State 3) RootObject
   * is hidden as its debris fly; the spell is done at 3.467 s (its None state), and the end screen comes after it.
   */
  heroExplode: 500,
  heroExploded: 3467,
  choice: 700,
  end: 1200,
  /** P2l's table (P4t): Your Turn in, held, out (калибровка: the client's TurnStartIndicator plays ≈ 1.5 s). */
  yourTurnIn: 220,
  yourTurnHold: 900,
  yourTurnOut: 260,
  /**
   * The Fatigue card: in, held (калибровка), then gone at once: its Death (`Card_Hand_Fatigue_Death`, `std.fatigue.death`)
   * hides the actor at 0 as its smoke bursts. The hero's `Card_Play_Hero_Fatigue_Death` (`std.hero.fatigue`) waits
   * 1.0 s, then strikes (smoke, the reaper's sounds): it starts 1 s before the card goes, so the strike, the card's
   * smoke and the damage land together (an assumption: the client's order of the two spells is code).
   */
  fatigueIn: 250,
  fatigueHold: 1000,
  fatigueStrike: 1000,
  /** Several failed draws in one step: from a card's coming to the next one's. */
  fatigueNext: 1450,
  /**
   * A weapon equipped (`std.weapon.summon`, fsm.json): its glow fades in, waits 1 s and the weapon shows as it fades out.
   * The step lasts until the glow is whole; the weapon shows over the next one.
   */
  weaponGlow: 683,
  weaponShown: 1683,
  /** A weapon's sheath doors closing and opening: the lengths of the client's `HeroWeapon_Sheathe` (0.7 s) and
   * `HeroWeapon_UnSheathe` (0.333 s) clips (clips.json), which the doors play in their own time. */
  sheathe: 700,
  unsheathe: 333,
  /**
   * A location's doors: closing by the client's `Location_OpenToClose` (0.833 s), opening by `Location_ClosedToAjar`
   * (0.35 s) and `Location_AjarToOpen` (1.417 s) one after the other.
   */
  locationClose: 833,
  locationOpen: 1767,
  /** A secret's birth: the length of the client's `Secret_SpawnIn` clip (0.55 s) on its node. */
  secretBirth: 550,
  /** Its rune after the birth (the FSM's Birth, State 2): the length of `Secret_Runes` / `Secret_Runes_Hunter`. */
  secretRune: 917,
  /** A secret's sheath going on and off: the client's `Secret_SheathOn` (0.5 s) and `Secret_SheathOff` (0.333 s). */
  secretSheathOn: 500,
  secretSheathOff: 333,
  /**
   * A secret that goes off (`std.secret.banner.*`): its spell waits `Secret_ShakeTime` (0.5 s) before the banner opens. What
   * the secret does lands no sooner. Ждёт записи: how long the client's code holds the effect back.
   */
  secretShake: 500,
  /**
   * A quest's progress rising (`QuestController`, fsm.json `actor:std.quest`): the Action state `ScaleUp` switches
   * `Quest_Progress_Text` on with the new "x/y" and grows it to 1.2 in 0.25 s (iTween easeOutQuad); `ScaledUp` waits
   * `m_ProgressUpdateDelay` (1 s), then `ScaleDown` (State 2) shrinks it to 0 in 0.5 s (easeInCubic) and switches it off.
   */
  questProgress: { grow: 250, hold: 1000, shrink: 500 },
} as const;

/** From a choice's first card to its pick, which lights then; what it gives comes after it. */
export const CHOICE_PICK = PART.choiceIn + 150;

/** `GameStart_HeroSocketIn_opponent` (clips.json, 1.533 s): [ms, x, y, z] from the socket; ours is `CLIENT.socketIn`. */
export const SOCKET_IN_OPPONENT = [
  [0, 1.688, 9.938, -2.875], [33, 1.647, 9.786, -2.806], [67, 1.535, 9.358, -2.619], [100, 1.369, 8.699, -2.339], [167, 0.933, 6.858, -1.608],
  [233, 0.466, 4.612, -0.824], [267, 0.26, 3.445, -0.479], [300, 0.093, 2.307, -0.199], [333, -0.019, 1.242, -0.012], [367, -0.059, 0.433, 0.056],
  [400, -0.044, 0.36, 0.046], [467, 0, 0.06, 0], [733, 0, 0.06, 0], [900, 0, 0.052, 0], [1267, 0, 0.015, 0], [1533, 0, 0, 0],
] as const;
/** ...and its rotation keys, [ms, about X, about Y, about Z]. */
export const SOCKET_TURN_OPPONENT = [
  [0, 0, 0, 0], [133, 8.3, 0.7, 3.8], [333, 26.3, 6.8, 13.6], [367, 26.9, 7.1, 14], [400, 20.1, 3.9, 9.9], [433, 7.1, 0.6, 3.3], [467, 0, 0, 0],
] as const;

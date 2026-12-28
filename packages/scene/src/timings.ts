import type { StepKind } from '@hearthpulse/hpr';

// Step timings at x1, in milliseconds (x2 and x4 divide every value). Each names its source: the client's clips,
// controllers and FSM, frames of the owner's recording (R4, gaps.md §3, ±17 ms), or the design where neither has it
// ("не измерено"). The same table with frame numbers: docs/scene.md, "Timings".

/** Pause after the last track of a step (design §П1). */
export const PAUSE = 150;

/** Client data. */
export const CLIENT = {
  /** `AllyAttack_Freindly_BIRTH_AnimEvents`: `OnStateFinished` at 0.533 s, then the attacker leaves (video 0.55 s). */
  attackBirth: 533,
  /** `m_AllyInfo` and `m_HeroInfo.m_MoveToTargetDuration` 0.12 s, linear (video 0.083-0.117 s, the hero 0.13 s). */
  moveToTarget: 120,
  /** `m_HeroInfo.m_MoveBackDuration` 0.88 s, easeOutExpo (video: back to the eye after 0.35 s). */
  heroMoveBack: 880,
  /**
   * `AllyAttack_IMPACT_Hit` (in `Card_Play_Ally`'s animations, not the hero's): the hit minion bounces twice, [ms, y]
   * of its keys (row units)...
   */
  impactHit: 483,
  hitLift: [[0, 0], [250, 0.36], [333, 0], [383, 0.318], [433, 0], [467, 0.081], [483, 0]],
  /** ...grows to x1.152 and back (in `pop`, where 1 is x1.14)... */
  hitPop: [[0, 0], [250, 0.152 / 0.14], [333, 0]],
  /** ...and rocks: Unity Euler angles [ms, about X, about Z] at its rotation keys. */
  hitTurn: [[0, 0, 0], [133, -17.9, -11.5], [250, -22.4, -14.4], [317, -5.1, -2.3], [350, 5.4, 0.7], [383, 14.6, 0.1],
    [417, 4.8, 0.5], [433, 0, 0], [467, -3.6, -3.9], [483, 0, 0]],
  /** `AllyInPlay_FinishAttack`: the attacker, back in its slot, settles onto the table (video 14.75 -> 15.0 s). */
  finishAttack: 300,
  /** `AllyInPlaySpawn`: the summoned minion hangs at y 3.2 (0.25 s), then drops onto the table leaning towards the
   * camera and turning (`spawnTurn`) and lands upright at 0.483 s. */
  spawn: 483,
  spawnHang: 250,
  spawnDrop: 217,
  /**
   * ...its rotation at the clip's keys as Unity Euler angles: [ms, about X, about Z] (Y stays within 1.5°). It leans to
   * 49.6° about X and turns up to 19.8° about Z, then lands upright.
   */
  spawnTurn: [[0, 0, 0], [150, -9.8, -0.7], [250, -22.7, 4.4], [350, -35.3, 17.2], [400, -41.3, 19.8], [467, -49.6, 10.3], [483, 0, 0]],
  /** `Actor_Summon_In`: the summon spell finishes at 1.167 s (`OnSpellStateFinished`). */
  summonIn: 1167,
  /** `Card_Play_Ally_Spawn_Minion`: its glow fades in over 0.683 s (`AllyInPlay_SummonMinionGlowFadeIn`)... */
  summonGlowIn: 683,
  /** ...and out over 0.35 s (`...FadeOut`). */
  summonGlowOut: 350,
  /** Taunt FSM, birth: `iTweenScaleTo` 0.9776 in 0.4 s easeOutElastic. */
  tauntIn: 400,
  /** `HeroAttack_Attack_Friendly`: the thrown hero comes down from 5.46 above its way onto the target (0 -> 0.167 s)... */
  heroHigh: 5.46,
  /** ...leaning about X up to 32.9° at its impact... */
  heroTilt: 32.9,
  /** ...and is upright again 0.083 s later (0.25 s). */
  heroTiltBack: 83,
  /**
   * `GameStart_HeroSocketIn_player` (clips.json `named`, 37.2, 1.53 s): our hero from high above its socket into it, as
   * [ms, x, y, z] of the root's position keys (from the socket; still from 0.467 s but for a settle of 0.06)...
   */
  socketIn: [[0, -1.367, 9.967, 1.25], [100, -1.284, 9.967, 1.301], [133, -1.174, 9.682, 1.255], [167, -1.003, 8.905, 1.13],
    [200, -0.794, 7.748, 0.952], [233, -0.57, 6.326, 0.742], [267, -0.356, 4.752, 0.526], [300, -0.174, 3.14, 0.325],
    [333, -0.048, 1.604, 0.165], [367, 0, 0.483, 0.068], [400, 0, 0.373, 0.029], [467, 0, 0.09, 0], [833, 0, 0.086, 0],
    [1333, 0, 0.038, 0], [1533, 0, 0, 0]],
  /** ...and its rotation keys as Unity Euler angles [ms, about X, about Z]: leaning up to 30.6° as it falls, upright at 0.467 s. */
  socketInTurn: [[0, 0, 0], [33, 6.1, -4.2], [67, 17.7, -12.1], [100, 24.7, -16.1], [133, 26.2, -15.4], [300, 30.4, -2.5],
    [333, 30.6, -0.7], [367, 30.6, 0], [400, 22.7, 0], [433, 7.9, 0], [467, 0, 0]],
  /** `HeroAttack_Attack_Opponent`: the opponent's hero comes down from 4.92 (0 s)... */
  heroHighOpponent: 4.92,
  /** ...leaning the other way, to -45.7° about X (rotation x -0.388 at 0.15 s). */
  heroTiltOpponent: -45.7,
} as const;

/** Frames of the recording (gaps.md §3). */
export const VIDEO = {
  /** The attacker rises x1.14 (`AllyInPlay_ReadyAttack` is 0.25 s; the rise is done after 0.18-0.23 s). */
  readyAttack: 200,
  /** ...and is x1.16-1.20 at the impact (855 -> 881): pop 1.3 = x1.18 on its way to the target. */
  attackGrow: 1.3,
  /**
   * Our hero at its impact is 147 px high of 1080 (frame 1153), squashed by its lean: 36° about X, where the clip
   * `HeroAttack_Attack_Friendly` has 32.9° (`CLIENT.heroTilt`; at 32.9° ours was 160 px).
   */
  heroLean: 36,
  /** The attacker is back in its slot 0.03-0.05 s after the impact (frames 882 -> 884). */
  attackReturn: 40,
  /**
   * A damage splat stays until the next attacker rises (1.33 s: 1061 -> 1136; 2.55 s after a death with a summon:
   * 882 -> 1035); this long at most when no attack follows...
   */
  splat: 2550,
  /** ...and fades over 5 frames as the next attack starts (1136 -> 1141). */
  splatFade: 90,
  /**
   * A splat comes small the frame after the impact and swells past its size, whole from the start, then dips under it
   * and settles (калибровка по видео, P4q; the pack has no curve of `DamageSplat`'s scale): x0.2 in 882, x0.65 in 884,
   * x0.95 in 885, the largest x1.32 in 888, the smallest x0.82 in 897, at its size from 906 (QA P4n §1.2: star boxes
   * 108x128 -> 149x178 -> 91x113 -> 107-113x127-134). Rows [ms after the impact, size]; `splatGrow` is the last.
   */
  splatPop: [[0, 0], [17, 0.2], [33, 0.65], [50, 0.95], [100, 1.32], [250, 0.82], [400, 1]] as readonly (readonly [number, number])[],
  splatGrow: 400,
  /**
   * The health gem of a damaged card jumps as its number changes: x1.7 two to three frames after the impact, back by
   * the eighth (881 -> 883 -> 887, 1060 -> 1062 -> 1068).
   */
  hurt: 133,
  hurtGrow: 0.7,
  /** A divine shield that took the hit stays whole 1.13 s (881 -> 948)... */
  shieldHold: 1130,
  /** From the impact until the dying minion vanishes: 1.067 / 1.05 s (881 -> 945, 1061 -> 1124). */
  impactToDeath: 1050,
  /** The dying minion's portrait is gone within one frame (1123 -> 1124); no darkening. */
  vanish: 17,
  /** Tavern <-> combat: the table turns over in 0.13 s (804 -> 812, 26560 -> 26566). */
  boardTurn: 130,
  /**
   * The table turns as a whole (P4n; QA P4l Q6): the next table with all of its objects comes in under the one before,
   * which fades out over it with its objects whole, Bob over the leaving opponent. The swap `boardSwap` ms into the turn,
   * the one before gone `boardFade` ms later, linearly: the recording's share of the next table in a patch of the board
   * 0.07 at +17, 0.19 +33, 0.48 +67, 0.77 +100, 0.96 +133 (13.4 s, 804 -> 813), the same slope back to the tavern (20.03 s,
   * 1202 -> 1210). Калибровка по видео (P4d's 83 ms after the middle of the turn faded a table without its objects).
   */
  boardSwap: 17,
  boardFade: 117,
  /** Combat start: the first attack begins 0.48 s after the turn (812 -> 841). */
  combatHold: 480,
  /** Bob hands out his row: every offer in its slot 0.27 s after it starts (refresh 39563 -> 39580, after a combat 0.27 s). */
  rowIn: 270,
  /**
   * The old row is gone at once: in the frame after the click, without the lift of `refresh.out`'s clip (659.383 ->
   * 659.400; QA P2g Q3, the coordinator's decision: the client's data lift it for 0.25 s).
   */
  rowOut: 0,
  /** New offers show 3 frames after the refresh (39563 -> 39566)... */
  rowAppear: 50,
  /** ...one after another, seven in 4 frames (39566 -> 39570)... */
  rowStagger: 11,
  /** ...about 8 px of a 95 px minion at first (39566). */
  rowFrom: 0.08,
  /** The hero's hit: from its impact until the table turns to the tavern 0.8 s (19.233 -> 20.0-20.05 s). */
  heroAfter: 800,
  /**
   * A hero knocked out by the hit: its portrait is gone 0.45 s after the impact (879.733 -> 880.183: the socket's
   * orange plate with the cracks shows)...
   */
  heroCrater: 450,
  /**
   * ...and its debris come together three frames later, as `Card_Play_Hero_EndGame_Lose_Impact` State 3 starts
   * (880.233: the frame and portrait whole in pieces, flying from 880.333; P4i).
   */
  heroDebris: 500,
  /** ...and the table stays 1.42 s after the impact while they fly and fall (879.733 -> 881.15, the turn at 881.167). */
  heroKnockedOut: 1420,
  /** The hero's splat shows 0.05 s after its impact (frames 1154 -> 1157). */
  heroSplat: 50,
  /** The hero rises in 4 frames (1136 -> 1140)... */
  heroRise: 67,
  /** ...and is thrown 9 frames after it began (1145; the impact in 1153, 0.28 s). */
  heroThrow: 150,
  /** ...and then breaks in the frame the broken ring of particles shows (15.817 -> 15.833; QA K3b Q3). */
  shieldGone: 17,
  /**
   * A minion summoned as another dies (its deathrattle) starts 0.217 s after the dying one vanished: gone in 945, the
   * summon lands in 987 as `AllyInPlaySpawn` ends (0.483 s), so it began in 958; the next attack still rises in 1022.
   */
  summonAfterDeath: 217,
  /**
   * The summoned minion shows this far into `AllyInPlaySpawn` (started in 958): over the slot nothing until 979, faint in
   * 980, see-through in 981-986, whole as it lands in 987 (review P4f m4).
   */
  summonShows: 350,
  /**
   * The end of a won round (`Bacon_EndRound_BuffHeroAttack_Impact_Variable`, one per survivor of the winner, as many
   * stars as its tier): the survivors' stars come one after another (876.27-876.53: 65 ms)...
   */
  starsStagger: 65,
  /** ...hover over them 0.35 s once grown (combat 1: 18.58 -> 18.93), the clip's 0.6 s to grow them... */
  starsHover: 350,
  starsGrown: 600,
  /** ...and their burst at the gem fades before the hero rises (878.5 -> 878.75). */
  burstFade: 300,
  /**
   * A freeze's white wipe over Bob's row is gone 1 s after the freeze (60.9 -> 61.9 s: light px of the row 18 600 at its
   * peak +583, 9 600 held +717 to +933, 720 at +1000; QA P4l): a freeze the table turns after waits for it (калибровка по
   * видео, P4m).
   */
  freezeWipe: 1000,
} as const;

const HERO_IMPACT = VIDEO.heroThrow + CLIENT.moveToTarget;

/** The FSM of the stars: they leave for the hero at 1.9-2.14 s and burst there at 2.4 s (`end.round.hero`). */
export const STARS_FSM = { leave: 1900, burst: 2400 } as const;

/**
 * When the stars of `survivors` effects (in order) burst at the hero (ms into the combat end): the last survivor's
 * starts `starsStagger` later each, its hover is cut to `starsHover` (the effect's clock skips the rest).
 */
export function starsBurstAt(survivors: number): number {
  return Math.max(0, survivors - 1) * VIDEO.starsStagger + VIDEO.starsGrown + VIDEO.starsHover + (STARS_FSM.burst - STARS_FSM.leave);
}

/** How long the combat end waits before the hero rises: at the last burst, while it is still in its place (QA K3b Q9). */
export function endRoundLead(survivors: number): number {
  return survivors > 0 ? starsBurstAt(survivors) + VIDEO.burstFade : 0;
}
/** A minion's impact into its step: the birth state, then the throw (video 0.650 / 0.667 s). */
const ATTACK_IMPACT = CLIENT.attackBirth + CLIENT.moveToTarget;
/**
 * A combat end that follows the hero's own Attack step: its share of `VIDEO.heroAfter` (the split between the two
 * steps is ours, the sum is measured).
 */
const AFTER_HERO_ATTACK = 150;

/** The step's own action. */
export const KIND_MS: Readonly<Record<StepKind, number>> = {
  Start: 300,
  // Board turn, then Bob's row (video 0.13 + 0.27 s).
  TurnStart: VIDEO.boardTurn + VIDEO.rowIn,
  Buy: 500,
  // Duos: the flight to or from the partner badge; into the portal it is `DETAIL_MS.pass`.
  Pass: 850,
  Receive: 850,
  Sell: 450,
  Play: 550,
  Refresh: VIDEO.rowIn,
  Upgrade: 500,
  Freeze: 400,
  Move: 300,
  HeroPower: 500,
  Use: 500,
  Trigger: 300,
  Choice: 700,
  // Board turn and the hold until the first attack, which starts after this step's pause.
  CombatStart: VIDEO.boardTurn + VIDEO.combatHold - PAUSE,
  // Impact at 653, then the defender's recoil (the attacker is back at impact + 40 and settles inside it).
  Attack: ATTACK_IMPACT + CLIENT.impactHit,
  // The dying stay until 1 s after the impact of the attack before (its tail after the impact plus the pause),
  // vanish within a frame, then the neighbours close up.
  Deaths: VIDEO.impactToDeath - (CLIENT.impactHit + PAUSE) + VIDEO.vanish + 250,
  // The hero's hit (impact at 270), then the table stays until the turn to the tavern.
  CombatEnd: HERO_IMPACT + VIDEO.heroAfter - PAUSE,
  End: 1000,
};

/**
 * A triple (`Bacon_TripleMerge_Impact_MergeMinion`, `Bacon_TripleMerge_CustomSpawn`, P2g): each copy flies to
 * `CenterPoint` (world (-7.92, 4, -4.44)) in 0.3 s, turned upright in 0.2 s, hidden at 0.35 s (Goldenize); the golden
 * card is set there, shown and moves to its slot in the hand in 0.35 s.
 */
export const TRIPLE = { center: [-7.92, 4, -4.44], fly: 300, turn: 200, gone: 350, spawn: 350 } as const;

/**
 * A new offer of Bob's comes in by `refresh.in`'s clip `Bacon_MinionSwap_SpawnIn` (P2g, `scene/clips/`), from when it
 * shows: its size 0 -> 1.2 at 133 ms, held to 167, 1.0 at 250; its height 0 -> 2 at 133, held to 167, 0.4 at 250,
 * held to 567, down at 667; its tier flag at the spell's `Action Impact` (800 ms). The recording agrees: 659.583-659.62
 * the row ≈ 1.3 its size (1.2 and 2 units nearer the camera at 19.6), its size by 659.68, the flags at 660.237 (+854 ms
 * after the click, +804 after the row shows); the row stands still from ≈ 659.85. The step lasts until the flags (QA
 * P4h Q1). The clip's wobble: `SPAWN_IN_TURN`.
 */
export const SPAWN_IN = { peak: 133, hold: 167, down: 250, hover: 567, land: 667, flag: 800, size: 1.2, height: 2, float: 0.4 } as const;

/**
 * The wobble of `Bacon_MinionSwap_SpawnIn`, `_01` and `_02` (its FSM's `Random Anim` picks one per offer): the
 * rotation keys as Unity Euler angles [ms, about X, about Z], every second frame of the clip (Y stays within 10°; P4i).
 */
export const SPAWN_IN_TURN: readonly (readonly (readonly [number, number, number])[])[] = [
  [[0, -11.8, 0], [33, -18.5, -3.5], [67, -20.5, -10.6], [100, -19.5, -16.1], [133, -17.1, -15], [167, -15, 1.1], [200, -14.1, 11.5],
    [233, -13.4, 18.3], [267, -11.9, 18.5], [300, -9.1, 12.1], [333, -2.8, 6], [367, 3.9, 0], [400, 4.7, -3.3], [433, -0.2, -3.9],
    [467, -4.5, -3.6], [500, -4.6, -2.5], [533, -3.1, -0.9], [567, -1.8, 0], [600, -1.1, 0], [633, -0.5, 0], [667, 0, 0]],
  [[0, -60, 0], [33, -53.2, -2], [67, -46.9, -6.6], [100, -39.6, -11.6], [133, -30, -15], [167, -15, -15], [200, -15.5, -15.2],
    [233, -18.7, -13.6], [267, -2, -1.3], [300, 25.3, 16.3], [333, 8.9, 5.6], [367, -12, -10], [400, -7.2, -15], [433, 6.9, -16.1],
    [467, 15, -15], [500, 8.8, -10.4], [533, -3.3, -3.5], [567, -11.3, 0], [600, -10.3, 0], [633, -5.1, 0], [667, 0, 0]],
  [[0, -29.7, 0], [33, -29.4, -2.7], [67, -28.9, -8.5], [100, -26.4, -13.7], [133, -19.9, -15], [167, -4, -7.4], [200, 8.7, -2.6],
    [233, 18.8, 0.6], [267, 24.4, 2.2], [300, 22.6, 1.2], [333, 3.9, -5], [367, -12, -10], [400, -10.1, -7.1], [433, -3.1, -0.8],
    [467, 1.9, 3.6], [500, 1.4, 3.4], [533, -1.2, 1.3], [567, -3, 0], [600, -2.5, 0], [633, -1.3, 0], [667, 0, 0]],
];

/**
 * A spell of ours out of the hand (`Card_Hand_Coin_SummonOut`: type 1 of the hand's spells, 161 in Battlegrounds;
 * particles.json): 6 up in its own space by 0.4 s (iTween easeOutQuad), which the hand squashes to an eighth, in its glow;
 * at 0.5 s it is hidden and its rays burst. Ждёт записи: where the client has it by then. Battlegrounds brings it to the
 * middle of the table meanwhile, an ordinary game shows it large first, so that it can be read.
 */
export const CAST = { rise: 400, out: 500, lift: 0.75 } as const;

/** Parts of steps (design §П1 unless named as client data or video frames above). */
export const PART = {
  /** A bought card on its way to the hand once released: recording 34.3 -> 34.6 s (0.2-0.3 s); the drag is the player's. */
  buyFlight: 250,
  /**
   * A purchase's coin (`coins.buy`) leaves our hero this long after the bought card's flight is over: it bursts at Bob
   * 0.2 s after the card is in the hand (QA P4h: the card in 2098-2102, the burst 2112-2114; P4i had 230, the burst 33 ms
   * late by QA P4i: калибровка по видео, P4k).
   */
  buyCoin: 197,
  /** A sale's coin (`coins.sell`: 0.3 s from Bob to our hero) lands: the gold changes then (P2g data). */
  sellCoin: 300,
  playFlight: 350,
  playLand: 200,
  playImpact: 450,
  /** The attacker's impact into an Attack step. */
  attackImpact: ATTACK_IMPACT,
  /** A Deaths step: how long the dying stand before they vanish. */
  deathHold: VIDEO.impactToDeath - (CLIENT.impactHit + PAUSE),
  powerImpact: 300,
  moveLift: 300,
  shift: 250,
  pulse: 300,
  flash: 300,
  heroImpact: HERO_IMPACT,
  /** An Attack step of a hero: after its impact, until the combat end takes over. */
  heroAttackAfter: VIDEO.heroAfter - PAUSE - AFTER_HERO_ATTACK - PAUSE,
  /** A combat end right after the hero's own Attack step: no second hit. */
  afterHeroAttack: AFTER_HERO_ATTACK,
  tie: 400,
  choiceIn: 400,
  choiceLeave: 150,
  leaders: 300,
  appear: 200,
  fade: 200,
  /** Our marks on pause: not part of the step and not divided by the speed. */
  marksIn: 120,
  /** Autoplay step under prefers-reduced-motion. */
  reducedStep: 1000,
} as const;

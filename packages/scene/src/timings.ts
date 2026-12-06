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
  /** `AllyAttack_IMPACT_Hit`: the defender's recoil. */
  impactHit: 483,
  /** `AllyInPlay_FinishAttack`: the attacker, back in its slot, settles onto the table (video 14.75 -> 15.0 s). */
  finishAttack: 300,
  /** `AllyInPlaySpawn`: the minion drops from y 3.2 onto the table. */
  spawn: 483,
  /** Divine shield FSM: the Idle state waits 0.6 s after the hit... */
  shieldWait: 600,
  /** ...then destroy: `iTweenScaleTo` 0.6 s easeInQuad and colour 0.6 s (gone 1.2 s after the hit; video 1.15 s). */
  shieldPop: 600,
  /** Taunt FSM, birth: `iTweenScaleTo` 0.9776 in 0.4 s easeOutElastic. */
  tauntIn: 400,
} as const;

/** Frames of the recording (gaps.md §3). */
export const VIDEO = {
  /** The attacker rises x1.14 (`AllyInPlay_ReadyAttack` is 0.25 s; the rise is done after 0.18-0.23 s). */
  readyAttack: 200,
  /** The attacker is back in its slot 0.03-0.05 s after the impact (frames 882 -> 884). */
  attackReturn: 40,
  /** A damage splat lives 1.27-1.33 s from the impact (frames 1061 -> 1137-1141)... */
  splat: 1300,
  /** ...and fades over its last 5 frames (1136 -> 1141). */
  splatFade: 90,
  /** From the impact until the dying minion vanishes: 0.98 / 1.03 s (881 -> 940, 1061 -> 1123). */
  impactToDeath: 1000,
  /** The dying minion's portrait is gone within one frame (1123 -> 1124); no darkening. */
  vanish: 17,
  /** Tavern <-> combat: the table turns over in 0.13 s (804 -> 812, 26560 -> 26566). */
  boardTurn: 130,
  /** Combat start: the first attack begins 0.48 s after the turn (812 -> 841). */
  combatHold: 480,
  /** Bob hands out his row: every offer in its slot 0.27 s after it starts (refresh 0.27-0.30 s, after a combat 0.27 s). */
  rowIn: 270,
  /** The old row is gone in 1-2 frames (659.383 s). */
  rowOut: 33,
  /** The hero's hit: from its impact until the table turns to the tavern 0.8 s (19.233 -> 20.0-20.05 s). */
  heroAfter: 800,
  /** The hero's splat shows 0.05 s after its impact (frames 1154 -> 1157). */
  heroSplat: 50,
} as const;

/** Hero attack, until the impact: the rise before the throw is not in the measured frames (design, не измерено). */
const HERO_READY = 230;
/** The hero's impact into its step: rise, then the throw. */
const HERO_IMPACT = HERO_READY + CLIENT.moveToTarget;
/** A minion's impact into its step: the birth state, then the throw (video 0.650 / 0.667 s). */
const ATTACK_IMPACT = CLIENT.attackBirth + CLIENT.moveToTarget;
/** A combat end that follows the hero's own Attack step: only the rest of `VIDEO.heroAfter`. */
const AFTER_HERO_ATTACK = 150;

/** The step's own action. */
export const KIND_MS: Readonly<Record<StepKind, number>> = {
  Start: 300,
  // Board turn, then Bob's row (video 0.13 + 0.27 s).
  TurnStart: VIDEO.boardTurn + VIDEO.rowIn,
  Buy: 500,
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
  // The hero's hit (impact at 350), then the table stays until the turn to the tavern.
  CombatEnd: HERO_IMPACT + VIDEO.heroAfter - PAUSE,
  End: 1000,
};

/** Parts of steps (design §П1 unless named as client data or video frames above). */
export const PART = {
  buyFlight: 350,
  sellFlight: 450,
  playFlight: 350,
  playLand: 200,
  playImpact: 450,
  /** The attacker's impact into an Attack step. */
  attackImpact: ATTACK_IMPACT,
  /** A Deaths step: how long the dying stand before they vanish. */
  deathHold: VIDEO.impactToDeath - (CLIENT.impactHit + PAUSE),
  /** Offers that leave Bob's row (refresh, the turn to combat): faded within two frames. */
  rowOut: VIDEO.rowOut,
  /** New offers fly out of Bob one after another by this much, all landing at `VIDEO.rowIn`. */
  rowStagger: 15,
  /** A new offer starts at this share of its size and grows into its slot. */
  rowFrom: 0.3,
  powerImpact: 300,
  moveLift: 300,
  shift: 250,
  pulse: 300,
  flash: 300,
  /** The hero's attack: rise, throw, impact. */
  heroReady: HERO_READY,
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

import type { StepKind } from '@hearthpulse/hpr';

// Step timings at x1, in milliseconds. Contract "Тайминги" of TASK-2026-12-05-web-replay-player with design.md §П1.
// Where the client carries the number (research-3d.md section 4: legacy clips, `AttackSpellController`, PlayMaker
// FSM) it is taken from there and named; every other value is the design's starting value and is "калибровать по
// записи настоящей игры" (AC25). x2 and x4 divide every value.

/** Pause after the last track of a step. */
export const PAUSE = 150;

/** Client data (clips at 60 fps, `AttackSpellController_Battlegrounds_Minion`, FSM of the keyword spells). */
export const CLIENT = {
  /** `AllyInPlay_ReadyAttack`: the attacker rises (y +0.3007) and grows x1.14. */
  readyAttack: 250,
  /** `m_AllyInfo.m_MoveToTargetDuration`, linear. */
  moveToTarget: 120,
  /** `AllyAttack_IMPACT_Hit`: the defender's recoil. */
  impactHit: 483,
  /** `AllyInPlay_FinishAttack`: the attacker settles back. */
  finishAttack: 300,
  /** `AllyInPlay_Death`: desaturate to dark (`_Transistion` 0 -> 1). */
  death: 333,
  /** `AllyInPlaySpawn`: the minion drops from y 3.2 onto the table. */
  spawn: 483,
  /** Divine shield FSM, destroy: `iTweenScaleTo` 0.6 s easeInQuad and colour 0.6 s. */
  shieldPop: 600,
  /** Taunt FSM, birth: `iTweenScaleTo` 0.9776 in 0.4 s easeOutElastic. */
  tauntIn: 400,
} as const;

/** The step's own action (design table; Attack and Deaths from the client parts above). */
export const KIND_MS: Readonly<Record<StepKind, number>> = {
  Start: 300,
  TurnStart: 500,
  Buy: 500,
  Sell: 450,
  Play: 550,
  Refresh: 600,
  Upgrade: 500,
  Freeze: 400,
  Move: 300,
  HeroPower: 500,
  Use: 500,
  Trigger: 300,
  Choice: 700,
  CombatStart: 700,
  // ready 250 + move 120 = impact at 370, then the defender's recoil 483 (the attacker's return 300 runs inside it).
  Attack: CLIENT.readyAttack + CLIENT.moveToTarget + CLIENT.impactHit,
  // shake 150 (code, калибровать) + death clip 333, then the neighbours close up 250.
  Deaths: 150 + CLIENT.death + 250,
  CombatEnd: 1100,
  End: 1000,
};

/** Parts of steps (design §П1 unless named as client data above). */
export const PART = {
  buyFlight: 350,
  sellFlight: 450,
  playFlight: 350,
  playLand: 200,
  playImpact: 450,
  refreshOut: 250,
  refreshIn: 300,
  refreshStagger: 20,
  powerImpact: 300,
  moveLift: 300,
  /** Number on a damaged card, from the impact. */
  damageNumber: 700,
  deathShake: 150,
  /** Neighbours closing up or opening a slot outside Deaths. */
  shift: 250,
  pulse: 300,
  flash: 300,
  /** Hero hit at the end of combat: impact at 350, the number lasts 750 from it. */
  heroImpact: 350,
  heroHit: 700,
  heroNumber: 750,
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

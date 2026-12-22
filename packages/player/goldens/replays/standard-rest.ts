// A synthetic Standard game of what the fidelity list left for last (docs/fidelity.md): a secret set off by a hero power,
// blows on a hero by the thresholds of the standard game. No game of a player: every line is written by hand.
export const summary = { mode: 'Ranked', format: 'FT_STANDARD', gameType: 'GT_RANKED', playDetails: true, minionSleep: true };

const MINION = 'CORE_CS2_033 MINION ATK=3 COST=4 HEALTH=6';
const LARGE = 'CORE_CS2_222 MINION ATK=6 COST=7 HEALTH=6';
const MEGA = 'NEW1_030 MINION ATK=12 COST=10 HEALTH=12';
const TRIGGERS = 'CORE_BRM_006 MINION ATK=2 COST=3 HEALTH=4';
const THEIRS = 'CORE_CS2_231 MINION ATK=1 COST=0 HEALTH=5';

export const events = [
  'T 5 L 0',
  'E 1 L PLAY 0 HERO_08 HERO HEALTH=30', 'E 2 L PLAY 0 HERO_08bp HERO_POWER COST=2',
  'E 3 O PLAY 0 HERO_08 HERO HEALTH=30', 'E 4 O PLAY 0 HERO_08bp HERO_POWER COST=2',
  `E 10 L PLAY 1 ${MINION}`, `E 11 L PLAY 2 ${LARGE}`, `E 12 L PLAY 3 ${MEGA}`, `E 40 O PLAY 1 ${THEIRS}`,
  // Two that trigger, one of them silenced: the bolt under the first alone.
  `E 41 O PLAY 2 ${TRIGGERS}`, `E 42 O PLAY 3 ${TRIGGERS} SILENCED=1`,
  'E 43 O SECRET 1 - -',
  'D L 12', 'D O 12', 'S MAIN_READY', 'V L RESOURCES 7', 'V O RESOURCES 7',
  // 1: our hero power sets their secret off. 2-4: minions of 3, 6 and 12 strike their hero: the last throws the others up.
  'B', 'U 2 40', 'V L RESOURCES_USED 2', 'E 43 O SECRET 1 CORE_EX1_287 SPELL COST=3', 'V 40 DAMAGE 1', 'E 43 O GRAVEYARD 0 CORE_EX1_287 SPELL COST=3',
  'A 10 3', 'V 3 DAMAGE 3',
  'A 11 3', 'V 3 DAMAGE 9',
  'A 12 3', 'V 3 DAMAGE 21',
  'R WON',
];

// A synthetic Standard game of marks a minion keeps: spell damage and its silence, a taunt in stealth, plain and golden, an Inspire, an aura.
// No game of a player: every line is written by hand.
export const summary = { mode: 'Ranked', format: 'FT_STANDARD', gameType: 'GT_RANKED', playDetails: true, minionSleep: true };

const SPELL = 'CATA_483 MINION ATK=2 COST=4 HEALTH=5';
const HIDDEN = 'GDB_343 MINION ATK=2 COST=3 HEALTH=5 TAUNT=1 STEALTH=1';

export const events = [
  'T 5 L 0',
  'E 1 L PLAY 0 HERO_08 HERO HEALTH=30', 'E 2 L PLAY 0 HERO_08bp HERO_POWER COST=2',
  'E 3 O PLAY 0 HERO_08 HERO HEALTH=30', 'E 4 O PLAY 0 HERO_08bp HERO_POWER COST=2',
  // Spell damage of ours, silenced and not; a taunt in stealth beside a plain one, and a golden one of theirs.
  `E 10 L PLAY 1 ${SPELL}`, `E 11 L PLAY 2 ${SPELL} SILENCED=1`, `E 12 L PLAY 3 ${HIDDEN}`, 'E 13 L PLAY 4 GDB_343 MINION ATK=2 COST=3 HEALTH=5 TAUNT=1',
  `E 40 O PLAY 1 ${SPELL}`, `E 41 O PLAY 2 ${HIDDEN} PREMIUM=1`,
  // An Inspire's badge and an aura.
  'E 42 O PLAY 3 AT_006 MINION ATK=3 COST=4 HEALTH=5', 'E 43 O PLAY 4 CS2_122 MINION ATK=2 COST=3 HEALTH=2',
  'D L 12', 'D O 12', 'S MAIN_READY', 'V L RESOURCES 7', 'V O RESOURCES 7',
  // 1: the hidden one attacks and is hidden no more, its taunt stays. 2: a blow silences theirs.
  'B', 'A 12 3', 'V 12 STEALTH 0', 'V 3 DAMAGE 2',
  'A 10 40', 'V 40 DAMAGE 2', 'V 10 DAMAGE 2', 'V 40 SILENCED 1',
  'R WON',
];

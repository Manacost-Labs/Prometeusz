// A synthetic Standard game of a hero's armor: it comes, stands beside a weapon and an attack gem, is chipped and breaks.
// No game of a player: every line is written by hand.
export const summary = { mode: 'Ranked', format: 'FT_STANDARD', gameType: 'GT_RANKED', playDetails: true, minionSleep: true, clientFields: true };

const ELEMENTAL = 'CORE_CS2_033 MINION ATK=3 COST=4 HEALTH=6';

export const events = [
  'T 5 L 0',
  'E 1 L PLAY 0 HERO_01 HERO HEALTH=30 ATK=3', 'E 2 L PLAY 0 HERO_01bp HERO_POWER COST=2',
  'E 3 O PLAY 0 HERO_01 HERO HEALTH=30 ARMOR=5 DAMAGE=4', 'E 4 O PLAY 0 HERO_01bp HERO_POWER COST=2',
  `E 10 L PLAY 1 ${ELEMENTAL}`, `E 11 L PLAY 2 ${ELEMENTAL}`, 'E 12 L PLAY 0 CATA_580 WEAPON ATK=3 COST=3 DURABILITY=2',
  'D L 12', 'D O 12', 'S MAIN_READY', 'V L RESOURCES 7', 'V O RESOURCES 7',
  // 2: ours comes. 3: theirs is chipped. 4: the rest of it breaks, the hero is hurt.
  'B', 'V L RESOURCES_USED 2', 'U 2 -', 'V 1 ARMOR 2',
  'A 10 3', 'V 3 ARMOR 2',
  'A 11 3', 'V 3 ARMOR 0', 'V 3 DAMAGE 5',
  'R WON',
];

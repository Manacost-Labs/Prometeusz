// A synthetic Standard game of ice: a minion of theirs and their hero freeze, stand frozen through a turn, thaw.
// No game of a player: every line is written by hand.
export const summary = { mode: 'Ranked', format: 'FT_STANDARD', gameType: 'GT_RANKED', playDetails: true, minionSleep: true, clientFields: true };

const ELEMENTAL = 'CORE_CS2_033 MINION ATK=3 COST=4 HEALTH=6';

export const events = [
  'T 5 L 0',
  'E 1 L PLAY 0 HERO_08 HERO HEALTH=30', 'E 2 L PLAY 0 HERO_08bp HERO_POWER COST=2',
  'E 3 O PLAY 0 HERO_01 HERO HEALTH=30', 'E 4 O PLAY 0 HERO_01bp HERO_POWER COST=2',
  `E 10 L PLAY 1 ${ELEMENTAL}`, `E 20 O PLAY 1 ${ELEMENTAL}`, `E 21 O PLAY 2 ${ELEMENTAL}`,
  'D L 12', 'D O 12', 'S MAIN_READY', 'V L RESOURCES 7', 'V O RESOURCES 7',
  // 2: both freeze. 3: another blow, both stand in their mist. 5: the ice breaks.
  'B', 'V L RESOURCES_USED 2', 'U 2 20', 'V 20 FROZEN 1', 'V 3 FROZEN 1',
  'A 10 21', 'V 21 DAMAGE 3', 'V 10 DAMAGE 3',
  'T 6 O 40', 'V O RESOURCES_USED 0', 'S MAIN_READY',
  'B', 'V O RESOURCES_USED 2', 'U 4 -', 'V 20 FROZEN 0', 'V 3 FROZEN 0',
  'R WON',
];

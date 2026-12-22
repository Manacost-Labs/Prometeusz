// A synthetic Standard game of golden things turned over or worn: a golden hero power of each side, used in its own turn
// and face down in the other's, a golden weapon and a golden location. No game of a player: every line is written by hand.
export const summary = { mode: 'Ranked', format: 'FT_STANDARD', gameType: 'GT_RANKED', playDetails: true, minionSleep: true };

export const events = [
  'T 1 L 0',
  'E 1 L PLAY 0 HERO_09 HERO HEALTH=30', 'E 2 L PLAY 0 HERO_09bp HERO_POWER COST=2 PREMIUM=1',
  'E 3 O PLAY 0 HERO_05 HERO HEALTH=30', 'E 4 O PLAY 0 HERO_05bp HERO_POWER COST=2 PREMIUM=1',
  'E 11 L HAND 1 CATA_580 WEAPON ATK=3 COST=3 DURABILITY=2 PREMIUM=1', 'E 12 L HAND 2 CORE_REV_290 LOCATION COST=2 HEALTH=2 PREMIUM=1',
  'E 30 O HAND 1 - - ORIGIN=start', 'E 31 O HAND 2 - - ORIGIN=start',
  'D L 12', 'D O 12', 'S MAIN_READY', 'V L RESOURCES 10', 'V O RESOURCES 10',
  // 2, 3: our golden weapon and location. 4: our golden power is used and turns over.
  'B', 'V L RESOURCES_USED 3', 'E 11 L PLAY 0 CATA_580 WEAPON ATK=3 COST=3 DURABILITY=2 PREMIUM=1', 'P 11 -', 'V 1 ATK 3',
  'B', 'V L RESOURCES_USED 5', 'E 12 L PLAY 1 CORE_REV_290 LOCATION COST=2 HEALTH=2 PREMIUM=1', 'P 12 -',
  'B', 'U 2 1', 'V L RESOURCES_USED 7',
  // 5: the opponent's turn: ours lies face down. 6: theirs is used.
  'T 2 O 30', 'S MAIN_READY', 'V 1 ATK 0', 'D O 11', 'E 32 O HAND 3 - -',
  'B', 'U 4 1', 'V O RESOURCES_USED 2', 'V 1 DAMAGE 2',
  // 7: our turn: theirs lies face down, ours is face up again.
  'T 3 L 60', 'S MAIN_READY', 'V L RESOURCES_USED 0', 'V 1 ATK 3', 'D L 11', 'E 13 L HAND 1 CORE_CS2_029 SPELL COST=4',
  'R WON',
];

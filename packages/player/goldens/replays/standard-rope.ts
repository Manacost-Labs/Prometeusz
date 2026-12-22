// A turn of 75 s whose rope lights at 55 s and burns to the button. No game of a player: every line is written by hand.
export const summary = { mode: 'Ranked', format: 'FT_STANDARD', gameType: 'GT_RANKED', playDetails: true, minionSleep: true, clientFields: true };

export const events = [
  'T 5 L 0',
  'E 1 L PLAY 0 HERO_08 HERO HEALTH=30', 'E 2 L PLAY 0 HERO_08bp HERO_POWER COST=2',
  'E 3 O PLAY 0 HERO_08 HERO HEALTH=30', 'E 4 O PLAY 0 HERO_08bp HERO_POWER COST=2',
  'E 10 L PLAY 1 CORE_CS2_033 MINION ATK=3 COST=4 HEALTH=6', 'E 11 L PLAY 2 CORE_CS2_222 MINION ATK=6 COST=7 HEALTH=6',
  'E 12 L PLAY 3 CORE_CS2_231 MINION ATK=1 COST=0 HEALTH=1',
  'E 20 L HAND 1 CORE_CS2_029 SPELL COST=4', 'E 21 L HAND 2 CORE_CS2_024 SPELL COST=2',
  'E 40 O PLAY 1 CORE_CS2_222 MINION ATK=6 COST=7 HEALTH=6', 'E 41 O HAND 1 - -',
  'D L 12', 'D O 12', 'S MAIN_READY', 'V L RESOURCES 7', 'V O RESOURCES 7',
  // 2: it lights as the step ends. 3: it rolls out. 4: a quarter of it is gone half-way through. 5: it burns to the end.
  'A 10 3', 'V 3 DAMAGE 3', 'r 55 75',
  'A 11 3', 'V 3 DAMAGE 9', 'r 59 75',
  'A 12 3', 'V 3 DAMAGE 10', 'r 61 75',
  'B', 'U 2 3', 'V L RESOURCES_USED 2', 'V 3 DAMAGE 11', 'r 75 75',
  // 6: the time is out.
  'T 6 O 80', 'S MAIN_READY',
  'R WON',
];

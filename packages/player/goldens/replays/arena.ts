// The end of an Arena game with the run's score. No game of a player: every line is written by hand.
export const summary = { mode: 'Arena', gameType: 'GT_ARENA', arena: { winsBefore: 11, lossesBefore: 1, winsAfter: 12, lossesAfter: 1 } };

export const events = [
  'T 1 L 0',
  'E 1 L PLAY 0 HERO_08 HERO HEALTH=30', 'E 2 L PLAY 0 HERO_08bp HERO_POWER COST=2',
  'E 3 O PLAY 0 HERO_09 HERO DAMAGE=24 HEALTH=30', 'E 4 O PLAY 0 HERO_09bp HERO_POWER COST=2',
  'E 10 L HAND 1 CORE_CS2_029 SPELL COST=4', 'E 11 L HAND 2 CORE_CS2_033 MINION ATK=3 COST=4 HEALTH=6',
  'E 20 O HAND 1 - - ORIGIN=start', 'E 21 O HAND 2 - - ORIGIN=start',
  'D L 12', 'D O 11', 'S MAIN_READY', 'V L RESOURCES 9',
  'E 12 L PLAY 1 CORE_EX1_012 MINION ATK=1 HEALTH=1 COST=2',
  // The last spell of the game.
  'B', 'V L RESOURCES_USED 4', 'E 10 L PLAY 0 CORE_CS2_029 SPELL COST=4', 'P 10 3', 'V 3 DAMAGE 31',
  'E 10 L GRAVEYARD 0 CORE_CS2_029 SPELL COST=4', 'E 3 O GRAVEYARD 0 HERO_09 HERO DAMAGE=31 HEALTH=30',
  'V L PLAYSTATE WON', 'S FINAL_GAMEOVER', 'R WON',
];

/** The same game lost, the third loss of the run. */
export const lost = {
  summary: { ...summary, arena: { winsBefore: 4, lossesBefore: 2, winsAfter: 4, lossesAfter: 3 } },
  events: events.map(line => line.replace(/ WON$/, ' LOST')),
};

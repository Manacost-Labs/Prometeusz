// A synthetic Standard game of the rare things: a quest with its progress, a weapon, a frozen and an immune character,
// a dormant and a golden minion, the opponent's secret going off, Discover, fatigue to the death. No game of a player:
// every line is written by hand.
export const summary = { mode: 'Ranked', format: 'FT_STANDARD', gameType: 'GT_RANKED', playDetails: true, minionSleep: true };

export const events = [
  'T 1 L 0',
  'E 1 L PLAY 0 HERO_01 HERO HEALTH=30', 'E 2 L PLAY 0 HERO_01bp HERO_POWER COST=2',
  'E 3 O PLAY 0 HERO_05 HERO HEALTH=30', 'E 4 O PLAY 0 HERO_05bp HERO_POWER COST=2',
  'E 10 L HAND 1 TLC_602 SPELL COST=1', 'E 11 L HAND 2 CATA_580 WEAPON ATK=3 COST=3 DURABILITY=2',
  'E 12 L HAND 3 CATA_150 MINION ATK=8 COST=8 HEALTH=8',
  'E 30 O HAND 1 - - ORIGIN=start', 'E 31 O HAND 2 - - ORIGIN=start', 'E 32 O HAND 3 - - ORIGIN=start', 'E 33 O HAND 4 - - ORIGIN=start',
  'D L 2', 'D O 9',
  // 0: the mulligan.
  'S BEGIN_MULLIGAN', 'V L MULLIGAN_STATE INPUT', 'C MULLIGAN - TLC_602,CATA_580,CATA_150', 'c TLC_602', 'c CATA_580',
  'V L MULLIGAN_STATE DEALING', 'E 13 L HAND 0 CATA_585 SPELL COST=1', 'Z 13 3', 'X 12', 'V L MULLIGAN_STATE DONE',
  'S MAIN_READY', 'V L RESOURCES 10',
  // The quest, with its progress.
  'B', 'V L RESOURCES_USED 1', 'E 10 L SECRET 1 TLC_602 SPELL COST=1 QUEST_PROGRESS=0 QUEST_PROGRESS_TOTAL=6', 'P 10 -',
  // The weapon.
  'B', 'V L RESOURCES_USED 4', 'E 11 L PLAY 0 CATA_580 WEAPON ATK=3 COST=3 DURABILITY=2', 'P 11 -', 'V 1 ATK 3', 'V 10 QUEST_PROGRESS 4',
  // Our hero swings it.
  'A 1 3', 'V 3 DAMAGE 3', 'V 11 DAMAGE 1',
  'T 2 O 40', 'S MAIN_READY', 'V O RESOURCES 10', 'V 1 ATK 0',
  // The opponent's secret, face down.
  'B', 'V O RESOURCES_USED 2', 'X 30', 'E 34 O SECRET 1 - -', 'P 34 -',
  // Their minions: golden, taunt with a shield, one asleep in its cocoon.
  'B', 'V O RESOURCES_USED 5', 'X 31', 'E 35 O PLAY 1 CORE_CS2_231 MINION ATK=1 HEALTH=1 COST=0 PREMIUM=1', 'P 35 -',
  'E 36 O PLAY 2 CATA_432 MINION ATK=8 HEALTH=8 COST=8 TAUNT=1 DIVINE_SHIELD=1 LIFESTEAL=1 PREMIUM=1',
  'E 37 O PLAY 3 BT_934 MINION ATK=10 HEALTH=6 COST=5 DORMANT=1',
  'T 3 L 80', 'S MAIN_READY', 'V L RESOURCES 10', 'V L RESOURCES_USED 0', 'V 1 ATK 3', 'D L 0',
  'E 14 L HAND 2 CORE_CS2_033 MINION ATK=3 COST=4 HEALTH=6', 'E 15 L HAND 3 TIME_045 MINION ATK=1 COST=3 HEALTH=4 PREMIUM=1',
  // Ours.
  'B', 'V L RESOURCES_USED 4', 'E 14 L PLAY 1 CORE_CS2_033 MINION ATK=3 COST=4 HEALTH=6', 'P 14 -',
  'B', 'V L RESOURCES_USED 7', 'E 15 L PLAY 2 TIME_045 MINION ATK=1 COST=3 HEALTH=4 PREMIUM=1 POISONOUS=1 REBORN=1', 'P 15 -',
  // A spell at their minion.
  'B', 'V L RESOURCES_USED 8', 'E 13 L PLAY 0 CATA_585 SPELL COST=1', 'P 13 35', 'V 35 DAMAGE 1',
  'E 13 L GRAVEYARD 0 CATA_585 SPELL COST=1', 'E 35 O GRAVEYARD 1 CORE_CS2_231 MINION ATK=1 HEALTH=1 DAMAGE=1 PREMIUM=1',
  // Our hero swings into the secret: it turns up and goes off.
  'A 1 3', 'E 34 O SECRET 1 CORE_EX1_610 SPELL COST=2', 'V 1 DAMAGE 2', 'V 14 DAMAGE 2', 'V 15 DAMAGE 2', 'V 3 DAMAGE 6',
  'E 34 O GRAVEYARD 0 CORE_EX1_610 SPELL COST=2',
  'T 4 O 120', 'S MAIN_READY', 'V O RESOURCES 10', 'V O RESOURCES_USED 0', 'V 1 ATK 0',
  // Frozen: our hero and a minion; their hero cannot be hurt.
  'B', 'U 4 1', 'V O RESOURCES_USED 2', 'V 1 DAMAGE 4', 'V 1 FROZEN 1', 'V 14 FROZEN 1', 'V 3 IMMUNE 1', 'V 36 IMMUNE 1',
  // Their minion hits ours.
  'A 36 14', 'V 36 DIVINE_SHIELD 0', 'V 14 DAMAGE 10', 'E 14 L GRAVEYARD 0 CORE_CS2_033 MINION ATK=3 COST=4 HEALTH=6 DAMAGE=10',
  // The empty deck: fatigue.
  'T 5 L 160', 'S MAIN_READY', 'V L RESOURCES_USED 0', 'D L 0', 'V L FATIGUE 1', 'V 1 DAMAGE 5', 'V 3 IMMUNE 0', 'V 36 IMMUNE 0',
  // Discover.
  'C GENERAL TLC_602 CATA_150,TIME_009,CATA_155', 'c CATA_150', 'E 16 L HAND 1 CATA_150 MINION ATK=8 COST=8 HEALTH=8',
  'T 6 O 200', 'S MAIN_READY',
  'A 36 1', 'V 1 DAMAGE 30', 'E 1 L GRAVEYARD 0 HERO_01 HERO HEALTH=30 DAMAGE=30',
  'V L PLAYSTATE LOST', 'S FINAL_GAMEOVER', 'R LOST',
];

// A full hand of ten cards in our turn, some of another cost than their own, over a table of a silenced, a stealthed and
// a shielded golden minion. No game of a player: every line is written by hand.
export const summary = { mode: 'Ranked', format: 'FT_STANDARD', gameType: 'GT_RANKED', playDetails: true, minionSleep: true };

export const events = [
  'T 1 L 0',
  'E 1 L PLAY 0 HERO_08 HERO HEALTH=30', 'E 2 L PLAY 0 HERO_08bp HERO_POWER COST=2',
  'E 3 O PLAY 0 HERO_09 HERO HEALTH=30', 'E 4 O PLAY 0 HERO_09bp HERO_POWER COST=2',
  'D L 11', 'D O 14',
  // Cheaper than printed: the Fireball (4) and the minion of 10. Dearer: a minion of 5 and a secret of 3. The rest as printed.
  'E 10 L HAND 1 CORE_CS2_029 SPELL COST=1', 'E 11 L HAND 2 CORE_CS2_024 SPELL COST=2', 'E 12 L HAND 3 CORE_CS2_033 MINION ATK=3 COST=4 HEALTH=6',
  'E 13 L HAND 4 BE_013 MINION ATK=12 COST=0 HEALTH=12', 'E 14 L HAND 5 BE_150 MINION ATK=3 COST=2 HEALTH=2',
  'E 15 L HAND 6 BE_256 MINION ATK=5 COST=8 HEALTH=4', 'E 16 L HAND 7 CATA_485 SPELL COST=1', 'E 17 L HAND 8 BE_009 MINION ATK=7 COST=10 HEALTH=5',
  'E 18 L HAND 9 CORE_EX1_289 SPELL COST=5', 'E 19 L HAND 10 CATA_150 MINION ATK=8 COST=8 HEALTH=8 PREMIUM=1',
  'E 40 O HAND 1 - - ORIGIN=start', 'E 41 O HAND 2 - - ORIGIN=start', 'E 42 O HAND 3 - - ORIGIN=start',
  'S MAIN_READY', 'V L RESOURCES 10', 'V L RESOURCES_USED 3', 'V O RESOURCES 10',
  'E 20 L PLAY 1 BE_044 MINION ATK=3 COST=3 HEALTH=3 SILENCED=1', 'E 21 L PLAY 2 CORE_BT_701 MINION ATK=3 COST=1 HEALTH=1 STEALTH=1',
  'E 22 L PLAY 3 CATA_432t4 MINION ATK=2 COST=2 HEALTH=3 DIVINE_SHIELD=1 PREMIUM=1',
  'E 30 O PLAY 1 CORE_CFM_344 MINION ATK=3 COST=5 HEALTH=5 STEALTH=1', 'E 31 O PLAY 2 BE_002 MINION ATK=5 COST=5 HEALTH=5 TAUNT=1 SILENCED=1',
  'E 32 O PLAY 3 BE_142t MINION ATK=1 COST=1 HEALTH=1 DIVINE_SHIELD=1',
  // The opponent's next turn; ours again.
  'T 2 O 30', 'S MAIN_READY', 'T 3 L 60', 'S MAIN_READY',
  'R WON',
];

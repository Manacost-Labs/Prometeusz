// The things of the standard table that change by themselves: crystals spent, owed and locked, the end turn button turning
// green and grey, a location resting, a deck running out, cards of two classes in the hand. No game of a player: every
// line is written by hand.
export const summary = { mode: 'Ranked', format: 'FT_WILD', gameType: 'GT_RANKED', playDetails: true, minionSleep: true };

export const events = [
  'T 1 L 0',
  'E 1 L PLAY 0 HERO_02 HERO HEALTH=30', 'E 2 L PLAY 0 HERO_02bp HERO_POWER COST=2',
  'E 3 O PLAY 0 HERO_09 HERO HEALTH=30', 'E 4 O PLAY 0 HERO_09bp HERO_POWER COST=2',
  // Two classes on a minion, a spell, a location, a weapon and a legendary minion; nothing of it is cheaper than 3.
  'E 10 L HAND 1 CORE_EX1_259 SPELL COST=3', 'E 11 L HAND 2 DEEP_004 MINION ATK=5 COST=5 HEALTH=5', 'E 12 L HAND 3 DEEP_010 SPELL COST=4',
  'E 13 L HAND 4 DEEP_019 LOCATION COST=4 HEALTH=2', 'E 14 L HAND 5 END_001 WEAPON ATK=3 COST=3 DURABILITY=2',
  'E 15 L HAND 6 DEEP_007 MINION ATK=2 COST=3 HEALTH=3',
  'E 20 L PLAY 1 CORE_REV_290 LOCATION COST=3 HEALTH=3', 'E 30 O PLAY 1 CORE_CS2_033 MINION ATK=3 COST=4 HEALTH=6',
  'D L 1', 'D O 12', 'S MAIN_READY', 'V L RESOURCES 7', 'V O RESOURCES 7',
  // 1: three crystals go out, one is owed. 2: the location shuts. 3: the hero power: nothing is left to do.
  'B', 'V L RESOURCES_USED 3', 'E 10 L PLAY 0 CORE_EX1_259 SPELL COST=3', 'P 10 -', 'V 30 DAMAGE 3', 'V L OVERLOAD_OWED 1', 'E 10 L GRAVEYARD 0 CORE_EX1_259 SPELL COST=3',
  'B', 'U 20 30', 'V 20 DAMAGE 1', 'V 20 LOCATION_ACTION_COOLDOWN 1',
  'B', 'V L RESOURCES_USED 5', 'U 2 -', 'E 21 L PLAY 2 CS2_050 MINION ATK=1 COST=1 HEALTH=1',
  // 4: the opponent's turn. 5: ours: the last card drawn, a crystal locked, the location ajar.
  'T 2 O 30', 'S MAIN_READY',
  'T 3 L 60', 'S MAIN_READY', 'V L RESOURCES 8', 'V L RESOURCES_USED 1', 'V L OVERLOAD_OWED 0', 'V L OVERLOAD_LOCKED 1', 'D L 0', 'E 16 L HAND 6 CORE_CS2_029 SPELL COST=4',
  // 6: the opponent's turn. 7: ours: unlocked, the location ready, the draw fails.
  'T 4 O 90', 'S MAIN_READY',
  'T 5 L 120', 'S MAIN_READY', 'V L RESOURCES 9', 'V L RESOURCES_USED 0', 'V L OVERLOAD_LOCKED 0', 'V 20 LOCATION_ACTION_COOLDOWN 0', 'V L FATIGUE 1', 'V 1 DAMAGE 1',
  'R WON',
];

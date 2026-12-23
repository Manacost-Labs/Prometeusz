// A synthetic Standard game of signature cards of every frame, in the hand, on the table, shown large. No game of a player:
// every line is written by hand.
export const summary = { mode: 'Ranked', format: 'FT_STANDARD', gameType: 'GT_RANKED', playDetails: true, minionSleep: true, clientFields: true };

const TAUNT = 'BE_143 MINION ATK=5 COST=7 HEALTH=8 TAUNT=1 PREMIUM=3';

export const events = [
  'T 5 L 0',
  'E 1 L PLAY 0 HERO_08 HERO HEALTH=30', 'E 2 L PLAY 0 HERO_08bp HERO_POWER COST=2',
  'E 3 O PLAY 0 HERO_08 HERO HEALTH=30', 'E 4 O PLAY 0 HERO_08bp HERO_POWER COST=2',
  // The frames of a minion (three of them), a spell, a weapon and a location, and a card the pack does not list: golden.
  'E 20 L HAND 1 BE_009 MINION ATK=7 COST=10 HEALTH=5 PREMIUM=3', 'E 21 L HAND 2 CORE_GVG_085 MINION ATK=1 COST=2 HEALTH=2 TAUNT=1 PREMIUM=3',
  'E 22 L HAND 3 RLK_572 MINION ATK=1 COST=2 HEALTH=4 PREMIUM=3', 'E 23 L HAND 4 BE_005 SPELL COST=3 PREMIUM=3',
  'E 24 L HAND 5 BE_227 WEAPON COST=3 DURABILITY=3 PREMIUM=3', 'E 25 L HAND 6 CATA_301 LOCATION COST=1 HEALTH=3 PREMIUM=3',
  'E 26 L HAND 7 CORE_CS2_033 MINION ATK=3 COST=4 HEALTH=6 PREMIUM=3',
  // Taunts of each frame, in stealth and not, beside a plain card's; one with a bolt.
  `E 10 L PLAY 1 ${TAUNT}`, 'E 11 L PLAY 2 CORE_GVG_085 MINION ATK=1 COST=2 HEALTH=2 TAUNT=1 STEALTH=1 PREMIUM=3',
  'E 12 L PLAY 3 RLK_029 MINION ATK=4 COST=6 HEALTH=6 TAUNT=1 PREMIUM=3', 'E 13 L PLAY 4 GDB_343 MINION ATK=2 COST=3 HEALTH=5 TAUNT=1 STEALTH=1',
  `E 40 O PLAY 1 ${TAUNT} STEALTH=1`, 'E 41 O PLAY 2 RLK_029 MINION ATK=4 COST=6 HEALTH=6 TAUNT=1 STEALTH=1 PREMIUM=3',
  'E 42 O PLAY 3 BE_701 MINION ATK=5 COST=5 HEALTH=5 PREMIUM=3', 'E 43 O HAND 1 - -', 'E 44 O HAND 2 - -',
  'D L 12', 'D O 12', 'S MAIN_READY', 'V L RESOURCES 10', 'V O RESOURCES 10',
  // 2: a minion out of the hand. 3: the hidden one attacks and is hidden no more. 4: a taunt is taken off.
  'B', 'V L RESOURCES_USED 2', 'E 22 L PLAY 5 RLK_572 MINION ATK=1 COST=2 HEALTH=4 PREMIUM=3', 'P 22 -',
  'A 11 3', 'V 11 STEALTH 0', 'V 3 DAMAGE 1',
  'A 10 42', 'V 42 DAMAGE 5', 'V 10 DAMAGE 5', 'V 10 TAUNT 0', 'E 42 O GRAVEYARD 0 BE_701 MINION ATK=5 COST=5 DAMAGE=5 HEALTH=5 PREMIUM=3',
  // 5-7: their turn: a signature spell and a signature minion, shown large.
  'T 6 O 60', 'S MAIN_READY',
  'B', 'V O RESOURCES_USED 3', 'E 43 O PLAY 0 BE_005 SPELL COST=3 PREMIUM=3', 'P 43 -', 'V 1 DAMAGE 2', 'E 43 O GRAVEYARD 0 BE_005 SPELL COST=3 PREMIUM=3',
  'B', 'V O RESOURCES_USED 10', `E 44 O PLAY 3 ${TAUNT}`, 'P 44 -',
  'R WON',
];

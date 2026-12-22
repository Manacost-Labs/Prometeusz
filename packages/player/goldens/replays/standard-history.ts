// A synthetic Standard game of the column of played cards: every tile of it, both sides', a secret of the opponent's
// before and after it goes off, a burnt card, a failed draw. No game of a player: every line is written by hand.
export const summary = { mode: 'Ranked', format: 'FT_STANDARD', gameType: 'GT_RANKED', playDetails: true, minionSleep: true, clientFields: true };

const ELEMENTAL = 'CORE_CS2_033 MINION ATK=3 COST=4 HEALTH=6';
const HOARDER = 'CORE_EX1_096 MINION ATK=2 COST=2 HEALTH=1';
const BOSS = 'CORE_BRM_006 MINION ATK=2 COST=3 HEALTH=4';

export const events = [
  'T 5 L 0',
  'E 1 L PLAY 0 HERO_08 HERO HEALTH=30', 'E 2 L PLAY 0 HERO_08bp HERO_POWER COST=2',
  'E 3 O PLAY 0 HERO_05 HERO HEALTH=30', 'E 4 O PLAY 0 HERO_05bp HERO_POWER COST=2',
  `E 10 L PLAY 1 ${ELEMENTAL}`, 'E 11 L HAND 1 CORE_CS2_029 SPELL COST=4', 'E 12 L HAND 2 CATA_580 WEAPON ATK=3 COST=3 DURABILITY=2',
  `E 40 O PLAY 1 ${HOARDER}`, ...Array.from({ length: 10 }, (_, i) => `E ${60 + i} O HAND ${i + 1} - - ORIGIN=start`),
  'D L 1', 'D O 12', 'S MAIN_READY', 'V L RESOURCES 9', 'V O RESOURCES 9',
  // 2: a card played. 3: an attack; the dead one draws a card into a full hand: it burns.
  'B', 'V L RESOURCES_USED 4', 'E 11 L PLAY 0 CORE_CS2_029 SPELL COST=4', 'P 11 3', 'V 3 DAMAGE 6', 'E 11 L GRAVEYARD 0 CORE_CS2_029 SPELL COST=4',
  'A 10 40', 'V 40 DAMAGE 3', 'V 10 DAMAGE 2', 't 40 DEATHRATTLE', 'D O 11', `E 70 O GRAVEYARD 0 - -`, `E 40 O GRAVEYARD 0 ${HOARDER} DAMAGE=3`,
  // 4-6: their turn: a minion, a secret face down.
  'T 6 O 60', 'S MAIN_READY',
  'B', 'V O RESOURCES_USED 3', 'X 60', `E 41 O PLAY 1 ${BOSS}`, 'P 41 -',
  'B', 'V O RESOURCES_USED 5', 'X 61', 'E 42 O SECRET 1 - -', 'P 42 -',
  // 7-9: ours: the last card, our weapon, the hero swings into the secret.
  'T 7 L 120', 'S MAIN_READY', 'V L RESOURCES_USED 0', 'D L 0', `E 13 L HAND 2 ${ELEMENTAL}`, 'V 10 NUM_TURNS_IN_PLAY 1',
  'B', 'V L RESOURCES_USED 3', 'E 12 L PLAY 0 CATA_580 WEAPON ATK=3 COST=3 DURABILITY=2', 'P 12 -', 'V 1 ATK 3',
  'A 1 3', 'X 42', 'E 43 O GRAVEYARD 0 CORE_EX1_610 SPELL COST=2', 't 43 SECRET', 'V 1 DAMAGE 2', 'V 10 DAMAGE 4', 'V 3 DAMAGE 9', 'V 12 DAMAGE 1',
  // 10-11: theirs: the hero power. 12: ours, nothing left to draw.
  'T 8 O 180', 'S MAIN_READY', 'V O RESOURCES_USED 0', 'V 1 ATK 0',
  'B', 'V O RESOURCES_USED 2', 'U 4 1', 'V 1 DAMAGE 4',
  'T 9 L 240', 'S MAIN_READY', 'V L RESOURCES_USED 0', 'V 1 ATK 3', 'V L FATIGUE 1', 'V 1 DAMAGE 5',
  // 13-14: a minion of ours, then the other one into theirs, which triggers.
  'B', 'V L RESOURCES_USED 4', `E 13 L PLAY 2 ${ELEMENTAL}`, 'P 13 -',
  'A 10 41', 'V 41 DAMAGE 3', 'V 10 DAMAGE 6', `E 10 L GRAVEYARD 0 ${ELEMENTAL} DAMAGE=6`, 't 41 TRIGGER_VISUAL', 'E 44 O PLAY 2 BRM_006t MINION ATK=1 COST=1 HEALTH=1',
  'T 10 O 300', 'S MAIN_READY',
  'R WON',
];

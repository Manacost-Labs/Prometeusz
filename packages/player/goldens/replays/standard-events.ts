// A synthetic Standard game of the ordinary events: cards drawn, made and played by both sides, weapons and locations
// coming and breaking, healing, buffs, keywords gained and lost, a secret of each side, a hero power turning over and
// replaced. No game of a player: every line is written by hand.
export const summary = { mode: 'Ranked', format: 'FT_STANDARD', gameType: 'GT_RANKED', playDetails: true, minionSleep: true };

const MINION = 'CORE_CS2_033 MINION ATK=3 COST=4 HEALTH=6';
const THEIRS = 'CORE_CS2_231 MINION ATK=1 COST=0 HEALTH=5';

export const events = [
  'T 1 L 0',
  'E 1 L PLAY 0 HERO_09 HERO HEALTH=30', 'E 2 L PLAY 0 HERO_09bp HERO_POWER COST=2',
  'E 3 O PLAY 0 HERO_05 HERO HEALTH=30', 'E 4 O PLAY 0 HERO_05bp HERO_POWER COST=2',
  `E 10 L HAND 1 ${MINION}`, 'E 11 L HAND 2 CATA_580 WEAPON ATK=3 COST=3 DURABILITY=2',
  'E 12 L HAND 3 CORE_REV_290 LOCATION COST=2 HEALTH=2', 'E 13 L HAND 4 CORE_CS2_004 SPELL COST=1', 'E 14 L HAND 5 CORE_EX1_287 SPELL COST=3',
  'E 30 O HAND 1 - - ORIGIN=start', 'E 31 O HAND 2 - - ORIGIN=start', 'E 32 O HAND 3 - - ORIGIN=start', 'E 33 O HAND 4 - - ORIGIN=start',
  'D L 12', 'D O 12', 'S MAIN_READY', 'V L RESOURCES 4', 'V O RESOURCES 4',
  // 1-3: ours from the hand: a minion, a weapon, a secret.
  'B', 'V L RESOURCES_USED 4', `E 10 L PLAY 1 ${MINION}`, 'P 10 -',
  'B', 'E 11 L PLAY 0 CATA_580 WEAPON ATK=3 COST=3 DURABILITY=2', 'P 11 -', 'V 1 ATK 3',
  'B', 'E 14 L SECRET 1 CORE_EX1_287 SPELL COST=3', 'P 14 -',
  // 4: the opponent's turn, their card drawn. 5-8: a minion, a weapon, a location, a secret.
  'T 2 O 30', 'S MAIN_READY', 'V O RESOURCES 4', 'V 1 ATK 0', 'D O 11', 'E 34 O HAND 5 - -',
  'B', 'V O RESOURCES_USED 1', 'X 30', `E 40 O PLAY 1 ${THEIRS}`, 'P 40 -',
  'B', 'X 31', 'E 41 O PLAY 0 CATA_580 WEAPON ATK=3 COST=3 DURABILITY=1', 'P 41 -', 'V 3 ATK 3',
  'B', 'X 32', 'E 42 O PLAY 2 CORE_REV_290 LOCATION COST=2 HEALTH=2', 'P 42 -',
  'B', 'X 33', 'E 43 O SECRET 1 - -', 'P 43 -',
  // 9: their hero hits our minion: their weapon breaks. 10: their minion hits our hero.
  'A 3 10', 'V 10 DAMAGE 3', 'V 3 DAMAGE 3', 'V 41 DAMAGE 1', 'E 41 O GRAVEYARD 0 CATA_580 WEAPON ATK=3 COST=3 DURABILITY=1 DAMAGE=1', 'V 3 ATK 0',
  'A 40 1', 'V 1 DAMAGE 5',
  // 11: ours: a new crystal, a drawn card.
  'T 3 L 60', 'S MAIN_READY', 'V L RESOURCES 5', 'V L RESOURCES_USED 0', 'V 1 ATK 3', 'D L 11', `E 15 L HAND 3 ${MINION}`,
  // 12: our hero power heals the minion and turns over. 13: a spell: the minion grows, the hero is healed.
  'B', 'U 2 10', 'V L RESOURCES_USED 2', 'V 10 DAMAGE 1',
  'B', 'E 13 L PLAY 0 CORE_CS2_004 SPELL COST=1', 'P 13 10', 'V 10 HEALTH 8', 'V 10 ATK 5', 'V 1 DAMAGE 1', 'E 13 L GRAVEYARD 0 CORE_CS2_004 SPELL COST=1',
  // 14: the location. 15: a minion whose battlecry makes a spell in the hand.
  'B', 'E 12 L PLAY 2 CORE_REV_290 LOCATION COST=2 HEALTH=2', 'P 12 -',
  'B', `E 15 L PLAY 3 ${MINION}`, 'P 15 -', 'E 16 L HAND 1 CORE_CS2_029 SPELL COST=4',
  // 16: the location's last use but one gives keywords. 17: it is spent and goes.
  'B', 'U 12 10', 'V 12 DAMAGE 1', 'V 12 LOCATION_ACTION_COOLDOWN 1', 'V 10 TAUNT 1', 'V 10 WINDFURY 1', 'V 40 FROZEN 1',
  'B', 'U 12 -', 'V 12 DAMAGE 2', 'E 12 L GRAVEYARD 0 CORE_REV_290 LOCATION COST=2 HEALTH=2 DAMAGE=2', 'V 10 TAUNT 0', 'V 10 WINDFURY 0', 'V 40 FROZEN 0',
  // 18: our minion hits theirs into their secret: it goes off. 19: ours dies of it with theirs.
  'A 10 40', 'E 43 O SECRET 1 CORE_EX1_610 SPELL COST=2', 'V 15 DAMAGE 2', 'V 40 DAMAGE 5',
  'E 43 O GRAVEYARD 0 CORE_EX1_610 SPELL COST=2', `E 40 O GRAVEYARD 0 ${THEIRS} DAMAGE=5`,
  // 19: the opponent's turn: our power turns back in ours. Our secret goes off at their spell.
  'T 4 O 90', 'S MAIN_READY', 'V O RESOURCES 5', 'V O RESOURCES_USED 0', 'V 1 ATK 0', 'D O 10', 'E 35 O HAND 2 - -',
  'B', 'X 35', 'E 44 O PLAY 0 CORE_CS2_029 SPELL COST=4', 'P 44 1', 'E 14 L GRAVEYARD 0 CORE_EX1_287 SPELL COST=3', 'E 44 O GRAVEYARD 0 CORE_CS2_029 SPELL COST=4',
  // 21: ours again: the power restored. 22: a new hero power.
  'T 5 L 120', 'S MAIN_READY', 'V L RESOURCES 6', 'V L RESOURCES_USED 0', 'D L 10', 'E 17 L HAND 2 CATA_580 WEAPON ATK=3 COST=3 DURABILITY=2',
  'B', 'E 16 L PLAY 0 CORE_CS2_029 SPELL COST=4', 'P 16 -', 'E 2 L GRAVEYARD 0 HERO_09bp HERO_POWER COST=2', 'E 5 L PLAY 0 HERO_08bp HERO_POWER COST=2', 'E 16 L GRAVEYARD 0 CORE_CS2_029 SPELL COST=4',
  'R WON',
];

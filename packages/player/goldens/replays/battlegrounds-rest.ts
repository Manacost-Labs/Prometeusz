// A tavern of Battlegrounds with what the other games of the goldens have none of: a legendary tavern spell beside a plain
// one. No game of a player: every line is written by hand.
export const summary = { mode: 'Battlegrounds', gameType: 'GT_BATTLEGROUNDS', heroCardId: 'TB_BaconShop_HERO_01', placement: 1 };

export const events = [
  'E 1 L PLAY 0 TB_BaconShop_HERO_01 HERO HEALTH=30', 'E 2 L PLAY 0 TB_BaconShop_HP_001 HERO_POWER',
  'L 1 L TB_BaconShop_HERO_01 1 30 0 3', 'L 2 - BG20_HERO_102 2 28 0 3',
  // 1: Bob's row with both spells.
  'T 6 500', 'V L PLAYER_TECH_LEVEL 3', 'V L RESOURCES 8',
  'E 10 L PLAY 1 BG21_004 MINION ATK=4 HEALTH=6 TECH_LEVEL=3',
  'E 20 B PLAY 1 BGS_004 MINION ATK=1 HEALTH=3 TECH_LEVEL=1', 'E 21 B PLAY 2 BG21_024 MINION ATK=1 HEALTH=3 TECH_LEVEL=2',
  'E 22 B PLAY 3 BG34_Treasure_930 BATTLEGROUND_SPELL TECH_LEVEL=2', 'E 23 B PLAY 4 BG28_810 BATTLEGROUND_SPELL TECH_LEVEL=1',
  'T 7 600', 'R 1',
];

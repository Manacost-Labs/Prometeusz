// A tavern of Battlegrounds with what a card's keyword leaves under or round its minion: Avenge's bolt, Rally's badge, the
// glow of an aura. No game of a player: every line is written by hand.
export const summary = { mode: 'Battlegrounds', gameType: 'GT_BATTLEGROUNDS', heroCardId: 'TB_BaconShop_HERO_01', placement: 1 };

export const events = [
  'E 1 L PLAY 0 TB_BaconShop_HERO_01 HERO HEALTH=30', 'E 2 L PLAY 0 TB_BaconShop_HP_001 HERO_POWER',
  'L 1 L TB_BaconShop_HERO_01 1 30 0 3', 'L 2 - BG20_HERO_102 2 28 0 3',
  // 1: ours: Avenge, Rally, one of Rally with venom, an aura; Bob's: a golden Avenge, a trigger beside them, an aura.
  'T 6 500', 'V L PLAYER_TECH_LEVEL 4', 'V L RESOURCES 8',
  'E 10 L PLAY 1 BG21_002 MINION ATK=2 HEALTH=4 TECH_LEVEL=3', 'E 11 L PLAY 2 BG20_101 MINION ATK=2 HEALTH=5 TECH_LEVEL=2',
  'E 12 L PLAY 3 BG20_101 MINION ATK=2 HEALTH=5 TECH_LEVEL=2 VENOMOUS=1', 'E 13 L PLAY 4 BG25_013 MINION ATK=1 HEALTH=4 TECH_LEVEL=1',
  'E 20 B PLAY 1 BG21_020_G MINION ATK=4 HEALTH=10 TECH_LEVEL=4 PREMIUM=1', 'E 21 B PLAY 2 BG21_004 MINION ATK=4 HEALTH=6 TECH_LEVEL=3',
  'E 22 B PLAY 3 BG25_354 MINION ATK=1 HEALTH=7 TECH_LEVEL=5',
  // 3: a card of Avenge and one of Rally that trigger as well: one badge each, the keyword's own.
  'T 7 600', 'E 14 L PLAY 5 BG31_HERO_811t7 MINION ATK=3 HEALTH=3 TECH_LEVEL=1', 'E 15 L PLAY 6 BG31_928 MINION ATK=3 HEALTH=3 TECH_LEVEL=4',
  'T 8 700', 'R 1',
];

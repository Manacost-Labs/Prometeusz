// A tavern turn of Battlegrounds in which looks come and go (docs/scene.md "The changes of a look"): a card out of the
// hand, the hero power used, a taunt broken while another one and a shield grow, Bob's row out of its ice. No game of a
// player: every line is written by hand.
export const summary = { mode: 'Battlegrounds', gameType: 'GT_BATTLEGROUNDS', heroCardId: 'TB_BaconShop_HERO_01', placement: 1 };

export const events = [
  'E 1 L PLAY 0 TB_BaconShop_HERO_01 HERO HEALTH=30', 'E 2 L PLAY 0 TB_BaconShop_HP_001 HERO_POWER',
  'L 1 L TB_BaconShop_HERO_01 1 30 0 4', 'L 2 - BG20_HERO_102 2 28 0 4',
  // 1: the row Bob kept frozen.
  'T 8 500', 'V L PLAYER_TECH_LEVEL 4', 'V L RESOURCES 10',
  'E 10 L PLAY 1 BG21_004 MINION ATK=14 HEALTH=26 TAUNT=1 TECH_LEVEL=5', 'E 11 L PLAY 2 BG20_204 MINION ATK=12 HEALTH=18 TECH_LEVEL=5',
  'E 12 L PLAY 3 BG33_320 MINION ATK=5 HEALTH=6 TECH_LEVEL=5', 'E 16 L HAND 1 BG26_361 MINION ATK=2 HEALTH=7 VENOMOUS=1 TECH_LEVEL=4',
  'E 20 B PLAY 1 BGS_004 MINION ATK=1 HEALTH=3 FROZEN=1 TECH_LEVEL=1', 'E 21 B PLAY 2 BG21_024 MINION ATK=1 HEALTH=3 FROZEN=1 TECH_LEVEL=2',
  // 2: a card out of the hand. 3: the hero power turns over.
  'M PLAY 16 -', 'E 16 L PLAY 4 BG26_361 MINION ATK=2 HEALTH=7 VENOMOUS=1 TECH_LEVEL=4',
  'M POWER 2 11', 'V L RESOURCES_USED 1', 'V 11 ATK 13',
  // 4: a taunt breaks, one grows, a shield grows: all of it longer than the step. 5: goes on with them. 6: so does this one,
  // and the ice breaks.
  'M TRIGGER 11', 'V 10 TAUNT 0', 'V 11 TAUNT 1', 'V 12 DIVINE_SHIELD 1',
  'M TRIGGER 12', 'V 12 ATK 6',
  'M FREEZE -', 'V 20 FROZEN 0', 'V 21 FROZEN 0',
  'T 9 600', 'R 1',
];

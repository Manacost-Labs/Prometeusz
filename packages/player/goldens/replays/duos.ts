// A synthetic Duos game: a card passed and one received, the partner's minions in our combat, a combat of the partner.
// No game of a player: every line is written by hand.
export const summary = {
  mode: 'Duos', gameType: 'GT_BATTLEGROUNDS_DUO', heroCardId: 'TB_BaconShop_HERO_50', partnerHeroCardId: 'BG20_HERO_102', placement: 1,
};

export const events = [
  // 0
  'C HERO - TB_BaconShop_HERO_50,BG20_HERO_102', 'c TB_BaconShop_HERO_50',
  'E 1 L PLAY 0 TB_BaconShop_HERO_50 HERO HEALTH=30', 'E 2 L PLAY 0 TB_BaconShop_HP_050 HERO_POWER',
  'L 1 L TB_BaconShop_HERO_50 1 30 0 3', 'L 2 - BG20_HERO_102 1 30 0 3', 'L 3 - BG22_HERO_305 2 22 0 3', 'L 4 - BG20_HERO_202 2 22 0 2',
  'L 5 - BG20_HERO_242 3 15 0 2', 'L 6 - BG20_HERO_280 3 15 0 3', 'L 7 - BG20_HERO_103 4 6 0 2', 'L 8 - TB_BaconShop_HERO_01 4 6 0 2',
  // 1
  'T 5 240', 'V L PLAYER_TECH_LEVEL 3', 'V L RESOURCES 7',
  'E 3 B PLAY 1 BGS_004 MINION ATK=1 HEALTH=3 TECH_LEVEL=1', 'E 4 B PLAY 2 BGS_039 MINION ATK=2 HEALTH=3 TAUNT=1 TECH_LEVEL=1',
  'E 5 B PLAY 3 BG28_810 BATTLEGROUND_SPELL TECH_LEVEL=1',
  'E 6 L PLAY 1 BG26_146 MINION ATK=5 HEALTH=8 TECH_LEVEL=1', 'E 7 L HAND 1 BG21_022 MINION ATK=2 HEALTH=1 DIVINE_SHIELD=1 TECH_LEVEL=1',
  // 2: passed to the partner.
  'M PASS 7', 'X 7', 'V L RESOURCES_USED 1',
  // 3: received from the partner.
  'M RECEIVE 8', 'E 8 L HAND 1 BGS_061 MINION ATK=3 HEALTH=1 TECH_LEVEL=1',
  // 4: a combat of ours with the partner's minions on the table.
  'F 5 330', 'X 3', 'X 4', 'X 5',
  'E 20 O PLAY 0 BG22_HERO_305 HERO HEALTH=22',
  'E 21 O PLAY 1 BGS_119 MINION ATK=2 HEALTH=1 DIVINE_SHIELD=1', 'E 22 O PLAY 2 BGS_004 MINION ATK=2 HEALTH=4',
  'E 23 P PLAY 1 BG25_011 MINION ATK=4 HEALTH=4', 'E 24 P PLAY 2 BG20_204 MINION ATK=6 HEALTH=9 DIVINE_SHIELD=1 WINDFURY=1',
  // 5-6
  'M ATTACK 23 22', 'V 22 DAMAGE 4', 'V 23 DAMAGE 2', 'M DEATHS -', 'Y 22',
  'M ATTACK 24 21', 'V 21 DIVINE_SHIELD 0', 'V 24 DIVINE_SHIELD 0',
  'f WIN 0 6', 'X 20', 'X 21', 'X 23', 'X 24',
  'T 6 400', 'V L RESOURCES 8', 'V L RESOURCES_USED 0', 'E 30 B PLAY 1 BGS_039 MINION ATK=2 HEALTH=3 TAUNT=1 TECH_LEVEL=1',
  'R 1',
];

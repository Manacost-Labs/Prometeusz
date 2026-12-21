// A synthetic Battlegrounds game of the rare things: the hero choice with a reroll, every keyword on a minion, golden
// cards, the frozen tavern, trinkets, the Deity's sigil, a triple, and a combat with a broken shield, a death that
// summons, a rebirth and a heavy hit on our hero. No game of a player: every line is written by hand.
export const summary = {
  mode: 'Battlegrounds', gameType: 'GT_BATTLEGROUNDS', heroCardId: 'TB_BaconShop_HERO_01', placement: 1,
  deityDbfId: 132532, deitySigils: true, tribes: ['BEAST', 'DEMON', 'MECHANICAL', 'MURLOC', 'UNDEAD'],
};

export const events = [
  // 0: four heroes, one rerolled, one for a price, one locked.
  'H 1 TB_BaconShop_HERO_01 1 0 0', 'H 2 BG20_HERO_102 1 0 0', 'H 3 BG22_HERO_305 1 0 0', 'H 4 BG20_HERO_202 1 0 1',
  'H 3 TB_BaconShop_HERO_50 0 0 0',
  'C HERO - TB_BaconShop_HERO_01,BG20_HERO_102,TB_BaconShop_HERO_50,BG20_HERO_202',
  'c TB_BaconShop_HERO_01',
  'E 1 L PLAY 0 TB_BaconShop_HERO_01 HERO ARMOR=5 HEALTH=30',
  'E 2 L PLAY 0 TB_BaconShop_HP_001 HERO_POWER',
  'L 1 L TB_BaconShop_HERO_01 1 30 5 4', 'L 2 - BG20_HERO_102 2 28 0 4', 'L 3 - TB_BaconShop_HERO_50 3 21 0 3',
  'L 4 - BG22_HERO_305 4 19 3 3', 'L 5 - BG20_HERO_202 5 12 0 4', 'L 6 - BG20_HERO_242 6 8 0 2', 'L 7 - BG20_HERO_280 7 0 0 2',
  'L 8 - BG20_HERO_103 8 0 0 1',
  // 1: a turn with every keyword on our side and a golden minion; two copies of a card wait for the third.
  'T 7 420',
  'V L PLAYER_TECH_LEVEL 4', 'V L RESOURCES 9',
  'E 3 L SECRET 0 BG_OldGod SPELL BACON_DEITY_SIGIL=1 BACON_EVOLUTION_CARD_ID=132532 QUEST_PROGRESS=2 QUEST_PROGRESS_TOTAL=4 TAG_SCRIPT_DATA_NUM_2=1 TAG_SCRIPT_DATA_NUM_3=1',
  'E 5 L PLAY 0 BG30_MagicItem_416 BATTLEGROUND_TRINKET', 'E 6 L PLAY 0 BG35_MagicItem_302 BATTLEGROUND_TRINKET',
  'E 10 L PLAY 1 BG25_001 MINION ATK=2 HEALTH=1 REBORN=1 TAUNT=1 TECH_LEVEL=1',
  'E 11 L PLAY 2 BG20_204 MINION ATK=12 HEALTH=18 DIVINE_SHIELD=1 WINDFURY=1 TECH_LEVEL=5',
  'E 12 L PLAY 3 BG19_010_G MINION ATK=6 HEALTH=4 PREMIUM=1 DEATHRATTLE=1 TECH_LEVEL=2',
  'E 13 L PLAY 4 BG26_361 MINION ATK=2 HEALTH=7 VENOMOUS=1 TECH_LEVEL=4',
  'E 14 L PLAY 5 BG33_320 MINION ATK=5 HEALTH=6 STEALTH=1 TECH_LEVEL=5',
  'E 15 L PLAY 6 BGS_004 MINION ATK=1 HEALTH=3 TECH_LEVEL=1',
  'E 16 L HAND 1 BGS_004 MINION ATK=1 HEALTH=3 TECH_LEVEL=1',
  'E 20 B PLAY 1 BGS_004 MINION ATK=1 HEALTH=3 TECH_LEVEL=1',
  'E 21 B PLAY 2 BG21_024 MINION ATK=1 HEALTH=3 DIVINE_SHIELD=1 TECH_LEVEL=2',
  'E 22 B PLAY 3 BG31_803 MINION ATK=1 HEALTH=1 POISONOUS=1 TAUNT=1 TECH_LEVEL=1',
  'E 23 B PLAY 4 BG28_810 BATTLEGROUND_SPELL TECH_LEVEL=1',
  // 2: the third copy: a triple.
  'M BUY 20', 'V L RESOURCES_USED 3', 'X 15', 'X 16', 'X 20',
  'E 24 L HAND 1 TB_BaconUps_079 MINION ATK=2 HEALTH=6 TECH_LEVEL=1 PREMIUM=1',
  // 3: played: the golden body lands.
  'M PLAY 24 -', 'E 24 L PLAY 6 TB_BaconUps_079 MINION ATK=2 HEALTH=6 TECH_LEVEL=1 PREMIUM=1',
  // 4: a Discover of golden and plain cards.
  'C DISCOVER BG28_810 BG24_005,BG21_004,BG25_009', 'c BG21_004',
  'E 25 L HAND 1 BG21_004 MINION ATK=4 HEALTH=6 TAUNT=1 TECH_LEVEL=5',
  // 5: the next tier of the tavern.
  'M UPGRADE -', 'V L RESOURCES_USED 8', 'V L PLAYER_TECH_LEVEL 5', 'L 1 L TB_BaconShop_HERO_01 1 30 5 5',
  // 6: the rest of the tavern frozen.
  'M FREEZE -', 'V 21 FROZEN 1', 'V 22 FROZEN 1', 'V 23 FROZEN 1',
  // 7: the combat.
  'F 7 510', 'X 21', 'X 22', 'X 23',
  'E 30 O PLAY 0 BG20_HERO_102 HERO HEALTH=28', 'E 31 O PLAY 0 BG20_HERO_102p HERO_POWER',
  'E 32 O SECRET 0 BG_OldGod SPELL BACON_DEITY_SIGIL=1 BACON_EVOLUTION_CARD_ID=132532 QUEST_PROGRESS=1 QUEST_PROGRESS_TOTAL=4 TAG_SCRIPT_DATA_NUM_2=1 TAG_SCRIPT_DATA_NUM_3=1',
  'E 40 O PLAY 1 BG32_236 MINION ATK=22 HEALTH=14 MEGA_WINDFURY=1 PREMIUM=1 TECH_LEVEL=1',
  'E 41 O PLAY 2 BG25_001_G MINION ATK=4 HEALTH=2 REBORN=1 TAUNT=1 PREMIUM=1 TECH_LEVEL=1',
  'E 42 O PLAY 3 BG21_022 MINION ATK=2 HEALTH=1 DIVINE_SHIELD=1 TECH_LEVEL=1',
  // 8: our shield breaks.
  'M ATTACK 40 11', 'V 11 DIVINE_SHIELD 0', 'V 40 DAMAGE 12',
  // 9-10: our reborn dies and comes back.
  'M ATTACK 40 10', 'V 10 DAMAGE 22', 'V 40 DAMAGE 14',
  'M DEATHS -', 'Y 10', 'Y 40', 'E 17 L PLAY 1 BG25_001 MINION ATK=2 HEALTH=1 TAUNT=1 TECH_LEVEL=1',
  // 11-12: a deathrattle that summons.
  'M ATTACK 12 41', 'V 41 DAMAGE 6', 'V 12 DAMAGE 4',
  'M DEATHS -', 'Y 12', 'Y 41', 'E 18 L PLAY 3 BG19_010_Gt MINION ATK=4 HEALTH=6 TAUNT=1 PREMIUM=1 TECH_LEVEL=1',
  'E 43 O PLAY 1 BG25_001_G MINION ATK=4 HEALTH=1 TAUNT=1 PREMIUM=1 TECH_LEVEL=1',
  // 13: a minion's trigger.
  'M TRIGGER 13', 'V 13 ATK 9', 'V 13 HEALTH 14',
  // 14: their hero's hit ends the combat.
  'M ATTACK 30 1', 'V 1 ARMOR 0', 'V 1 DAMAGE 17',
  'f LOSS 22 0', 'L 1 L TB_BaconShop_HERO_01 1 13 0 5',
  'X 30', 'X 31', 'X 32', 'X 42', 'X 43',
  // 16: the next turn.
  'T 8 600', 'V L RESOURCES 10', 'V L RESOURCES_USED 0', 'V 11 DIVINE_SHIELD 1',
  'E 50 B PLAY 1 BG21_037 MINION ATK=2 HEALTH=1 DIVINE_SHIELD=1 TECH_LEVEL=3',
  // 17
  'R 1',
];

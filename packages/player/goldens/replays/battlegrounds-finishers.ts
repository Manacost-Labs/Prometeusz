// Three combats of Battlegrounds that end with a finisher (docs/finishers.md): Cataclysm's large one from our hero,
// Violet Hold's large one from the opponent's, Silvermoon's small one from ours. The winner keeps a full row, so the
// fire crosses its numbers. The damage is written after the result, as the export does.
// No game of a player: every line is written by hand.
export const summary = {
  mode: 'Battlegrounds', gameType: 'GT_BATTLEGROUNDS', heroCardId: 'TB_BaconShop_HERO_01', placement: 1,
  finishers: [{ turn: 9, id: 100 }, { turn: 10, id: 107 }, { turn: 11, id: 36 }],
};

/** Five survivors of `side`, the first entity `id`. */
const row = (side: 'L' | 'O', id: number): string[] => [
  ['BG20_204', 'ATK=12 HEALTH=18 DIVINE_SHIELD=1'], ['BG21_004', 'ATK=14 HEALTH=26 TAUNT=1'], ['BG19_010_G', 'ATK=16 HEALTH=24 PREMIUM=1 DEATHRATTLE=1'],
  ['BG25_001', 'ATK=8 HEALTH=9 REBORN=1'], ['BG26_361', 'ATK=21 HEALTH=37 DAMAGE=6 VENOMOUS=1'],
].map(([card, stats], i) => `E ${String(id + i)} ${side} PLAY ${String(i + 1)} ${String(card)} MINION ${String(stats)} TECH_LEVEL=4`);

const hero = (id: number, card: string): string[] => [`E ${String(id)} O PLAY 0 ${card} HERO HEALTH=40`, `E ${String(id + 1)} O PLAY 0 ${card}p HERO_POWER`];
const gone = (...ids: number[]): string[] => ids.map(id => `X ${String(id)}`);

export const events = [
  'E 1 L PLAY 0 TB_BaconShop_HERO_01 HERO HEALTH=40', 'E 2 L PLAY 0 TB_BaconShop_HP_001 HERO_POWER',
  'L 1 L TB_BaconShop_HERO_01 1 40 0 5', 'L 2 - BG20_HERO_102 2 40 0 5', 'L 3 - BG20_HERO_242 3 40 0 5',
  // Won by 18 with Cataclysm.
  'T 9 600', 'V L PLAYER_TECH_LEVEL 5', 'V L RESOURCES 10', ...row('L', 10),
  'F 9 660', ...hero(30, 'BG20_HERO_102'),
  'f WIN 0 18', 'V 30 DAMAGE 18', ...gone(30, 31),
  // Lost by 16 to Violet Hold.
  'T 10 700', 'F 10 760', ...gone(10, 11, 12, 13, 14), ...hero(40, 'BG20_HERO_242'), ...row('O', 50),
  'f LOSS 16 0', 'V 1 DAMAGE 16', ...gone(40, 41, 50, 51, 52, 53, 54),
  // Won by 8 with Silvermoon.
  'T 11 800', ...row('L', 60),
  'F 11 860', ...hero(70, 'BG20_HERO_102'), 'V 70 DAMAGE 18',
  'f WIN 0 8', 'V 70 DAMAGE 26', ...gone(70, 71),
  'T 12 900', 'R 1',
];

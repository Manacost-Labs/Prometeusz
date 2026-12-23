// A synthetic Standard game of the badges at one place: a card with two of them shows one, in the same order everywhere.
// No game of a player: every line is written by hand.
export const summary = { mode: 'Ranked', format: 'FT_STANDARD', gameType: 'GT_RANKED', playDetails: true, minionSleep: true, clientFields: true };

const INSPIRE = 'AT_006 MINION ATK=3 COST=4 HEALTH=5';

export const events = [
  'T 5 L 0',
  // Ours has a hero power that triggers, theirs a plain one.
  'E 1 L PLAY 0 HERO_08 HERO HEALTH=30', 'E 2 L PLAY 0 BOM_02_SludgeBeast_03p HERO_POWER COST=2',
  'E 3 O PLAY 0 HERO_08 HERO HEALTH=30', 'E 4 O PLAY 0 HERO_08bp HERO_POWER COST=2',
  // Inspire; Inspire with a lifesteal given; with poison given; a bolt and a lifesteal; a lifesteal alone.
  `E 10 L PLAY 1 ${INSPIRE}`, `E 11 L PLAY 2 ${INSPIRE} LIFESTEAL=1`, `E 12 L PLAY 3 ${INSPIRE} POISONOUS=1`,
  'E 13 L PLAY 4 CORE_CS3_019 MINION ATK=2 COST=2 HEALTH=3 LIFESTEAL=1', 'E 14 L PLAY 5 BAR_916 MINION ATK=3 COST=3 HEALTH=3 LIFESTEAL=1',
  'E 15 L PLAY 0 AV_209 WEAPON ATK=3 COST=3 DURABILITY=4 HEALTH=4',
  // Theirs: golden, silenced.
  `E 40 O PLAY 1 ${INSPIRE} PREMIUM=1`, `E 41 O PLAY 2 ${INSPIRE} SILENCED=1`, 'E 42 O PLAY 3 BAR_916 MINION ATK=3 COST=3 HEALTH=3 LIFESTEAL=1 PREMIUM=1',
  'E 43 O PLAY 0 BT_921 WEAPON ATK=2 COST=3 DURABILITY=3 HEALTH=3 LIFESTEAL=1',
  'D L 12', 'D O 12', 'S MAIN_READY', 'V L RESOURCES 7', 'V O RESOURCES 7',
  // 2: a lifesteal heals. 3: our weapon triggers. 4-5: their hero power, their Inspire answers it.
  'A 14 3', 't 14 LIFESTEAL', 'V 3 DAMAGE 3', 'V 1 DAMAGE 0',
  'A 1 3', 't 15 TRIGGER_VISUAL', 'V 3 DAMAGE 6', 'V 15 DAMAGE 1', 'V 10 ATK 4',
  'T 6 O 60', 'S MAIN_READY',
  'B', 'V O RESOURCES_USED 2', 'U 4 1', 'V 1 DAMAGE 1', 't 40 INSPIRE', 'V 40 ATK 4', 't 2 TRIGGER_VISUAL',
  'R WON',
];

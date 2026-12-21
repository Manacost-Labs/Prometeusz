// A synthetic Constructed game with a secret of ours, a location of each side and the opponent's secret (a card back),
// as the app writes them since 2026-12-21 (`playDetails`): EXHAUSTED and SECRET_LOCKED of a face-up secret, the
// LOCATION_ACTION_COOLDOWN of a location. No game of a player: the saved ones have no location and no locked secret.
// The secret's EXHAUSTED falls before the next turn's `T` line, as the logs have it.

/** Replay ids: our secret, our location, the opponent's secret and location. */
export const IDS = { secret: 20, location: 21, theirSecret: 30, theirLocation: 31 } as const;

export const events = [
  'T 1 L 0',
  'E 1 L PLAY 0 HERO_08 HERO HEALTH=30',
  'E 2 L PLAY 0 HERO_08bp HERO_POWER COST=2',
  'E 3 O PLAY 0 HERO_05 HERO HEALTH=30',
  'E 4 O PLAY 0 HERO_05bp HERO_POWER COST=2',
  'E 20 L HAND 1 EX1_295 SPELL COST=3',
  'E 21 L HAND 2 REV_990 LOCATION COST=1 HEALTH=3',
  'E 32 O HAND 1 - - ORIGIN=start',
  'E 33 O HAND 2 - - ORIGIN=start',
  'D L 20',
  'D O 20',
  'S MAIN_READY',
  'V L RESOURCES 10',
  // 2: our secret, in its sheath in our turn.
  'B',
  'E 20 L SECRET 1 EX1_295 SPELL COST=3 EXHAUSTED=1',
  'P 20 -',
  // 3: our location, ready at once.
  'B',
  'E 21 L PLAY 1 REV_990 LOCATION COST=1 HEALTH=3',
  'P 21 -',
  // 4: used; our turn ends after it.
  'B',
  'U 21 -',
  'V 21 DAMAGE 1',
  'V 21 LOCATION_ACTION_COOLDOWN 1',
  'V 20 EXHAUSTED 0',
  // 5
  'T 2 O 30',
  // 6: their secret, a card back: no tag of it in the file.
  'B',
  'X 32',
  'E 30 O SECRET 0 - -',
  'P 30 -',
  // 7: their location, waiting from the start.
  'B',
  'X 33',
  'E 31 O PLAY 1 REV_990 LOCATION COST=1 HEALTH=3 LOCATION_ACTION_COOLDOWN=1',
  'P 31 -',
  // 8: ours: the sheath on, our doors still shut (the rule by turns would open them).
  'T 3 L 60',
  'V 20 EXHAUSTED 1',
  // 9: the hero power; the doors open in the middle of the turn, the turn ends.
  'B',
  'U 2 -',
  'V 21 LOCATION_ACTION_COOLDOWN 0',
  'V 20 EXHAUSTED 0',
  // 10: the opponent's turn: our secret is locked out of its sheath.
  'T 4 O 90',
  'V 20 SECRET_LOCKED 1',
  // 11: our turn: the lock keeps it out of the sheath.
  'T 5 L 120',
  'V 20 EXHAUSTED 1',
  // 12: unlocked in our turn: into its sheath.
  'B',
  'U 2 -',
  'V 20 SECRET_LOCKED 0',
  // 13
  'R WON',
];

/** The file with the flag, or as an app before it wrote it: no flag, no tags. */
export function locksFile(playDetails: boolean): string {
  const tags = / (EXHAUSTED|SECRET_LOCKED|LOCATION_ACTION_COOLDOWN)[= ]\d/;
  const lines = playDetails ? events : events.filter((l) => !(l.startsWith('V ') && tags.test(l))).map((l) => l.replace(tags, ''));
  const summary = `{"mode":"Ranked","format":"FT_WILD"${playDetails ? ',"playDetails":true' : ''}}`;
  return ['HPR4', `{"kind":"constructed","summary":${summary},"truncated":false,"events":${String(lines.length)}}`, ...lines, ''].join('\n');
}

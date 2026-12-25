// What a choice gives comes once the player has chosen, not while the offered cards are still coming in (found in the
// owner's games: a hero power swapped, a battlecry's damage dealt, Bob's row shown before the pick was lit).
import { describe, expect, it } from 'vitest';
import { sceneAt, type Timeline } from '../src/choreo.ts';
import { CHOICE_PICK } from '../src/constructed/times.ts';
import { StepScenes } from '../src/scene.ts';
import { SCREEN_MS } from '../src/screens/timings.ts';
import { synthetic } from './fixtures.ts';
import { game } from './cn-game.ts';

/** The first moment (ms) something of `key` differs from how it stood before the step. */
const changes = (tl: Timeline, key: string): number => Math.min(...tl.tracks.filter((t) => t.key === key && t.from !== t.to).map((t) => t.start));

describe('a choice of a Constructed game', () => {
  const MINION = 'MINION_1 MINION ATK=2 HEALTH=5 COST=2';
  const choice = (...after: string[]): Timeline => game([
    'S MAIN_READY', `E 10 L PLAY 1 ${MINION}`, `E 20 O PLAY 1 ${MINION}`, `E 12 L HAND 1 ${MINION}`, 'C GENERAL MINION_1 SPELL_1,SECRET_1', 'c SPELL_1', ...after,
  ]).at('Choice').tl;

  it('lights the pick and then deals its damage', () => {
    const tl = choice('V 20 DAMAGE 2', 'V 3 DAMAGE 3');
    const lit = tl.tracks.find((t) => t.key.startsWith('choice:') && t.prop === 'flash' && t.to === 1)?.start;
    expect(lit).toBe(CHOICE_PICK);
    for (const key of ['c20', 'c3']) expect(changes(tl, key), key).toBeGreaterThanOrEqual(CHOICE_PICK);
    expect(sceneAt(tl, tl.duration)).toEqual(tl.next);
  });

  it('then turns the hero power, summons, draws and makes room in the hand', () => {
    const tl = choice('E 30 L PLAY 0 HERO_08bp HERO_POWER COST=2', 'X 2', `E 31 L PLAY 2 ${MINION}`, `E 32 L HAND 2 ${MINION}`);
    for (const key of ['c2', 'c30', 'c31', 'c32', 'c10', 'c12']) expect(changes(tl, key), key).toBeGreaterThanOrEqual(CHOICE_PICK);
    expect(sceneAt(tl, tl.duration)).toEqual(tl.next);
  });
});

describe('a Discover of the tavern', () => {
  const tl = ((): Timeline => {
    const replay = synthetic([
      'C HERO - TB_BaconShop_HERO_08', 'c TB_BaconShop_HERO_08', 'E 1 L PLAY 0 TB_BaconShop_HERO_08 HERO HEALTH=30', 'E 2 L PLAY 0 TB_BaconShop_HP_01 HERO_POWER',
      'T 1 10', 'E 5 L HAND 1 BG_A MINION ATK=1 HEALTH=1',
      'C DISCOVER BG_X TB_BaconShop_HP_02,TB_BaconShop_HP_03', 'c TB_BaconShop_HP_02', 'X 2', 'E 3 L PLAY 0 TB_BaconShop_HP_02 HERO_POWER', 'E 6 L HAND 2 BG_B MINION ATK=1 HEALTH=1',
      'E 7 B PLAY 1 BG_C MINION ATK=1 HEALTH=1', 'E 8 B PLAY 2 BG_D MINION ATK=1 HEALTH=1', 'R 1',
    ]);
    const i = replay.steps.findIndex((s) => s.frame.choice?.kind === 'DISCOVER');
    return new StepScenes(replay).timeline(i);
  })();

  it('changes the hero power, the hand and Bob\'s row after the pick', () => {
    for (const key of ['c2', 'c3', 'c5', 'c6', 'c7', 'c8']) expect(changes(tl, key), key).toBeGreaterThanOrEqual(SCREEN_MS.discoverPick);
  });

  it('hands out Bob\'s row as a turn does, the cards one after another', () => {
    const from = (key: string): number => tl.tracks.find((t) => t.key === key && t.prop === 'alpha')?.start ?? NaN;
    expect(from('c8')).toBeGreaterThan(from('c7'));
    expect(tl.tracks.some((t) => t.key === 'c7' && t.prop === 'lift')).toBe(true);
    expect(sceneAt(tl, tl.duration)).toEqual(tl.next);
  });
});

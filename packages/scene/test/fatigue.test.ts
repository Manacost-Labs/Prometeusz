// Fatigue as the file records it (`V L|O FATIGUE v`, the summary's `playDetails`): every failed draw is a strike of its
// own number; an older file keeps the inference of a turn's start. Synthetic variants of the synthetic game.
import { readFileSync } from 'node:fs';
import { parseReplay } from '@hearthpulse/hpr';
import { describe, expect, it } from 'vitest';
import { sceneAt, type Timeline } from '../src/choreo.ts';
import { CN_MS, FATIGUE_HIT, fatigueAt } from '../src/constructed/choreo.ts';
import { cnFxEvents } from '../src/constructed/fx.ts';
import type { StandardCards } from '../src/constructed/looks.ts';
import { STD_KEYS, stdLook } from '../src/constructed/standard.ts';
import { ConstructedScenes } from '../src/constructed/steps.ts';

const BASE = readFileSync(new URL('../../hpr/test/fixtures/synthetic-constructed.hpr', import.meta.url), 'utf8');
const CARDS: StandardCards = { HERO_08: { type: 'HERO', cardClass: 'MAGE' }, HERO_01: { type: 'HERO', cardClass: 'WARRIOR' } };

/** Our turn 3 (step 14 of the synthetic game) begins with these lines, our deck empty since the turn before. */
function turn(lines: readonly string[], details = true): { s: ConstructedScenes; i: number; tl: Timeline } {
  let text = BASE.replace('T 3 O 60', 'D L 0\nT 3 O 60').replace('T 4 L 90\nS MAIN_READY', ['T 4 L 90', 'S MAIN_READY', ...lines].join('\n'));
  if (details) text = text.replace('"format":"FT_STANDARD"', '"format":"FT_STANDARD","playDetails":true');
  const events = text.split('\n').slice(2).filter(l => l !== '' && !/^[NK] /.test(l)).length;
  const r = parseReplay(text.replace(/"events":\d+/, `"events":${String(events)}`));
  if (!r.ok || r.replay.kind !== 'constructed') throw new Error('not a Constructed replay');
  const s = new ConstructedScenes(r.replay, undefined, stdLook(CARDS));
  const i = r.replay.steps.findIndex(x => x.frame.kind === 'TurnStart' && x.frame.turn === 4);
  return { s, i, tl: s.timeline(i) };
}

const splats = (tl: Timeline, key: string): [number, number][] =>
  tl.tracks.filter(t => t.key === key && t.prop === 'splatValue' && Number(t.to) > 0).map(t => [t.start, Number(t.to)]);

describe('Fatigue by its tag', () => {
  it('the damage of a draw is the tag\'s, whatever draw of the game it is', () => {
    const { tl } = turn(['V L FATIGUE 7', 'V 7 DAMAGE 7']);
    expect(tl.next.objects[STD_KEYS.fatigue]).toMatchObject({ side: 'L', tier: 7 });
    expect(splats(tl, 'c7')).toEqual([[FATIGUE_HIT, 7]]);
    expect(sceneAt(tl, FATIGUE_HIT - 1).objects.c7?.health).toBe(30);
    expect(sceneAt(tl, FATIGUE_HIT).objects.c7).toMatchObject({ health: 23, healthTone: 'damaged' });
  });

  it('three draws in one step: three cards with their numbers, three blows, armor first', () => {
    const { s, i, tl } = turn(['V 7 ARMOR 2', 'S MAIN_READY', 'V L FATIGUE 1', 'V 7 ARMOR 1', 'V L FATIGUE 2', 'V 7 ARMOR 0', 'V 7 DAMAGE 1', 'V L FATIGUE 3', 'V 7 DAMAGE 4']);
    const at = [0, 1, 2].map(k => fatigueAt(0, k));
    expect(splats(tl, 'c7')).toEqual(at.map((t, k) => [t + FATIGUE_HIT, k + 1]));
    for (const [k, n] of [1, 2, 3].entries()) {
      const mid = sceneAt(tl, (at[k] as number) + CN_MS.fatigueIn + 10).objects[STD_KEYS.fatigue];
      expect(mid).toMatchObject({ tier: n, alpha: 1 });
    }
    expect(sceneAt(tl, tl.duration).objects.c7).toEqual(s.snapshot(i).objects.c7);
    expect(s.snapshot(i).objects.c7).toMatchObject({ health: 26, armor: 0 });
    const step = s.replay.steps[i];
    if (!step) throw new Error('no step');
    const events = cnFxEvents(tl, step, i);
    const strikes = events.filter(e => e.effect === 'std.hero.fatigue');
    // The smoke only after the last card: it would hide the next one's number.
    expect(events.filter(e => e.effect === 'std.fatigue.death').map(e => e.start)).toEqual([(at[2] as number) + FATIGUE_HIT]);
    // Hidden with the client's plane 3 s after it bursts, not when its last particle dies (4.6 s).
    expect(events.filter(e => e.effect === 'std.fatigue.death').map(e => (e.until ?? 0) - e.start)).toEqual([3000]);
    expect(strikes.map(e => [e.key, e.start])).toEqual(at.map(t => ['c7', t + FATIGUE_HIT - CN_MS.fatigueStrike]));
  });

  it('both players draw from empty decks: each hero takes its own', () => {
    const { tl } = turn(['V L FATIGUE 2', 'V 7 DAMAGE 2', 'V O FATIGUE 5', 'V 9 ARMOR 0', 'V 9 DAMAGE 7']);
    expect(splats(tl, 'c7')).toEqual([[FATIGUE_HIT, 2]]);
    expect(splats(tl, 'c9')).toEqual([[fatigueAt(0, 1) + FATIGUE_HIT, 5]]);
  });

  it('other damage of the step is a blow of its own, before the strike', () => {
    const { tl } = turn(['V 7 DAMAGE 3', 'V L FATIGUE 4', 'V 7 DAMAGE 7']);
    expect(splats(tl, 'c7').map(([, n]) => n)).toEqual([3, 4]);
    expect(sceneAt(tl, FATIGUE_HIT - 1).objects.c7?.health).toBe(27);
    expect(sceneAt(tl, FATIGUE_HIT).objects.c7?.health).toBe(23);
  });

  it('a hero who takes no damage gets the card and no number', () => {
    const { tl } = turn(['V L FATIGUE 4']);
    expect(tl.next.objects[STD_KEYS.fatigue]).toMatchObject({ tier: 4 });
    expect(splats(tl, 'c7')).toEqual([]);
  });

  it('a hero killed by the last of two strikes: zero health, then the knockout', () => {
    const { tl } = turn(['V 7 DAMAGE 25', 'V L FATIGUE 2', 'V 7 DAMAGE 27', 'V L FATIGUE 3', 'V 7 DAMAGE 30', 'E 7 L GRAVEYARD 0 HERO_08 HERO HEALTH=30 DAMAGE=30']);
    const last = fatigueAt(0, 1) + FATIGUE_HIT;
    expect(sceneAt(tl, last - 1).objects.c7?.health).toBe(3);
    expect(sceneAt(tl, last + 1).objects.c7).toMatchObject({ health: 0, splatValue: 3 });
    expect(tl.tracks.find(t => t.key === 'c7' && t.lane === 'crater')?.start).toBe(last + CN_MS.deathAfter + CN_MS.heroExplode);
    expect(sceneAt(tl, tl.duration).objects.c7).toBeUndefined();
  });

  it('a recording that starts later gives the counter as it stands: no strike, no card', () => {
    const text = BASE.replace('T 1 O 0', 'V L FATIGUE 4\nT 1 O 0');
    const r = parseReplay(text.replace(/"events":(\d+)/, (_, n: string) => `"events":${String(Number(n) + 1)}`));
    if (!r.ok || r.replay.kind !== 'constructed') throw new Error('not a Constructed replay');
    expect(new ConstructedScenes(r.replay, undefined, stdLook(CARDS)).contexts.every(c => c.fatigue === undefined)).toBe(true);
  });
});

describe('without the tag', () => {
  it('an older file infers the strike of a turn\'s start from the hero\'s loss, as before', () => {
    const { s, i, tl } = turn(['V 7 DAMAGE 4'], false);
    expect(s.contexts[i]?.fatigue).toEqual({ side: 'L', n: 4 });
    expect(splats(tl, 'c7')).toEqual([[FATIGUE_HIT, 4]]);
  });

  it('a file with playDetails and no FATIGUE line had no failed draw: the loss is an ordinary hit', () => {
    const { s, i, tl } = turn(['V 7 DAMAGE 4']);
    expect(s.contexts[i]?.fatigue).toBeUndefined();
    expect(tl.next.objects[STD_KEYS.fatigue]).toBeUndefined();
    expect(splats(tl, 'c7').map(([, n]) => n)).toEqual([4]);
  });
});

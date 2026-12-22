// The events of an ordinary Constructed game (docs/fidelity.md, session 4) on the synthetic games of the goldens and on
// short ones written here: what plays, when, and that every step ends on its snapshot.
import { parseReplay, type CnReplay } from '@hearthpulse/hpr';
import { describe, expect, it } from 'vitest';
import { sceneAt, type Timeline } from '../src/choreo.ts';
import { CN_MS } from '../src/constructed/choreo.ts';
import { cnFxEvents } from '../src/constructed/fx.ts';
import type { StandardCards } from '../src/constructed/looks.ts';
import { stdLook } from '../src/constructed/standard.ts';
import { ConstructedScenes } from '../src/constructed/steps.ts';
import { healOf, healSize } from '../src/fx/heal.ts';
import type { FxEvent } from '../src/fx/track.ts';

const CARDS: StandardCards = {
  HERO_08: { type: 'HERO', cardClass: 'MAGE' }, HERO_05: { type: 'HERO', cardClass: 'HUNTER' }, HERO_08bp: { type: 'HERO_POWER' }, HERO_05bp: { type: 'HERO_POWER' },
  SPELL_1: { type: 'SPELL', cardClass: 'MAGE' }, SECRET_1: { type: 'SPELL', cardClass: 'MAGE', mechanics: ['SECRET'] },
  MINION_1: { type: 'MINION' }, WEAPON_1: { type: 'WEAPON' }, LOCATION_1: { type: 'LOCATION' },
};

const HEAD = [
  'T 1 L 0', 'E 1 L PLAY 0 HERO_08 HERO HEALTH=30', 'E 2 L PLAY 0 HERO_08bp HERO_POWER COST=2',
  'E 3 O PLAY 0 HERO_05 HERO HEALTH=30', 'E 4 O PLAY 0 HERO_05bp HERO_POWER COST=2', 'D L 10', 'D O 10',
];

/** A game of `lines` after its heroes; the game proper starts with them. */
export function game(lines: readonly string[]): { s: ConstructedScenes; replay: CnReplay; at(kind: string, n?: number): { i: number; tl: Timeline; fx: readonly FxEvent[] } } {
  const events = [...HEAD, ...lines, 'R WON'];
  const header = { kind: 'constructed', summary: { mode: 'Ranked', format: 'FT_STANDARD', playDetails: true }, truncated: false, events: events.length };
  const r = parseReplay(['HPR4', JSON.stringify(header), ...events, ''].join('\n'));
  if (!r.ok || r.replay.kind !== 'constructed') throw new Error(JSON.stringify(r));
  const replay = r.replay;
  const s = new ConstructedScenes(replay, undefined, stdLook(CARDS));
  return {
    s, replay,
    at(kind, n = 0) {
      const i = replay.steps.map((x, k) => (x.frame.kind === kind ? k : -1)).filter((k) => k >= 0)[n];
      const step = i === undefined ? undefined : replay.steps[i];
      if (i === undefined || !step) throw new Error(`no ${kind} ${String(n)}`);
      const tl = s.timeline(i);
      return { i, tl, fx: cnFxEvents(tl, step, i) };
    },
  };
}

const MINION = 'MINION_1 MINION ATK=2 HEALTH=5 COST=2';

describe('a buff (row 18)', () => {
  it('has the sparks and the star of the client on the minion whose numbers grew, its motes stopping after 1.2 s', () => {
    const { tl, fx } = game(['S MAIN_READY', `E 10 L PLAY 1 ${MINION}`, `E 11 L PLAY 2 ${MINION}`, 'T 2 O 10', 'B', 'U 4 10', 'V 10 ATK 4', 'V 11 ATK 1']).at('HeroPower');
    const start = tl.tracks.find((t) => t.key === 'c10' && t.prop === 'pop')?.start;
    expect(fx.filter((e) => e.effect === 'buff').map((e) => [e.key, e.start, e.stopAt])).toEqual([['c10', start, 1.2]]);
  });
});

describe('a healing (row 17)', () => {
  const on = ['S MAIN_READY', `E 10 L PLAY 1 ${MINION} DAMAGE=3`, 'V 1 DAMAGE 6', 'T 2 O 10', 'S MAIN_READY', 'T 3 L 20', 'S MAIN_READY'];

  it('shows "+n" over the healed as its health rises, with no pulse of a buff', () => {
    const { tl, fx } = game([...on, 'B', 'U 2 10', 'V 10 DAMAGE 1']).at('HeroPower');
    const heals = fx.filter((e) => healOf(e) > 0);
    expect(heals.map((e) => [e.effect, e.key, e.start, healOf(e)])).toEqual([['std.heal', 'c10', tl.impact, 2]]);
    expect(sceneAt(tl, (tl.impact as number) - 1).objects.c10?.health).toBe(2);
    expect(sceneAt(tl, tl.impact as number).objects.c10?.health).toBe(4);
    expect(tl.tracks.some((t) => t.key === 'c10' && t.prop === 'pop')).toBe(false);
    expect(sceneAt(tl, tl.duration)).toEqual(tl.next);
  });

  it('parts a healing from the health a buff adds: the rest comes with the pulse', () => {
    const { tl, fx } = game([...on, 'B', 'U 2 10', 'V 10 DAMAGE 0', 'V 10 HEALTH 7']).at('HeroPower');
    expect(fx.filter((e) => healOf(e) > 0).map(healOf)).toEqual([3]);
    expect(tl.tracks.filter((t) => t.key === 'c10' && t.prop === 'health').map((t) => [t.from, t.to])).toEqual([[2, 5], [5, 7]]);
    expect(tl.tracks.some((t) => t.key === 'c10' && t.prop === 'pop')).toBe(true);
  });

  it('is the hero\'s own splat on a hero; a buff alone has none', () => {
    const { fx } = game([...on, 'B', 'U 2 1', 'V 1 DAMAGE 4', 'V 10 HEALTH 7']).at('HeroPower');
    expect(fx.filter((e) => healOf(e) > 0).map((e) => [e.effect, healOf(e)])).toEqual([['std.heal.hero', 2]]);
  });

  it('grows as a hit\'s number and is gone when that one is', () => {
    const { fx } = game([...on, 'B', 'U 2 1', 'V 1 DAMAGE 4']).at('HeroPower');
    const e = fx.find((x) => healOf(x) > 0) as FxEvent;
    expect(healSize(e, 0)).toBe(0);
    expect(healSize(e, 0.1)).toBeCloseTo(1.32, 5);
    expect(healSize(e, 0.5)).toBe(1);
    expect(healSize(e, CN_MS.splat / 1000)).toBe(0);
    expect(e.until).toBe(e.start + CN_MS.splat);
  });
});

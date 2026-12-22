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
import { cnClip, cnEffect, MANA_BIRTH } from '../src/fx/constructed.ts';
import type { EffectData } from '../src/fx/types.ts';
import type { Clip } from '../src/screens/clips.ts';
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

describe('a new crystal (row 16)', () => {
  const STILL = MANA_BIRTH.still * 1000, GEM = MANA_BIRTH.gem * 1000;
  const turns = ['S MAIN_READY', 'V L RESOURCES 3', 'V L RESOURCES_USED 3', 'T 2 O 10', 'S MAIN_READY', 'T 3 L 20', 'S MAIN_READY', 'V L RESOURCES 4', 'V L RESOURCES_USED 0'];
  const rack = (tl: Timeline, t: number): number[] => { const o = sceneAt(tl, t).objects['cn:mana:L']; return [o?.attack ?? -1, o?.health ?? -1]; };

  it('is born as the turn starts and stands in the rack when its birth is over; the others are full at once', () => {
    const { s, i, tl, fx } = ((g) => ({ s: g.s, ...g.at('TurnStart', 2) }))(game([...turns, 'B', 'U 2 -', 'V L RESOURCES_USED 2']));
    const born = fx.filter((e) => e.effect === 'std.mana.spawn');
    expect(born.map((e) => [e.start, e.run])).toEqual([[0, undefined]]);
    expect(rack(tl, 0)).toEqual([3, 3]);
    expect(rack(tl, tl.duration)).toEqual([4, 4]);
    // The birth outlasts the step: played right on, the next one shows its end.
    expect(tl.duration).toBeLessThan(STILL);
    const next = s.continued(i + 1, tl);
    expect(next.duration).toBe(s.timeline(i + 1).duration);
    expect(rack(next, STILL - tl.duration - 1)[1]).toBe(3);
    expect(rack(next, STILL - tl.duration)[1]).toBe(4);
    expect(sceneAt(next, next.duration)).toEqual(s.snapshot(i + 1));
    expect(s.chained(i + 1)).toBe(next);
  });

  it('a temporary one has its own birth and shows with its flash', () => {
    const { tl, fx } = game([...turns, 'B', 'U 2 -', 'V L TEMP_RESOURCES 1']).at('HeroPower');
    const born = fx.find((e) => e.effect === 'std.mana.spawn') as FxEvent;
    expect([born.start, born.run]).toEqual([tl.impact, 'temp']);
    expect((tl.carry.find((t) => t.prop === 'health' && t.key === 'cn:mana:L')?.start ?? 0) + tl.duration).toBe((tl.impact as number) + GEM);
  });

  it('plays its birth alone: no system of the prefab\'s other states', () => {
    const data = { prefab: 'Resource', length: 1.7, runLength: 1.7, span: 1.7, systems: [{ path: 'Resource/ManaDestroy/FX_Shockwave' }], transforms: [], materials: [] } as unknown as EffectData;
    const out = cnEffect('std.mana.spawn', data);
    expect(out.systems).toEqual([]);
    expect(out.ops?.filter((o) => o.op === 'anim').map((o) => o.node)).toEqual(['Resource/ManaSpawnEffects/ManaSpawn1', 'Resource/Gem_Mana']);
    expect(Object.keys(out.variants ?? {})).toEqual(['temp']);
    expect(cnEffect('buff', data)).toBe(data);
  });

  it('reads the pack\'s colour curves as the materials\'', () => {
    const clip = { length: 1, curves: [{ path: '', prop: 'float', attr: '_Color.a', keys: [] }, { path: '', prop: 'float', attr: '_Intensity', keys: [] }] } as unknown as Clip;
    expect(cnClip(clip).curves.map((c) => c.attr)).toEqual(['material._Color.a', '_Intensity']);
  });
});

describe('a weapon equipped (row 8)', () => {
  const lines = ['S MAIN_READY', 'E 10 L HAND 1 WEAPON_1 WEAPON ATK=3 DURABILITY=2', 'E 30 O HAND 1 - - ORIGIN=start',
    'B', 'E 10 L PLAY 0 WEAPON_1 WEAPON ATK=3 DURABILITY=2', 'P 10 -', 'T 2 O 10', 'B', 'X 30', 'E 31 O PLAY 0 WEAPON_1 WEAPON ATK=3 DURABILITY=2', 'P 31 -', 'B', 'U 4 -'];

  it.each([[0, 'c10', 'std.weapon.summon'], [1, 'c31', 'std.weapon.summon.opponent']] as const)('comes 1.683 s into its glow, which the step waits for whole (%i)', (n, key, effect) => {
    const { s, i, tl, fx } = ((g) => ({ s: g.s, ...g.at('Play', n) }))(game(lines));
    const glow = fx.find((e) => e.effect === effect) as FxEvent;
    expect(glow.key).toBe(key);
    expect(tl.duration).toBeGreaterThanOrEqual(glow.start + 683);
    expect(tl.duration).toBeLessThan(glow.start + CN_MS.weaponShown);
    const seen = (at: number): number | undefined => sceneAt(tl, at).objects[key]?.alpha;
    expect(seen(glow.start)).toBe(0);
    expect(seen(tl.duration - 1)).toBe(0);
    expect(seen(tl.duration)).toBe(1);
    const next = s.continued(i + 1, tl);
    const shown = glow.start + CN_MS.weaponShown - tl.duration;
    expect(sceneAt(next, shown - 1).objects[key]?.alpha).toBe(0);
    expect(sceneAt(next, shown).objects[key]?.alpha).toBe(1);
  });
});

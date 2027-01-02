// The events of an ordinary Constructed game (docs/fidelity.md, session 4) on the synthetic games of the goldens and on
// short ones written here: what plays, when, and that every step ends on its snapshot.
import { describe, expect, it } from 'vitest';
import { sceneAt, type Timeline } from '../src/choreo.ts';
import { CN_MS } from '../src/constructed/choreo.ts';
import { CN_CLIPS, cnClip, cnEffect, MANA_BIRTH } from '../src/fx/constructed.ts';
import { NodeRig, type NodeEffectData } from '../src/fx/nodes.ts';
import type { EffectData } from '../src/fx/types.ts';
import type { Clip } from '../src/screens/clips.ts';
import { DEITY_FLIP } from '../src/screens/timings.ts';
import { CLIENT } from '../src/timings.ts';
import { cnNeededEffects } from '../src/constructed/fx.ts';
import { healOf, healSize } from '../src/fx/heal.ts';
import type { FxEvent } from '../src/fx/track.ts';
import type { StandardCards } from '../src/constructed/looks.ts';
import { CARDS, game } from './cn-game.ts';
import { packFile } from './pack-data.ts';

const MINION = 'MINION_1 MINION ATK=2 HEALTH=5 COST=2';

describe('a buff (row 18)', () => {
  it('has the sparks and the star of the client on the minion whose numbers grew, its motes stopping after 1.2 s', () => {
    const { tl, fx } = game(['S MAIN_READY', `E 10 L PLAY 1 ${MINION}`, `E 11 L PLAY 2 ${MINION}`, 'T 2 O 10', 'B', 'U 4 10', 'V 10 ATK 4', 'V 11 ATK 1']).at('HeroPower');
    const start = tl.tracks.find((t) => t.key === 'c10' && t.prop === 'flash')?.start;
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
    expect(tl.tracks.some((t) => t.key === 'c10' && t.lane === 'pulse')).toBe(false);
    expect(sceneAt(tl, tl.duration)).toEqual(tl.next);
  });

  it('parts a healing from the health a buff adds: the rest comes with the pulse', () => {
    const { tl, fx } = game([...on, 'B', 'U 2 10', 'V 10 DAMAGE 0', 'V 10 HEALTH 7']).at('HeroPower');
    expect(fx.filter((e) => healOf(e) > 0).map(healOf)).toEqual([3]);
    expect(tl.tracks.filter((t) => t.key === 'c10' && t.prop === 'health').map((t) => [t.from, t.to])).toEqual([[2, 5], [5, 7]]);
    expect(tl.tracks.some((t) => t.key === 'c10' && t.lane === 'pulse')).toBe(true);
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
  /** The counter's "x/y" and how many of the rack's crystals still come. */
  const rack = (tl: Timeline, t: number, side = 'L'): number[] => { const o = sceneAt(tl, t).objects[`cn:mana:${side}`]; return [o?.attack ?? -1, o?.health ?? -1, o?.summon ?? -1]; };

  it('is born as the turn starts, in the counter at once and in the rack when its birth is over', () => {
    const { s, i, tl, fx } = ((g) => ({ s: g.s, ...g.at('TurnStart', 2) }))(game([...turns, 'B', 'U 2 -', 'V L RESOURCES_USED 2']));
    const born = fx.filter((e) => e.effect === 'std.mana.spawn');
    expect(born.map((e) => [e.start, e.run])).toEqual([[0, undefined]]);
    expect(rack(tl, 0)).toEqual([4, 4, 1]);
    expect(rack(tl, tl.duration)).toEqual([4, 4, 0]);
    // The birth outlasts the step: played right on, the next one shows its end.
    expect(tl.duration).toBeLessThan(STILL);
    const next = s.continued(i + 1, tl);
    expect(next.duration).toBe(s.timeline(i + 1).duration);
    expect(rack(next, STILL - tl.duration - 1)).toEqual([2, 4, 1]);
    expect(rack(next, STILL - tl.duration)).toEqual([2, 4, 0]);
    expect(sceneAt(next, next.duration)).toEqual(s.snapshot(i + 1));
    expect(s.chained(i + 1)).toBe(next);
  });

  it('a temporary one has its own birth and shows with its flash', () => {
    const { tl, fx } = game([...turns, 'B', 'U 2 -', 'V L TEMP_RESOURCES 1']).at('HeroPower');
    const born = fx.find((e) => e.effect === 'std.mana.spawn') as FxEvent;
    expect([born.start, born.run]).toEqual([tl.impact, 'temp']);
    expect(rack(tl, born.start - 1)).toEqual([4, 4, 0]);
    expect(rack(tl, born.start)).toEqual([5, 5, 1]);
    expect((tl.carry.find((t) => t.prop === 'summon' && t.key === 'cn:mana:L')?.start ?? 0) + tl.duration).toBe((tl.impact as number) + GEM);
  });

  it('a card that gives one costs its mana as it is played', () => {
    const { tl } = game([...turns, 'E 13 L HAND 1 SPELL_1 SPELL COST=3', 'B', 'V L RESOURCES_USED 3', 'E 13 L GRAVEYARD 0 SPELL_1 SPELL COST=3', 'P 13 -', 'V L RESOURCES 5', 'V L RESOURCES_USED 4']).at('Play');
    expect(rack(tl, 1)).toEqual([1, 4, 0]);
    expect(rack(tl, tl.impact as number)).toEqual([1, 5, 1]);
  });

  it("the opponent's counter has it as their turn starts", () => {
    const { tl } = game([...turns, 'V O RESOURCES 3', 'V O RESOURCES_USED 3', 'T 4 O 30', 'V O RESOURCES 4', 'V O RESOURCES_USED 0', 'S MAIN_READY']).at('TurnStart', 3);
    expect([rack(tl, 0, 'O'), rack(tl, tl.duration, 'O')]).toEqual([[4, 4, 0], [4, 4, 0]]);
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

  it('is there before its hero strikes with it, and wears out with the blow', () => {
    const { s, i } = ((g) => ({ s: g.s, ...g.at('Attack') }))(game(['S MAIN_READY', 'E 10 L HAND 1 WEAPON_1 WEAPON ATK=3 DURABILITY=2', 'E 20 O PLAY 1 MINION_1 MINION ATK=1 HEALTH=2',
      'B', 'E 10 L PLAY 0 WEAPON_1 WEAPON ATK=3 DURABILITY=2', 'P 10 -', 'A 1 20', 'V 20 DAMAGE 3', 'V 1 DAMAGE 1', 'V 10 DAMAGE 1', 'E 20 O GRAVEYARD 0 MINION_1 MINION']));
    const blow = s.chained(i);
    for (let t = 0; t < blow.duration; t += 50) expect(sceneAt(blow, t).objects.c10?.alpha, String(t)).toBe(1);
    const worn = blow.tracks.find((t) => t.key === 'c10' && t.prop === 'health');
    expect([worn?.from, worn?.to, worn?.start]).toEqual([2, 1, blow.impact]);
  });
});

/** The offset of an effect from its place at `t` s (its card takes it along). */
const ridden = (e: FxEvent | undefined, t: number): number[] | null => {
  const out = new Float64Array(3);
  return e?.meshMotion?.(t, out) ? [...out] : null;
};

describe('a card of ours out of the hand (row 11)', () => {
  const on = (type: string, more = ''): string[] => ['S MAIN_READY', `E 11 L PLAY 1 ${MINION}`, `E 10 L HAND 1 ${type}`, 'B', `E 10 L PLAY 2 ${type}${more}`, 'P 10 -'];

  it('rises in its lines over its place, is hidden at 0.8 s and drops from above as a minion', () => {
    const { tl, fx } = game(on(MINION)).at('Play');
    const hand = tl.prev.objects.c10, slot = tl.next.objects.c10;
    if (!hand || !slot) throw new Error('no card');
    expect(fx.filter((e) => e.key === 'c10').map((e) => [e.effect, e.start])).toEqual([['summon', 800], ['std.hand.out', 0]]);
    const up = sceneAt(tl, 250).objects.c10;
    expect(up).toMatchObject({ kind: 'hand', alpha: 1, rot: 0, x: slot.x, z: slot.z, scale: hand.scale });
    expect((up?.lift ?? 0) - hand.lift).toBeCloseTo(2.86 * hand.scale, 6);
    expect(sceneAt(tl, 799).objects.c10).toMatchObject({ kind: 'hand', alpha: 1 });
    const drop = sceneAt(tl, 800).objects.c10;
    expect(drop).toMatchObject({ kind: 'minion', alpha: 0, scale: slot.scale });
    expect(drop?.lift).toBeGreaterThan(2);
    expect(tl.impact).toBe(1283);
    expect(sceneAt(tl, 1283).objects.c10).toMatchObject({ alpha: 1, lift: 0, x: slot.x, z: slot.z });
    // The row makes room as the hand brings the card, over the client's second.
    const from = tl.prev.objects.c11?.x ?? NaN, to = tl.next.objects.c11?.x ?? NaN;
    expect(((sceneAt(tl, 250).objects.c11?.x ?? NaN) - from) / (to - from)).toBeCloseTo(1 - 2 ** -2.5, 2);
    expect(sceneAt(tl, 1000).objects.c11?.x).toBeCloseTo(to, 6);
    expect(sceneAt(tl, tl.duration)).toEqual(tl.next);
  });

  it('takes its lines along, and its warp lands the dust with the minion', () => {
    const { tl, fx } = game(on(MINION)).at('Play');
    const out = fx.find((e) => e.effect === 'std.hand.out');
    const hand = tl.prev.objects.c10, slot = tl.next.objects.c10;
    if (!hand || !slot) throw new Error('no card');
    expect(ridden(out, 0)).toEqual([0, 0, 0]);
    expect(ridden(out, 2)?.[0]).toBeCloseTo(slot.x - hand.x, 6);
    expect(ridden(out, 2)?.[1]).toBeCloseTo(slot.y - hand.y + 2.86 * hand.scale, 6);
    expect(fx.find((e) => e.effect === 'summon')?.warp?.(CLIENT.spawn / 1000)).toBeCloseTo(0.983, 6);
  });

  it('a weapon stays as high as in the hand and comes out of its glow at 0.8 s', () => {
    const { tl, fx } = game(on('WEAPON_1 WEAPON ATK=3 DURABILITY=2')).at('Play');
    expect(fx.filter((e) => e.key === 'c10').map((e) => [e.effect, e.start])).toEqual([['std.weapon.summon', 800], ['std.hand.out.weapon', 0]]);
    const hand = tl.prev.objects.c10, slot = tl.next.objects.c10;
    for (const t of [100, 250, 799]) expect(sceneAt(tl, t).objects.c10, String(t)).toMatchObject({ kind: 'hand', y: hand?.y, lift: hand?.lift });
    expect(sceneAt(tl, 250).objects.c10).toMatchObject({ x: slot?.x, z: slot?.z });
    expect(sceneAt(tl, 800).objects.c10).toMatchObject({ kind: 'weapon', alpha: 0, y: slot?.y });
  });

  it('a new weapon is held over the old one, not inside it, until the old one goes', () => {
    const weapon = 'WEAPON_1 WEAPON ATK=3 DURABILITY=2';
    const { tl } = game([`E 9 L PLAY 0 ${weapon}`, `E 10 L HAND 1 ${weapon}`, 'S MAIN_READY', 'B', `E 10 L PLAY 0 ${weapon}`, 'P 10 -', `E 9 L GRAVEYARD 0 ${weapon}`]).at('Play');
    const top = (t: number, key: string): number => ((o) => (o ? o.y + o.lift : NaN))(sceneAt(tl, t).objects[key]);
    for (const t of [250, 500, 799]) expect(top(t, 'c10') - top(t, 'c9'), String(t)).toBeGreaterThan(2);
    // The new one shows only once the old one has gone.
    const seen = (key: string): number[] => Array.from({ length: 300 }, (_, i) => 800 + i * 10).filter((t) => (sceneAt(tl, t).objects[key]?.alpha ?? 0) > 0);
    expect(seen('c10').filter((t) => seen('c9').includes(t))).toEqual([]);
  });

  const ops = (packFile('particles.json') as { effects: Record<string, { ops: { op: string; var?: string; t: number }[] }> } | null)?.effects;
  it.runIf(ops)('the client moves a minion as it leaves the hand, and not a weapon', () => {
    const moves = (key: string): number => (ops?.[key]?.ops ?? []).filter((o) => o.var === 'Actor' && o.op !== 'show').length;
    expect([moves('std.hand.out'), moves('std.hand.out.location'), moves('std.hand.out.weapon')]).toEqual([1, 1, 0]);
    expect(ops?.['std.hand.out.weapon']?.ops.find((o) => o.var === 'RootObject')?.t).toBe(CN_MS.handOut / 1000);
  });
});

describe("the opponent's card back out of the hand (row 13)", () => {
  const on = (type: string): string[] => ['S MAIN_READY', 'E 30 O HAND 1 - - ORIGIN=start', 'T 2 O 10', 'B', 'X 30', `E 31 O PLAY 1 ${type}`, 'P 31 -'];

  it.each([[MINION, 'std.hidden.out', 0.75], ['WEAPON_1 WEAPON ATK=3 DURABILITY=2', 'std.hidden.out.weapon', 0.25]] as const)('goes up in its red glow for 0.4 s and is gone at 0.5 s, the card then shows large: %s', (type, effect, up) => {
    const { tl, fx } = game(on(type)).at('Play');
    const back = tl.prev.objects.c30;
    if (!back) throw new Error('no card back');
    const out = fx.find((e) => e.key === 'c30');
    expect([out?.effect, out?.start, out?.place.yaw]).toEqual([effect, 0, back.rot]);
    expect(sceneAt(tl, 400).objects.c30).toMatchObject({ x: back.x, z: back.z, alpha: 1 });
    expect((sceneAt(tl, 400).objects.c30?.lift ?? 0) - back.lift).toBeCloseTo(up, 6);
    expect(ridden(out, 0.4)?.[1]).toBeCloseTo(up, 6);
    expect(sceneAt(tl, 500).objects.c30?.alpha ?? 0).toBe(0);
    expect(sceneAt(tl, 499).objects['cn:played']?.alpha).toBe(0);
    expect(sceneAt(tl, 500 + CN_MS.shownIn).objects['cn:played']?.alpha).toBe(1);
  });
});

describe('a location comes (row 41)', () => {
  it('drops as a minion does, its dust half a second in (the opponent\'s 0.43 s)', () => {
    const lines = ['S MAIN_READY', 'E 10 L HAND 1 LOCATION_1 LOCATION HEALTH=3', 'B', 'E 10 L PLAY 1 LOCATION_1 LOCATION HEALTH=3', 'P 10 -',
      'T 2 O 10', 'B', 'E 31 O PLAY 1 LOCATION_1 LOCATION HEALTH=3', 'P 31 -'];
    for (const [n, key, effect, land, dust] of [[0, 'c10', 'std.location.summon', 0.5, 0.983], [1, 'c31', 'std.location.summon.opponent', 0.43, 0.913]] as const) {
      const { tl, fx } = game(lines).at('Play', n);
      const falls = tl.tracks.filter((t) => t.key === key && t.lane === 'summon' && t.prop === 'lift');
      const start = falls[0]?.start ?? NaN;
      expect(falls[0]?.from).toBeGreaterThan(2);
      expect(sceneAt(tl, start + CLIENT.spawn).objects[key]).toMatchObject({ kind: 'location', lift: 0, alpha: 1 });
      const e = fx.filter((x) => x.effect.startsWith('std.location.summon'));
      expect(e.map((x) => [x.effect, x.start])).toEqual([[effect, start]]);
      expect(e[0]?.warp?.(land)).toBeCloseTo(dust, 6);
      expect(sceneAt(tl, tl.duration)).toEqual(tl.next);
    }
  });
});

describe('a card into the hand (rows 43-45)', () => {
  const turns = ['S MAIN_READY', 'T 2 O 10', 'S MAIN_READY'];
  const liftOf = (tl: Timeline, t: number, key: string): number => (sceneAt(tl, t).objects[key]?.lift ?? NaN) - (tl.next.objects[key]?.lift ?? NaN);

  it('a drawn minion is there as its lines show it, raised, and comes down in half a second', () => {
    const { tl, fx } = game([...turns, 'T 3 L 20', 'D L 9', `E 12 L HAND 1 ${MINION}`, 'S MAIN_READY']).at('TurnStart', 2);
    expect(fx.filter((e) => e.key === 'c12').map((e) => [e.effect, e.start])).toEqual([['std.hand.summon', 0]]);
    expect(sceneAt(tl, 400).objects.c12?.x).not.toBeCloseTo(tl.next.objects.c12?.x ?? NaN, 2);
    expect(sceneAt(tl, 800).objects.c12).toMatchObject({ x: tl.next.objects.c12?.x, z: tl.next.objects.c12?.z, alpha: 1 });
    expect(liftOf(tl, 800, 'c12')).toBeCloseTo(2.86 * 0.125, 6);
    expect(liftOf(tl, 1050, 'c12')).toBeCloseTo((2.86 * 0.125) / 2, 6);
    expect(liftOf(tl, 1300, 'c12')).toBeCloseTo(0, 6);
    // The lines come down with it.
    const e = fx.find((x) => x.key === 'c12');
    expect([ridden(e, 0.5)?.[1], ridden(e, 1.05)?.[1], ridden(e, 1.3)?.[1]]).toEqual([2.86 * 0.125, 2.86 * 0.125 / 2, 0]);
  });

  it('a created spell comes out of its echo at 1.167 s, over the next step', () => {
    const { s, i, tl, fx } = ((g) => ({ s: g.s, ...g.at('HeroPower') }))(game(['S MAIN_READY', 'B', 'U 2 -', 'E 12 L HAND 1 SPELL_1 SPELL COST=1', 'T 2 O 10', 'S MAIN_READY']));
    const e = fx.find((x) => x.key === 'c12');
    expect([e?.effect, e?.start]).toEqual(['std.hand.summon.spell', tl.impact]);
    const start = tl.impact as number;
    expect(tl.duration).toBeGreaterThanOrEqual(start + 500);
    expect(tl.duration).toBeLessThan(start + 1167);
    expect(sceneAt(tl, tl.duration - 1).objects.c12?.alpha).toBe(0);
    const next = s.continued(i + 1, tl);
    const shown = start + 1167 - tl.duration;
    expect(sceneAt(next, shown - 1).objects.c12?.alpha).toBe(0);
    expect(sceneAt(next, shown).objects.c12?.alpha).toBe(1);
  });

  it("the opponent's drawn card goes up in its red glow 0.4 s after its wait", () => {
    const { tl, fx } = game(['S MAIN_READY', 'T 2 O 10', 'D O 9', 'E 30 O HAND 1 - -', 'S MAIN_READY']).at('TurnStart', 1);
    const e = fx.find((x) => x.key === 'c30');
    expect([e?.effect, e?.start]).toEqual(['std.hidden.summon', CN_MS.draw - 400]);
    expect(liftOf(tl, CN_MS.draw, 'c30')).toBeCloseTo(0, 6);
    const up = [...tl.tracks, ...tl.carry.map((t) => ({ ...t, start: t.start + tl.duration }))].filter((t) => t.key === 'c30' && t.prop === 'lift' && t.dur > 0);
    expect(up.map((t) => [t.start, t.dur, Number(t.to) - Number(t.from)])).toEqual(expect.arrayContaining([[CN_MS.draw, 400, 0.75], [CN_MS.draw + 2500, 100, -0.75]]));
    expect(ridden(e, 0.8)?.[1]).toBeCloseTo(0.75, 6);
    expect(ridden(e, 3)?.[1]).toBeCloseTo(0, 6);
  });
});

describe('the changes of a look (rows 38, 48, 49, 106)', () => {
  const on = ['S MAIN_READY', `E 10 L PLAY 1 ${MINION}`, `E 11 L PLAY 2 ${MINION} FROZEN=1 REBORN=1`];
  const power = ['B', 'U 2 10'];

  it('a taunt gained in a short step grows on over the next one, and a seek shows the same', () => {
    const { s, i, tl, fx } = ((g) => ({ s: g.s, ...g.at('HeroPower') }))(game([...on, ...power, 'V 10 TAUNT 1', 'T 2 O 10', 'S MAIN_READY']));
    const at = tl.tracks.find((t) => t.key === 'c10' && t.prop === 'taunt')?.start as number;
    expect(fx.filter((e) => e.effect === 'taunt').map((e) => [e.key, e.start])).toEqual([['c10', at]]);
    expect(sceneAt(tl, at + 200).objects.c10?.tauntTurn).toBeCloseTo(0.1, 6);
    expect(tl.duration).toBeLessThan(at + 2000);
    expect(sceneAt(tl, tl.duration)).toEqual(tl.next);
    const next = s.continued(i + 1, tl);
    expect(next.duration).toBe(s.timeline(i + 1).duration);
    const middle = 100;
    expect(sceneAt(next, middle).objects.c10?.tauntTurn).toBeCloseTo((tl.duration + middle - at) / 2000, 6);
    expect(sceneAt(s.chained(i + 1), middle)).toEqual(sceneAt(next, middle));
    expect(sceneAt(next, next.duration)).toEqual(s.snapshot(i + 1));
  });

  it('windfury, ice and rebirth have the client\'s effects as they come and break', () => {
    const { fx } = game([...on, ...power, 'V 10 WINDFURY 1', 'V 10 FROZEN 1', 'V 11 FROZEN 0', 'V 11 REBORN 0']).at('HeroPower');
    expect(fx.filter((e) => /windfury|frozen|reborn/.test(e.effect)).map((e) => [e.effect, e.key, e.run])).toEqual([
      ['windfury.burst', 'c10', undefined], ['frozen', 'c11', 'Death'], ['reborn', 'c11', 'Death'],
    ]);
  });

  it("a hero's ice breaks into its shards; its mist is no event, it stands (49, ice.test.ts)", () => {
    const g = game([...on, ...power, 'V 1 FROZEN 1', 'T 2 O 10', 'S MAIN_READY', 'B', 'U 4 10', 'V 1 FROZEN 0']);
    const ice = (n: number): unknown[] => g.at('HeroPower', n).fx.filter((e) => /frozen/.test(e.effect)).map((e) => [e.effect, e.key, e.run]);
    expect([ice(0), ice(1)]).toEqual([[], [['std.hero.frozen', 'c1', 'Death']]]);
    expect(cnNeededEffects(g.replay).has('std.hero.frozen')).toBe(true);
  });

  it('a hero power used jumps and turns over by its clip in 0.533 s, and back in 0.433 s', () => {
    const g = game([...on, ...power, 'V 10 DAMAGE 1', 'T 2 O 10', 'S MAIN_READY', 'T 3 L 20', 'S MAIN_READY']);
    const { tl } = g.at('HeroPower');
    const start = Math.min(...tl.tracks.filter((t) => t.key === 'c2' && t.prop === 'roll').map((t) => t.start));
    const top = sceneAt(tl, start + 233).objects.c2;
    expect(top?.roll).toBeCloseTo(211.1, 6);
    expect(top?.lift).toBeCloseTo(1.334, 6);
    expect(sceneAt(tl, start + 533).objects.c2).toMatchObject({ roll: 180, tilt: 0, lift: DEITY_FLIP.lift });
    const back = g.at('TurnStart', 2).tl;
    const from = Math.min(...back.tracks.filter((t) => t.key === 'c2' && t.prop === 'roll').map((t) => t.start));
    expect(sceneAt(back, from).objects.c2?.roll).toBeCloseTo(-180, 6);
    expect(sceneAt(back, from).objects.c2?.lift).toBeCloseTo(DEITY_FLIP.lift, 6);
    expect(sceneAt(back, from + 433).objects.c2).toMatchObject({ roll: 0, tilt: 0 });
    expect(sceneAt(back, from + 433).objects.c2?.lift).toBeCloseTo(0, 6);
  });

  // At its place the back of a golden one is under the table of the opponent's side: a ring with the table in it.
  it.each([['ours', 'c2', ['T 2 O 10'], 'L'], ['theirs', 'c4', ['T 3 L 20'], 'O']] as const)('a used power lies as high as its clip leaves it through the other side\'s turn, played or sought: %s', (_, key, turn, by) => {
    const before = by === 'L' ? on : [...on, 'T 2 O 10', 'S MAIN_READY'];
    const { s, i, tl } = ((g) => ({ s: g.s, ...g.at('HeroPower') }))(game([...before, 'B', `U ${key.slice(1)} 10`, 'V 10 DAMAGE 1', ...turn, 'S MAIN_READY']));
    const lies = { used: true, roll: 180, lift: DEITY_FLIP.lift };
    expect(tl.prev.objects[key]).toMatchObject({ used: false, roll: 0, lift: 0 });
    expect(sceneAt(tl, tl.duration).objects[key]).toMatchObject(lies);
    expect(s.snapshot(i + 1).objects[key]).toMatchObject(lies);
    const next = s.timeline(i + 1);
    for (const t of [0, next.duration / 2, next.duration]) expect(sceneAt(next, t).objects[key]).toMatchObject(lies);
  });

  it('a battlecry glows from the landing to the cry; a legendary has its dragon', () => {
    const cards: StandardCards = { ...CARDS, MINION_1: { type: 'MINION', mechanics: ['BATTLECRY'], elite: true } };
    const lines = ['S MAIN_READY', `E 10 L HAND 1 ${MINION}`, `E 30 O PLAY 1 ${MINION}`, 'B', `E 10 L PLAY 1 ${MINION}`, 'P 10 30', 'V 30 DAMAGE 1'];
    const { tl } = game(lines, cards).at('Play');
    const land = CN_MS.handOut + CLIENT.spawn;
    const glow = (t: number): number | undefined => sceneAt(tl, t).objects.c10?.battlecry;
    expect([glow(land - 1), glow(land + 100), glow(tl.impact as number)]).toEqual([0, 1, 1]);
    expect(glow((tl.impact as number) + 250)).toBeLessThan(0.5);
    expect(tl.next.objects.c10?.elite).toBe(true);
    const plain = game(lines).at('Play').tl;
    expect(plain.tracks.some((t) => t.prop === 'battlecry')).toBe(false);
  });
});

describe('what leaves the table (rows 19, 40, 104, 105) and the rows closing up (37, 101)', () => {
  const on = ['S MAIN_READY', `E 10 L PLAY 1 ${MINION}`, `E 11 L PLAY 2 ${MINION}`, 'E 12 L PLAY 3 LOCATION_1 LOCATION HEALTH=1', 'E 13 L PLAY 0 WEAPON_1 WEAPON ATK=3 DURABILITY=1',
    'E 14 L HAND 1 SPELL_1 SPELL COST=1', 'E 15 L HAND 2 SPELL_1 SPELL COST=1'];
  const seen = (tl: Timeline, key: string, t: number) => sceneAt(tl, t).objects[key];

  it.each([['c10', 'E 10 L GRAVEYARD 0 MINION_1 MINION', 'death'], ['c12', 'E 12 L GRAVEYARD 0 LOCATION_1 LOCATION', 'std.location.death']])('%s goes dark in a third of a second, trembles for half and is gone', (key, line, effect) => {
    const { tl, fx } = game([...on, 'B', 'U 2 -', line]).at('HeroPower');
    const e = fx.find((x) => x.key === key);
    const start = (tl.impact as number) + CN_MS.deathAfter;
    expect([e?.effect, e?.start]).toEqual([effect, start]);
    expect(seen(tl, key, start + 333)).toMatchObject({ dissolve: 1, alpha: 1 });
    const rest = tl.prev.objects[key];
    if (!rest) throw new Error(key);
    const off = Array.from({ length: 30 }, (_, i) => Math.abs((seen(tl, key, start + i * 16.7 + 1)?.x ?? NaN) - rest.x));
    expect(Math.max(...off)).toBeGreaterThan(0.02);
    expect(Math.max(...off)).toBeLessThanOrEqual(0.1 * rest.scale);
    expect(Math.max(...off.slice(25))).toBeLessThan(0.02);
    expect(seen(tl, key, start + 499)?.alpha).toBe(1);
    expect(seen(tl, key, start + 500)?.alpha ?? 0).toBe(0);
  });

  it('a weapon broken waits half a second, trembles and is gone after a whole one', () => {
    const { tl, fx } = game([...on, 'B', 'U 2 -', 'E 13 L GRAVEYARD 0 WEAPON_1 WEAPON']).at('HeroPower');
    const start = tl.impact as number;
    expect(fx.filter((x) => x.key === 'c13').map((x) => [x.effect, x.start])).toEqual([['std.weapon.death', start]]);
    expect(seen(tl, 'c13', start + 499)).toMatchObject({ x: tl.prev.objects.c13?.x, alpha: 1 });
    expect(seen(tl, 'c13', start + 510)?.x).not.toBe(tl.prev.objects.c13?.x);
    expect(seen(tl, 'c13', start + 999)?.alpha).toBe(1);
    expect(seen(tl, 'c13', start + 1000)?.alpha ?? 0).toBe(0);
  });

  const particles = packFile('particles.json') as { effects: Record<string, EffectData> } | null;
  it.runIf(particles)('its twelve pieces lie there from 1.0 s, fade evenly over a second, are gone at 3.5 s; the dragon\'s are not drawn', () => {
    const data = cnEffect('std.weapon.death', particles?.effects['std.weapon.death'] as EffectData) as NodeEffectData;
    const rig = new NodeRig(data, CN_CLIPS, data.ops, true);
    expect(rig.nodes.map((n) => n.path.split('/').at(-1))).toEqual(Array.from({ length: 12 }, (_, i) => `Weapon_InPlay_Debris${String(i + 1)}`));
    const drawn = new Uint8Array(12), world = new Float64Array(rig.transforms.length * 16);
    const at = (t: number): (number | undefined)[] => {
      rig.pose(t, world, drawn);
      return [drawn.reduce((a, b) => a + b, 0), ...new Set([...rig.materialValues].map((v) => Math.round(v * 1000) / 1000))];
    };
    expect(at(0.99)).toEqual([0, NaN]);
    expect([1, 1.25, 1.5, 2, 3.4].map(at)).toEqual([[12, 1], [12, 0.75], [12, 0.5], [12, 0], [12, 0]]);
    expect(at(3.5)[0]).toBe(0);
  });

  it('another hero power: the old one gone at once, the new one down after three turns in a second', () => {
    const { s, i, tl } = ((g) => ({ s: g.s, ...g.at('Play') }))(game([...on, 'B', 'E 14 L GRAVEYARD 0 SPELL_1 SPELL COST=1', 'P 14 -',
      'E 2 L GRAVEYARD 0 HERO_08bp HERO_POWER COST=2', 'E 40 L PLAY 0 HERO_08bp HERO_POWER COST=2', 'T 2 O 10', 'S MAIN_READY']));
    const at = tl.impact as number;
    expect([seen(tl, 'c2', at - 1)?.alpha, seen(tl, 'c2', at)?.alpha ?? 0]).toEqual([1, 0]);
    expect([seen(tl, 'c40', at - 1)?.alpha, seen(tl, 'c40', at)?.alpha]).toEqual([0, 1]);
    const next = s.continued(i + 1, tl);
    const pose = (t: number) => (at + t < tl.duration ? seen(tl, 'c40', at + t) : seen(next, 'c40', at + t - tl.duration));
    expect(pose(267)?.lift).toBeCloseTo(2.649 - 0.146, 2);
    expect(pose(1000)).toMatchObject({ roll: 0, tilt: 0 });
  });

  it('the row closes up over a second and the hand in 0.35 s, both in place by the end of the step', () => {
    const { tl } = game([...on, 'B', 'E 14 L GRAVEYARD 0 SPELL_1 SPELL COST=1', 'P 14 -', 'E 10 L GRAVEYARD 0 MINION_1 MINION', 'V 11 ZONE_POSITION 1']).at('Play');
    const slides = tl.tracks.filter((t) => t.lane === 'slide' && t.prop === 'x');
    expect(Object.fromEntries(slides.filter((t) => t.dur > 0).map((t) => [t.key, t.dur]))).toMatchObject({ c11: 1000, c15: 350 });
    for (const key of ['c11', 'c15']) expect(seen(tl, key, tl.duration - 0.01)?.x).toBeCloseTo(tl.next.objects[key]?.x ?? NaN, 3);
    expect(tl.carry.some((t) => t.prop === 'x')).toBe(false);
    expect(sceneAt(tl, tl.duration)).toEqual(tl.next);
  });
});

describe('the start of a game (row 21)', () => {
  it.each([['c1', 9.967, 30.6], ['c3', 9.938, 26.3]] as const)('%s falls into its socket by 0.467 s and settles over the next step', (key, height, lean) => {
    const { s, i, tl } = ((g) => ({ s: g.s, ...g.at('Start') }))(game(['S MAIN_READY']));
    const z = tl.next.objects[key];
    if (!z) throw new Error(key);
    const at = (t: number) => sceneAt(tl, t).objects[key];
    expect(at(0)?.alpha).toBe(1);
    expect(at(0)?.lift).toBeCloseTo(height, 6);
    expect(at(333)?.tilt).toBeCloseTo(lean, 6);
    expect(at(467)).toMatchObject({ tilt: 0, roll: 0, rot: 0, x: z.x, z: z.z });
    expect(at(467)?.lift).toBeLessThan(0.1);
    expect(sceneAt(tl, tl.duration)).toEqual(tl.next);
    const next = s.continued(i + 1, tl);
    expect(sceneAt(next, 0).objects[key]?.lift).toBeGreaterThan(0.02);
    expect(sceneAt(next, next.duration)).toEqual(s.snapshot(i + 1));
  });
});

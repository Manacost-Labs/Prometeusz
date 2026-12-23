// What the scene draws of the client's own fields of a replay (`summary.clientFields`, docs/hpr.md).
import { parseReplay, type BgReplay, type CnReplay } from '@hearthpulse/hpr';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { sceneAt } from '../src/choreo.ts';
import { corpseRuns, corpsesKey, CORPSES_ANIMATOR, CORPSES_AT, CORPSES_CLIPS, CORPSES_MS, hasCorpses } from '../src/constructed/corpses.ts';
import { stdClipInstances } from '../src/constructed/actors.ts';
import { hasRope, ropeAt, ropeKeys, ropeLit, ropeRuns, Ropes, type RopeRun } from '../src/constructed/rope.ts';
import { stdLook, stdProbes } from '../src/constructed/standard.ts';
import { ConstructedScenes } from '../src/constructed/steps.ts';
import { cnFxEvents, cnNeededEffects } from '../src/constructed/fx.ts';
import { CN_MS } from '../src/constructed/times.ts';
import { EffectDef } from '../src/fx/def.ts';
import { EffectInstance } from '../src/fx/instance.ts';
import type { EffectData } from '../src/fx/types.ts';
import { tableCues } from '../src/sound/table.ts';
import { TRIGGER_MS } from '../src/constructed/triggers.ts';
import type { Obj } from '../src/model.ts';
import { commonFloat, commonMesh } from '../src/render/common-mesh.ts';
import { templatesOf } from '../src/render/needs.ts';
import { drawnPrices, faceUp } from '../src/render/price.ts';
import { sectionKit, type SecScene } from '../src/render/section.ts';
import { StepScenes, neededTemplates } from '../src/scene.ts';
import { probes } from '../src/snapshot.ts';
import { packFile } from './pack-data.ts';

const START = [
  'T 0 L 0',
  'E 1 L PLAY 0 HERO_11 HERO HEALTH=30',
  'E 2 L PLAY 0 HERO_11bp HERO_POWER COST=2',
  'E 3 O PLAY 0 HERO_11 HERO HEALTH=30',
  'D L 11',
  'D O 14',
  'E 10 L HAND 1 BE_284 SPELL COST=3',
  'E 14 L HAND 2 CORE_CS2_029 SPELL COST=4',
  'E 20 L PLAY 1 BE_283 MINION ATK=4 HEALTH=4 COST=4',
  'E 30 O PLAY 1 CS2_182 MINION ATK=4 HEALTH=5 COST=4',
  'E 31 O PLAY 2 CS2_120 MINION ATK=2 HEALTH=3 COST=2',
  'V L RESOURCES 10',
];

function game(...lines: string[]): CnReplay {
  const events = [...START, ...lines];
  const header = { kind: 'constructed', summary: { mode: 'Ranked', format: 'FT_STANDARD', gameType: 'GT_RANKED', clientFields: true }, truncated: false, events: events.length };
  const read = parseReplay(['HPR4', JSON.stringify(header), ...events, ''].join('\n'));
  if (!read.ok || read.replay.kind !== 'constructed') throw new Error('unreadable');
  return read.replay;
}

const scenes = (replay: CnReplay): ConstructedScenes => new ConstructedScenes(replay, undefined, stdLook({}));

describe('the corpse counter', () => {
  const replay = game(
    'V L CORPSES 5', 'S MAIN_READY', 'T 1 L 0', 'S MAIN_READY',
    'B', 'V L CORPSES 2', 'E 14 L GRAVEYARD 0 CORE_CS2_029 SPELL COST=4', 'P 14 31', 'V 31 DAMAGE 3',
    'E 31 O GRAVEYARD 0 CS2_120 MINION ATK=2 HEALTH=3 COST=2 DAMAGE=3', 'V L CORPSES 3', 'V O CORPSES 1',
    'B', 'E 10 L GRAVEYARD 0 BE_284 SPELL COST=3', 'P 10 30', 'V 30 DAMAGE 3',
    'T 2 O 30', 'V O CORPSES -1', 'S MAIN_READY', 'R WON',
  );
  const s = scenes(replay);
  const steps = replay.steps.map((_, i) => i);
  const play = steps.find((i) => replay.steps[i]?.frame.actor?.id === 14) ?? -1;
  const counter = (i: number, side: 'L' | 'O'): Obj | undefined => s.snapshot(i).objects[corpsesKey(side)];

  it('stands where the client has it only while the file gives a number', () => {
    expect(steps.map((i) => counter(i, 'L')?.attack)).toEqual(replay.steps.map((x) => x.frame.players.L.corpses));
    expect(steps.map((i) => counter(i, 'O')?.attack)).toEqual(replay.steps.map((x) => x.frame.players.O.corpses));
    expect(counter(play - 1, 'O')).toBeUndefined();
    expect(counter(play, 'O')).toMatchObject({ x: CORPSES_AT.O[0], y: CORPSES_AT.O[1], z: CORPSES_AT.O[2], attack: 1 });
    expect(counter(replay.steps.length - 1, 'O')).toBeUndefined();
  });

  it('an older file has none, nor anything of it to load', () => {
    const old = game('S MAIN_READY', 'T 1 L 0', 'S MAIN_READY', 'R WON');
    expect([hasCorpses(old), hasCorpses(replay)]).toEqual([false, true]);
    expect(scenes(old).snapshot(1).objects[corpsesKey('L')]).toBeUndefined();
    expect(stdClipInstances(old)).not.toContain(CORPSES_ANIMATOR);
    expect(stdClipInstances(replay)).toContain(CORPSES_ANIMATOR);
    expect(stdProbes().some((o) => o.kind === 'counter')).toBe(false);
    expect(stdProbes(true).some((o) => o.kind === 'counter')).toBe(true);
  });

  it('what is spent and what comes in one step are two changes', () => {
    const v = (...values: number[]) => ({ changes: values.map((value) => ({ kind: 'player' as const, side: 'L' as const, tag: 'CORPSES', value })) });
    expect(corpseRuns(v(4, 3, 2, 4, 5), 'L', 5)).toEqual([5, 2, 5]);
    expect(corpseRuns(v(5), 'L', 5)).toEqual([5]);
    expect(corpseRuns(v(6), 'O', 5)).toEqual([5]);
  });

  it('goes down at the impact, up as the death dissolves, each with its clip, which runs on over the next step', () => {
    const tl = s.timeline(play);
    const at = (ms: number): Obj | undefined => sceneAt(tl, ms).objects[corpsesKey('L')];
    const impact = tl.impact ?? 0;
    const dies = tl.tracks.find((t) => t.lane === 'death')?.start ?? 0;
    expect(dies).toBeGreaterThan(impact);
    expect(at(impact - 1)).toMatchObject({ attack: 5, usedTurn: 1 });
    expect(at(impact + 30)).toMatchObject({ attack: 2, rank: -1 });
    expect(at(impact + 30)?.usedTurn).toBeCloseTo(30 / CORPSES_MS);
    expect(at(dies + 60)).toMatchObject({ attack: 3, rank: 1 });
    expect(at(dies + 60)?.usedTurn).toBeCloseTo(60 / CORPSES_MS);
    // The clip's 3 s do not hold the step; played on, the next one has it where it was.
    expect(tl.duration).toBeLessThan(dies + CORPSES_MS);
    expect(at(tl.duration)).toEqual(counter(play, 'L'));
    const next = sceneAt(s.continued(play + 1, tl), 40).objects[corpsesKey('L')];
    expect(next).toMatchObject({ attack: 3, rank: 1 });
    expect(next?.usedTurn).toBeCloseTo((tl.duration - dies + 40) / CORPSES_MS);
  });

  it('a clip\'s floats reach the material by their component', () => {
    const def = { id: 'glow', shader: 'FX/CommonFX', tex: {}, floats: {}, colors: { _LastColor: [0, 0, 0, 0] } };
    const m = commonMesh(def, () => null, () => new THREE.Texture());
    commonFloat(m, '_LastColor.b', 0.5);
    commonFloat(m, '_MainTex_ST.z', 2);
    commonFloat(m, '_AlphaMul', 3);
    commonFloat(m, '_Unknown', 3);
    expect([(m.uniforms.cLast?.value as THREE.Vector4).z, (m.uniforms.cST?.value as THREE.Vector4).z, m.uniforms.cAlpha?.value]).toEqual([0.5, 2, 3]);
  });

  const scene = packFile('scene.json') as SecScene | null;
  const board = scene?.boards.standard;
  it.runIf(board !== undefined)('the pack has it in these places, with these clips', () => {
    for (const [side, name] of [['L', 'Friendly'], ['O', 'Opposing']] as const) {
      expect(board?.transforms.find((t) => t.path.endsWith(`/CorpseCounter_${name}`))?.p).toEqual([...CORPSES_AT[side]]);
    }
    const file = packFile('clips/boards.standard_BoardStandardGame_CorpseCounter_Friendly_FX_Root.json') as { clips: Record<string, { name: string; length: number }> };
    expect(Object.values(file.clips).map((c) => [c.name, c.length * 1000]).sort()).toEqual([[CORPSES_CLIPS.down, CORPSES_MS], [CORPSES_CLIPS.up, CORPSES_MS]]);
  });
});

describe('a card that triggers', () => {
  const setup = ['S MAIN_READY', 'T 1 L 0', 'S MAIN_READY'];
  const bolt = ['B', 'E 14 L GRAVEYARD 0 CORE_CS2_029 SPELL COST=4', 'P 14 30'];
  /** The spell's step with the lines after the play in it, and without its triggers. */
  const cast = (...lines: string[]) => {
    const of = (list: string[]) => {
      const s = scenes(game(...setup, ...bolt, ...list, 'T 2 O 30', 'S MAIN_READY', 'R WON'));
      const i = s.replay.steps.findIndex((x) => x.frame.actor?.id === 14);
      return { s, i, tl: s.timeline(i), step: s.replay.steps[i] as (typeof s.replay.steps)[number] };
    };
    return { ...of(lines), plain: of(lines.filter((l) => !l.startsWith('t '))) };
  };
  const start = (tl: { tracks: readonly { key: string; prop: string; start: number }[] }, key: string, prop: string): number =>
    Math.min(...tl.tracks.filter((t) => t.key === key && t.prop === prop).map((t) => t.start));

  it('shows its star at the badge, 0.2 s before what it gives', () => {
    const { tl, plain, step, i } = cast('V 30 DAMAGE 3', 't 20 TRIGGER_VISUAL', 'V 20 ATK 6');
    const [star] = tl.stars ?? [];
    expect(tl.stars).toHaveLength(1);
    expect(star).toMatchObject({ key: 'c20', effect: 'trigger', at: (tl.impact ?? 0) + TRIGGER_MS.answer });
    expect(start(tl, 'c20', 'attack')).toBeGreaterThanOrEqual((star?.at ?? 0) + TRIGGER_MS.lead);
    expect(tl.impact).toBe(plain.tl.impact);
    expect(tl.duration - plain.tl.duration).toBeLessThanOrEqual(TRIGGER_MS.answer + TRIGGER_MS.lead);
    const e = cnFxEvents(tl, step, i).find((x) => x.effect === 'trigger');
    const o = tl.next.objects.c20 as Obj;
    expect(e?.start).toBe(star?.at);
    expect(e?.place).toMatchObject({ at: [o.x, o.y, o.z], scale: o.scale });
  });

  it('leads the step\'s blow when it is the one that strikes', () => {
    const { tl, plain } = cast('t 20 TRIGGER_VISUAL', 'V 30 DAMAGE 1');
    expect(tl.stars?.[0]?.at).toBe((tl.impact ?? 0) - TRIGGER_MS.lead);
    expect(tl.duration).toBe(plain.tl.duration);
  });

  it('answers a blow with one of its own: the second number waits for the star', () => {
    const { tl } = cast('V 30 DAMAGE 3', 't 30 TRIGGER_VISUAL', 'V 20 DAMAGE 2');
    const impact = tl.impact ?? 0;
    expect(start(tl, 'c30', 'splat')).toBe(impact);
    expect(tl.stars?.map((x) => x.at)).toEqual([impact + TRIGGER_MS.answer]);
    expect(start(tl, 'c20', 'splat')).toBe(impact + TRIGGER_MS.answer + TRIGGER_MS.lead);
    expect(start(tl, 'c20', 'health')).toBe(impact + TRIGGER_MS.answer + TRIGGER_MS.lead);
  });

  it('a card that answers a death waits for it, and what it summons waits for its star', () => {
    const { tl } = cast(
      'V 31 DAMAGE 3', 'E 31 O GRAVEYARD 0 CS2_120 MINION ATK=2 HEALTH=3 COST=2 DAMAGE=3', 't 20 TRIGGER_VISUAL',
      'E 41 L PLAY 2 CS2_120 MINION ATK=2 HEALTH=3 COST=2');
    const [star] = tl.stars ?? [];
    expect(star?.at).toBe((tl.impact ?? 0) + CN_MS.deathAfter);
    expect(Math.min(...tl.tracks.filter((t) => t.key === 'c41').map((t) => t.start))).toBeGreaterThanOrEqual((star?.at ?? 0) + TRIGGER_MS.lead);
  });

  it('a deathrattle and a secret have no star: theirs are the skull and the banner; a file without triggers loads none', () => {
    const { tl, plain, s } = cast('V 30 DAMAGE 3', 't 20 DEATHRATTLE', 't 30 SECRET', 't 20 RALLY', 'V 20 ATK 6');
    expect(tl.stars).toBeUndefined();
    expect(tl.tracks).toEqual(plain.tl.tracks);
    expect(tl.duration).toBe(plain.tl.duration);
    expect(cnNeededEffects(s.replay).has('trigger')).toBe(false);
    expect([...cnNeededEffects(cast('t 20 TRIGGER_VISUAL', 't 30 POISONOUS').s.replay)]).toEqual(expect.arrayContaining(['trigger', 'poisonous']));
  });

  it('a lifesteal and an Inspire have their own star, and what they give waits for it', () => {
    for (const [keyword, effect] of [['LIFESTEAL', 'std.lifesteal'], ['INSPIRE', 'std.inspire']] as const) {
      const { tl, s, step, i } = cast('V 20 DAMAGE 2', 'V 30 DAMAGE 3', `t 20 ${keyword}`, 'V 20 DAMAGE 0');
      expect(tl.stars, keyword).toEqual([{ key: 'c20', effect, at: (tl.impact ?? 0) + TRIGGER_MS.answer }]);
      expect(cnFxEvents(tl, step, i).find((e) => e.effect === effect)?.key).toBe('c20');
      expect(cnNeededEffects(s.replay).has(effect)).toBe(true);
    }
  });

  it('the lifesteal is heard once: with its star, else with what it heals', () => {
    const heard = (id: number) => {
      const s = scenes(game(...setup, 'V 1 DAMAGE 5', ...bolt, 'V 30 DAMAGE 3', `t ${String(id)} LIFESTEAL`, 'V 1 DAMAGE 2', 'T 2 O 30', 'S MAIN_READY', 'R WON'));
      const i = s.replay.steps.findIndex((x) => x.frame.actor?.id === 14);
      const step = s.replay.steps[i] as (typeof s.replay.steps)[number], tl = s.timeline(i);
      const cues = tableCues({ tl, step, before: s.replay.steps[i - 1], mode: 'cn' }).filter((c) => 'event' in c && c.event === 'std.lifesteal');
      return { stars: tl.stars?.length ?? 0, cues: cues.map((c) => c.at), health: start(tl, 'c1', 'health') };
    };
    const minion = heard(20), spell = heard(14);
    expect(minion).toMatchObject({ stars: 1, cues: [] });
    expect(spell).toMatchObject({ stars: 0, cues: [spell.health] });
    expect(minion.health).toBe(spell.health + TRIGGER_MS.answer + TRIGGER_MS.lead);
  });

  it('a hero power and a location shine too, a location 0.8 s ahead', () => {
    const { tl, s, step, i } = cast('V 30 DAMAGE 3', 't 2 TRIGGER_VISUAL', 'V 20 ATK 6');
    const at = (tl.impact ?? 0) + TRIGGER_MS.answer;
    expect(tl.stars).toEqual([{ key: 'c2', effect: 'std.hero.power.trigger', at }]);
    expect(start(tl, 'c20', 'attack')).toBeGreaterThanOrEqual(at + TRIGGER_MS.lead);
    expect(cnFxEvents(tl, step, i).some((e) => e.effect === 'std.hero.power.trigger')).toBe(true);
    expect(cnNeededEffects(s.replay).has('std.hero.power.trigger')).toBe(true);
    // Its prefab has no other keyword.
    expect(cast('V 30 DAMAGE 3', 't 2 LIFESTEAL', 'V 20 ATK 6').tl.stars).toBeUndefined();

    const place = 'E 60 L PLAY 2 REV_290 LOCATION HEALTH=3 COST=2';
    const g = scenes(game(...setup, place, ...bolt, 't 60 TRIGGER_VISUAL', 'V 30 DAMAGE 3', 'T 2 O 30', 'S MAIN_READY', 'R WON'));
    const k = g.replay.steps.findIndex((x) => x.frame.actor?.id === 14);
    const door = g.timeline(k);
    expect(door.stars?.map((x) => [x.key, x.effect])).toEqual([['c60', 'std.location.trigger']]);
    expect((door.impact ?? 0) - (door.stars?.[0]?.at ?? 0)).toBe(TRIGGER_MS.location);
    expect(start(door, 'c30', 'splat')).toBe(door.impact);
    expect(cnNeededEffects(g.replay).has('std.location.trigger')).toBe(true);
  });

  it('a weapon\'s badge flashes with the same lead; a keyword without a flash of a weapon has none', () => {
    const swing = (...lines: string[]) => {
      const s = scenes(game(...setup, 'E 50 L PLAY 0 CS2_106 WEAPON ATK=3 HEALTH=2 POISONOUS=1 LIFESTEAL=1', 'B', 'A 1 30', ...lines, 'T 2 O 30', 'S MAIN_READY', 'R WON'));
      const i = s.replay.steps.findIndex((x) => x.frame.kind === 'Attack');
      const step = s.replay.steps[i] as (typeof s.replay.steps)[number];
      return { s, tl: s.timeline(i), fx: cnFxEvents(s.timeline(i), step, i) };
    };
    for (const [keyword, effect] of [
      ['POISONOUS', 'std.weapon.poisonous'], ['LIFESTEAL', 'std.weapon.lifesteal'], ['SPELLBURST', 'std.weapon.spellburst'], ['TRIGGER_VISUAL', 'std.weapon.trigger'],
    ] as const) {
      const { s, tl, fx } = swing('V 30 DAMAGE 3', `t 50 ${keyword}`, 'V 20 ATK 6');
      expect(tl.stars, keyword).toEqual([{ key: 'c50', effect, at: (tl.impact ?? 0) + TRIGGER_MS.answer }]);
      expect(start(tl, 'c20', 'attack')).toBeGreaterThanOrEqual((tl.stars?.[0]?.at ?? 0) + TRIGGER_MS.lead);
      const o = tl.next.objects.c50 as Obj;
      expect(fx.find((e) => e.effect === effect)?.place).toMatchObject({ at: [o.x, o.y + o.lift, o.z], scale: o.scale });
      expect(cnNeededEffects(s.replay).has(effect)).toBe(true);
    }
    expect(swing('V 30 DAMAGE 3', 't 50 INSPIRE').tl.stars).toBeUndefined();
  });

  it('every step still ends on its snapshot', () => {
    const { s } = cast('t 20 TRIGGER_VISUAL', 'V 30 DAMAGE 3', 't 30 TRIGGER_VISUAL', 'V 20 DAMAGE 2', 't 20 TRIGGER_VISUAL', 'V 30 ATK 9');
    for (let i = 1; i < s.count; i++) {
      const tl = s.timeline(i);
      expect(sceneAt(tl, tl.duration - 0.001).objects.c20, String(i)).toEqual(s.snapshot(i).objects.c20);
      expect(sceneAt(tl, tl.duration - 0.001).objects.c30, String(i)).toEqual(s.snapshot(i).objects.c30);
    }
  });

  const effects = (packFile('particles.json') as { effects: Record<string, EffectData & { fsmEnd: number }> } | null)?.effects;
  it.runIf(effects !== undefined)('the stars burst where their prefabs hang on the minion, waiting as long; no other effect moves', () => {
    const place = { at: [10, 1, -4], yaw: 0, scale: 0.9 } as const;
    const moved = Object.entries(effects ?? {}).filter(([k, e]) => new EffectDef(k, e, () => null).placeOn(place) !== place).map(([k]) => k);
    expect(moved.filter((k) => !k.startsWith('std.')).sort()).toEqual(['poisonous', 'trigger']);
    for (const k of ['trigger', 'poisonous']) {
      const e = effects?.[k];
      if (!e) continue;
      const star = new EffectInstance(new EffectDef(k, e, () => null), { seed: 1, place: new EffectDef(k, e, () => null).placeOn(place) });
      const burst = e.systems.find((s) => s.path.endsWith('/FX_StarBurst'));
      const at = new Float64Array(3);
      star.toWorld((burst?.xf.p[0] ?? 0) * 0.9, (burst?.xf.p[1] ?? 0) * 0.9, (burst?.xf.p[2] ?? 0) * 0.9, at);
      // The badge under the portrait, over the frame.
      expect(at[0], k).toBeCloseTo(10 + 0.041 * 0.9, 1);
      expect(at[1], k).toBeCloseTo(1 + 0.2 * 0.9, 1);
      expect(at[2], k).toBeCloseTo(-4 - 0.89 * 0.9, 1);
      expect(e.fsmEnd * 1000, k).toBeCloseTo(TRIGGER_MS.lead);
    }
    // The badges of the standard table, each at its own prefab's place.
    for (const [k, x, y, z, wait] of [
      ['std.inspire', 0.041, 0.2, -0.891, TRIGGER_MS.lead], ['std.lifesteal', 0.08, 0.281, -0.888, null], ['std.weapon.trigger', 0, 0.188, -0.673, TRIGGER_MS.lead],
      ['std.hero.power.trigger', 0, 0.202, -0.673, TRIGGER_MS.lead], ['std.location.trigger', -0.007, 0.138, -0.827, TRIGGER_MS.location],
    ] as const) {
      const e = effects?.[k];
      if (!e) continue;
      const def = new EffectDef(k, e, () => null);
      const star = new EffectInstance(def, { seed: 1, place: def.placeOn({ ...place, scale: 1 }) });
      const p = e.systems.find((s) => s.path.endsWith('/FX_StarBurst'))?.xf.p ?? [];
      const at = new Float64Array(3);
      star.toWorld(p[0] ?? 0, p[1] ?? 0, p[2] ?? 0, at);
      expect([...at].map((v, i) => v - (place.at[i] ?? 0)).map((v, i) => Math.abs(v - ([x, y, z][i] ?? 0)) < 0.005), k).toEqual([true, true, true]);
      if (wait !== null) expect(e.fsmEnd * 1000, k).toBeCloseTo(wait);
    }
  });
});

describe('the rope', () => {
  // The turn of 75 s: lit at 55 between the two blows, 62 s as the next step began, 75 at the turn's end; then a turn of
  // the short limit that gets its time back.
  const replay = game(
    'T 1 L 0', 'S MAIN_READY',
    'U 20 -', 'V 30 DAMAGE 1', 'r 55 75', 'V 31 DAMAGE 1', 'r 62 75',
    'U 20 -', 'V 30 DAMAGE 2', 'r 75 75',
    'T 2 O 80', 'S MAIN_READY', 'r 0 10', 'V 30 DAMAGE 3', 'r 4 75', 'U 30 -', 'V 20 DAMAGE 1',
  );
  const D = 1000;
  const keys = replay.steps.map((x) => ropeKeys(x, D));
  const at = (i: number, t: number): number | null => ropeAt(keys[i] ?? [], t);
  const [lit, last] = replay.steps.flatMap(({ frame }, i) => (frame.kind === 'Use' ? [i] : [])) as [number, number];

  it('lights as the step has played, where its sound starts, and burns evenly up to the next step', () => {
    expect(ropeLit(D)).toBe(850);
    expect([0, 849, 850, 925, D].map((t) => at(lit, t))).toEqual([null, null, 0, expect.closeTo(0.175), expect.closeTo(0.35)]);
    expect([0, 500, D].map((t) => at(last, t))).toEqual([expect.closeTo(0.35), expect.closeTo(0.675), 1]);
  });

  it('a step begins where the one before it ended, within a turn', () => {
    replay.steps.forEach(({ frame }, i) => {
      if (frame.rope) expect(at(i, 0)).toBe(at(i - 1, D));
    });
    const turn = replay.steps.findIndex(({ frame }) => frame.turn === 2 && frame.kind === 'TurnStart');
    // A turn of 10 s: half of the rope is gone at once; the full time given back puts it out, with the step after it.
    expect(at(turn, 0)).toBe(0.5);
    expect(at(turn, D)).toBe(0.5);
    expect(ropeRuns(replay.steps).map(({ from, to, lights, ranOut }) => [from, to, lights, ranOut])).toEqual([[lit, turn, 'end', true], [turn, turn + 1, 'start', false]]);
  });

  it('is the same however the moment was come to', () => {
    const times = Array.from({ length: 41 }, (_, k) => (k * D) / 40);
    replay.steps.forEach((_, i) => {
      const there = times.map((t) => at(i, t));
      expect([...times].reverse().map((t) => at(i, t)).reverse()).toEqual(there);
      const burnt = there.filter((v) => v !== null);
      expect([...burnt].sort((a, b) => a - b)).toEqual(burnt);
    });
    expect(ropeAt(ropeKeys(replay.steps[0] as CnReplay['steps'][number], D), 10)).toBeNull();
  });
});

describe('the rope on the game\'s time', () => {
  // Every step plays 1 s. Turn 1 burns to its limit, turn 2 is ended early, turn 3 begins under the rope.
  const replay = game(
    'T 1 L 0', 'S MAIN_READY', 'U 20 -', 'V 30 DAMAGE 1', 'r 60 75', 'U 20 -', 'V 30 DAMAGE 2', 'r 70 75', 'U 20 -', 'V 30 DAMAGE 3', 'r 75 75',
    'T 2 O 80', 'S MAIN_READY', 'U 30 -', 'V 20 DAMAGE 1', 'r 65 75', 'U 30 -', 'V 20 DAMAGE 2', 'r 68 75',
    'T 3 L 160', 'S MAIN_READY', 'r 0 15', 'V 30 DAMAGE 4', 'r 6 15', 'U 20 -', 'V 30 DAMAGE 5',
  );
  const clock = { start: (i: number) => i * 1000 };
  const ropes = new Ropes(replay.steps, clock);
  const [ran, early, short] = ropes.runs as [RopeRun, RopeRun, RopeRun];

  it('has one rope a turn: its time ran out, it was ended before, it began short', () => {
    expect(ropes.runs.map(({ lights, ranOut }) => [lights, ranOut])).toEqual([['end', true], ['end', false], ['start', false]]);
    for (const run of [ran, early]) expect(replay.steps[run.to]?.frame.kind).toBe('TurnStart');
    expect(short.to).toBe(replay.steps.length);
  });

  it('is there from the moment its sound starts to the next turn', () => {
    expect(ropes.at(ran.from, 849)).toBeNull();
    expect(ropes.at(ran.from, 850)).toEqual({ run: 0, age: 0, burnt: 0.25, gone: false });
    expect(ropes.at(ran.to - 1, 999)).toMatchObject({ run: 0, gone: false });
    expect(ropes.at(ran.to, 0)).toMatchObject({ run: 0, burnt: 1, gone: true });
    expect(ropes.life(0)).toBeCloseTo(ran.to - ran.from - 0.85);
    // Another lights at once: it is the one drawn, though the sparks of the last are in the air.
    expect(ropes.at(early.to, 0)).toEqual({ run: 2, age: 0, burnt: 0.25, gone: false });
    expect(ropes.at(0, 500)).toBeNull();
  });

  it('goes on from step to step without a jump, its share never less', () => {
    ropes.runs.forEach((run, k) => {
      let before = -1, age = -1;
      for (let i = run.from; i < run.to; i++) for (let t = 0; t <= 1000; t += 50) {
        const m = ropes.at(i, t);
        if (m?.run !== k || m.gone) continue;
        expect(m.burnt).toBeGreaterThanOrEqual(before);
        expect(m.age).toBeGreaterThanOrEqual(age);
        ({ burnt: before, age } = m);
      }
    });
    for (let i = ran.from + 1; i < ran.to; i++) expect(ropes.at(i, 0)).toEqual(ropes.at(i - 1, 1000));
  });

  it('is the same backwards, sought into and as a still step', () => {
    const at = (r: Ropes): unknown[] => replay.steps.flatMap((_, i) => [0, 333, 870, 1000].map((t) => r.at(i, t)));
    const back = new Ropes(replay.steps, clock);
    const reverse = replay.steps.flatMap((_, i) => [0, 333, 870, 1000].map((t) => [i, t] as const)).reverse().map(([i, t]) => back.at(i, t)).reverse();
    expect(reverse).toEqual(at(ropes));
    replay.steps.forEach((_, i) => { expect(ropes.at(i, null)).toEqual(ropes.at(i, 1000)); });
  });

  it('without motion lies rolled out, burnt as far as the step leaves it', () => {
    expect(ropes.still(ran.from)).toEqual({ run: 0, age: Infinity, burnt: 0.25, gone: false });
    expect(ropes.still(ran.to - 1)).toMatchObject({ burnt: 1 });
    expect(ropes.still(ran.to)).toBeNull();
  });

  it('an older file has none', () => {
    const old = game('T 1 L 0', 'S MAIN_READY', 'U 20 -', 'V 30 DAMAGE 1');
    expect(hasRope(old)).toBe(false);
    expect(hasRope(replay)).toBe(true);
    expect(new Ropes(old.steps, clock).at(1, 500)).toBeNull();
  });
});

describe('the prices of the tavern', () => {
  const tavern = (prices: boolean): BgReplay => {
    const events = [
      'T 1 0', ...(prices ? ['V L REFRESH_COST 1', 'V L FREEZE_COST 0', 'V L UPGRADE_COST 5'] : []),
      'E 1 L PLAY 0 BG28_HERO_400 HERO HEALTH=30', `E 2 L PLAY 0 BG28_HERO_400p HERO_POWER${prices ? ' COST=1' : ''}`,
      `E 3 B PLAY 1 BG28_512 BATTLEGROUND_SPELL TECH_LEVEL=1${prices ? ' COST=2' : ''}`, 'E 4 B PLAY 2 BGS_004 MINION ATK=1 HEALTH=1',
      'M REFRESH -', ...(prices ? ['V L REFRESH_COST 0'] : []),
      'M POWER 2 -', ...(prices ? ['V 2 COST -1'] : []),
      'M UPGRADE -', ...(prices ? ['V L UPGRADE_COST -1'] : []), 'R 1',
    ];
    const header = { kind: 'battlegrounds', summary: { mode: 'Battlegrounds', ...(prices && { clientFields: true }) }, truncated: false, events: events.length };
    const read = parseReplay(['HPR4', JSON.stringify(header), ...events, ''].join('\n'));
    if (!read.ok || read.replay.kind === 'constructed') throw new Error('unreadable');
    return read.replay;
  };
  const priced = new StepScenes(tavern(true)), old = new StepScenes(tavern(false));
  const price = (s: StepScenes, i: number, key: string): number | undefined => s.snapshot(i).objects[key]?.price;

  it('stand on the buttons, the spell and our hero power after each step; no minion has one', () => {
    const keys = ['btn:refresh', 'btn:upgrade', 'btn:freeze', 'c3', 'c2', 'c4'];
    expect([0, 1, 2, 3].map((i) => keys.map((k) => price(priced, i, k)))).toEqual([
      [1, 5, 0, 2, 1, -1], [0, 5, 0, 2, 1, -1], [0, 5, 0, 2, -1, -1],
      // At the last tier the button is gone with its price.
      [0, undefined, 0, 2, -1, -1],
    ]);
  });

  it('an older file has none: no coin, no template, every button', () => {
    expect(drawnPrices(old.replay)).toEqual([]);
    for (let i = 0; i < old.count; i++) {
      for (const o of Object.values(old.snapshot(i).objects)) expect([o.key, o.price]).toEqual([o.key, -1]);
    }
    expect(price(old, 3, 'btn:upgrade')).toBe(-1);
    expect([...neededTemplates(old.replay), ...probes().flatMap(templatesOf)].filter((n) => n.startsWith('price:'))).toEqual([]);
    expect([...neededTemplates(priced.replay)].filter((n) => n.startsWith('price:')).sort()).toEqual(['price:button', 'price:power', 'price:spell']);
    expect(new Set(probes(true).flatMap(templatesOf).filter((n) => n.startsWith('price:'))).size).toBe(3);
  });

  it('a step changes them and ends on them', () => {
    const tl = priced.timeline(1);
    expect(tl.tracks.some((t) => t.key === 'btn:refresh' && t.prop === 'price')).toBe(true);
    expect(sceneAt(tl, tl.duration).objects['btn:refresh']?.price).toBe(0);
    expect(sceneAt(tl, 0).objects['btn:refresh']?.price).toBe(1);
  });

  it('the coin is hidden on the back of a used hero power', () => {
    expect(faceUp(new THREE.Matrix4())).toBe(true);
    expect(faceUp(new THREE.Matrix4().makeRotationZ(Math.PI * 0.9))).toBe(false);
  });

  it.runIf(packFile('scene.json'))('the pack has the three coins with their numbers', async () => {
    const section = packFile('scene.json') as SecScene;
    const names = ['price:button', 'price:power', 'price:spell'] as const;
    const kit = await sectionKit(section, null, 'https://pack.test/', () => Promise.resolve(new ArrayBuffer(4 << 20)), names);
    const t = (n: (typeof names)[number]): string[] => kit.templates[n]?.parts.map((p) => p.name.slice(p.name.lastIndexOf('/') + 1)) ?? [];
    expect(names.map(t)).toEqual([['Gem_Mana'], ['Gem_Mana'], ['Ability_Cost_Mesh', 'Ability_Cost_Shadow_Mesh']]);
    expect(names.map((n) => kit.templates[n]?.label?.em)).toEqual([expect.closeTo(0.52), expect.closeTo(0.4225), expect.closeTo(0.39)]);
  });
});

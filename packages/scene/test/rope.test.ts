// The picture of the turn's rope (docs/scene.md "The rope"): what is drawn at which moment, its sparks, the smoke of a turn
// that ran out. When it lights, burns and goes is `client-fields.test.ts`' "the rope".
import { parseReplay, type CnReplay } from '@hearthpulse/hpr';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { cnFxEvents, cnNeededEffects } from '../src/constructed/fx.ts';
import { Ropes, ROPE_RUN, type RopeMoment } from '../src/constructed/rope.ts';
import { ROPE_CLIPS, RopeView, wickAt, WICK } from '../src/constructed/rope-view.ts';
import { stdLook } from '../src/constructed/standard.ts';
import { ConstructedScenes } from '../src/constructed/steps.ts';
import { EffectDef } from '../src/fx/def.ts';
import { ROPE_FX, RopeSparks } from '../src/fx/rope.ts';
import type { EffectData } from '../src/fx/types.ts';
import type { Playing } from '../src/fx/world.ts';
import { detailClipFiles } from '../src/render/details.ts';
import type { Template } from '../src/render/kit.ts';
import type { SecScene } from '../src/render/section.ts';
import { neededTemplates } from '../src/scene.ts';
import type { Clip } from '../src/screens/clips.ts';
import { packFile } from './pack-data.ts';

const START = ['T 0 L 0', 'E 1 L PLAY 0 HERO_11 HERO HEALTH=30', 'E 3 O PLAY 0 HERO_11 HERO HEALTH=30', 'E 20 L PLAY 1 BE_283 MINION ATK=4 HEALTH=9', 'E 30 O PLAY 1 CS2_182 MINION ATK=4 HEALTH=9'];
function game(...lines: string[]): CnReplay {
  const events = [...START, ...lines];
  const header = { kind: 'constructed', summary: { mode: 'Ranked', format: 'FT_STANDARD', gameType: 'GT_RANKED', clientFields: true }, truncated: false, events: events.length };
  const read = parseReplay(['HPR4', JSON.stringify(header), ...events, ''].join('\n'));
  if (!read.ok || read.replay.kind !== 'constructed') throw new Error('unreadable');
  return read.replay;
}
const std = stdLook({});
// Turn 1 runs out, turn 2 is ended with time left.
const replay = game(
  'T 1 L 0', 'S MAIN_READY', 'U 20 -', 'V 30 DAMAGE 1', 'r 55 75', 'U 20 -', 'V 30 DAMAGE 2', 'r 65 75', 'U 20 -', 'V 30 DAMAGE 3', 'r 75 75',
  'T 2 O 80', 'S MAIN_READY', 'U 30 -', 'V 20 DAMAGE 1', 'r 60 75', 'U 30 -', 'V 20 DAMAGE 2', 'r 68 75', 'T 3 L 160', 'S MAIN_READY', 'R WON',
);
const plain = game('T 1 L 0', 'S MAIN_READY', 'U 20 -', 'V 30 DAMAGE 1', 'T 2 O 80', 'S MAIN_READY', 'R WON');

const key = (t: number, v: number): Clip['curves'][number]['keys'][number] => ({ t, v: [v], in: [0], out: [0] });
const float = (name: string, length: number, curves: [attr: string, ...Clip['curves'][number]['keys']][]): Clip =>
  ({ name, length, curves: curves.map(([attr, ...keys]) => ({ path: '', prop: 'float', attr, keys })) });
const clips = new Map<string, Clip>([
  float(ROPE_CLIPS.coil.name, 0.7, [['material._Xamount', key(0, 5), key(0.7, -14)], ['m_Enabled', { ...key(0, 1), out: ['Infinity'] }, key(0.7, 0)]]),
  float(ROPE_CLIPS.wick.name, 1, []),
  float(ROPE_CLIPS.mask.name, 1.5, [['m_FuseXamountAnimation', key(0, -1.5), key(1.5, 0.37)]]),
].map((c) => [c.name, c]));
const at = (age: number, burnt = 0, gone = false): RopeMoment => ({ run: 0, age, burnt, gone });

describe('the wick', () => {
  const mask = clips.get(ROPE_CLIPS.mask.name) as Clip;

  it('rolls out by the clip at twice its speed, then burns by the code\'s numbers', () => {
    expect(wickAt(0, 0, mask)).toBe(-1.5);
    expect(wickAt(0.375, 0, mask)).toBeCloseTo(-0.565);
    expect(wickAt(0.75, 0, mask)).toBe(WICK.start);
    expect(wickAt(9, 0.5, mask)).toBeCloseTo(-0.54);
    expect(wickAt(Infinity, 1, mask)).toBe(WICK.finish);
  });

  it('never shows the part that is burnt already', () => {
    for (let t = 0; t < 2; t += 0.05) expect(wickAt(t, 0.8, mask)).toBeLessThanOrEqual(WICK.start + (WICK.finish - WICK.start) * 0.8);
  });
});

describe('the rope\'s picture', () => {
  const names = [ROPE_CLIPS.coil.node, 'TurnTimer/TurnTimer_ShadowQuad', 'TurnTimer/TurnTimer_Wick/joint1'];
  const make = (from: ReadonlyMap<string, Clip>) => {
    const group = new THREE.Group();
    const meshes = names.map((name) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.ShaderMaterial({ uniforms: { burn: { value: 0 } } }));
      m.name = name;
      group.add(m);
      return m;
    });
    const transforms = ['TurnTimer', 'TurnTimer/TurnTimer_Wick', ...names].map((path, i) => ({ path, parent: i === 0 ? -1 : 0, p: [0, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1] }));
    const view = new RopeView(group, { parts: [], anchors: {}, rig: { transforms } } satisfies Template, () => null, (name) => from.get(name));
    const [coil, shadow, wick] = meshes;
    const look = (m: RopeMoment | null): unknown[] => {
      view.update(m);
      return group.visible ? [coil?.visible, shadow?.material.uniforms.burn?.value, wick?.material.uniforms.burn?.value] : [];
    };
    return look;
  };

  it('has the coil while it rolls out, then the wick and its shadow alone; nothing before it lights and once it is gone', () => {
    const look = make(clips);
    expect(look(null)).toEqual([]);
    expect(look(at(0))).toEqual([]);
    expect(look(at(0.3))[0]).toBe(true);
    expect(look(at(0.75))).toEqual([false, WICK.start, WICK.start]);
    expect(look(at(5, 1))).toEqual([false, WICK.finish, WICK.finish]);
    expect(look(at(5, 1, true))).toEqual([]);
    // Without motion: rolled out.
    expect(look(at(Infinity, 0.5))[0]).toBe(false);
  });

  it('is the same however the moment was come to, and waits for its clips', () => {
    const times = [0.1, 0.2, 0.5, 0.71, 1, 3];
    const look = make(clips), back = make(clips);
    const there = times.map((t) => look(at(t, t / 4)));
    expect([...times].reverse().map((t) => back(at(t, t / 4))).reverse()).toEqual(there);
    expect(make(new Map())(at(1))).toEqual([]);
  });
});

describe('what a replay asks for', () => {
  it('the prefab, its clips and its effects only with a rope in the file', () => {
    expect(neededTemplates(replay, std).has('rope')).toBe(true);
    expect(neededTemplates(plain, std).has('rope')).toBe(false);
    // The Constructed game of an older pack has no table of its own.
    expect(neededTemplates(replay).has('rope')).toBe(false);
    expect(detailClipFiles(new Set(['rope']))).toHaveLength(3);
    expect([...cnNeededEffects(replay)]).toEqual(expect.arrayContaining(['turn.timer', 'turn.timer.end']));
    expect([...cnNeededEffects(plain)].filter((k) => k.startsWith('turn.'))).toEqual([]);
  });

  it('smokes at the button as a turn runs out, not when it is ended before', () => {
    const s = new ConstructedScenes(replay, undefined, std);
    const ends = replay.steps.map((step, i) => cnFxEvents(s.timeline(i), step, i, replay.steps[i - 1]).filter((e) => e.effect === 'turn.timer.end'));
    const turns = replay.steps.flatMap(({ frame }, i) => (frame.kind === 'TurnStart' && frame.turn >= 2 ? [i] : []));
    expect(ends.flatMap((e, i) => (e.length > 0 ? [i] : []))).toEqual([turns[0]]);
    expect(ends[turns[0] ?? 0]).toMatchObject([{ start: 0, place: { at: [0, 0, 0], yaw: 0, scale: 1 } }]);
  });
});

const effects = (packFile('particles.json') as { effects: Record<string, EffectData> } | null)?.effects;
const data = effects?.[ROPE_FX];
describe.runIf(data !== undefined)('the sparks', () => {
  const clock = { start: (i: number) => i * 1500 };
  const ropes = new Ropes(replay.steps, clock);
  const make = (): RopeSparks => new RopeSparks(ropes, new EffectDef(ROPE_FX, data as EffectData, () => null));
  const moments = replay.steps.flatMap((_, i) => [0, 500, 1000, 1400].map((t) => ropes.at(i, t)));

  it('stand where the code has them: the bones of the prefab', () => {
    const t = (packFile('scene.json') as SecScene).spells['turn.timer']?.transforms ?? [];
    expect(t.find((x) => x.path.endsWith('/SparksStartBone'))?.p).toEqual([...ROPE_RUN.start]);
    expect(t.find((x) => x.path.endsWith('/SparksFinishBone'))?.p).toEqual([...ROPE_RUN.finish]);
  });

  it('go along the table with the end of the wick, a second after it lit and until it goes', () => {
    const inst = make().instance(0);
    const near = (m: RopeMoment): number[] => inst.parts.flatMap((p, si) => {
      if (!p) return [];
      return Array.from({ length: p.b.n }, (_, k) => inst.particle(si, k, m.age)?.x).filter((x) => x !== undefined);
    });
    const burning = moments.filter((m) => m?.run === 0 && !m.gone && m.age > 1.2) as RopeMoment[];
    expect(burning.length).toBeGreaterThan(4);
    for (const m of burning) {
      const xs = near(m), x = ROPE_RUN.start[0] + (ROPE_RUN.finish[0] - ROPE_RUN.start[0]) * m.burnt;
      expect(xs.length).toBeGreaterThan(0);
      expect(xs.some((v) => Math.abs(v - x) < 0.6), String(m.age)).toBe(true);
    }
    expect(near(at(0.5))).toEqual([]);
    expect(inst.count(inst.until + 0.01)).toBe(0);
    // Nothing is born once it is gone (an emitter counts its births by the frame).
    for (const p of inst.parts) if (p) for (let i = 0; i < p.b.n; i++) expect(p.b.born[i]).toBeLessThan(ropes.life(0) + 1 / 50);
  });

  it('are the same however the moment was come to', () => {
    const count = (s: RopeSparks, m: RopeMoment | null): (number | null)[] => {
      const out: Playing[] = [];
      return s.fill(out, 0, m) > 0 ? out.map((p) => p.inst.count(p.t)) : [null];
    };
    const sparks = make(), back = make();
    const there = moments.map((m) => count(sparks, m));
    expect([...moments].reverse().map((m) => count(back, m)).reverse()).toEqual(there);
    expect(count(sparks, null)).toEqual([null]);
  });
});

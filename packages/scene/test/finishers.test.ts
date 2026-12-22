// The finisher a hero ends a Battlegrounds combat with (docs/finishers.md): which effect of the pack plays, when its
// damage shows, and what stays as it was without one. Synthetic combats and a small effect of our own; with a pack that
// has finishers (HP_ASSETS_DIR), its files too.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BgReplay, BgStep } from '@hearthpulse/hpr';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { sceneAt, type Strike } from '../src/choreo.ts';
import { drawOrder, effectOf, endings, FINISHER, finishersUrl, loadFinishers, prepareFinisher, readFinisher, readIndex } from '../src/fx/finishers.ts';
import { fxEvents } from '../src/fx/index.ts';
import { frameOf } from '../src/fx/materials.ts';
import type { PoolMatDef } from '../src/fx/meshes.ts';
import { materialCurve, NodeRig, type NodeEffectData } from '../src/fx/nodes.ts';
import { EffectDef, EffectInstance, ParticleWorld } from '../src/fx/world.ts';
import type { Obj } from '../src/model.ts';
import { StepScenes } from '../src/scene.ts';
import { endRoundLead, PART } from '../src/timings.ts';
import { synthetic } from './fixtures.ts';

const INDEX = {
  version: 1, largeFrom: 15,
  finishers: {
    100: { impact: false, small: 'A_Small', smallOpponent: 'A_Small_Opponent', large: 'A_Large', largeOpponent: 'A_Large_Opponent' },
    98: { impact: true, small: 'A_Small', smallOpponent: 'A_Small_Opponent' },
    7: { impact: false, small: 'NoFile' },
  },
  effects: Object.fromEntries(['A_Small', 'A_Small_Opponent', 'A_Large', 'A_Large_Opponent'].map((n) => [n, { file: `scene/finishers/${n}.json` }])),
};
const index = readIndex(INDEX) as NonNullable<ReturnType<typeof readIndex>>;

/** One combat of turn 1, won or lost by `amount`, the replay naming `id` as its finisher (none: a file without the field). */
function combat(result: 'WIN' | 'LOSS', amount: number, id?: number, turn = 1): { replay: BgReplay; i: number; step: BgStep } {
  const replay = synthetic([
    'E 1 L PLAY 0 TB_BaconShop_HERO_01 HERO HEALTH=40', 'T 1 10', 'F 1 20',
    'E 6 O PLAY 0 BG20_HERO_102 HERO HEALTH=40', `E 7 ${result === 'WIN' ? 'L' : 'O'} PLAY 1 BG26_146 MINION ATK=3 HEALTH=3 TECH_LEVEL=1`,
    `f ${result} ${result === 'WIN' ? `0 ${String(amount)}` : `${String(amount)} 0`}`, `V ${result === 'WIN' ? '6' : '1'} DAMAGE ${String(amount)}`,
    'X 7', 'X 6', 'T 2 60',
  ]);
  if (id !== undefined) replay.header.summary = { ...replay.header.summary, finishers: [{ turn, id }] };
  const i = replay.steps.findIndex((s) => s.frame.kind === 'CombatEnd');
  return { replay, i, step: replay.steps[i] as BgStep };
}

const C = (s: number): { m: number; s: number; n: number } => ({ m: 0, s, n: s });
/** A system of one particle that hangs where it is born. */
const system = (path: string, t: number, over: object = {}): object => ({
  path, t, xf: { p: [0, 0, 0], q: [0, 0, 0, 1], s: [1, 1, 1] }, space: 0, scaling: 1, seed: 1, playAt: 0.5, stopAt: null, hideAt: 1.5, end: 2,
  main: { duration: 1, loop: false, simSpeed: 1, delay: C(0), lifetime: C(1), speed: C(0), size: [C(1), C(1), C(1)], size3: false, rot: [C(0), C(0), C(0)], rot3: false, flip: 0, color: { m: 0, a: [1, 1, 1, 1], b: [1, 1, 1, 1] }, gravity: C(0), max: 1 },
  emission: { rate: C(0), bursts: [{ t: 0, count: C(1), cycles: 1, interval: 0.01, p: 1 }] }, shape: null,
  render: { mode: 0, mat: 0, visible: true, lengthScale: 1, velocityScale: 0, fudge: 0, order: 5, align: 0, minSize: 0, maxSize: 1 }, ...over,
});
/** The effect: a missile node flown 0 -> 4 along z in the clip's second, twice as fast from 0.5 s on; a still quad. */
const EFFECT = {
  version: 1, damageAt: 1.2,
  effect: {
    prefab: 'A_Small', length: 2, runLength: 2, span: 2,
    ops: [{ t: 0.5, op: 'anim', node: 'A/Root', clip: 'fly.1', speed: 2 }],
    transforms: [
      { path: 'A', parent: -1, p: [9, 9, 9], r: [0, 1, 0, 0], s: [0.5, 0.5, 0.5], active: true },
      { path: 'A/Root', parent: 0, p: [0, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1], active: true },
      { path: 'A/Root/Missile', parent: 1, p: [0, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1], active: true },
      { path: 'A/Root/Quad', parent: 1, p: [0, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1], active: true },
    ],
    systems: [system('A/Root/Missile', 2), system('A/Root/Quad', 3)],
    materials: [{ id: 'm.1', name: 'm', shader: 'FX/CommonFX', tint: [1, 1, 1, 1], mul: 1, tex: null, texST: [1, 1, 0, 0], src: 'One', dst: 'OneMinusSrcAlpha', zWrite: false, zTest: 4, vertexColor: true }],
    nodes: [{ path: 'A/Root/Quad', t: 3, mesh: 'q.1', mats: ['m.1'], sort: [0, 2], visible: true }],
  },
  meshes: [], textures: [], materials: [{ id: 'm.1', name: 'm', shader: 'FX/CommonFX', queue: 3000, keywords: [], tex: {}, floats: {}, colors: {} }],
  clips: {
    'fly.1': { name: 'fly', length: 1, curves: [
      { path: 'Missile', prop: 'position', keys: [{ t: 0, v: [0, 0, 1], out: [0, 0, 4] }, { t: 1, v: [0, 0, 5], in: [0, 0, 4] }] },
      { path: 'Quad', prop: 'float', attr: 'material._Color.g', keys: [{ t: 0, v: [0], out: [1] }, { t: 1, v: [1], in: [1] }] },
      { prop: 'position', keys: [{ t: 0, v: [7, 7, 7] }] },
    ] },
  },
};

describe('which effect a finisher plays', () => {
  it('small below 15 damage, large from it, each side its own; a finisher without a large one keeps the small', () => {
    expect(effectOf(index, 100, true, 14)).toBe('A_Small');
    expect(effectOf(index, 100, true, 15)).toBe('A_Large');
    expect(effectOf(index, 100, false, 3)).toBe('A_Small_Opponent');
    expect(effectOf(index, 100, false, 20)).toBe('A_Large_Opponent');
    expect(effectOf(index, 98, true, 20)).toBe('A_Small');
  });

  it('none for an id the pack does not have or whose file it does not name', () => {
    expect(effectOf(index, 39, true, 5)).toBeUndefined();
    expect(effectOf(index, 7, true, 5)).toBeUndefined();
  });

  it('by the turn of the combat; none for a replay without the field, another turn, a tie', () => {
    const won = combat('WIN', 5, 100);
    expect(endings(won.replay, index)).toEqual([{ step: won.i, effect: 'A_Small', impact: false }]);
    const lost = combat('LOSS', 15, 98);
    expect(endings(lost.replay, index)).toEqual([{ step: lost.i, effect: 'A_Small_Opponent', impact: true }]);
    expect(endings(combat('WIN', 5).replay, index)).toEqual([]);
    expect(endings(combat('WIN', 5, 100, 2).replay, index)).toEqual([]);
    expect(endings(combat('WIN', 0, 100).replay, index)).toEqual([]);
  });

  it('an index of another version or a pack without one gives nothing', async () => {
    expect(readIndex({ ...INDEX, version: 2 })).toBeNull();
    expect(finishersUrl({ scene: { file: 'scene/scene.json' } }, 'https://pack/')).toBeNull();
    expect(finishersUrl({ scene: { finishers: { file: 'scene/finishers/index.json' } } }, 'https://pack/')).toBe('https://pack/scene/finishers/index.json');
    expect(await loadFinishers(null, 'https://pack/', combat('WIN', 5, 100).replay)).toBeNull();
  });
});

const strike: Strike = { effect: `${FINISHER}A_Small`, yaw: 180, damageAt: 1780, impact: false };
const play = (result: 'WIN' | 'LOSS', amount: number, over?: Partial<Strike>) => {
  const { replay, i, step } = combat(result, amount, 100);
  const steps = new StepScenes(replay, undefined, true);
  if (over) steps.strikes = new Map([[i, { ...strike, ...over }]]);
  const tl = steps.timeline(i);
  return { tl, events: fxEvents(tl, step, i) };
};

describe('a combat that ends with a finisher', () => {
  it('starts when the stars are done, shows the damage at its moment; the hero stays in its place', () => {
    const lead = endRoundLead(1);
    const { tl, events } = play('WIN', 5, {});
    expect(tl.strike).toEqual({ ...strike, start: lead });
    expect(tl.impact).toBe(lead + 1780);
    const e = events.find((ev) => ev.effect === strike.effect);
    const hero = tl.prev.objects.c1 as Obj;
    expect(e).toMatchObject({ key: 'c1', start: lead, place: { at: [hero.x, hero.y, hero.z], yaw: 180, scale: 1 } });
    for (let t = 0; t < tl.duration; t += 100) {
      const o = sceneAt(tl, t).objects.c1 as Obj;
      expect([o.x, o.y, o.z, o.lift]).toEqual([hero.x, hero.y, hero.z, hero.lift]);
    }
  });

  it('the damage, its number and the time after it are those of the usual strike', () => {
    const a = play('WIN', 5), b = play('WIN', 5, {});
    expect(a.tl.strike).toBeUndefined();
    const shift = (b.tl.impact as number) - (a.tl.impact as number);
    expect(b.tl.duration - a.tl.duration).toBeCloseTo(shift);
    const splat = (tl: typeof a.tl) => tl.tracks.filter((t) => t.key === 'c6' && t.lane === 'damage').map((t) => [t.prop, t.start - (tl.impact as number), t.dur, t.from, t.to]);
    expect(splat(b.tl)).toEqual(splat(a.tl));
    expect(splat(a.tl).length).toBeGreaterThan(0);
    expect(b.tl.next).toEqual(a.tl.next);
  });

  it('the usual sparks only where the finisher keeps them', () => {
    expect(play('WIN', 5).events.some((e) => e.effect === 'hero.impact')).toBe(true);
    expect(play('WIN', 5, {}).events.some((e) => e.effect.startsWith('hero.impact'))).toBe(false);
    expect(play('WIN', 5, { impact: true }).events.some((e) => e.effect === 'hero.impact')).toBe(true);
  });

  it('the opponent\'s flies from its hero, and the stars are gone as it starts', () => {
    const { tl, events } = play('LOSS', 5, {});
    expect(events.find((e) => e.effect === strike.effect)?.key).toBe('c6');
    const stars = events.filter((e) => e.effect === 'end.round.hero');
    expect(stars.length).toBe(1);
    expect(stars[0]?.until).toBe(tl.strike?.start);
  });

  it('without a finisher the hero lunges as before', () => {
    const { tl } = play('WIN', 5);
    expect(tl.impact).toBe(endRoundLead(1) + PART.heroImpact);
    expect(tl.tracks.some((t) => t.key === 'c1' && t.lane === 'windup')).toBe(true);
  });
});

describe('a finisher\'s effect', () => {
  const doc = readFinisher('A_Small', EFFECT);

  it('its emitters follow the clip from where they start, at the clip\'s speed', () => {
    const { effect, motion } = prepareFinisher(doc);
    const def = new EffectDef('finisher.A_Small', effect, () => null);
    const inst = new EffectInstance(def, { seed: 1, place: { at: [10, 0, 0], yaw: 0, scale: 1 }, motion: motion ?? undefined });
    // The root's own scale 0.5: the missile starts at 1 -> 0.5; its place comes with the event, not from the prefab.
    expect(inst.particle(0, 0, 0.5)).toMatchObject({ x: 10, y: 0 });
    expect(inst.particle(0, 0, 0.5)?.z).toBeCloseTo(0.5);
    const out = new Float64Array(3);
    const path = inst.parts[0]?.motion;
    path?.(0.75, out);
    expect(out[2]).toBeCloseTo(1);
    path?.(1.4, out);
    expect(out[2]).toBeCloseTo(2);
    expect(inst.parts[1]?.motion).toBeNull();
    expect(effect.materials[0]?.common).toBe(doc.materials[0]);
  });

  it('its clips move the materials of its meshes', () => {
    const rig = new NodeRig(doc.effect, doc.clips, undefined, true);
    expect(rig.materialCurves).toEqual([{ t: 3, prop: '_Color', comp: 1 }]);
    const world = new Float64Array(64), drawn = new Uint8Array(1);
    rig.pose(0.4, world, drawn);
    expect(rig.materialValues[0]).toBeNaN();
    rig.pose(0.75, world, drawn);
    expect(rig.materialValues[0]).toBeCloseTo(0.5);
    expect(materialCurve('material._MainTex_ST.w')).toEqual({ prop: '_MainTex_ST', comp: 3 });
    expect(materialCurve('m_Enabled')).toBeNull();
  });

  it('its meshes and systems are drawn by their sorting order among each other', () => {
    const order = drawOrder(doc.effect, new Map((doc.materials as readonly PoolMatDef[]).map((m) => [m.id, m])));
    expect(order).toEqual({ nodes: [0], systems: [1, 2] });
  });

  it('its quads and meshes lie as Unity aligns them: along their node, the world or the flight', () => {
    expect([0, 1, 2, 4].map((align) => frameOf(0, align))).toEqual([0, 1, 1, 2]);
    expect(frameOf(4, 2)).toBe(1);
    expect(frameOf(1, 2)).toBe(0);
    const inst = new EffectInstance(new EffectDef('t', prepareFinisher(doc).effect, () => null), { seed: 1, place: { at: [0, 0, 0], yaw: 90, scale: 2 } });
    const m = new THREE.Matrix3();
    // A quarter turn about X lays a quad on the table (its normal, Z, points down); the strike's own turn is about Y.
    inst.basis([Math.SQRT1_2, 0, 0, Math.SQRT1_2], m);
    const axes = [0, 1, 2].map((k) => m.elements.slice(k * 3, k * 3 + 3).map((v) => Math.round(v * 1000) / 1000 + 0));
    expect(axes).toEqual([[0, 0, -1], [1, 0, 0], [0, -1, 0]]);
    inst.basis(null, m);
    expect(m.elements).toEqual(new THREE.Matrix3().elements);
  });

  it('gives the camera\'s shakes of its Timeline, each at its moment; a cue of another track or form is none', () => {
    const shaker = (t: number, duration: unknown, amount: object): object =>
      ({ track: 'CameraShaker2Track', t, duration, fields: { template: { m_Amount: amount, m_IntensityCurve: '…', m_interval: 0.049 } } });
    const doc = readFinisher('A_Small', { ...EFFECT, cues: [
      { track: 'AudioTrack', name: 'A_Impact_Sound', t: 1.7, duration: 2 },
      shaker(1.7, 0.1, { x: 0.4, y: 0.4, z: 0 }), shaker(2, 1.5, { x: 0.7, y: 0.7, z: 0 }), shaker(2, 1.5, {}), shaker(2, 'long', { x: 1, y: 1, z: 1 }),
    ] });
    expect(doc.shakes).toEqual([
      { at: 1.7, time: 0.1, camera: [0.4, 0.4, 0], minions: 0, interval: 0.049 },
      { at: 2, time: 1.5, camera: [0.7, 0.7, 0], minions: 0, interval: 0.049 },
    ]);
    expect(readFinisher('A_Small', EFFECT).shakes).toEqual([]);
    const shakes = doc.shakes;
    expect(play('WIN', 5, { shakes }).events.find((e) => e.effect === strike.effect)?.shakes).toEqual(shakes);
  });

  it('a file of another version is not read', () => {
    expect(() => readFinisher('A_Small', { ...EFFECT, version: 2 })).toThrow();
    expect(() => readFinisher('A_Small', { ...EFFECT, damageAt: 'soon' })).toThrow();
  });
});

const PACK = process.env.HP_ASSETS_DIR ?? '';
const root = existsSync(join(PACK, 'current.json')) ? join(PACK, (JSON.parse(readFileSync(join(PACK, 'current.json'), 'utf8')) as { build: string }).build) : '';
const file = join(root, 'scene/finishers/index.json');
describe.skipIf(root === '' || !existsSync(file))('the finishers of the pack', () => {
  it('every effect reads, shows particles as its damage lands and keeps every clip it names', () => {
    const pack = readIndex(JSON.parse(readFileSync(file, 'utf8')));
    expect(pack?.finishers.size).toBeGreaterThan(0);
    for (const [name, path] of pack?.files ?? []) {
      const doc = readFinisher(name, JSON.parse(readFileSync(join(root, path), 'utf8')));
      const { effect, motion } = prepareFinisher(doc);
      const inst = new EffectInstance(new EffectDef(name, effect, () => null), { seed: 7, place: { at: [0, 0, 0], yaw: 0, scale: 1 }, motion: motion ?? undefined });
      expect(inst.count(doc.damageAt + 0.2), name).toBeGreaterThan(0);
      for (const o of (doc.effect as NodeEffectData & { ops: readonly { op: string; clip?: string }[] }).ops) if (o.op === 'anim') expect(doc.clips.has(o.clip ?? ''), name).toBe(true);
      const rig = new NodeRig(doc.effect, doc.clips, undefined, true);
      const world = new Float64Array(rig.transforms.length * 16);
      rig.pose(doc.damageAt, world, new Uint8Array(rig.nodes.length));
      expect(world.every(Number.isFinite), name).toBe(true);
    }
  });

  // Shot at 2 to 6 units a second along the axis its node flattens, it sank through the table, which cut it along a line.
  it('the magic wave of Violet Hold is a flat ring over the table, 7.4° off it, and does not leave its plane', () => {
    const pack = readIndex(JSON.parse(readFileSync(file, 'utf8')));
    const ring = (name: string, age: number): { normal: number[]; flat: number; height: number } => {
      const doc = readFinisher(name, JSON.parse(readFileSync(join(root, pack?.files.get(name) ?? ''), 'utf8')));
      const { effect, motion } = prepareFinisher(doc);
      const def = new EffectDef(name, effect, () => null);
      const si = effect.systems.findIndex((x) => x.path.endsWith('/FX_Mesh_Radial_Magicwave'));
      def.order = drawOrder(doc.effect, new Map((doc.materials as readonly PoolMatDef[]).map((m) => [m.id, m]))).systems;
      const inst = new EffectInstance(def, { seed: 7, place: { at: [0, 0, 0], yaw: 180, scale: 1 }, motion: motion ?? undefined });
      const world = new ParticleWorld({ texture: () => null, geometry: () => new THREE.BoxGeometry(1, 1, 1) });
      world.frame([{ inst, t: (effect.systems[si]?.playAt ?? 0) + age }], 1, false);
      const mesh = world.group.children.find((m) => m.name === `${name}#${String(si)}`) as THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
      const { uBasis, uStretch } = mesh.material.uniforms;
      const row = (a: string): THREE.InstancedBufferAttribute => mesh.geometry.getAttribute(a) as THREE.InstancedBufferAttribute;
      // The turn lays the cone's axis, the mesh's Y, along the node's Z, which the node's own scale flattens.
      const axis = new THREE.Vector3(0, 1, 0).applyEuler(new THREE.Euler(row('iVel').getW(0), row('iSize').getW(0), row('iPos').getW(0), 'YXZ'));
      axis.multiply(uStretch?.value as THREE.Vector3);
      const normal = new THREE.Vector3(0, 0, 1).applyMatrix3(uBasis?.value as THREE.Matrix3);
      return { normal: normal.multiplyScalar(Math.sign(normal.y)).toArray(), flat: axis.length(), height: row('iPos').getY(0) };
    };
    for (const size of ['Large', 'Small']) {
      for (const age of [0.05, 0.4, 0.8]) {
        const [ours, theirs] = [ring(`BGSFX_VioletHold_${size}`, age), ring(`BGSFX_VioletHold_${size}_Opponent`, age)];
        for (const r of [ours, theirs]) {
          expect(r.flat).toBeLessThan(0.001);
          expect((Math.acos(r.normal[1] ?? 0) * 180) / Math.PI).toBeCloseTo(7.36, 1);
          expect(r.height).toBeCloseTo(0.65, 2);
        }
        // The opponent's prefab is ours in a mirror (`Root`'s scale z = -1).
        expect(theirs.normal[2]).toBeCloseTo(-(ours.normal[2] ?? 0), 5);
        expect(theirs.normal[0]).toBeCloseTo(ours.normal[0] ?? 0, 5);
      }
    }
  });
});

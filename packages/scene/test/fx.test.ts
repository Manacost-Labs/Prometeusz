import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { colorOf, curveAt, curveOf, keysOf, mmc, mmg, num } from '../src/fx/curves.ts';
import { emitterMesh, shapeSample, spawnTimes, prepareSystem, STEP } from '../src/fx/emit.ts';
import { fxEvents, impactOf, neededEffects, playingAt, SceneFx, type FxAt, type FxEvent, type FxSteps } from '../src/fx/index.ts';
import { readParticles, type CurveData, type EffectData, type MaterialData, type SystemData } from '../src/fx/types.ts';
import { EffectDef, EffectInstance, LOD_INSTANCES, PARTICLE_BUDGET, ParticleWorld } from '../src/fx/world.ts';
import { blendOf, mulOf, particleMaterial, withPool } from '../src/fx/materials.ts';
import { readFormulas } from '../src/render/formulas.ts';
import { shared } from '../src/render/materials.ts';
import { LAST_MS, Playback } from '../src/playback.ts';
import { boardTurnAt } from '../src/choreo.ts';
import * as THREE from 'three';
import type { BgStep } from '@hearthpulse/hpr';
import { StepScenes } from '../src/scene.ts';
import { CLIENT, KIND_MS, PART, PAUSE, STARS_FSM, starsBurstAt, VIDEO } from '../src/timings.ts';
import { SceneEvents } from '../src/events.ts';
import { SCREEN_MS } from '../src/screens/timings.ts';
import type { Obj } from '../src/model.ts';
import { fixtureReplay, games, synthetic } from './fixtures.ts';

const C = (s: number, n = s, m = s === n ? 0 : 3): CurveData => ({ m, s, n });

/** A system of the file with the modules a test turns on (defaults: a burst of `count` at 0, a sphere). */
function system(o: Partial<SystemData> & { count?: number } = {}): SystemData {
  const { count = 20, ...rest } = o;
  return {
    path: 'Root/System', xf: { p: [0, 0.4, 0], q: [0, 0, 0, 1], s: [1, 1, 1] }, space: 0, scaling: 1, seed: null,
    playAt: 0, stopAt: null, hideAt: null, end: 2,
    main: {
      duration: 1, loop: false, simSpeed: 1, delay: C(0), lifetime: C(1.2, 0.4), speed: C(4, 1), size: [C(0.3, 0.1), C(1), C(1)],
      size3: false, rot: [C(0), C(0), C(6.28, 0)], rot3: false, flip: 0, color: { m: 0, a: [1, 1, 1, 1], b: [1, 1, 1, 1] }, gravity: C(0.5),
      max: 1000,
    },
    emission: { rate: C(0), bursts: [{ t: 0, count: C(count), cycles: 1, interval: 0.01, p: 1 }] },
    shape: { type: 0, radius: 1, thick: 1, arc: 360, angle: 25, length: 5, donut: 0.2, pos: [0, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1], randDir: 0, sphDir: 0, randPos: 0 },
    render: { mode: 0, mat: 0, visible: true, lengthScale: 2, velocityScale: 0, fudge: 0, order: 0, align: 0, minSize: 0, maxSize: 0.5 },
    ...rest,
  };
}

const MATERIAL: MaterialData = {
  id: 'm', name: 'm', shader: 'Hero/Particle/Particle Additive', tint: [1, 1, 1, 1], mul: 1, tex: null, texST: [1, 1, 0, 0],
  src: 'SrcAlpha', dst: 'One', zWrite: false, zTest: 4, vertexColor: true,
};

function effect(systems: SystemData[], length = 3): EffectData {
  return {
    prefab: 'FX_Test', length, runLength: length, span: length, transforms: [{ p: [0, 0, 0], q: [0, 0, 0, 1], s: [1, 1, 1] }],
    systems, materials: [MATERIAL],
  };
}

/** Every module the runtime knows on, a death sub-emitter, a plane that moves, a stretched and a sheet system. */
const RICH = effect([
  system({
    count: 12,
    limit: { mag: { m: 1, s: 2, n: 1, c: [[0, 1, 0, 0], [1, 0, -2, -2]] }, dampen: 0.6, drag: C(0.5) },
    force: { x: C(0.5), y: C(1), z: C(0), world: false },
    vol: { x: C(0), y: C(0.2), z: C(0), world: false, orbital: [C(0), C(-3, 3), C(0)], radial: null, speedMod: null },
    rotol: { z: C(3, -3) },
    noise: { strength: C(0.4), sep: false, freq: 0.5, scroll: C(0.2), damping: true, octaves: 2, octaveMul: 0.5, octaveScale: 2 },
    collision: { planes: [{ y: 0, dy: -1, delay: 0.8, dt: 1 }], dampen: C(0.2), bounce: C(0.5), lifetimeLoss: C(0.1), minKill: 0.3, radiusScale: 1 },
    subs: [{ sys: 1, type: 2, p: 1 }],
    colol: { m: 1, a: [1, 1, 1, 1], b: [1, 1, 1, 1], ga: { c: [[0, 1, 0.5, 0.2], [1, 0.2, 0.3, 1]], a: [[0, 1], [1, 0]], f: 0 } },
  }),
  system({ path: 'Root/Dust', subOnly: true, playAt: null, count: 3, main: { ...system().main, lifetime: C(0.8, 0.3) } }),
  system({ path: 'Root/Streak', render: { ...system().render, mode: 1 }, playAt: 0.25, main: { ...system().main, simSpeed: 1.5 } }),
  system({
    path: 'Root/Sheet', count: 5, playAt: 0.1, uv: { tx: 4, ty: 2, anim: 0, row: -1, frame: { m: 1, s: 1, n: 0, c: [[0, 0, 1, 1], [1, 1, 1, 1]] }, start: C(0), cycles: 1 },
    emission: { rate: C(30), bursts: [] }, main: { ...system().main, loop: true }, stopAt: 0.6,
  }),
]);

/** Every live particle of an instance at `t` as numbers (positions, rotations): what a frame draws. */
function picture(inst: EffectInstance, t: number): number[] {
  const out: number[] = [];
  inst.parts.forEach((p, si) => {
    if (!p) return;
    for (let i = 0; i < p.b.n; i++) {
      const q = inst.particle(si, i, t);
      out.push(q ? q.x : NaN, q ? q.y : NaN, q ? q.z : NaN, q ? q.rot : NaN);
    }
  });
  return out;
}

function play(data: EffectData, seed = 7): EffectInstance {
  return new EffectInstance(new EffectDef('test', data, () => null), { seed, place: { at: [1, 0, -2], yaw: 30, scale: 0.92 } });
}

describe('curves and gradients of particles.json', () => {
  it('reads the file’s non-finite floats', () => {
    expect([num('Infinity'), num('-Infinity'), num(2.5), num(undefined, 7)]).toEqual([Infinity, -Infinity, 2.5, 7]);
    expect(Number.isNaN(num('NaN'))).toBe(true);
  });

  it('evaluates the shield shards’ size and limit curve (dump: keys (0, 1, 0, 0) and (1, 0, -2, -2)) as Unity’s Hermite', () => {
    const k = keysOf([[0, 1, 0, 0], [1, 0, -2, -2]]) as Float64Array;
    expect(curveAt(k, 0)).toBe(1);
    expect(curveAt(k, 1)).toBe(0);
    // h00 + h11 * out slope: 0.5 + (-0.125) * (-2)
    expect(curveAt(k, 0.5)).toBeCloseTo(0.75, 12);
    expect(curveAt(k, -1)).toBe(1);
    expect(curveAt(k, 2)).toBe(0);
  });

  it('holds a stepped key (an infinite slope written as "Infinity")', () => {
    const k = keysOf([[0, 1, 'Infinity', 'Infinity'], [0.5, 3, 'Infinity', 'Infinity'], [1, 5, 0, 0]]) as Float64Array;
    expect(curveAt(k, 0.25)).toBe(1);
    expect(curveAt(k, 0.75)).toBe(3);
  });

  it('takes each MinMaxCurve mode: constant, scaled curve, between curves, between constants', () => {
    expect(mmc(curveOf({ m: 0, s: 2, n: 9 }), 0.3, 0.9)).toBe(2);
    expect(mmc(curveOf({ m: 1, s: 2, n: 0, c: [[0, 0, 1, 1], [1, 1, 1, 1]] }), 0.5, 0)).toBeCloseTo(1, 12);
    expect(mmc(curveOf({ m: 2, s: 2, n: 0, c: [[0, 1, 0, 0]], d: [[0, 0, 0, 0]] }), 0.5, 0.25)).toBeCloseTo(0.5, 12);
    expect(mmc(curveOf({ m: 3, s: 10, n: 4 }), 0, 0.5)).toBe(7);
  });

  it('blends the shards’ two gradients (dump: alpha keys 0.4 / 0.541 / 0 and 0.247 / 0.388 / 0) by the particle’s random', () => {
    const g = colorOf({
      m: 3, a: [1, 1, 1, 1], b: [1, 1, 1, 1],
      ga: { c: [[0, 0.686275, 0.686275, 0.686275], [0.451164, 1, 1, 1]], a: [[0, 0.4], [0.483726, 0.541176], [1, 0]], f: 0 },
      gb: { c: [[0, 0.686275, 0.686275, 0.686275], [0.451164, 0.490196, 0.490196, 0.490196]], a: [[0, 0.247059], [0.480003, 0.388235], [1, 0]], f: 0 },
    });
    const out = new Float64Array(4);
    if (!g) throw new Error('no gradient');
    mmg(g, 0, 1, out, 0);
    expect([...out].map((v) => +v.toFixed(6))).toEqual([0.686275, 0.686275, 0.686275, 0.4]);
    mmg(g, 0.451164, 0, out, 0);
    expect(out[0]).toBeCloseTo(0.490196, 6);
    mmg(g, 1, 0.5, out, 0);
    expect(out[3]).toBe(0);
    mmg(g, 0.241863, 1, out, 0);
    expect(out[3]).toBeCloseTo(0.4 + (0.541176 - 0.4) * 0.5, 5);
  });

  it('a fixed gradient holds the next key’s colour until that key', () => {
    const g = colorOf({ m: 1, a: [1, 1, 1, 1], b: [1, 1, 1, 1], ga: { c: [[0, 1, 0, 0], [0.5, 0, 1, 0]], a: [[0, 1]], f: 1 } });
    const out = new Float64Array(4);
    if (!g) throw new Error('no gradient');
    mmg(g, 0.25, 0, out, 0);
    expect([...out]).toEqual([0, 1, 0, 1]);
  });
});

describe('emission', () => {
  it('bursts at their time, a rate on the 1/60 s grid, at most `max`', () => {
    const bursts = prepareSystem(system({ emission: { rate: C(0), bursts: [{ t: 0.2, count: C(5), cycles: 2, interval: 0.1, p: 1 }] } }), 0, () => null);
    expect(spawnTimes(bursts, 1, 1).map((t) => +t.toFixed(9))).toEqual([0.2, 0.2, 0.2, 0.2, 0.2, 0.3, 0.3, 0.3, 0.3, 0.3]);
    const rate = prepareSystem(system({ emission: { rate: C(30), bursts: [] } }), 0, () => null);
    const times = spawnTimes(rate, 1, 1);
    expect(times.length).toBeGreaterThanOrEqual(29);
    expect(times.length).toBeLessThanOrEqual(30);
    for (const t of times) expect(Math.abs(t / STEP - Math.round(t / STEP))).toBeLessThan(1e-6);
    const capped = prepareSystem(system({ main: { ...system().main, max: 7 } }), 0, () => null);
    expect(spawnTimes(capped, 1, 1)).toHaveLength(7);
  });

  it('a volume takes radius x thickness linearly: the mean distance is half the radius (the shield’s ring, QA K3a 1.4x)', () => {
    const sh = prepareSystem(system(), 0, () => null).shape;
    if (!sh) throw new Error('no shape');
    const pos = new Float64Array(3), dir = new Float64Array(3);
    let sum = 0;
    for (let i = 0; i < 4000; i++) {
      shapeSample(sh, 3, 0, i, pos, dir);
      sum += Math.hypot(pos[0] as number, pos[1] as number, pos[2] as number);
    }
    expect(sum / 4000).toBeCloseTo(0.5, 1);
  });

  it('a mesh emitter puts every particle on its triangles', () => {
    const mesh = emitterMesh(Float32Array.from([0, 0, 0, 2, 0, 0, 0, 0, 2]), Float32Array.from([0, 1, 0, 0, 1, 0, 0, 1, 0]), Uint32Array.from([0, 1, 2]));
    const sys = prepareSystem(system({ shape: { ...(system().shape as NonNullable<SystemData['shape']>), type: 6, mesh: 'm', placement: 2 } }), 0, () => mesh);
    const pos = new Float64Array(3), dir = new Float64Array(3);
    for (let i = 0; i < 200; i++) {
      shapeSample(sys.shape as NonNullable<typeof sys.shape>, 5, 0, i, pos, dir);
      expect(pos[1]).toBe(0);
      expect((pos[0] as number) + (pos[2] as number)).toBeLessThanOrEqual(2 + 1e-9);
      expect([...dir]).toEqual([0, 1, 0]);
    }
  });
});

describe('determinism: a particle at a time is the same however the clock got there (R5 mode=det)', () => {
  const moments = [0.1, 0.35, 0.6, 1.0, 1.5];
  it('direct = frame by frame = random steps = seeking back', () => {
    const direct = moments.map((t) => picture(play(RICH), t));
    // Frame by frame at 60 Hz, then reading the moments on the way.
    const frames = play(RICH);
    const byFrames: number[][] = [];
    let k = 0;
    for (let f = 0; f <= 91; f++) {
      const t = f / 60;
      const at = moments[k];
      if (at !== undefined && t >= at) {
        byFrames.push(picture(frames, at));
        k++;
      }
      picture(frames, t);
    }
    // Random steps of 4-54 ms.
    const random = play(RICH);
    const byRandom: number[][] = [];
    let t = 0, seed = 1;
    for (const at of moments) {
      while (t < at) {
        seed = (seed * 1103515245 + 12345) >>> 0;
        t = Math.min(at, t + 0.004 + (seed / 4294967296) * 0.05);
        picture(random, t);
      }
      byRandom.push(picture(random, at));
    }
    // Seeking back from the end.
    const back = play(RICH);
    picture(back, 3);
    const byBack = [...moments].reverse().map((m) => picture(back, m)).reverse();
    expect(byFrames).toEqual(direct);
    expect(byRandom).toEqual(direct);
    expect(byBack).toEqual(direct);
    expect(direct.some((p) => p.some((v) => !Number.isNaN(v)))).toBe(true);
  });

  it('the same seed gives the same effect, another seed another one', () => {
    expect(picture(play(RICH, 3), 0.5)).toEqual(picture(play(RICH, 3), 0.5));
    expect(picture(play(RICH, 3), 0.5)).not.toEqual(picture(play(RICH, 4), 0.5));
  });

  it('a death sub-emitter is born where and when its parent dies', () => {
    const inst = play(RICH);
    const dust = inst.parts[1];
    expect(dust?.b.n).toBeGreaterThan(0);
    expect(inst.parts[0]?.b.n).toBe(12);
  });

  it('the simulation speed runs a system’s clock faster: its particles live 1/1.5 as long in the effect', () => {
    const inst = play(RICH);
    const p = inst.parts[2];
    if (!p) throw new Error('no streak');
    const longest = Math.max(...Array.from(p.b.life));
    expect(inst.until).toBeGreaterThanOrEqual(0.25 + longest / 1.5 - 1e-9);
    expect(p.b.born[0]).toBeCloseTo(0.25, 12);
  });
});

describe('the end of an effect', () => {
  it('has no particle left at its end', () => {
    const inst = play(RICH);
    expect(inst.count(0.5)).toBeGreaterThan(0);
    expect(inst.count(inst.until + STEP)).toBe(0);
    expect(inst.count(RICH.length)).toBe(0);
  });

  it('a system hidden early does not cut the others short (the end of round’s burst after its stars hide)', () => {
    const data = effect([system({ hideAt: 0.3 }), system({ path: 'Root/Late', playAt: 2.4 })]);
    const inst = new EffectInstance(new EffectDef('late', data, () => null), { seed: 1, place: { at: [0, 0, 0], yaw: 0, scale: 1 } });
    expect(inst.until).toBeGreaterThan(2.4);
    expect(inst.count(2.5)).toBeGreaterThan(0);
  });

  it('a looping system stops emitting at its stop, or at the game’s stop event', () => {
    const loop = effect([system({ emission: { rate: C(20), bursts: [] }, main: { ...system().main, loop: true }, stopAt: null })]);
    const held = new EffectInstance(new EffectDef('loop', loop, () => null), { seed: 1, place: { at: [0, 0, 0], yaw: 0, scale: 1 }, stopAt: 1 });
    const born = Array.from(held.parts[0]?.b.born ?? []);
    expect(Math.max(...born)).toBeLessThanOrEqual(1 + 1e-9);
    expect(held.count(1 + 1.2 + STEP)).toBe(0);
  });
});

describe('the lane fx of the steps (research-particles.md §4.1)', () => {
  it('picks the impact by the attacker’s attack (layout.json m_ImpactDefHandles ranges)', () => {
    expect([0, 4, 5, 19, 20, 29, 30, 99].map((d) => impactOf(d, false))).toEqual(
      ['impact.small', 'impact.small', 'impact', 'impact', 'impact.large', 'impact.large', 'impact.mega', 'impact.mega']);
    expect([4, 5, 14, 15, 24, 25].map((d) => impactOf(d, true))).toEqual(
      ['hero.impact.small', 'hero.impact', 'hero.impact', 'hero.impact.large', 'hero.impact.large', 'hero.impact.mega']);
  });

  for (const name of games) {
    it(`${name}: impacts by the attacker's attack before the step on its defender, deaths as the portrait goes, shields as they break`, () => {
      const replay = fixtureReplay(name);
      const steps = new StepScenes(replay);
      let attacks = 0;
      replay.steps.forEach((step, i) => {
        const tl = steps.timeline(i);
        const events = fxEvents(tl, step, i);
        expect(fxEvents(tl, step, i)).toBe(events);
        const f = step.frame;
        if (f.kind === 'Attack' && f.actor && f.target && tl.impact !== null) {
          const hit = events.find((e) => e.effect.includes('impact'));
          expect(hit?.key, `step ${i}`).toBe(`c${String(f.target.id)}`);
          expect(hit?.start).toBe(tl.impact);
          const a = tl.prev.objects[`c${String(f.actor.id)}`];
          expect(hit?.effect).toBe(impactOf(a?.attack ?? 0, a?.kind === 'hero'));
          attacks++;
        }
        for (const tr of tl.tracks) {
          if (tr.lane === 'death' && tr.prop === 'alpha' && tl.prev.objects[tr.key]?.kind === 'minion') {
            expect(events.find((e) => e.effect === 'death' && e.key === tr.key)?.start).toBe(tr.start - 500);
          }
          if (tr.lane === 'shield' && tr.prop === 'shield' && tl.impact !== null && f.kind !== 'CombatEnd') {
            const pop = events.find((e) => e.effect === 'divine.shield.pop' && e.key === tr.key);
            expect(pop?.start).toBe(tl.impact + VIDEO.shieldHold - 600);
            expect(pop?.place.fit).toBe(0.73);
          }
        }
        for (const e of events) expect(Number.isInteger(e.seed) && e.seed >= 0).toBe(true);
      });
      expect(attacks).toBeGreaterThan(0);
    });
  }

  it('seeds differ by step, object and effect', () => {
    const replay = fixtureReplay('battlegrounds-steps');
    const steps = new StepScenes(replay);
    const all = replay.steps.flatMap((s, i) => fxEvents(steps.timeline(i), s, i));
    expect(new Set(all.map((e) => e.seed)).size).toBe(all.length);
  });

  it('every effect a replay plays is among those it loads', () => {
    for (const name of games) {
      const replay = fixtureReplay(name);
      const steps = new StepScenes(replay);
      const need = neededEffects(replay);
      replay.steps.forEach((s, i) => {
        for (const e of fxEvents(steps.timeline(i), s, i)) expect(need.has(e.effect), `${name} step ${i} ${e.effect}`).toBe(true);
      });
    }
  });

  it('a summon starts with its card and rides it, over the table it comes with', () => {
    const replay = fixtureReplay('battlegrounds-steps');
    const steps = new StepScenes(replay);
    let seen = 0;
    replay.steps.forEach((s, i) => {
      const tl = steps.timeline(i);
      const first = new Set<string>();
      for (const tr of tl.tracks) {
        // The summon's start: its first track (unseen while it hangs, it shows as it drops).
        if (tr.lane !== 'summon' || tr.prop !== 'alpha' || first.has(tr.key)) continue;
        first.add(tr.key);
        const all = fxEvents(tl, s, i).filter((x) => x.key === tr.key && x.effect.startsWith('summon'));
        expect(all.length).toBe(1);
        const e = all[0];
        expect(e?.start).toBe(tr.start);
        expect(e?.board).toBe(tl.next.board);
        expect(e?.motion).toBeDefined();
        seen++;
      }
    });
    expect(seen).toBeGreaterThan(0);
  });
});

describe('tails carried into the next steps, and none in a still step', () => {
  const ev = (start: number, board: 'combat' | 'tavern' = 'combat'): FxEvent => ({
    effect: 'x', key: 'k', start, seed: 1, place: { at: [0, 0, 0], yaw: 0, scale: 1 }, board,
  });
  const list: FxEvent[][] = [[ev(100)], [ev(50)], [ev(0, 'tavern')]];
  it('limits the overlapping additive flashes without dimming the original shared material', () => {
    const data = effect([system({ path: 'Root/FX_Condensation' }), system({ path: 'Root/fx_motes_edge' }), system()]);
    for (const key of ['triple.merge', 'triple.spawn']) {
      const def = new EffectDef(key, data, () => null);
      expect(def.data.systems.map(s => def.data.materials[s.render.mat]?.mul)).toEqual([0.25, 0.5, 1]);
      expect(def.data.systems[0]?.main.size[0]?.s).toBeCloseTo(0.225);
    }
    expect(data.materials).toEqual([MATERIAL]);
  });

  it('emits the new card burst once even when three token meshes fly together', () => {
    const def = new EffectDef('triple.merge', effect([system()]), () => null);
    const fx = new SceneFx(new Map([[def.key, def]]), { texture: () => null, geometry: () => null });
    const merge = { ...ev(0, 'tavern'), effect: 'triple.merge' };
    const bursts = [false, true, true].map(tokenOnly => fx.instance({ ...merge, tokenOnly }));
    expect(bursts.filter(Boolean)).toHaveLength(1);
    fx.dispose();
  });
  const boards = ['combat', 'combat', 'tavern'] as const;
  const steps: FxSteps = { count: 3, events: (i) => list[i] ?? [], duration: () => 1000, board: (i) => boards[i] ?? 'tavern', object: () => undefined };
  const rows: FxAt[] = [];
  const LIMIT = 6000;

  it('step S at t: its own events at t − start, the earlier steps’ at t + their durations − start', () => {
    const n = playingAt(steps, 1, 200, 0, 'combat', rows, LIMIT);
    expect(rows.slice(0, n).map((r) => [r.event.start, r.t])).toEqual([[50, 0.15], [100, 1.1]]);
  });

  it('only from the first step played right on: a step started from its snapshot carries nothing', () => {
    const n = playingAt(steps, 1, 200, 1, 'combat', rows, LIMIT);
    expect(rows.slice(0, n).map((r) => r.event.start)).toEqual([50]);
  });

  it('a carried effect ends when the table turns', () => {
    const n = playingAt(steps, 2, 10, 0, 'tavern', rows, LIMIT);
    expect(rows.slice(0, n).map((r) => r.event.board)).toEqual(['tavern']);
  });

  it('a tavern’s tails do not come back in the next tavern after a short combat (review m2)', () => {
    const tav: FxEvent[][] = [[ev(0, 'tavern')], [ev(0)], [ev(0, 'tavern')]];
    const b = ['tavern', 'combat', 'tavern'] as const;
    const s3: FxSteps = { count: 3, events: (i) => tav[i] ?? [], duration: () => 300, board: (i) => b[i] ?? 'tavern', object: () => undefined };
    const n = playingAt(s3, 2, 10, 0, 'tavern', rows, LIMIT);
    expect(n).toBe(1);
    expect(rows[0]?.event).toBe(tav[2]?.[0]);
  });

  it('a warped effect’s clock: the stars’ hover cut short', () => {
    const warped: FxEvent = { ...ev(0), warp: (t) => t * 2 };
    const one: FxSteps = { count: 1, events: () => [warped], duration: () => 1000, board: () => 'combat', object: () => undefined };
    playingAt(one, 0, 300, 0, 'combat', rows, LIMIT);
    expect(rows[0]?.t).toBeCloseTo(0.6, 12);
  });

  it('rows are reused: no new row in the next frame', () => {
    playingAt(steps, 1, 200, 0, 'combat', rows, LIMIT);
    const first = rows[0];
    playingAt(steps, 1, 230, 0, 'combat', rows, LIMIT);
    expect(rows[0]).toBe(first);
  });

  it('a summon’s tail ends once its card has moved or gone; it stays while the card stands (QA K3b m15)', () => {
    const dust: FxEvent = { ...ev(0), effect: 'summon', key: 'c5' };
    const at = (x: number): Obj => ({ x, z: -3 }) as Obj;
    const where: (Obj | undefined)[] = [at(1), at(1), undefined];
    const s: FxSteps = { count: 3, events: (i) => (i === 0 ? [dust] : []), duration: () => 500, board: () => 'combat', object: (i) => where[i] };
    expect(playingAt(s, 1, 100, 0, 'combat', rows, LIMIT)).toBe(1);
    where[1] = at(1.5);
    expect(playingAt(s, 1, 100, 0, 'combat', rows, LIMIT)).toBe(0);
    expect(playingAt(s, 2, 100, 0, 'combat', rows, LIMIT)).toBe(0);
    // Its own step draws it wherever the card goes; an effect on no card is carried as before.
    expect(playingAt(s, 0, 100, 0, 'combat', rows, LIMIT)).toBe(1);
    const flash: FxSteps = { ...s, events: (i) => (i === 0 ? [{ ...dust, effect: 'trigger' }] : []) };
    expect(playingAt(flash, 1, 100, 0, 'combat', rows, LIMIT)).toBe(1);
  });

  it('an effect is not drawn from its `until` on: the burst at the gem once the hero rises (QA K3b m15)', () => {
    const burst: FxEvent = { ...ev(0), until: 400 };
    const one: FxSteps = { count: 2, events: (i) => (i === 0 ? [burst] : []), duration: () => 1000, board: () => 'combat', object: () => undefined };
    expect(playingAt(one, 0, 399, 0, 'combat', rows, LIMIT)).toBe(1);
    expect(playingAt(one, 0, 400, 0, 'combat', rows, LIMIT)).toBe(0);
    expect(playingAt(one, 1, 10, 0, 'combat', rows, LIMIT)).toBe(0);
  });
});

describe('the budget (K3b)', () => {
  it('at most 3000 particles, the LOD past 6 instances', () => {
    expect(PARTICLE_BUDGET).toBe(3000);
    expect(LOD_INSTANCES).toBe(6);
  });

  it('LOD systems: dust born of other particles and the impacts’ pebbles', () => {
    const def = new EffectDef('impact.mega', effect([
      system({ path: 'R/FX_Debris1_new' }), system({ path: 'R/FX_Flare1_new' }), system({ path: 'R/Dust', subOnly: true }),
    ]), () => null);
    expect(def.lod).toEqual([true, false, true]);
  });
});

// The pack's particles.json when it is at hand (HP_ASSETS_DIR or the owner's machine): every effect and run of the
// client ends with no particle, and the first-queue effects are deterministic on the real data.
const PACK = process.env.HP_ASSETS_DIR ?? 'D:/Hearthpulse/hs-assets';
function packParticles(): string | null {
  try {
    const current = JSON.parse(readFileSync(join(PACK, 'current.json'), 'utf8')) as { build: string };
    const file = join(PACK, current.build, 'scene', 'particles.json');
    return existsSync(file) ? file : null;
  } catch {
    return null;
  }
}
const real = packParticles();

describe.skipIf(real === null)('particles.json of the pack', () => {
  const doc = real ? readParticles(JSON.parse(readFileSync(real, 'utf8'))) : null;
  it('every effect in every run has no particle left at its length (held and game-stopped ones at their horizon)', () => {
    for (const [key, data] of Object.entries(doc?.effects ?? {})) {
      const def = new EffectDef(key, data, () => null);
      const held = data.hold === true || Boolean((data as { stopEvent?: string | null }).stopEvent) || data.systems.some((x) => 'stopOn' in x && x.stopOn);
      for (const run of def.runs.keys()) {
        const inst = new EffectInstance(def, { run, seed: 11, place: { at: [0, 0, 0], yaw: 0, scale: 1 } });
        const end = held ? def.horizon : data.length;
        expect(inst.count(end + STEP), `${key} ${run}`).toBe(0);
        // Within a float32's rounding of the times (hero.deity.action ends at 1.3 s: 1.3000000119).
        expect(inst.until, `${key} ${run}`).toBeLessThanOrEqual(def.horizon + 1e-6);
      }
    }
  });

  it("the Deity's progress and FX_StarBurst at the FSM's times (hero.deity.action; SCREEN_MS.deityProgress, P2k)", () => {
    const data = doc?.effects['hero.deity.action'];
    if (!data) return;
    type Op = { t: number; op: string; node?: string; time?: number; ease?: number; value?: unknown };
    const text = ((data.ops ?? []) as readonly Op[]).filter((o) => o.node?.endsWith('/ProgressText'));
    const grow = text.find((o) => o.op === 'scale' && o.time !== undefined && o.t === 0);
    const shrink = text.find((o) => o.op === 'scale' && o.time !== undefined && o.t > 0);
    const off = text.find((o) => o.op === 'active' && o.value === false);
    const { grow: g, hideAt, hide, off: o } = SCREEN_MS.deityProgress;
    // ShowText: 0.4 s easeOutElastic (30); HideText: 0.2 s easeOutQuad (1) from 1.15 s; switched off at 1.55 s.
    expect([grow?.time, grow?.ease, shrink?.t, shrink?.time, shrink?.ease, off?.t]).toEqual([g / 1000, 30, hideAt / 1000, hide / 1000, 1, o / 1000]);
    expect(data.systems.map((s) => s.path.split('/').pop())).toEqual(['FX_StarBurst']);
  });
  it('impact, shield, death and deathrattle: direct = frame by frame', () => {
    for (const key of ['impact', 'divine.shield.pop', 'death', 'deathrattle']) {
      const data = doc?.effects[key];
      if (!data) continue;
      const make = (): EffectInstance => new EffectInstance(new EffectDef(key, data, () => null), { seed: 5, place: { at: [0, 0, 0], yaw: 0, scale: 0.92 } });
      const a = make(), b = make();
      for (let t = 0; t <= 1.5; t += 1 / 60) picture(b, t);
      expect(picture(b, 1.5), key).toEqual(picture(a, 1.5));
    }
  });
});

describe("the run of an effect's stop event (`stopOps`: the ice and the reborn, docs/fidelity.md 49)", () => {
  const place = { at: [0, 0, 0] as const, yaw: 0, scale: 1 };
  const data = {
    ...effect([system({ path: 'R/Mist' }), { ...system({ path: 'R/Shatter', playAt: null }), playOn: { event: 'Death', t: 0.1 } } as SystemData]),
    stopEvent: 'Death', stopStates: [['Death', 0], ['NoneState', 3]],
  } as EffectData;

  it('plays only what the event plays, at its time; the default run stays without it', () => {
    const def = new EffectDef('frozen', data, () => null);
    expect([...def.runs.keys()]).toEqual(['', 'Death']);
    expect(def.run('Death')).toMatchObject({ length: 3, timings: [{ playAt: null }, { playAt: 0.1 }] });
    const at = (run: string | undefined, t: number): number => new EffectInstance(def, { run, seed: 1, place }).count(t);
    expect(at('Death', 0.05)).toBe(0);
    expect(at('Death', 0.2)).toBe(20);
    expect(at(undefined, 0.2)).toBe(20);
    expect(new EffectDef('t', effect([system()]), () => null).runs.size).toBe(1);
  });

  it.skipIf(real === null)('of the pack: FX_Shatter with its mist, and the motes of the reborn', () => {
    const doc = readParticles(JSON.parse(readFileSync(real as string, 'utf8')));
    const played = (key: string): string[] => {
      const def = new EffectDef(key, doc.effects[key] as EffectData, () => null);
      return def.run('Death').timings.flatMap((t, i) => t.playAt === 0 ? [def.data.systems[i]?.path.split('/').pop() ?? ''] : []);
    };
    expect(played('frozen')).toEqual(['FX_Shatter', 'FX_Mist_burst']);
    expect(played('reborn')).toEqual(['FX_Death_Motes']);
  });
});

describe("a prewarmed loop (Unity's prewarm: the hero choice banner's smoke, P2k hero.choice.banner.motes)", () => {
  const place = { at: [0, 0, 0] as [number, number, number], yaw: 0, scale: 1 };
  const looping = (prewarm: boolean): SystemData => {
    const s = system({ count: 0 });
    return { ...s, main: { ...s.main, loop: true, duration: 2, lifetime: C(1.5), prewarm }, emission: { rate: C(20), bursts: [] } };
  };
  const alive = (prewarm: boolean, t: number): number =>
    new EffectInstance(new EffectDef('t', effect([looping(prewarm)]), () => null), { seed: 3, place, stopAt: 4 }).count(t);

  it('has its particles at once, as many as a loop that has played a loop already; one without it starts empty', () => {
    expect(alive(false, 0.01)).toBeLessThanOrEqual(1);
    // 20 a second living 1.5 s: about 30 alive in the steady state.
    expect(alive(true, 0.01)).toBeGreaterThan(20);
    expect(Math.abs(alive(true, 0.01) - alive(false, 2.5))).toBeLessThanOrEqual(6);
  });
});
describe('the rules of the runtime (review K3b M1)', () => {
  const place = { at: [0, 0, 0] as [number, number, number], yaw: 0, scale: 1 };
  const make = (data: EffectData, o: Partial<{ run: string; seed: number; scale: number; fit: number }> = {}): EffectInstance =>
    new EffectInstance(new EffectDef('t', data, () => null), {
      run: o.run, seed: o.seed ?? 3, place: { ...place, scale: o.scale ?? 1, ...(o.fit === undefined ? {} : { fit: o.fit }) },
    });

  it('the simulation speed divides every lifetime and the start delay', () => {
    const data = effect([system({ playAt: 0.25, main: { ...system().main, simSpeed: 1.5, delay: C(0.3) } })]);
    const inst = make(data);
    const p = inst.parts[0];
    if (!p) throw new Error('no system');
    expect(p.b.born[0]).toBeCloseTo(0.25 + 0.3 / 1.5, 12);
    const last = Math.max(...Array.from(p.b.born, (b, i) => b + (p.b.life[i] as number) / 1.5));
    expect(inst.until).toBeCloseTo(last, 12);
    expect(inst.count(last - 1e-3)).toBeGreaterThan(0);
    expect(inst.count(last + 1e-6)).toBe(0);
  });

  it('a variant plays its own timing; a system without its own pose there keeps the default one', () => {
    const data: EffectData = {
      ...effect([system(), system({ path: 'Root/Two', playAt: null, end: null })]),
      variants: { v: { length: 2, systems: [{ playAt: null, end: null }, { playAt: 0.5, end: 2 }] } },
    };
    expect(make(data).parts.map((p) => p !== null)).toEqual([true, false]);
    const v = make(data, { run: 'v' });
    expect(v.parts.map((p) => p !== null)).toEqual([false, true]);
    expect(v.parts[1]?.b.born[0]).toBe(0.5);
    expect(v.parts[1]?.tm.xf).toBe(data.systems[1]?.xf);
  });

  it('a death sub-emitter is born where and when its parent dies', () => {
    const data = effect([
      system({ count: 4, main: { ...system().main, lifetime: C(0.5), gravity: C(0) }, subs: [{ sys: 1, type: 2, p: 1 }] }),
      system({ path: 'Root/Dust', subOnly: true, playAt: null, count: 1, shape: { ...(system().shape as NonNullable<SystemData['shape']>), radius: 0 },
        main: { ...system().main, speed: C(0), gravity: C(0), lifetime: C(1) } }),
    ]);
    const inst = make(data);
    const child = inst.parts[1];
    if (!child) throw new Error('no child');
    expect(child.b.n).toBe(4);
    for (let i = 0; i < 4; i++) {
      expect(child.b.born[i]).toBeCloseTo(0.5, 3);
      const parent = inst.particle(0, i, 0.5 - 1e-4);
      expect(parent).not.toBeNull();
      expect(child.b.p0[i * 3]).toBeCloseTo(parent?.x ?? NaN, 2);
      expect(child.b.p0[i * 3 + 1]).toBeCloseTo(parent?.y ?? NaN, 2);
    }
  });

  it('scaling local: the node’s own scale for speeds and forces alike, not the place (review m1)', () => {
    const data = effect([system({ scaling: 1, force: { x: C(1), y: C(0), z: C(0), world: true }, main: { ...system().main, gravity: C(0) } })]);
    const at = (d: EffectData, scale: number): number => make(d, { scale }).particle(0, 0, 0.4)?.x ?? NaN;
    expect(at(data, 0.92)).toBe(at(data, 1));
    const half: EffectData = { ...data, systems: [{ ...(data.systems[0] as SystemData), t: 1, xf: { p: [0, 0, 0], q: [0, 0, 0, 1], s: [1, 1, 1] } }],
      transforms: [...data.transforms, { p: [0, 0, 0], q: [0, 0, 0, 1], s: [0.5, 0.5, 0.5] }] };
    const full: EffectData = { ...half, transforms: [...data.transforms, { p: [0, 0, 0], q: [0, 0, 0, 1], s: [1, 1, 1] }] };
    expect(at(half, 1)).toBeCloseTo(at(full, 1) / 2, 9);
  });

  it('`fit` draws the whole effect smaller about its root (the shield at 0.73)', () => {
    const data = effect([system()]);
    const a = make(data).particle(0, 0, 0.3), b = make(data, { fit: 0.73 }).particle(0, 0, 0.3);
    expect(b?.x).toBeCloseTo((a?.x ?? NaN) * 0.73, 9);
    expect(b?.y).toBeCloseTo((a?.y ?? NaN) * 0.73, 9);
  });
});

describe('systems drawn as the recording shows them (SEEN_AS; P4i, review P4i m1)', () => {
  const sparks = system({ path: 'Card_Play_Hero_EndGame_Lose_Impact/FX_Sparks2_new', count: 50 });
  const flare = system({ path: 'Card_Play_Hero_EndGame_Lose_Impact/FX_FlareBurst1', count: 3 });

  it("a knock-out's sparks: a fifth of the bursts, pale yellow in a material of their own; the shared document unchanged", () => {
    const source = effect([sparks, flare]);
    const copy = JSON.stringify(source);
    const def = new EffectDef('hero.death', source, () => null);
    const [s, f] = def.data.systems;
    expect(num(s?.emission?.bursts[0]?.count.s ?? NaN)).toBeCloseTo(50 * 0.2, 6);
    expect(f?.emission?.bursts[0]?.count.s).toBe(3);
    const mat = def.data.materials[s?.render.mat ?? -1];
    expect(s?.render.mat).not.toBe(0);
    expect(mat?.tint).toEqual([1, 0.93, 0.72, 1]);
    expect(def.data.materials[f?.render.mat ?? -1]).toBe(MATERIAL);
    expect(JSON.stringify(source)).toBe(copy);
    // Another effect's system of the same name is its data.
    expect(new EffectDef('impact', effect([sparks]), () => null).data.systems[0]).toBe(sparks);
  });

  it("the stars of the heroes not picked white, not their material's yellow (QA P4k Q5); both sparks at _ColorMul 2 (P4m)", () => {
    const stars = system({ path: 'Card_Play_Hero_Death/FX_Debris_frame1/FX_Sparks1' });
    const blue = system({ path: 'Card_Play_Hero_Death/FX_Debris_frame1/FX_Sparks2' });
    const frame = system({ path: 'Card_Play_Hero_Death/FX_Debris_frame1' });
    const def = new EffectDef('hero.choice.out', effect([stars, blue, frame]), () => null);
    const mat = (k: number): MaterialData | null => def.data.materials[def.data.systems[k]?.render.mat ?? -1] ?? null;
    expect(mat(0)?.tint).toEqual([1, 1, 1, 1]);
    expect([mulOf(mat(0)), mulOf(mat(1))]).toEqual([2 * mulOf(MATERIAL), 2 * mulOf(MATERIAL)]);
    expect(mat(1)?.tint).toEqual(MATERIAL.tint);
    // The frame's debris as their data.
    expect(def.data.systems[2]).toBe(frame);
  });

  it("a hero's hit of 5-14: its flash ×FLASH_SIZE of the data, the hit's other systems as they are (QA P4i Q2)", () => {
    // Calibrated by the video (P4j): the white core of 231.95 / 545.57 / 879.75 at its peak; P4i's 2.3 was ≈5× it.
    const FLASH_SIZE = 1.3;
    const flash = system({ path: 'Card_Play_Hero_Impact_Default/FX_Flare1_new' });
    const debris = system({ path: 'Card_Play_Hero_Impact_Default/FX_Debris1_new' });
    const def = new EffectDef('hero.impact', effect([flash, debris]), () => null);
    const sizes = (s: SystemData | undefined): number[] => (s?.main.size ?? []).flatMap((c) => [num(c.s), num(c.n)]);
    expect(sizes(def.data.systems[0])).toEqual(sizes(flash).map((v) => v * FLASH_SIZE));
    expect(def.data.systems[1]).toBe(debris);
    // The other tiers of a hero's hit keep their data.
    expect(new EffectDef('hero.impact.small', effect([flash]), () => null).data.systems[0]).toBe(flash);
  });

  it('a hero\'s hit of 5-14, deadly or not, starts a frame before its impact: the flash shows in the frame of the hit (QA P4i Q2)', () => {
    const fight = (hero: string, end: string[]): { effect: string; start: number; impact: number } => {
      const replay = synthetic([hero, 'T 1 10', 'F 1 20', 'E 6 O PLAY 0 BG20_HERO_102 HERO HEALTH=30',
        'E 7 O PLAY 1 BG26_146 MINION ATK=3 HEALTH=3 TECH_LEVEL=1', ...end, 'X 7', 'X 6', 'T 2 60']);
      const steps = new StepScenes(replay);
      const i = replay.steps.findIndex((s) => s.frame.kind === 'CombatEnd');
      const tl = steps.timeline(i);
      const hit = fxEvents(tl, replay.steps[i] as BgStep, i).find((e) => e.effect.startsWith('hero.impact'));
      return { effect: hit?.effect ?? '', start: hit?.start ?? NaN, impact: tl.impact ?? NaN };
    };
    const ours = 'E 1 L PLAY 0 TB_BaconShop_HERO_01 HERO HEALTH=30';
    const living = fight(ours, ['f LOSS 8 0', 'V 1 DAMAGE 8']);
    const deadly = fight(`${ours} DAMAGE=25`, ['f LOSS 8 0', 'V 1 DAMAGE 33', 'Y 1']);
    for (const hit of [living, deadly]) {
      expect(hit.effect).toBe('hero.impact');
      expect(hit.start).toBeCloseTo(hit.impact - 1000 / 60, 6);
    }
    // A hit of 1-4 keeps its time (not measured against the video).
    const small = fight(ours, ['f LOSS 3 0', 'V 1 DAMAGE 3']);
    expect(small.effect).toBe('hero.impact.small');
    expect(small.start).toBe(small.impact);
  });
});

describe('the frame: budget and LOD (review K3b M1)', () => {
  const assets = { texture: () => null, geometry: () => null };
  const rows = (world: ParticleWorld, name: string): number => {
    let n = 0;
    for (const m of world.group.children) {
      if (m instanceof THREE.Mesh && m.name === name && m.geometry instanceof THREE.InstancedBufferGeometry) n += m.geometry.instanceCount;
    }
    return n;
  };

  it('at most 3000 particles; the rest is counted as left out', () => {
    const def = new EffectDef('big', effect([system({ count: 400, main: { ...system().main, lifetime: C(5) } })]), () => null);
    const list = Array.from({ length: 10 }, (_, k) => ({ inst: new EffectInstance(def, { seed: k + 1, place: { at: [0, 0, 0], yaw: 0, scale: 1 } }), t: 0.1 }));
    const world = new ParticleWorld(assets);
    world.frame(list, list.length, false);
    expect(world.stats.particles).toBe(PARTICLE_BUDGET);
    expect(world.stats.dropped).toBe(4000 - PARTICLE_BUDGET);
  });

  it('past LOD_INSTANCES effects at x4 the impacts’ pebbles are left out, the rest drawn; not at x1', () => {
    const def = new EffectDef('impact.test', effect([system({ path: 'R/FX_Debris1_new', count: 5 }), system({ path: 'R/FX_Flare1_new', count: 5 })]), () => null);
    const list = Array.from({ length: 9 }, (_, k) => ({ inst: new EffectInstance(def, { seed: k + 1, place: { at: [0, 0, 0], yaw: 0, scale: 1 } }), t: 0.1 }));
    const world = new ParticleWorld(assets);
    world.frame(list, list.length, true);
    expect(rows(world, 'impact.test#0')).toBe(0);
    expect(rows(world, 'impact.test#1')).toBe(45);
    world.frame(list, list.length, false);
    expect(rows(world, 'impact.test#0')).toBe(45);
    world.frame(list, LOD_INSTANCES, true);
    expect(rows(world, 'impact.test#0')).toBe(5 * LOD_INSTANCES);
  });
});

describe('blending of the client’s particle shaders (37.2)', () => {
  const mat = (shader: string, src: string, dst: string, extra: Partial<MaterialData> = {}): MaterialData => ({ ...MATERIAL, shader, src, dst, ...extra });
  it('by the blend factors and the shader’s rule', () => {
    expect(blendOf(mat('Hero/Particle/Particle Additive', 'SrcAlpha', 'One')).rule).toBe(0);
    expect(blendOf(mat('Hero/Particle/Particle Multiply', 'Zero', 'SrcColor')).rule).toBe(2);
    expect(blendOf(mat('Custom/Card/SelfIlluminDiffuse', 'One', 'Zero'))).toMatchObject({ rule: 5, opaque: true });
    expect(blendOf(mat('Legacy Shaders/Particles/Alpha Blended Premultiply', 'One', 'OneMinusSrcAlpha')).rule).toBe(6);
    // ae366fa: the burst at the hero's gem, black squares without it.
    expect(blendOf(mat('Hero/AddMultiply/AddMultiply', 'One', 'OneMinusSrcAlpha')).rule).toBe(7);
    // The Fatigue card's smoke, whatever factors its puffs' own material had.
    // The mist of breaking ice: its texture is black round the puff and has no alpha (49).
    const mist = mat('Hero/Particle/Particles_Transparent_ColorAsAlpha', 'SrcAlpha', 'OneMinusSrcAlpha', { colorProp: '_TintColor', mulFrom: 'intensity', mul: 1 });
    expect(blendOf(mist).rule).toBe(9);
    expect(mulOf(mist)).toBe(1);
    // Its formula counts the colour twice, the alpha once (`GenFX_SoftGlow_Trans`: white, 0.502).
    const tint = (): number[] => (particleMaterial({ ...mist, tint: [1, 1, 1, 0.502] }, null, { mode: 0, align: 0, maxSize: 0 }).uniforms.uTint?.value as THREE.Vector4).toArray();
    expect(tint()).toEqual([1, 1, 1, 0.502]);
    readFormulas({ shaders: { [mist.shader]: { formula: {} } } });
    expect(tint()).toEqual([2, 2, 2, 0.502]);
    readFormulas(null);
    expect(blendOf(mat('Custom/FX/FX_SneakySmoke', 'SrcAlpha', 'One'))).toMatchObject({ rule: 8, opaque: false, dst: THREE.OneMinusSrcAlphaFactor });
  });

  it('Fatigue\'s death smoke is drawn dark as the client\'s window, not as its white puffs', () => {
    const puff = (name: string): SystemData => system({ path: `Root/${name}` });
    const def = new EffectDef('std.fatigue.death', effect([puff('SneakySmokeStart'), puff('SneakySmokeBurst'), puff('Other')]), () => null);
    const [start, burst, other] = def.data.systems.map((s) => def.data.materials[s.render.mat]);
    for (const m of [start, burst]) {
      expect(m?.shader).toBe('Custom/FX/FX_SneakySmoke');
      expect(m?.tint).toEqual([0.176, 0.157, 0.176, 1]);
      expect(blendOf(m ?? null).rule).toBe(8);
    }
    expect(other).toBe(MATERIAL);
    // The spiral that darkens the window's texture is not drawn over the table.
    const drawn = new EffectDef('std.fatigue.death', effect([puff('SneakySmokeStart'), puff('SneakySmokeStart2')]), () => null).drawn;
    expect(drawn).toEqual([true, false]);
    // Another effect's systems of the same names keep their own material.
    const elsewhere = new EffectDef('std.hero.fatigue', effect([puff('SneakySmokeStart')]), () => null);
    expect(elsewhere.data.materials[elsewhere.data.systems[0]?.render.mat ?? -1]).toBe(MATERIAL);
  });

  it("the smoke's puffs are shaded by their own picture and never cover at once: billows and a soft edge", () => {
    const frag = particleMaterial(mat('Custom/FX/FX_SneakySmoke', 'SrcAlpha', 'One'), null, { mode: 2, align: 0, maxSize: 0 }).fragmentShader;
    const [fold, billow] = ['FOLD', 'BILLOW'].map((k) => Number(new RegExp(`#define SMOKE_${k} ([\\d.]+)`).exec(frag)?.[1])) as [number, number];
    expect(fold).toBeLessThan(1);
    expect(billow).toBeGreaterThan(1);
    const rule = frag.slice(frag.indexOf('if (uBlend == 8)'), frag.indexOf('if (uBlend == 9)'));
    expect(rule).toContain('mix(SMOKE_FOLD, SMOKE_BILLOW, light)');
    expect(rule).toContain('1.0 - exp(-');
  });

  it('Particles_Transparent by its formula: _Intensity on the colour, _Alpha on the alpha, the table\'s ambient light', () => {
    const skull = mat('Hero/Particle/Particles_Transparent', 'SrcAlpha', 'OneMinusSrcAlpha', { id: 'skull', colorProp: '_TintColor', mulFrom: 'intensity', mul: 1.5, tint: [0.5, 0.5, 0.5, 0.4] });
    const pool = new Map([['skull', { floats: { _Alpha: 0.75, _LightingBlend: 0.8, _Intensity: 1.5 } }], ['other', { floats: { _Alpha: 0.1 } }]]);
    const other = mat('Hero/Particle/Particle Additive', 'SrcAlpha', 'One', { id: 'other' });
    const plain = { ...skull, id: 'plain' };
    const [lit, same, none] = withPool({ ...effect([]), materials: [skull, other, plain] }, pool).materials;
    expect(lit).toMatchObject({ alpha: 0.75, lit: 0.8 });
    expect([same, none]).toEqual([other, plain]);
    const drawn = (m: MaterialData | undefined): unknown[] => {
      const { uTint, uMul, uLit, ambient } = particleMaterial(m ?? null, null, { mode: 0, align: 0, maxSize: 0 }).uniforms;
      expect(ambient).toBe(shared.ambient);
      return [(uTint?.value as THREE.Vector4).toArray(), uMul?.value, uLit?.value];
    };
    // An older pack: the intensity on both, no light.
    expect(drawn(lit)).toEqual([[0.5, 0.5, 0.5, 0.4], 3, 0]);
    readFormulas({ shaders: { [skull.shader]: { formula: {} } } });
    expect(drawn(lit)).toEqual([[0.75, 0.75, 0.75, expect.closeTo(0.3)], 2, 0.8]);
    expect(drawn(none)).toEqual([[0.75, 0.75, 0.75, 0.4], 2, 0]);
    expect(drawn(other)[2]).toBe(0);
    readFormulas(null);
  });

  it('a legacy _TintColor of Particles_Transparent counts twice (the purchase’s coins, QA K3b Q4)', () => {
    expect(mulOf(mat('Hero/Particle/Particles_Transparent', 'SrcAlpha', 'OneMinusSrcAlpha', { colorProp: '_TintColor', mulFrom: 'intensity', mul: 1 }))).toBe(2);
    expect(mulOf(mat('Hero/Particle/Particle Additive', 'SrcAlpha', 'One', { colorProp: '_Color', mulFrom: 'none', mul: 1 }))).toBe(1);
    expect(mulOf(mat('Hero/Additive/Additive', 'SrcAlpha', 'One', { colorProp: '_TintColor', mulFrom: 'tintColor', mul: 2 }))).toBe(2);
  });
});

describe('the snapshot rule in the playback (fxClock, runFrom)', () => {
  const replay = fixtureReplay('battlegrounds-steps');
  const steps = new StepScenes(replay);
  const i = replay.steps.findIndex((s) => s.frame.kind === 'Attack');

  it('none in a still step; a step played on carries from the first step of its run, one started from a snapshot does not', () => {
    let now = 0;
    const p = new Playback(steps, false, () => now);
    void p.show(i, false, 1);
    expect(p.fxClock).toBeNull();
    void p.show(i, true, 1);
    p.tick((now += 10));
    expect(p.fxClock).toMatchObject({ step: i, from: i });
    p.tick((now += steps.duration(i)));
    // The frame it ends in: its last moment (P4o), the next step played right on from it.
    expect(p.fxClock).toMatchObject({ step: i, t: steps.duration(i) - LAST_MS, from: i });
    void p.show(i + 1, true, 1);
    p.tick((now += 10));
    expect(p.fxClock).toMatchObject({ step: i + 1, from: i });
    p.seek(i + 1, 100);
    expect(p.fxClock).toBeNull();
    void p.show(i + 2, true, 1);
    p.tick((now += 10));
    expect(p.fxClock?.from).toBe(i + 2);
    p.setReducedMotion(true);
    expect(p.fxClock).toBeNull();
  });
});

describe('the lane: combat end, the second queue, what is loaded', () => {
  it('the end of round: one effect per survivor of the winner, its tier the run, the hero hit at the last burst', () => {
    let seen = 0;
    for (const name of games) {
      const replay = fixtureReplay(name);
      const steps = new StepScenes(replay);
      replay.steps.forEach((s, i) => {
        const tl = steps.timeline(i);
        if (s.frame.kind !== 'CombatEnd' || tl.impact === null) return;
        const stars = fxEvents(tl, s, i).filter((e) => e.effect === 'end.round.hero');
        const hitter = s.frame.result === 'WIN' ? 'L' : 'O';
        const survivors = Object.values(tl.prev.objects).filter((o) => o.kind === 'minion' && o.side === hitter).sort((x, y) => x.x - y.x);
        expect(stars.map((e) => e.key)).toEqual(survivors.map((o) => o.key));
        stars.forEach((e, k) => {
          const o = survivors[k];
          expect(e.run ?? '1').toBe(hitter === 'O' ? 'opponent' : String(Math.min(Math.max(o?.tier ?? 1, 1), 7)));
          expect(e.start).toBe(k * VIDEO.starsStagger);
          expect(e.warp?.(STARS_FSM.leave / 1000 - 0.95)).toBeCloseTo(0.6 + 1.3 * ((STARS_FSM.leave / 1000 - 0.95 - 0.6) / 0.35), 9);
        });
        // The hero rises at the last burst, still in its place (QA K3b Q9).
        expect(tl.impact).toBe(starsBurstAt(survivors.length) + VIDEO.burstFade + PART.heroImpact);
        seen++;
      });
    }
    expect(seen).toBeGreaterThan(0);
  });

  it('a survivor of tier 3 brings three stars (the run of its tier)', () => {
    const replay = synthetic([
      'E 1 L PLAY 0 TB_BaconShop_HERO_01 HERO HEALTH=30', 'T 1 10', 'F 1 20', 'E 6 O PLAY 0 BG20_HERO_102 HERO HEALTH=30',
      'E 7 L PLAY 1 BG26_146 MINION ATK=3 HEALTH=3 TECH_LEVEL=3', 'f WIN 0 4', 'V 6 DAMAGE 4', 'X 7', 'X 6', 'T 2 60',
    ]);
    const steps = new StepScenes(replay);
    const i = replay.steps.findIndex((st) => st.frame.kind === 'CombatEnd');
    const stars = fxEvents(steps.timeline(i), replay.steps[i] as BgStep, i).filter((e) => e.effect === 'end.round.hero');
    expect(stars.map((e) => [e.key, e.run])).toEqual([['c7', '3']]);
  });

  it('a knocked-out hero cracks only when it dies at the end of the fight (`f`, then `V DAMAGE`, `Y`; review P4h M1)', () => {
    const fight = (taken: number): FxEvent[] => {
      const replay = synthetic([
        'E 1 L PLAY 0 TB_BaconShop_HERO_01 HERO HEALTH=30 DAMAGE=25', 'T 1 10', 'F 1 20',
        'E 6 O PLAY 0 BG20_HERO_102 HERO HEALTH=30', 'E 7 O PLAY 1 BG26_146 MINION ATK=3 HEALTH=3 TECH_LEVEL=1',
        `f LOSS ${String(taken)} 0`, `V 1 DAMAGE ${String(25 + taken)}`, ...(taken >= 5 ? ['Y 1'] : []), 'X 7', 'X 6', 'T 2 60',
      ]);
      const steps = new StepScenes(replay);
      const i = replay.steps.findIndex((st) => st.frame.kind === 'CombatEnd');
      return [...fxEvents(steps.timeline(i), replay.steps[i] as BgStep, i)];
    };
    expect(fight(5).some((e) => e.effect === 'hero.death')).toBe(true);
    expect(fight(4).some((e) => e.effect === 'hero.death')).toBe(false);
  });

  it('the second queue: coins of a purchase, a sale, a trigger', () => {
    const seen = new Set<string>();
    for (const name of games) {
      const replay = fixtureReplay(name);
      const steps = new StepScenes(replay);
      replay.steps.forEach((s, i) => {
        const tl = steps.timeline(i);
        const events = fxEvents(tl, s, i);
        const has = (effect: string): boolean => events.some((e) => e.effect === effect);
        const k = s.frame.kind;
        if (k === 'Buy') { expect(has('coins.buy'), `${name} ${String(i)}`).toBe(true); seen.add(k); }
        if (k === 'Sell' && s.frame.actor) { expect(has('sell')).toBe(true); seen.add(k); }
        if (k === 'Trigger' && s.frame.actor) { expect(has('trigger')).toBe(true); seen.add(k); }
        for (const e of events) if (e.effect === 'buff') expect(e.stopAt).toBe(1.2);
      });
    }
    expect([...seen].sort()).toEqual(['Buy', 'Sell', 'Trigger']);
  });

  it("a purchase's coin leaves our hero once the card is in the hand, its burst at Bob 0.23 s later (P4i; review P4i m1)", () => {
    const replay = fixtureReplay('battlegrounds-steps');
    const steps = new StepScenes(replay);
    const i = replay.steps.findIndex((s) => s.frame.kind === 'Buy');
    const coin = fxEvents(steps.timeline(i), replay.steps[i] as BgStep, i).find((e) => e.effect === 'coins.buy');
    // `Bacon_Purchase_AE_CoinThrow` throws its coin 0.35 s into `Coin Toss`; the recording's card is in the hand in
    // 2098-2102, the burst at Bob in 2114 (QA P4h).
    expect(PART.buyCoin).toBe(197);
    expect(coin?.start).toBe(PART.buyFlight + PART.buyCoin - 350);
  });

  it('a venom used up in the attack still loads its bottle (QA K3b Q1)', () => {
    const replay = synthetic([
      'E 1 L PLAY 0 TB_BaconShop_HERO_01 HERO HEALTH=30', 'T 1 10', 'F 1 20', 'E 2 O PLAY 0 BG20_HERO_102 HERO HEALTH=30',
      'E 4 O PLAY 1 BG26_146 MINION ATK=4 HEALTH=3 TECH_LEVEL=1 VENOMOUS=1', 'E 7 L PLAY 1 BGS_061 MINION ATK=2 HEALTH=5 TECH_LEVEL=1',
      'M ATTACK 4 7', 'V 4 VENOMOUS 0', 'V 4 ATK 5', 'V 7 DAMAGE 4',
    ]);
    const need = neededEffects(replay);
    expect(need.has('poison.bottle')).toBe(true);
    expect(need.has('impact.small')).toBe(true);
    expect(need.has('impact')).toBe(true);
  });
});

describe('the last round of QA K3b (Q9-Q11, m10-m13)', () => {
  const lossWithout = (ours: boolean): string[] => [
    ...(ours ? ['E 1 L PLAY 0 TB_BaconShop_HERO_01 HERO HEALTH=30'] : []), 'T 1 10', 'F 1 20',
    'E 6 O PLAY 0 BG20_HERO_102 HERO HEALTH=30', 'E 7 O PLAY 1 BG26_146 MINION ATK=3 HEALTH=3 TECH_LEVEL=1',
    'f LOSS 5 0', ...(ours ? ['V 1 DAMAGE 5'] : []), 'X 7', 'X 6', 'T 2 60',
  ];
  const end = (steps: StepScenes): number => steps.replay.steps.findIndex((st) => st.frame.kind === 'CombatEnd');

  it('a combat end waits for the stars only with both heroes and with particles (Q2, m13)', () => {
    const both = new StepScenes(synthetic(lossWithout(true)));
    expect(both.timeline(end(both)).duration).toBeGreaterThan(KIND_MS.CombatEnd + PAUSE);
    const alone = new StepScenes(synthetic(lossWithout(false)));
    expect(alone.timeline(end(alone)).duration).toBe(KIND_MS.CombatEnd + PAUSE);
    const plain = new StepScenes(synthetic(lossWithout(true)), undefined, false);
    expect(plain.timeline(end(plain)).duration).toBe(KIND_MS.CombatEnd + PAUSE);
    expect(plain.timeline(end(plain)).impact).toBe(PART.heroImpact);
  });

  it('a failure of the particles nobody heard yet reaches the first subscriber (m13)', async () => {
    const events = new SceneEvents();
    events.emit('missing-art', 'particles: late');
    events.emit('missing-art', 'CARD_1');
    const heard: string[] = [];
    events.on('missing-art', (d) => { heard.push(d); });
    await Promise.resolve();
    expect(heard).toEqual(['particles: late']);
  });

  it('a summon’s dust lands with its card: the clock runs to 0.983 s while the card lands (Q10)', () => {
    const replay = fixtureReplay('battlegrounds-steps');
    const steps = new StepScenes(replay);
    let seen = 0;
    replay.steps.forEach((s, i) => {
      for (const e of fxEvents(steps.timeline(i), s, i)) {
        if (!e.effect.startsWith('summon') || !e.warp) continue;
        if (e.effect === 'summon' && s.frame.kind !== 'Play') expect(e.warp(CLIENT.spawn / 1000)).toBeCloseTo(0.983, 9);
        expect(e.warp(5)).toBeGreaterThan(5);
        seen++;
      }
    });
    expect(seen).toBeGreaterThan(0);
  });

  it('the second queue on a synthetic game: freeze and frozen, a trigger, taunt and windfury gained, a reborn', () => {
    const replay = synthetic([
      'E 1 L PLAY 0 TB_BaconShop_HERO_01 HERO HEALTH=30', 'T 1 10',
      'E 3 B PLAY 1 BG26_146 MINION ATK=3 HEALTH=3 TECH_LEVEL=1', 'E 4 B PLAY 2 BG26_146 MINION ATK=3 HEALTH=3 TECH_LEVEL=1',
      'E 7 L PLAY 1 BG26_146 MINION ATK=3 HEALTH=3 TECH_LEVEL=1',
      'M FREEZE - -', 'V 3 FROZEN 1', 'V 4 FROZEN 1',
      'M TRIGGER 7 -', 'V 7 TAUNT 1', 'V 7 WINDFURY 1',
      'F 1 20', 'E 6 O PLAY 0 BG20_HERO_102 HERO HEALTH=30', 'E 8 O PLAY 1 BG26_146 MINION ATK=3 HEALTH=3 REBORN=1 TECH_LEVEL=1',
      'M ATTACK 7 8', 'V 8 DAMAGE 3', 'V 7 DAMAGE 3', 'M DEATHS - -', 'Y 8', 'Y 7',
      'E 9 O PLAY 1 BG26_146 MINION ATK=3 HEALTH=1 TECH_LEVEL=1',
      'f TIE 0 0', 'X 9', 'X 6', 'T 2 60',
    ]);
    const steps = new StepScenes(replay);
    const of = (kind: string): [string, string][] => {
      const i = replay.steps.findIndex((st) => st.frame.kind === kind);
      return fxEvents(steps.timeline(i), replay.steps[i] as BgStep, i).map((e) => [e.effect, e.key]);
    };
    expect(of('Freeze')).toEqual(expect.arrayContaining([['freeze', ''], ['frozen', 'c3'], ['frozen', 'c4']]));
    expect(of('Trigger')).toEqual(expect.arrayContaining([['trigger', 'c7'], ['taunt', 'c7'], ['windfury.burst', 'c7']]));
    expect(of('Deaths')).toEqual(expect.arrayContaining([['death', 'c8'], ['death', 'c7'], ['reborn', 'c9'], ['summon.opponent', 'c9']]));
  });

  it('a triple at the start of a turn comes together over the tavern, once the table has turned (QA K3b Q11)', () => {
    const replay = synthetic([
      'E 1 L PLAY 0 TB_BaconShop_HERO_01 HERO HEALTH=30', 'T 1 10', 'F 1 20', 'E 6 O PLAY 0 BG20_HERO_102 HERO HEALTH=30',
      'f TIE 0 0', 'X 6', 'T 2 60', 'E 30 L HAND 0 BG26_146_G MINION ATK=6 HEALTH=6 PREMIUM=1 TECH_LEVEL=1',
    ]);
    const steps = new StepScenes(replay);
    const i = replay.steps.findIndex((st) => st.frame.kind === 'TurnStart' && st.frame.turn === 2);
    const tl = steps.timeline(i);
    const triple = fxEvents(tl, replay.steps[i] as BgStep, i).filter((e) => e.effect === 'triple.merge');
    expect(triple.map((e) => [e.key, e.run, e.board])).toEqual([['c30', 'hand', 'tavern']]);
    expect(triple[0]?.start).toBe(boardTurnAt(tl));
    expect(boardTurnAt(tl)).toBeGreaterThan(0);
  });

  it('Bob’s new row lands without particles, as in the recording (QA K3b m16)', () => {
    const replay = fixtureReplay('battlegrounds-steps');
    const steps = new StepScenes(replay);
    let rows = 0;
    replay.steps.forEach((s, i) => {
      if (s.frame.kind !== 'Refresh' && s.frame.kind !== 'TurnStart') return;
      const offers = new Set(Object.values(steps.snapshot(i).objects).filter((o) => o.side === 'B').map((o) => o.key));
      expect(fxEvents(steps.timeline(i), s, i).filter((e) => offers.has(e.key))).toEqual([]);
      rows += offers.size > 0 ? 1 : 0;
    });
    expect(rows).toBeGreaterThan(0);
  });

  it('the end of round’s effects end as the winner’s hero rises from its gem (QA K3b m15)', () => {
    const steps = new StepScenes(synthetic(lossWithout(true)));
    const i = end(steps);
    const tl = steps.timeline(i);
    const stars = fxEvents(tl, steps.replay.steps[i] as BgStep, i).filter((e) => e.effect === 'end.round.hero');
    expect(stars.length).toBe(1);
    const rise = Math.min(...tl.tracks.filter((tr) => tr.key === 'c6' && tr.lane === 'windup').map((tr) => tr.start));
    expect(rise).toBe(starsBurstAt(1) + VIDEO.burstFade);
    expect(stars[0]?.until).toBe(rise);
  });

  it('a triple on a hand card and the burst at the hero’s gem draw over the hand (Q8)', () => {
    const world = new ParticleWorld({ texture: () => null, geometry: () => null });
    for (const key of ['triple.merge', 'death']) world.warm(new EffectDef(key, effect([system()]), () => null));
    const order = (name: string): number => world.group.children.find((m) => m.name === name)?.renderOrder ?? 0;
    expect(order('triple.merge#0')).toBeGreaterThan(3_600_000);
    expect(order('death#0')).toBeLessThan(3_600_000);
  });
});

describe('the heroes not picked break up after Confirm (`hero.choice.out`, P2i; recording 7.85-8.2; P4k)', () => {
  const lines = ['C HERO - BG22_HERO_305,TB_BaconShop_HERO_01,BG20_HERO_102', 'c TB_BaconShop_HERO_01',
    'E 1 L PLAY 0 TB_BaconShop_HERO_01 HERO HEALTH=30', 'T 1 10'];

  it('one on each hero not picked, where it stood, 0.25 s into the step after the choice; none on the picked one', () => {
    const replay = synthetic(lines);
    const steps = new StepScenes(replay);
    const out = fxEvents(steps.timeline(1), replay.steps[1] as BgStep, 1).filter((e) => e.effect === 'hero.choice.out');
    expect(out.map((e) => e.key).sort()).toEqual(['screen:hero:0', 'screen:hero:2']);
    for (const e of out) {
      const o = steps.snapshot(0).objects[e.key] as Obj;
      expect(e.start).toBe(250);
      expect(e.place.at).toEqual([o.x, o.y, o.z]);
    }
    expect(fxEvents(steps.timeline(0), replay.steps[0] as BgStep, 0).some((e) => e.effect === 'hero.choice.out')).toBe(false);
  });

  it('loaded for a hero choice of several heroes only', () => {
    expect(neededEffects(synthetic(lines)).has('hero.choice.out')).toBe(true);
    expect(neededEffects(synthetic(['C HERO - TB_BaconShop_HERO_01', 'c TB_BaconShop_HERO_01', 'T 1 10'])).has('hero.choice.out')).toBe(false);
    expect(neededEffects(fixtureReplay('battlegrounds-5th')).has('hero.choice.out')).toBe(false);
  });

  it('drawn over the dark of the hero choice (9 000 000), under its cards (10 000 000)', () => {
    const world = new ParticleWorld({ texture: () => null, geometry: () => null });
    world.warm(new EffectDef('hero.choice.out', effect([system()]), () => null));
    const order = world.group.children.find((m) => m.name === 'hero.choice.out#0')?.renderOrder ?? 0;
    expect(order).toBeGreaterThan(9_000_000);
    expect(order).toBeLessThan(10_000_000);
  });
});

describe('systems the recording does not show (NOT_SEEN; QA P4i "yellow haze", P4k)', () => {
  it("a hero's hit of 5-14 without its big soft orange motes: the flare, spike, streaks and debris stay", () => {
    const paths = ['FX_Ally_Attack_Impact_PREFAB/FX_Debris1_new', 'FX_Ally_Attack_Impact_PREFAB/FX_Debris1_new/FX_Sparks2_new',
      'FX_Ally_Attack_Impact_PREFAB/FX_Debris1_new/FX_Sparks1_new', 'FX_Ally_Attack_Impact_PREFAB/FX_Debris1_new/FX_Flare1_new'];
    const def = new EffectDef('hero.impact', effect(paths.map((path) => system({ path }))), () => null);
    expect(def.drawn).toEqual([true, false, true, true]);
    // A minion's impact keeps them (its motes are not the hero's socket).
    expect(new EffectDef('impact', effect(paths.map((path) => system({ path }))), () => null).drawn).toEqual([true, true, true, true]);
  });

  it('uses the glass meshes without the gold and red tints over hero choice (QA P4k Q5)', () => {
    const paths = ['Card_Play_Hero_Death/FX_Debris_frame1', 'Card_Play_Hero_Death/FX_Debris_frame1/FX_Debris_Glass1',
      'Card_Play_Hero_Death/FX_Debris_frame1/FX_Debris_Glass2', 'Card_Play_Hero_Death/FX_Debris_frame1/FX_Sparks1'];
    const def = new EffectDef('hero.choice.out', effect(paths.map((path) => system({ path }))), () => null);
    expect(def.drawn).toEqual([true, true, true, true]);
    for (const s of def.data.systems.slice(1, 3)) {
      const tint = def.data.materials[s.render.mat]?.tint;
      expect(tint?.[2]).toBe(1);
      expect(tint?.[0]).toBeLessThan(1);
    }
  });

  it("a deathrattle's smoke without its skull (recording 15.6-16.8; QA P4k)", () => {
    const paths = ['Card_Play_Ally_DeathRattle_Death/GameObjectContainer/FX_Smoke', 'GameObjectContainer/FX_Smoke/FX_Skull', 'GameObjectContainer/FX_Smoke/FX_Smoke2'];
    expect(new EffectDef('deathrattle', effect(paths.map((path) => system({ path }))), () => null).drawn).toEqual([true, false, true]);
  });

  it("the frost nova's final wipe is not drawn on the table: it multiplies the wipe's render texture (P4m)", () => {
    const paths = ['Bacon_FreezeMinions_AE_OpponentSide/Root/ParticleRing', 'Bacon_FreezeMinions_AE_OpponentSide/Root/ParticleRing/SubEmitter',
      'Bacon_FreezeMinions_AE_OpponentSide/Root/Offscreen/ParticleFinalWipe'];
    expect(new EffectDef('freeze', effect(paths.map((path) => system({ path }))), () => null).drawn).toEqual([true, true, false]);
  });
});

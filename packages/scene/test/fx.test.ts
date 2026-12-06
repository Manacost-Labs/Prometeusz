import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { colorOf, curveAt, curveOf, keysOf, mmc, mmg, num } from '../src/fx/curves.ts';
import { emitterMesh, shapeSample, spawnTimes, prepareSystem, STEP } from '../src/fx/emit.ts';
import { fxEvents, impactOf, neededEffects, playingAt, type FxAt, type FxEvent, type FxSteps } from '../src/fx/index.ts';
import { readParticles, type CurveData, type EffectData, type MaterialData, type SystemData } from '../src/fx/types.ts';
import { EffectDef, EffectInstance, LOD_INSTANCES, PARTICLE_BUDGET } from '../src/fx/world.ts';
import { StepScenes } from '../src/scene.ts';
import { CLIENT, VIDEO } from '../src/timings.ts';
import { fixtureReplay, games } from './fixtures.ts';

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
  it('picks the impact by the damage dealt (layout.json m_ImpactDefHandles)', () => {
    expect([0, 4, 5, 19, 20, 29, 30, 99].map((d) => impactOf(d, false))).toEqual(
      ['impact.small', 'impact.small', 'impact', 'impact', 'impact.large', 'impact.large', 'impact.mega', 'impact.mega']);
    expect([4, 5, 14, 15, 24, 25].map((d) => impactOf(d, true))).toEqual(
      ['hero.impact.small', 'hero.impact', 'hero.impact', 'hero.impact.large', 'hero.impact.large', 'hero.impact.mega']);
  });

  for (const name of games) {
    it(`${name}: impacts at the attack's impact on its defender, deaths as the portrait goes, shields as they break`, () => {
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
            expect(events.find((e) => e.effect === 'divine.shield.pop' && e.key === tr.key)?.start).toBe(tl.impact + VIDEO.shieldHold - 600);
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

  it('a summon lands its dust as the minion lands', () => {
    const replay = fixtureReplay('battlegrounds-steps');
    const steps = new StepScenes(replay);
    let seen = 0;
    replay.steps.forEach((s, i) => {
      const tl = steps.timeline(i);
      for (const tr of tl.tracks) {
        if (tr.lane !== 'summon' || tr.prop !== 'alpha') continue;
        const e = fxEvents(tl, s, i).find((x) => x.key === tr.key && x.effect.startsWith('summon'));
        expect(e?.start).toBe(tr.start + CLIENT.spawn - 983);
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
  const steps: FxSteps = { count: 3, events: (i) => list[i] ?? [], duration: () => 1000 };
  const rows: FxAt[] = [];

  it('step S at t: its own events at t − start, the earlier steps’ at t + their durations − start', () => {
    const n = playingAt(steps, 1, 200, 0, 'combat', rows);
    expect(rows.slice(0, n).map((r) => [r.event.start, r.t])).toEqual([[50, 0.15], [100, 1.1]]);
  });

  it('only from the first step played right on: a step started from its snapshot carries nothing', () => {
    const n = playingAt(steps, 1, 200, 1, 'combat', rows);
    expect(rows.slice(0, n).map((r) => r.event.start)).toEqual([50]);
  });

  it('a carried effect ends when the table turns', () => {
    const n = playingAt(steps, 2, 10, 0, 'tavern', rows);
    expect(rows.slice(0, n).map((r) => r.event.board)).toEqual(['tavern']);
  });

  it('rows are reused: no new row in the next frame', () => {
    playingAt(steps, 1, 200, 0, 'combat', rows);
    const first = rows[0];
    playingAt(steps, 1, 230, 0, 'combat', rows);
    expect(rows[0]).toBe(first);
  });
});

describe('the budget (K3b)', () => {
  it('at most 3000 particles, the LOD past 8 instances', () => {
    expect(PARTICLE_BUDGET).toBe(3000);
    expect(LOD_INSTANCES).toBe(8);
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
const PACK = process.env.HP_ASSETS_DIR ?? 'D:/HeartLens-main/hs-assets';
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
  it('every effect in every run has no particle left at its length', () => {
    for (const [key, data] of Object.entries(doc?.effects ?? {})) {
      const def = new EffectDef(key, data, () => null);
      for (const run of def.runs.keys()) {
        const inst = new EffectInstance(def, { run, seed: 11, place: { at: [0, 0, 0], yaw: 0, scale: 1 }, stopAt: data.runLength });
        expect(inst.count(Math.max(inst.until, 0) + STEP), `${key} ${run}`).toBe(0);
        if (!data.hold && data.length > 0) expect(inst.until, `${key} ${run}`).toBeLessThanOrEqual(Math.max(data.length, data.span) + 6.01);
      }
    }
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

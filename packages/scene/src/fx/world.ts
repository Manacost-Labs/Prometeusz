// Effects of particles.json as instances on the table and their drawing: one instanced batch per (effect, system)
// shared by every instance of the effect. An instance is a pure function of (effect, run, seed, place, time): its
// births are worked out once, each particle's motion from its birth (simulate.ts). The frame writes the attributes of
// every live particle into preallocated arrays (no allocation per particle or per frame), within the particle budget.
import * as THREE from 'three';
import { maxOf, mmc, mmg, num } from './curves.ts';
import {
  births, prepareSystem, spawnTimes, startState, STEP, timingOf, type Births, type EmitterMesh, type Motion, type Sys,
  type Timing, type Vec3,
} from './emit.ts';
import { rotate } from '../layout.ts';
import { commonParticles, frameOf, particleMaterial, type ParticleLook } from './materials.ts';
import { advance, cache, ROW, sample, type Cache } from './simulate.ts';
import type { CurveData, EffectData, MaterialData, OpData, SystemData } from './types.ts';

/** At most this many particles are drawn in a frame (K3b budget). */
export const PARTICLE_BUDGET = 3000;
/**
 * More active instances than this at x4: the dust of sub-emitters and the impacts' pebbles are left out (LOD; 6, not 8:
 * the particles' CPU p95 at x4 with the CPU slowed x4 was 2.1-2.2 ms at 8).
 */
export const LOD_INSTANCES = 6;
/** A looping system nothing stops (a held effect) emits at most this long (s of the effect). */
export const HOLD_HORIZON = 6;

/** One run of an effect: the default, or a variant of its FSM. */
export interface Run {
  readonly name: string;
  readonly length: number;
  readonly timings: readonly Timing[];
}

/** Systems the LOD leaves out: dust born of other particles, and the pebbles and dust of impacts. */
function lodSystem(key: string, sys: Sys): boolean {
  const name = sys.data.path.slice(sys.data.path.lastIndexOf('/') + 1);
  if (sys.data.subOnly === true) return true;
  return key.includes('impact') && /Debris|Rock|Pebble|Dust|Dirt/i.test(name);
}

/**
 * Systems the recording does not show: a knocked-out hero (879.73-881.15) has its flare, a few sparks and the debris
 * of its frame and portrait, none of the dust wave, the glowing debris or the smoke left on the crater. A
 * hero's hit of 5-14 has its flare, spike and streaks, but none of the big soft orange motes that fall under the socket
 * for 2 s (`FX_Sparks2_new`: the table is clean from +300 at 231.95, 545.57 and 879.75; ours showed them +100..+765, QA
 * P4i "yellow haze"; P4k).
 */
const NOT_SEEN: Readonly<Record<string, RegExp>> = {
  'hero.death': /\/(FX_DustWave1_new|FX_Rubble1|FX_GlowDebris|FX_SmokeStay)$/,
  'hero.impact': /\/FX_Sparks2_new$/,
  // A deathrattle's death is a pink-red cloud of smoke: no skull (15.6-16.8: none in any frame; QA P4k: ours a big
  // white skull for about 1.6 s).
  deathrattle: /\/FX_Skull$/,
  // The frost nova's final wipe multiplies the wipe's render texture (it eats the frost ground there), not the table:
  // drawn on the table it left dark blots over Bob's row from +850 (61.75-61.85 show none; P4m, the freeze now holds
  // its wipe to 1 s). The surface's colour stands for it (`fx/offscreen.ts`, `RenderPlaneAlpha`).
  freeze: /\/Root\/Offscreen\/ParticleFinalWipe$/,
};

/** A system drawn as the recording shows it rather than as its data: its bursts' count, its size, its colour. */
interface Seen {
  readonly count?: number;
  readonly size?: number;
  readonly tint?: readonly [number, number, number, number];
  /** Its colour multiplier times this (the program's own, which the data leaves out). */
  readonly mul?: number;
  /** Drawn by this shader instead of its own (`fx/materials.ts` `blendOf`). */
  readonly shader?: string;
}

/**
 * The Fatigue card's smoke (`Card_Hand_Fatigue_Death`): the client draws its systems only into a texture
 * (`Render2Texture`: `m_ObjectToRender` SmokeParticles, `m_HideRenderObject`, a 6.58 x 5.96 window) that the plane
 * `SmokeRenderPlane` shows through `Custom/FX/FX_SneakySmoke` in its dark `_Color` (0.18, 0.16, 0.18, `_Intensity` 1).
 * The scene's particles are not rendered into a texture (the frost nova's offscreen pass draws meshes), so the two
 * additive puffs are drawn straight as that shader's dark smoke: the light they would add is how much of the colour
 * covers the table (`blendOf`'s rule 8; допущение: the shader's program is not read). The soul spiral multiplies as its
 * own material does. Drawn as their data, additive white, they filled the board.
 */
const SNEAKY_SMOKE: Seen = { tint: [0.176, 0.157, 0.176, 1], shader: 'Custom/FX/FX_SneakySmoke' };

/**
 * Systems the recording shows otherwise than their data (calibrated by the video; the cause is not found): a
 * knock-out's sparks are about a dozen pale dots (880.3-881.0, P4i). A hero's hit of 5-14, deadly or not, shows a
 * white core of ≈250-400 x 270-400 px of 1080p for three frames, 16-26 thousand white px at its peak (231.95, 545.57,
 * 879.75; P4j). 1.3 gives 17 and 31 thousand on hits of 10 and 13 (1.2: 15 / 26, 1.4: 20 / 35); P4i's 2.3 (by the
 * width alone) gave 100-118 thousand, the flash over our hero too (QA P4i Q2). The heroes not picked: white stars
 * (калибровка по видео, QA P4k Q5).
 */
const SEEN_AS: Readonly<Record<string, Readonly<Record<string, Seen>>>> = {
  'hero.death': { FX_Sparks2_new: { count: 0.2, tint: [1, 0.93, 0.72, 1] } },
  'hero.impact': { FX_Flare1_new: { size: 1.3 } },
  // At the meeting point these additive bursts overlap the outline and each other. Keep both
  // trajectories but leave the numbers in the two neighbouring rows readable during the flash.
  'triple.merge': { FX_Condensation: { mul: 0.25, size: 0.75 }, fx_motes_edge: { mul: 0.5 } },
  'triple.spawn': { FX_Condensation: { mul: 0.25, size: 0.75 }, fx_motes_edge: { mul: 0.5 } },
  // The stars of the heroes not picked are white (7.85-8.0), not the yellow of their material's `_Color` (QA P4k Q5).
  // Both sparks at their program's `_ColorMul` 2 (`Particle Additive + 1`, P2j; particles.json writes 1): the blue
  // sparks under the white stars show as 7.9-8.2 has them (P4m, QA P4l Q3). Not for every system of that program: a
  // minion's impact is already brighter and wider than the game's at 1 (14.7: 882-889), 2 only widens it (P4m).
  'hero.choice.out': {
    FX_Sparks1: { tint: [1, 1, 1, 1], mul: 2 }, FX_Sparks2: { mul: 2 },
    // Keep the glass meshes and their trajectories, in the white and blue of the choice (7.85-8.0).
    FX_Debris_Glass1: { count: 0.6, size: 0.8, tint: [0.9, 0.96, 1, 1] },
    FX_Debris_Glass2: { count: 0.6, size: 0.8, tint: [0.55, 0.82, 1, 1] },
  },
  'std.fatigue.death': { SneakySmokeStart: SNEAKY_SMOKE, SneakySmokeBurst: SNEAKY_SMOKE },
};

function scaled(c: CurveData, k: number): CurveData {
  return { ...c, s: num(c.s) * k, n: num(c.n) * k };
}

/** `data` with the systems of `SEEN_AS[key]` changed (a copy; the document is shared). */
function seenAs(key: string, data: EffectData, rubble: boolean): EffectData {
  // Twelve small fragments around the BG socket. The full 80-piece burst obscures the portrait debris.
  const seen: Readonly<Record<string, Seen>> | undefined = rubble
    ? { ...SEEN_AS[key], FX_Rubble1: { count: 0.15, size: 0.55 } } : SEEN_AS[key];
  if (!seen) return data;
  const materials = [...data.materials];
  const systems = data.systems.map((s) => {
    const k = seen[s.path.slice(s.path.lastIndexOf('/') + 1)];
    if (!k) return s;
    let out: SystemData = s;
    if (k.count !== undefined && s.emission) {
      const share = k.count;
      out = { ...out, emission: { ...s.emission, bursts: s.emission.bursts.map((b) => ({ ...b, count: scaled(b.count, share) })) } };
    }
    if (k.size !== undefined) {
      const size = k.size;
      out = { ...out, main: { ...out.main, size: out.main.size.map((c) => scaled(c, size)) } };
    }
    const mat = materials[s.render.mat];
    if ((k.tint || k.mul !== undefined || k.shader) && mat) {
      materials.push({
        ...mat, ...(k.tint && { tint: k.tint }), ...(k.mul !== undefined && { mul: num(mat.mul) * k.mul }),
        ...(k.shader && { shader: k.shader }),
      });
      out = { ...out, render: { ...out.render, mat: materials.length - 1 } };
    }
    return out;
  });
  return { ...data, systems, materials };
}

/** An effect of particles.json prepared for play. */
export class EffectDef {
  readonly key: string;
  readonly data: EffectData;
  readonly systems: readonly Sys[];
  readonly runs: ReadonlyMap<string, Run>;
  readonly lod: readonly boolean[];
  /** Systems drawn: a renderer that is not "none", visible, with a material. */
  readonly drawn: readonly boolean[];
  /** Systems that are only born of other particles (sub-emitters). */
  readonly subOnly: readonly boolean[];
  /** Where each system is drawn among the effect's meshes (`fx/index.ts` `drawOrder`), null by the systems' own order. */
  order: readonly number[] | null = null;

  constructor(key: string, source: EffectData, mesh: (id: string) => EmitterMesh | null, battlegrounds = false) {
    this.key = key;
    const rubble = battlegrounds && key === 'hero.death';
    const data = seenAs(key, source, rubble);
    this.data = data;
    this.systems = data.systems.map((s, i) => prepareSystem(s, i, mesh, data.transforms[s.t ?? -1]?.s[0] ?? 1));
    const subOnly = data.systems.map((s) => s.subOnly === true);
    for (const s of this.systems) for (const sub of s.subs) if (sub.type === 0 || sub.type === 2) subOnly[sub.sys] = true;
    this.subOnly = subOnly;
    const runs = new Map<string, Run>();
    runs.set('', { name: '', length: data.runLength, timings: data.systems.map((s) => timingOf(s, undefined)) });
    for (const [name, v] of Object.entries(data.variants ?? {})) {
      runs.set(name, { name, length: v.length, timings: data.systems.map((s, i) => timingOf(s, v.systems[i])) });
    }
    this.runs = runs;
    this.lod = this.systems.map((s) => lodSystem(key, s));
    const unseen = NOT_SEEN[key];
    this.drawn = data.systems.map((s) => {
      const mat = data.materials[s.render.mat];
      const skip = unseen?.test(s.path) && !(rubble && s.path.endsWith('/FX_Rubble1'));
      return s.render.mode !== 5 && s.render.visible && mat !== undefined && mat !== null && !skip;
    });
  }

  /** The latest any particle of any run can live (s): how far back the frame looks for its tails. */
  get horizon(): number {
    let h = 0;
    for (const run of this.runs.values()) {
      this.systems.forEach((sys, si) => {
        const tm = run.timings[si] as Timing;
        if (tm.playAt === null && !this.subOnly[si]) return;
        const start = tm.playAt ?? run.length;
        const life = maxOf(sys.lifetime) / sys.speed;
        const emitted = tm.stopAt ?? (sys.loop ? start + Math.max(run.length, HOLD_HORIZON) : start + (maxOf(sys.delay) + sys.duration) / sys.speed);
        h = Math.max(h, tm.hideAt ?? emitted + life);
      });
    }
    return h;
  }

  run(name: string | undefined): Run {
    return this.runs.get(name ?? '') ?? (this.runs.get('') as Run);
  }

  material(si: number): MaterialData | null {
    const s = this.data.systems[si];
    return s ? this.data.materials[s.render.mat] ?? null : null;
  }
}

/** The emitter path of system `si` (`sys`) in a run whose FSM does `ops`. */
export type MotionOf = (si: number, sys: SystemData, ops: readonly OpData[]) => Motion | null;

/**
 * Where an effect plays: its root in the world (Unity), turned about Y (degrees) and scaled as its actor (`scale`, by
 * the systems' scaling modes); `fit` draws the whole effect larger or smaller about its root, where the recording
 * says so (a calibration, docs/scene.md "Particles").
 */
export interface Place {
  readonly at: Readonly<Vec3>;
  readonly yaw: number;
  readonly scale: number;
  readonly fit?: number;
}

export interface InstanceOptions {
  readonly run?: string | undefined;
  readonly seed: number;
  readonly place: Place;
  /**
   * The path of a system's emitter, an offset from its node (the effect root's space), or null when it stays; it gets
   * the system and the run's FSM actions.
   */
  readonly motion?: MotionOf | undefined;
  /** Looping systems without a stop of their own stop emitting at this effect time (s): the game's stop event. */
  readonly stopAt?: number | undefined;
}

/** The particles of one system in one instance. */
export interface Part {
  readonly sys: Sys;
  readonly tm: Timing;
  readonly b: Births;
  readonly c: Cache;
  readonly motion: Motion | null;
}

const tmp3 = new Float64Array(3);
const tmp3b = new Float64Array(3);
const UNIT = [[1, 0, 0], [0, 1, 0], [0, 0, 1]] as const;

/** One play of an effect: the births of every system of its run, sub-emitters worked out from their parents. */
export class EffectInstance {
  readonly def: EffectDef;
  readonly run: Run;
  readonly seed: number;
  readonly place: Place;
  readonly parts: (Part | null)[];
  /** Effect time when its last particle can be alive (s). */
  readonly until: number;
  private readonly cos: number;
  private readonly sin: number;
  private readonly stopAt: number | null;

  constructor(def: EffectDef, o: InstanceOptions) {
    this.def = def;
    this.run = def.run(o.run);
    this.seed = o.seed >>> 0;
    this.place = o.place;
    this.cos = Math.cos((o.place.yaw * Math.PI) / 180);
    this.sin = Math.sin((o.place.yaw * Math.PI) / 180);
    this.stopAt = o.stopAt ?? null;
    // The prefab root keeps its own scale under the actor (the divine shield's 1.079, as its spell on the minion).
    const scale = o.place.scale * (def.data.transforms[0]?.s[0] ?? 1);
    const parts: (Part | null)[] = def.systems.map(() => null);
    // Parents first: every played system that is not born of another.
    def.systems.forEach((sys, si) => {
      const tm = this.run.timings[si] as Timing;
      if (tm.playAt === null || def.subOnly[si]) return;
      const ops = (o.run ? def.data.variants?.[o.run]?.ops : undefined) ?? def.data.ops ?? [];
      const motion = o.motion?.(si, sys.data, ops) ?? null;
      parts[si] = this.emit(sys, tm, scale, motion);
    });
    // Then the sub-emitters, where and when their parents' particles are born or die.
    def.systems.forEach((sys, si) => {
      const part = parts[si];
      if (!part) return;
      for (const sub of sys.subs) {
        const child = def.systems[sub.sys];
        if (!child || parts[sub.sys] || (sub.type !== 0 && sub.type !== 2)) continue;
        parts[sub.sys] = this.children(part, child, this.run.timings[sub.sys] as Timing, sub.type, sub.p, scale);
      }
    });
    this.parts = parts;
    // The latest a system draws: its last particle's death, or its hiding before that.
    let until = 0;
    for (const p of parts) {
      if (!p) continue;
      let end = 0;
      for (let i = 0; i < p.b.n; i++) end = Math.max(end, (p.b.born[i] as number) + (p.b.life[i] as number) / p.sys.speed);
      until = Math.max(until, p.tm.hideAt === null ? end : Math.min(end, p.tm.hideAt));
    }
    this.until = until;
  }

  private seedOf(sys: Sys): number {
    return (sys.data.seed ?? this.seed) >>> 0;
  }

  private emit(sys: Sys, tm: Timing, scale: number, motion: Motion | null): Part {
    const seed = this.seedOf(sys);
    const playAt = tm.playAt ?? 0;
    const delay = mmc(sys.delay, 0, 0.5);
    // A prewarmed loop has played one loop before it starts (Unity's `prewarm`): its particles are there at once.
    const warm = sys.loop && sys.data.main.prewarm === true ? sys.duration / sys.speed : 0;
    const start = playAt + delay / sys.speed - warm;
    // The clock of the system: emission until its stop, a looping one at most to the hold horizon.
    const stop = tm.stopAt ?? tm.hideAt ?? (sys.loop ? this.stopAt ?? playAt + Math.max(this.run.length, HOLD_HORIZON) : null);
    const until = stop === null ? sys.duration : Math.max(0, (stop - start) * sys.speed);
    const motionAt = motion ? (tau: number, out: Float64Array): boolean => motion(start + tau / sys.speed, out) : undefined;
    const times = spawnTimes(sys, seed, until, motionAt);
    const b = births(times.length);
    times.forEach((tau, i) => {
      const born = start + tau / sys.speed;
      startState(sys, tm.xf, scale, seed, i, Math.min(1, (tau % sys.duration) / sys.duration), born, b, i, null);
      if (motion && sys.world && motion(born, tmp3)) {
        // A world-space particle stays where the moving emitter let it go, with some of its velocity.
        for (let k = 0; k < 3; k++) b.p0[i * 3 + k] = (b.p0[i * 3 + k] as number) + (tmp3[k] as number);
        if (sys.inherit && motion(born + STEP, tmp3b)) {
          const f = mmc(sys.inherit.curve, 0, b.r[i] as number) / STEP;
          for (let k = 0; k < 3; k++) b.v0[i * 3 + k] = (b.v0[i * 3 + k] as number) + ((tmp3b[k] as number) - (tmp3[k] as number)) * f;
        }
      }
    });
    return { sys, tm, b, c: cache(b.n), motion };
  }

  /** Children born where the parent's particles die (death) or along their way (birth). */
  private children(parent: Part, child: Sys, tm: Timing, type: number, p: number, scale: number): Part {
    const seed = this.seedOf(child);
    const pb = parent.b;
    const rows: { born: number; at: Vec3; from: number; salt: number; burst: boolean }[] = [];
    const s = sample();
    for (let i = 0; i < pb.n; i++) {
      if (p < 1 && ((Math.imul(seed ^ (i + 1), 2654435761) >>> 0) / 4294967296) > p) continue;
      const born0 = pb.born[i] as number;
      if (type === 2) {
        const life = pb.life[i] as number;
        // Its last moment alive on the grid: the age where it dies (a collision can end it early).
        let age = life - 1e-4;
        if (!advance(parent.sys, parent.tm, pb, parent.c, i, age, scale, this.seedOf(parent.sys), s)) {
          const k = parent.c.k[i] as number;
          age = Math.max(0, k * STEP);
          const o = i * ROW;
          s.x = parent.c.s[o] as number; s.y = parent.c.s[o + 1] as number; s.z = parent.c.s[o + 2] as number;
        }
        parent.c.k[i] = -1;
        rows.push({ born: born0 + age / parent.sys.speed, at: [s.x, s.y, s.z], from: i, salt: i * 1000 + 7, burst: true });
      } else {
        const rate = child.rate ? child.rate.s : 0;
        const life = pb.life[i] as number;
        const n = Math.min(64, Math.floor(rate * life));
        for (let k = 0; k < n; k++) {
          const age = (k + 1) / rate;
          if (!advance(parent.sys, parent.tm, pb, parent.c, i, age, scale, this.seedOf(parent.sys), s)) break;
          rows.push({ born: born0 + age / parent.sys.speed, at: [s.x, s.y, s.z], from: i, salt: i * 1000 + k + 100, burst: false });
        }
        parent.c.k[i] = -1;
      }
    }
    // Each row is one play of the child at its point: its own bursts for a death, one particle for a birth.
    const plays = rows.map((r) => (r.burst ? spawnTimes(child, (seed ^ r.salt) >>> 0, child.duration) : [0]));
    const total = plays.reduce((n, l) => n + l.length, 0);
    const b = births(total);
    let at = 0;
    rows.forEach((r, ri) => {
      const list = plays[ri] as number[];
      list.forEach((tau, k) => {
        const salted = (seed ^ r.salt) >>> 0;
        startState(child, tm.xf, scale, salted, k, 0, r.born + tau / child.speed, b, at, null);
        // A sub-emitter plays where its parent's particle is, not at its own node.
        const ox = (tm.xf.p[0] ?? 0) * scale, oy = (tm.xf.p[1] ?? 0) * scale, oz = (tm.xf.p[2] ?? 0) * scale;
        b.p0[at * 3] = (b.p0[at * 3] as number) - ox + r.at[0];
        b.p0[at * 3 + 1] = (b.p0[at * 3 + 1] as number) - oy + r.at[1];
        b.p0[at * 3 + 2] = (b.p0[at * 3 + 2] as number) - oz + r.at[2];
        if (child.data.inheritColor === true) for (let c = 0; c < 4; c++) b.col[at * 4 + c] = (b.col[at * 4 + c] as number) * (pb.col[r.from * 4 + c] as number);
        at++;
      });
    });
    return { sys: child, tm, b, c: cache(b.n), motion: null };
  }

  /** The effect's calibration: everything drawn this much larger about its root. */
  get fit(): number {
    return this.place.fit ?? 1;
  }

  /** The effect root's space (the place's scale applied) to the world: scaled by `fit`, turned about Y, moved. */
  toWorld(x: number, y: number, z: number, out: Float64Array): void {
    const f = this.fit;
    out[0] = this.place.at[0] + (x * this.cos + z * this.sin) * f;
    out[1] = this.place.at[1] + y * f;
    out[2] = this.place.at[2] + (-x * this.sin + z * this.cos) * f;
  }

  /** A velocity of the effect root's space in the world. */
  dirToWorld(x: number, y: number, z: number, out: Float64Array): void {
    const f = this.fit;
    out[0] = (x * this.cos + z * this.sin) * f;
    out[1] = y * f;
    out[2] = (-x * this.sin + z * this.cos) * f;
  }

  /** The axes a system turned by `q` in the effect has in the world (Unity's Local alignment); null: the world's own. */
  basis(q: readonly number[] | null, out: THREE.Matrix3): void {
    if (!q) { out.identity(); return; }
    const turn = [q[0] ?? 0, q[1] ?? 0, q[2] ?? 0, q[3] ?? 1] as const;
    const f = 1 / (this.fit || 1);
    const e = out.elements;
    UNIT.forEach((axis, k) => {
      const v = rotate(turn, axis);
      this.dirToWorld(v[0], v[1], v[2], tmp3);
      for (let i = 0; i < 3; i++) e[k * 3 + i] = (tmp3[i] as number) * f;
    });
  }

  /** The place's scale times the prefab root's: what the systems scale by. */
  get scale(): number {
    return this.place.scale * (this.def.data.transforms[0]?.s[0] ?? 1);
  }

  /** Live particles at effect time `t` (the tests and the budget's count). */
  count(t: number): number {
    let n = 0;
    const s = sample();
    for (const p of this.parts) {
      if (!p || (p.tm.hideAt !== null && t >= p.tm.hideAt)) continue;
      for (let i = 0; i < p.b.n; i++) {
        const age = (t - (p.b.born[i] as number)) * p.sys.speed;
        if (advance(p.sys, p.tm, p.b, p.c, i, age, this.scale, this.seedOf(p.sys), s)) n++;
      }
    }
    return n;
  }

  /** Particle `i` of system `si` at effect time `t` (tests): null when it is not alive. */
  particle(si: number, i: number, t: number): { x: number; y: number; z: number; rot: number } | null {
    const p = this.parts[si];
    if (!p || i >= p.b.n) return null;
    const s = sample();
    const age = (t - (p.b.born[i] as number)) * p.sys.speed;
    if (!advance(p.sys, p.tm, p.b, p.c, i, age, this.scale, this.seedOf(p.sys), s)) return null;
    this.toWorld(s.x, s.y, s.z, tmp3);
    return { x: tmp3[0] as number, y: tmp3[1] as number, z: tmp3[2] as number, rot: s.rot };
  }

  seedFor(sys: Sys): number {
    return this.seedOf(sys);
  }
}

/** Textures and meshes of the effects: from the pack's pools, loaded when the scene starts. */
export interface FxAssets {
  /** A particle system's texture by the pool id (null: drawn untextured). */
  texture(id: string): THREE.Texture | null;
  /** A mesh particle's geometry by the pool id (null: the system is not drawn). */
  geometry(id: string): THREE.BufferGeometry | null;
}

interface Batch {
  readonly mesh: THREE.Mesh;
  /** The texture it draws with, null for none: drawn only once its picture arrived. */
  readonly tex: THREE.Texture | null;
  readonly shape: THREE.BufferGeometry;
  geo: THREE.InstancedBufferGeometry;
  capacity: number;
  n: number;
  pos: Float32Array;
  size: Float32Array;
  color: Float32Array;
  uv: Float32Array;
  vel: Float32Array;
}

/** An effect playing in a frame: its instance and the time into it (s). Rows are reused from frame to frame. */
export interface Playing {
  inst: EffectInstance;
  t: number;
}

const QUAD = new THREE.PlaneGeometry(1, 1);

/** A mesh particle's pivot is a share of the mesh's own size. */
function inBounds(pivot: readonly number[], mesh: THREE.BufferGeometry): number[] {
  if (!mesh.boundingBox) mesh.computeBoundingBox();
  const size = (mesh.boundingBox as THREE.Box3).getSize(new THREE.Vector3());
  return [(pivot[0] ?? 0) * size.x, (pivot[1] ?? 0) * size.y, (pivot[2] ?? 0) * size.z];
}
const ATTRS = ['iPos', 'iSize', 'iColor', 'iUv', 'iVel'] as const;
/** Draw order of particles: over the table and its cards (queue 3000 and below), under splats, numbers and the hand. */
const ORDER = 3_500_000;
/** Effects drawn over the hand (3 600 000): a triple coming together on a hand card, the burst at the hero's gem. */
const OVER_HAND: ReadonlySet<string> = new Set(['triple.merge', 'end.round.hero']);
const ORDER_OVER_HAND = 3_650_000;
/**
 * Effects drawn over the dark of the hero choice (9 000 000) and under its cards: the heroes not picked breaking up
 * (`hero.choice.out`; recording 7.85-8.2: bright over the dark table), the banner's purple haze (0:02-7.6).
 */
const OVER_DIM: ReadonlySet<string> = new Set(['hero.choice.out', 'hero.choice.banner.motes']);
const ORDER_OVER_DIM = 9_600_000;

export interface FrameStats {
  particles: number;
  instances: number;
  batches: number;
  dropped: number;
  /** Milliseconds the frame's particles took on the CPU (events, instances, motion, attributes). */
  cpu: number;
}

/** The batches of every effect and the frame's writing of their attributes. */
export class ParticleWorld {
  readonly group = new THREE.Group();
  readonly stats: FrameStats = { particles: 0, instances: 0, batches: 0, dropped: 0, cpu: 0 };
  /** Batches by effect, one slot per system (looked up by object, not by a key built in the frame). */
  private readonly byDef = new Map<EffectDef, (Batch | undefined)[]>();
  private readonly batches: Batch[] = [];
  private readonly assets: FxAssets;
  private readonly s = sample();
  private readonly col = new Float32Array(4);
  private readonly w = new Float64Array(3);
  private readonly m = new Float64Array(3);

  constructor(assets: FxAssets) {
    this.assets = assets;
    this.group.name = 'particles';
  }

  private slots(def: EffectDef): (Batch | undefined)[] {
    let list = this.byDef.get(def);
    if (!list) this.byDef.set(def, (list = []));
    return list;
  }

  /** The batch of a system, made or grown to at least `capacity` rows. */
  batch(def: EffectDef, si: number, capacity: number): Batch | null {
    if (!def.drawn[si]) return null;
    const slots = this.slots(def);
    let b = slots[si];
    if (b && b.capacity >= capacity) return b;
    if (!b) {
      const sys = def.data.systems[si];
      if (!sys) return null;
      const r = sys.render;
      const mat = def.material(si);
      let shape: THREE.BufferGeometry = QUAD;
      if (r.mode === 4) {
        const g = r.mesh ? this.assets.geometry(r.mesh) : null;
        if (!g) return null;
        shape = g;
      }
      const tex = mat?.tex ? this.assets.texture(mat.tex) : null;
      const look: ParticleLook = { mode: r.mode, align: r.align, maxSize: r.maxSize };
      if (def.order) {
        look.frame = frameOf(r.mode, r.align);
        if (r.pivot && r.mode !== 1) look.pivot = r.mode === 4 ? inBounds(r.pivot, shape) : r.pivot;
      }
      const material = mat?.common ? commonParticles(mat, mat.common, (id) => this.assets.texture(id), look) : particleMaterial(mat, tex, look);
      const geo = new THREE.InstancedBufferGeometry();
      const mesh = new THREE.Mesh(geo, material);
      mesh.frustumCulled = false;
      mesh.matrixAutoUpdate = false;
      mesh.renderOrder = (OVER_DIM.has(def.key) ? ORDER_OVER_DIM : OVER_HAND.has(def.key) ? ORDER_OVER_HAND : ORDER) + (def.order ? def.order[si] ?? 0 : r.order * 100 + si - r.fudge * 0.01);
      mesh.name = `${def.key}#${String(si)}`;
      mesh.visible = false;
      this.group.add(mesh);
      b = { mesh, tex, shape, geo, capacity: 0, n: 0, pos: new Float32Array(0), size: new Float32Array(0), color: new Float32Array(0), uv: new Float32Array(0), vel: new Float32Array(0) };
      slots[si] = b;
      this.batches.push(b);
    }
    this.grow(b, Math.max(64, capacity, b.capacity * 2));
    return b;
  }

  /** New attribute arrays of `cap` rows on a new geometry (the old one is disposed, freeing its GPU buffers). */
  private grow(b: Batch, cap: number): void {
    const old = b.capacity > 0 ? b.geo : null;
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = b.shape.index;
    geo.setAttribute('position', b.shape.getAttribute('position'));
    geo.setAttribute('uv', b.shape.getAttribute('uv'));
    b.capacity = cap;
    b.pos = new Float32Array(cap * 4);
    b.size = new Float32Array(cap * 4);
    b.color = new Float32Array(cap * 4);
    b.uv = new Float32Array(cap * 4);
    b.vel = new Float32Array(cap * 4);
    const arrays = [b.pos, b.size, b.color, b.uv, b.vel];
    ATTRS.forEach((name, k) => { geo.setAttribute(name, new THREE.InstancedBufferAttribute(arrays[k] as Float32Array, 4).setUsage(THREE.DynamicDrawUsage)); });
    geo.instanceCount = 0;
    b.geo = geo;
    b.mesh.geometry = geo;
    old?.dispose();
  }

  /** The batches of an instance's systems, made or grown now (not in a frame). */
  reserve(inst: EffectInstance): void {
    for (let si = 0; si < inst.parts.length; si++) {
      const p = inst.parts[si];
      if (p) this.batch(inst.def, si, p.b.n);
    }
  }

  /** Every batch of the effects for the warm-up: made, shown with no rows, so their program links now. */
  warm(defs: Iterable<EffectDef>): void {
    for (const def of defs) def.systems.forEach((_, si) => { this.batch(def, si, 64); });
  }

  /**
   * Writes the frame: every playing effect at its time; `lod` leaves out the LOD systems when more than
   * `LOD_INSTANCES` play. At most `PARTICLE_BUDGET` particles.
   */
  frame(list: readonly Playing[], count: number, lod: boolean): void {
    // Rows each batch can need this frame: grown here only when a new largest set of effects plays together.
    for (const b of this.batches) b.n = 0;
    for (let li = 0; li < count; li++) {
      const { inst, t } = list[li] as Playing;
      if (t < 0 || t > inst.until) continue;
      for (let si = 0; si < inst.parts.length; si++) {
        const p = inst.parts[si];
        if (!p) continue;
        const b = this.slots(inst.def)[si] ?? this.batch(inst.def, si, p.b.n);
        if (b) b.n += p.b.n;
      }
    }
    for (const b of this.batches) {
      if (b.n > b.capacity) this.grow(b, Math.max(b.n, b.capacity * 2));
      b.n = 0;
    }
    let total = 0;
    let dropped = 0;
    let active = 0;
    for (let li = 0; li < count; li++) {
      const { inst, t } = list[li] as Playing;
      if (t >= 0 && t <= inst.until) active++;
    }
    const lean = lod && active > LOD_INSTANCES;
    const s = this.s, col = this.col, w = this.w, mo = this.m;
    for (let li = 0; li < count; li++) {
      const { inst, t } = list[li] as Playing;
      if (t < 0 || t > inst.until) continue;
      const def = inst.def;
      const S = inst.scale;
      for (let si = 0; si < inst.parts.length; si++) {
        const part = inst.parts[si];
        if (!part || !def.drawn[si] || (lean && def.lod[si])) continue;
        if (part.tm.hideAt !== null && t >= part.tm.hideAt) continue;
        const b = this.slots(def)[si];
        if (!b || (b.tex !== null && b.tex.version === 0)) continue;
        const sys = part.sys;
        const data = sys.data;
        const r = data.render;
        const uniforms = (b.mesh.material as THREE.ShaderMaterial).uniforms;
        if (uniforms.cTime) uniforms.cTime.value = t;
        const turned = ((uniforms.uFrame?.value ?? 0) as number) !== 0;
        if (turned) inst.basis(r.align === 2 ? part.tm.xf.q : null, uniforms.uBasis?.value as THREE.Matrix3);
        const seed = inst.seedFor(sys);
        // A local-space emitter that moves carries its live particles with it.
        const carried = part.motion && !sys.world ? part.motion(t, mo) : false;
        const pb = part.b;
        for (let i = 0; i < pb.n; i++) {
          const age = (t - (pb.born[i] as number)) * sys.speed;
          if (age < 0 || age >= (pb.life[i] as number)) continue;
          // Past the budget a particle is not moved either: it is counted as left out.
          if (total >= PARTICLE_BUDGET || b.n >= b.capacity) {
            dropped++;
            continue;
          }
          if (!advance(sys, part.tm, pb, part.c, i, age, S, seed, s)) continue;
          const k = b.n++;
          total++;
          let x = s.x, y = s.y, z = s.z;
          if (carried) { x += mo[0] as number; y += mo[1] as number; z += mo[2] as number; }
          inst.toWorld(x, y, z, w);
          const n = s.n;
          const pr = pb.r[i] as number;
          const fit = inst.fit;
          let sx = (pb.size[i * 3] as number) * fit, sy = (pb.size[i * 3 + 1] as number) * fit, sz = (pb.size[i * 3 + 2] as number) * fit;
          if (sys.sizeol) {
            const f = mmc(sys.sizeol.x, n, pr);
            sx *= f;
            sy *= sys.sizeol.y ? mmc(sys.sizeol.y, n, pr) : f;
            sz *= f;
          }
          col[0] = pb.col[i * 4] as number; col[1] = pb.col[i * 4 + 1] as number; col[2] = pb.col[i * 4 + 2] as number; col[3] = pb.col[i * 4 + 3] as number;
          if (sys.colol) {
            mmg(sys.colol, n, pr, tmpCol, 0);
            col[0] *= tmpCol[0] as number; col[1] *= tmpCol[1] as number; col[2] *= tmpCol[2] as number; col[3] *= tmpCol[3] as number;
          }
          inst.dirToWorld(s.vx, s.vy, s.vz, tmp3);
          let len = 0;
          if (r.mode === 1) len = sx * r.lengthScale + Math.hypot(s.vx, s.vy, s.vz) * fit * r.velocityScale;
          else if (r.mode === 4) len = sz;
          const o = k * 4;
          b.pos[o] = w[0] as number; b.pos[o + 1] = w[1] as number; b.pos[o + 2] = w[2] as number; b.pos[o + 3] = s.rot;
          b.size[o] = sx; b.size[o + 1] = sy; b.size[o + 2] = len; b.size[o + 3] = (pb.rot[i * 3 + 1] as number) + (turned ? 0 : (inst.place.yaw * Math.PI) / 180);
          b.color[o] = col[0]; b.color[o + 1] = col[1]; b.color[o + 2] = col[2]; b.color[o + 3] = col[3];
          b.vel[o] = tmp3[0] as number; b.vel[o + 1] = tmp3[1] as number; b.vel[o + 2] = tmp3[2] as number; b.vel[o + 3] = pb.rot[i * 3] as number;
          const uv = data.uv;
          if (uv) {
            const frames = uv.tx * uv.ty;
            const f0 = uv.anim === 1 ? (uv.row >= 0 ? uv.row : Math.floor(pr * uv.ty)) * uv.tx : 0;
            const cnt = uv.anim === 1 ? uv.tx : frames;
            const fr = (Math.floor(mmc(sys.sheet?.frame ?? null, n, pr) * cnt * (uv.cycles || 1) + mmc(sys.sheet?.start ?? null, 0, pr)) % cnt + cnt) % cnt + f0;
            const cx = fr % uv.tx, cy = uv.ty - 1 - Math.floor(fr / uv.tx);
            b.uv[o] = cx / uv.tx; b.uv[o + 1] = cy / uv.ty; b.uv[o + 2] = 1 / uv.tx; b.uv[o + 3] = 1 / uv.ty;
          } else {
            b.uv[o] = 0; b.uv[o + 1] = 0; b.uv[o + 2] = 1; b.uv[o + 3] = 1;
          }
        }
      }
    }
    for (const b of this.batches) {
      b.geo.instanceCount = b.n;
      b.mesh.visible = b.n > 0;
      if (b.n === 0) continue;
      for (const name of ATTRS) {
        const a = b.geo.getAttribute(name) as THREE.InstancedBufferAttribute;
        a.clearUpdateRanges();
        a.addUpdateRange(0, b.n * 4);
        a.needsUpdate = true;
      }
    }
    this.stats.particles = total;
    this.stats.instances = active;
    this.stats.batches = this.batches.length;
    this.stats.dropped = dropped;
  }

  /** Shows every batch (no rows) for a program compile, or hides them again. */
  showAll(on: boolean): void {
    for (const b of this.batches) b.mesh.visible = on;
  }

  dispose(): void {
    for (const b of this.batches) {
      b.geo.dispose();
      (b.mesh.material as THREE.Material).dispose();
    }
    this.batches.length = 0;
    this.byDef.clear();
    this.group.clear();
  }
}

const tmpCol = new Float32Array(4);

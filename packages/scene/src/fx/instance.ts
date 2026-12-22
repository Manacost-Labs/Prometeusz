// One play of an effect on the table: a pure function of (effect, run, seed, place, time). Its births are worked out
// once, each particle's motion from its birth (simulate.ts).
import type * as THREE from 'three';
import { mmc } from './curves.ts';
import { HOLD_HORIZON, type EffectDef, type Run } from './def.ts';
import { births, spawnTimes, startState, STEP, type Births, type Motion, type Sys, type Timing, type Vec3 } from './emit.ts';
import { rotate } from '../layout.ts';
import { advance, cache, ROW, sample, type Cache } from './simulate.ts';
import type { OpData, SystemData } from './types.ts';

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

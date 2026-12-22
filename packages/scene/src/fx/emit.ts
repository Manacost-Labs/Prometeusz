// Emission of a particle system, a pure function of (system, seed, index): when particles are born (bursts and rate
// on a fixed 1/60 s grid), where (the emitter shape, a mesh emitter's triangles), and their start values. Randoms come
// from a stateless hash of (seed, system, particle, channel), so a particle is the same however the clock got to it.
// Space: the effect root's (Unity, left-handed, Y up), scaled by the effect's place as the system's scaling mode says.
import { colorOf, curveOf, mmc, mmg, type Color, type Curve } from './curves.ts';
import type { CurveData, PlaneData, Pose, ShapeData, SystemData, TimingData } from './types.ts';

/** The fixed step of emission and motion (s of the system's clock). */
export const STEP = 1 / 60;
const GRAVITY = -9.81;
export { GRAVITY };

function mix(x: number): number {
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d);
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b);
  return (x ^ (x >>> 16)) >>> 0;
}

/** A random in [0, 1) of (seed, system, particle, channel). */
export function rnd(seed: number, sys: number, idx: number, ch: number): number {
  return mix(seed ^ mix(Math.imul(sys, 7919) ^ mix(Math.imul(idx, 131) + Math.imul(ch, 977) + 1))) / 4294967296;
}

/** A 32-bit hash of strings and numbers (event seeds). */
export function hashOf(...parts: readonly (string | number)[]): number {
  let h = 0x811c9dc5;
  for (const p of parts) {
    const s = typeof p === 'number' ? String(p) : p;
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
    h = Math.imul(h ^ 0x2c, 0x01000193);
  }
  return mix(h >>> 0);
}

export type Vec3 = [number, number, number];
export type Quat = [number, number, number, number];

/** Rotates (x, y, z) by `q` into `out` at `o`. */
export function qrot(q: Readonly<Quat>, x: number, y: number, z: number, out: Float64Array | number[], o = 0): void {
  const qx = q[0], qy = q[1], qz = q[2], qw = q[3];
  const ix = qw * x + qy * z - qz * y, iy = qw * y + qz * x - qx * z, iz = qw * z + qx * y - qy * x, iw = -qx * x - qy * y - qz * z;
  out[o] = ix * qw + iw * -qx + iy * -qz - iz * -qy;
  out[o + 1] = iy * qw + iw * -qy + iz * -qx - ix * -qz;
  out[o + 2] = iz * qw + iw * -qz + ix * -qy - iy * -qx;
}

/** Unity Euler degrees (applied Z, then X, then Y) as a quaternion. */
export function eulerQ(e: readonly number[]): Quat {
  const d = Math.PI / 360;
  const x = (e[0] ?? 0) * d, y = (e[1] ?? 0) * d, z = (e[2] ?? 0) * d;
  const cx = Math.cos(x), sx = Math.sin(x), cy = Math.cos(y), sy = Math.sin(y), cz = Math.cos(z), sz = Math.sin(z);
  return [cy * sx * cz + sy * cx * sz, sy * cx * cz - cy * sx * sz, cy * cx * sz - sy * sx * cz, cy * cx * cz + sy * sx * sz];
}

/** Triangles of a mesh emitter, picked by area: positions, normals and the cumulative areas. */
export interface EmitterMesh {
  readonly pos: Float32Array;
  readonly nrm: Float32Array | null;
  readonly tri: Uint32Array;
  readonly area: Float64Array;
}

/** A mesh emitter from its vertices and triangles (indices into `pos`). */
export function emitterMesh(pos: Float32Array, nrm: Float32Array | null, tri: Uint32Array): EmitterMesh {
  const n = Math.floor(tri.length / 3);
  const area = new Float64Array(n);
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const a = (tri[i * 3] as number) * 3, b = (tri[i * 3 + 1] as number) * 3, c = (tri[i * 3 + 2] as number) * 3;
    const ux = (pos[b] as number) - (pos[a] as number), uy = (pos[b + 1] as number) - (pos[a + 1] as number), uz = (pos[b + 2] as number) - (pos[a + 2] as number);
    const vx = (pos[c] as number) - (pos[a] as number), vy = (pos[c + 1] as number) - (pos[a + 1] as number), vz = (pos[c + 2] as number) - (pos[a + 2] as number);
    sum += 0.5 * Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
    area[i] = sum;
  }
  return { pos, nrm, tri, area };
}

export interface Shape {
  readonly data: ShapeData;
  readonly q: Quat;
  readonly mesh: EmitterMesh | null;
}

/** A system prepared for emission and motion. */
export interface Sys {
  readonly index: number;
  readonly data: SystemData;
  /** The node's own local scale (x): what the scaling mode `local` scales particles by. */
  readonly own: number;
  /**
   * How much more than its X the node's own scale takes along each axis of a mesh scaled by it (`local`): after the mesh
   * has turned, in the node's axes (a cylinder turning in a node flattened to 0.005 is a picture sliding on the table).
   * Where the mesh is born and how it flies take the same share, for the whole of the system stands in the node's space:
   * what is shot along a flattened axis stays in its plane (`FX_Mesh_Radial_Magicwave`, docs/finishers.md). The pictures
   * keep the X alone, as they were fitted to the recording (the sparks of an impact, 0.25 by 1 by 0.27).
   */
  readonly stretch: Vec3;
  readonly speed: number;
  readonly duration: number;
  readonly loop: boolean;
  readonly max: number;
  readonly world: boolean;
  readonly scaling: number;
  readonly delay: Curve | null;
  readonly lifetime: Curve | null;
  readonly startSpeed: Curve | null;
  readonly gravity: Curve | null;
  readonly size: readonly (Curve | null)[];
  readonly rot: readonly (Curve | null)[];
  readonly color: Color | null;
  readonly rate: Curve | null;
  readonly rateDist: Curve | null;
  readonly bursts: readonly { t: number; count: Curve | null; cycles: number; interval: number; p: number }[];
  readonly shape: Shape | null;
  readonly colol: Color | null;
  readonly sizeol: { x: Curve | null; y: Curve | null; sep: boolean } | null;
  readonly rotol: { x: Curve | null; y: Curve | null; z: Curve | null } | null;
  readonly vol: { x: Curve | null; y: Curve | null; z: Curve | null; world: boolean; orbital: (Curve | null)[] | null; radial: Curve | null; speedMod: Curve | null } | null;
  readonly force: { x: Curve | null; y: Curve | null; z: Curve | null; world: boolean } | null;
  readonly limit: { mag: Curve | null; dampen: number; drag: Curve | null } | null;
  readonly noise: { x: Curve | null; y: Curve | null; z: Curve | null; freq: number; scroll: Curve | null; octaves: number; octaveMul: number; octaveScale: number; amount: Curve | null } | null;
  readonly collision: { dampen: Curve | null; bounce: Curve | null; loss: Curve | null; minKill: number; radiusScale: number } | null;
  readonly rotBySpeed: { z: Curve | null; lo: number; hi: number } | null;
  readonly inherit: { mode: number; curve: Curve | null } | null;
  readonly sheet: { frame: Curve | null; start: Curve | null } | null;
  readonly subs: readonly { sys: number; type: number; p: number }[];
}

const c = (v: CurveData | null | undefined): Curve | null => curveOf(v);

export function prepareSystem(data: SystemData, index: number, mesh: (id: string) => EmitterMesh | null, scale: readonly number[] = [1, 1, 1]): Sys {
  const own = scale[0] ?? 1;
  const m = data.main;
  const sh = data.shape;
  const vol = data.vol;
  const noise = data.noise;
  return {
    index,
    data,
    own,
    stretch: data.scaling === 1 && data.render.mode === 4 && own !== 0 ? [1, (scale[1] ?? own) / own, (scale[2] ?? own) / own] : [1, 1, 1],
    speed: m.simSpeed > 0 ? m.simSpeed : 1,
    duration: m.duration > 0 ? m.duration : 1,
    loop: m.loop,
    max: m.max > 0 ? m.max : 1000,
    world: data.space === 1,
    scaling: data.scaling,
    delay: c(m.delay),
    lifetime: c(m.lifetime),
    startSpeed: c(m.speed),
    gravity: c(m.gravity),
    size: [c(m.size[0]), c(m.size[1]), c(m.size[2])],
    rot: [c(m.rot[0]), c(m.rot[1]), c(m.rot[2])],
    color: colorOf(m.color),
    rate: data.emission ? c(data.emission.rate) : null,
    rateDist: data.emission ? c(data.emission.rateOverDistance) : null,
    bursts: (data.emission?.bursts ?? []).map((b) => ({ t: b.t, count: c(b.count), cycles: b.cycles, interval: b.interval, p: b.p })),
    shape: sh ? { data: sh, q: eulerQ(sh.rot), mesh: sh.type === 6 && sh.mesh ? mesh(sh.mesh) : null } : null,
    colol: colorOf(data.colol),
    sizeol: data.sizeol ? { x: c(data.sizeol.x), y: data.sizeol.sep ? c(data.sizeol.y) : null, sep: data.sizeol.sep === true } : null,
    rotol: data.rotol ? { x: c(data.rotol.x), y: c(data.rotol.y), z: c(data.rotol.z) } : null,
    vol: vol ? {
      x: c(vol.x), y: c(vol.y), z: c(vol.z), world: vol.world,
      orbital: vol.orbital ? vol.orbital.map((o) => c(o)) : null, radial: c(vol.radial), speedMod: c(vol.speedMod),
    } : null,
    force: data.force ? { x: c(data.force.x), y: c(data.force.y), z: c(data.force.z), world: data.force.world } : null,
    limit: data.limit ? { mag: c(data.limit.mag), dampen: data.limit.dampen, drag: c(data.limit.drag) } : null,
    noise: noise ? {
      x: c(noise.strength), y: noise.sep ? c(noise.strengthY) : null, z: noise.sep ? c(noise.strengthZ) : null,
      freq: noise.freq, scroll: c(noise.scroll), octaves: Math.max(1, noise.octaves), octaveMul: noise.octaveMul,
      octaveScale: noise.octaveScale, amount: c(noise.position),
    } : null,
    collision: data.collision ? {
      dampen: c(data.collision.dampen), bounce: c(data.collision.bounce), loss: c(data.collision.lifetimeLoss),
      minKill: data.collision.minKill, radiusScale: data.collision.radiusScale,
    } : null,
    rotBySpeed: data.rotBySpeed ? { z: c(data.rotBySpeed.z), lo: data.rotBySpeed.range[0] ?? 0, hi: data.rotBySpeed.range[1] ?? 1 } : null,
    inherit: data.inherit ? { mode: data.inherit.mode, curve: c(data.inherit.curve) } : null,
    sheet: data.uv ? { frame: c(data.uv.frame), start: c(data.uv.start) } : null,
    subs: (data.subs ?? []).filter((s) => s.sys >= 0),
  };
}

/** When and how a system plays in one run of the effect, with its pose then (seconds of the effect). */
export interface Timing {
  readonly playAt: number | null;
  readonly stopAt: number | null;
  readonly hideAt: number | null;
  readonly xf: Pose;
  readonly planes: readonly PlaneData[];
}

export function timingOf(sys: SystemData, run: TimingData | undefined): Timing {
  const t = run ?? sys;
  return {
    playAt: t.playAt ?? null,
    stopAt: t.stopAt ?? null,
    hideAt: t.hideAt ?? null,
    xf: t.xf ?? sys.xf,
    planes: t.planes ?? sys.collision?.planes ?? [],
  };
}

const v3 = new Float64Array(3);

/**
 * A point of the emitter shape for particle `idx` into `pos` and its direction into `dir` (the shape's own space,
 * unscaled). A sphere's volume takes its radius linearly (denser at the centre): a fit to the shield's ring in the
 * recording, not known of Unity; the other shapes are uniform over their area or volume, as R5's prototype.
 */
export function shapeSample(shape: Shape, seed: number, si: number, idx: number, pos: Float64Array, dir: Float64Array): void {
  const sh = shape.data;
  const r1 = rnd(seed, si, idx, 11), r2 = rnd(seed, si, idx, 12), r3 = rnd(seed, si, idx, 13);
  const R = sh.radius, th = sh.thick, arc = (sh.arc / 360) * 2 * Math.PI;
  let x: number, y = 0, z = 0, dx = 0, dy = 0, dz = 1;
  switch (sh.type) {
    case 0: case 1: case 2: case 3: {
      const u = 2 * r1 - 1, phi = r2 * 2 * Math.PI, s = Math.sqrt(1 - u * u);
      dx = s * Math.cos(phi); dy = s * Math.sin(phi); dz = sh.type >= 2 ? Math.abs(u) : u;
      const d = R * (sh.type === 1 || sh.type === 3 ? 1 : 1 - th * r3);
      x = dx * d; y = dy * d; z = dz * d;
      break;
    }
    case 4: case 7: case 8: case 9: {
      const phi = r1 * arc, f = sh.type === 7 || sh.type === 9 || th <= 0 ? 1 : Math.sqrt(1 - th + th * r2);
      const rx = Math.cos(phi), ry = Math.sin(phi);
      x = rx * R * f; y = ry * R * f;
      const ang = (sh.angle * Math.PI / 180) * f;
      dx = rx * Math.sin(ang); dy = ry * Math.sin(ang); dz = Math.cos(ang);
      if (sh.type >= 8) { const l = sh.length * r3; x += dx * l; y += dy * l; z += dz * l; }
      break;
    }
    case 10: case 11: {
      const phi = r1 * arc, f = sh.type === 11 ? 1 : 1 - th + th * Math.sqrt(r2);
      dx = Math.cos(phi); dy = Math.sin(phi); dz = 0;
      x = dx * R * f; y = dy * R * f;
      break;
    }
    case 12:
      x = (2 * r1 - 1) * R; dx = 0; dy = 1; dz = 0;
      break;
    case 17: {
      const phi = r1 * arc, a2 = r2 * 2 * Math.PI, rr = sh.donut * Math.sqrt(r3);
      const cx = Math.cos(phi) * R, cy = Math.sin(phi) * R;
      x = cx + Math.cos(phi) * Math.cos(a2) * rr; y = cy + Math.sin(phi) * Math.cos(a2) * rr; z = Math.sin(a2) * rr;
      const l = Math.hypot(x - cx, y - cy, z) || 1;
      dx = (x - cx) / l; dy = (y - cy) / l; dz = z / l;
      break;
    }
    case 6: case 13: {
      const m = shape.mesh;
      if (m && m.area.length > 0) {
        const total = m.area[m.area.length - 1] as number;
        const want = r1 * total;
        let lo = 0, hi = m.area.length - 1;
        while (lo < hi) {
          const mid = (lo + hi) >> 1;
          if ((m.area[mid] as number) < want) lo = mid + 1;
          else hi = mid;
        }
        let u = r2, w = r3;
        if (u + w > 1) { u = 1 - u; w = 1 - w; }
        const ia = (m.tri[lo * 3] as number) * 3, ib = (m.tri[lo * 3 + 1] as number) * 3, ic = (m.tri[lo * 3 + 2] as number) * 3;
        const P = m.pos;
        if (sh.placement === 0) {
          x = P[ia] as number; y = P[ia + 1] as number; z = P[ia + 2] as number;
        } else {
          const a = 1 - u - w;
          x = a * (P[ia] as number) + u * (P[ib] as number) + w * (P[ic] as number);
          y = a * (P[ia + 1] as number) + u * (P[ib + 1] as number) + w * (P[ic + 1] as number);
          z = a * (P[ia + 2] as number) + u * (P[ib + 2] as number) + w * (P[ic + 2] as number);
        }
        const N = m.nrm;
        if (N) {
          const a = 1 - u - w;
          dx = a * (N[ia] as number) + u * (N[ib] as number) + w * (N[ic] as number);
          dy = a * (N[ia + 1] as number) + u * (N[ib + 1] as number) + w * (N[ic + 1] as number);
          dz = a * (N[ia + 2] as number) + u * (N[ib + 2] as number) + w * (N[ic + 2] as number);
        } else {
          dx = 0; dy = 1; dz = 0;
        }
        const off = sh.normalOffset ?? 0;
        if (off !== 0) { x += dx * off; y += dy * off; z += dz * off; }
      } else {
        x = r1 - 0.5; y = r2 - 0.5; z = r3 - 0.5;
      }
      break;
    }
    case 18:
      x = r1 - 0.5; y = r2 - 0.5;
      break;
    default:
      // Box (5), its shell and edge (15, 16): a unit box scaled by the shape's scale.
      x = r1 - 0.5; y = r2 - 0.5; z = r3 - 0.5;
  }
  if (sh.randDir > 0) {
    const u = 2 * rnd(seed, si, idx, 14) - 1, phi = rnd(seed, si, idx, 15) * 2 * Math.PI, s = Math.sqrt(1 - u * u);
    dx += (s * Math.cos(phi) - dx) * sh.randDir; dy += (s * Math.sin(phi) - dy) * sh.randDir; dz += (u - dz) * sh.randDir;
  }
  if (sh.sphDir > 0) {
    const l = Math.hypot(x, y, z) || 1;
    dx += (x / l - dx) * sh.sphDir; dy += (y / l - dy) * sh.sphDir; dz += (z / l - dz) * sh.sphDir;
  }
  if (sh.randPos > 0) {
    x += (rnd(seed, si, idx, 16) - 0.5) * 2 * sh.randPos;
    y += (rnd(seed, si, idx, 17) - 0.5) * 2 * sh.randPos;
    z += (rnd(seed, si, idx, 18) - 0.5) * 2 * sh.randPos;
  }
  const sc = sh.scale;
  x *= sc[0] ?? 1; y *= sc[1] ?? 1; z *= sc[2] ?? 1;
  qrot(shape.q, x, y, z, v3);
  x = (v3[0] as number) + (sh.pos[0] ?? 0); y = (v3[1] as number) + (sh.pos[1] ?? 0); z = (v3[2] as number) + (sh.pos[2] ?? 0);
  qrot(shape.q, dx, dy, dz, v3);
  const l = Math.hypot(v3[0] as number, v3[1] as number, v3[2] as number) || 1;
  pos[0] = x; pos[1] = y; pos[2] = z;
  dir[0] = (v3[0] as number) / l; dir[1] = (v3[1] as number) / l; dir[2] = (v3[2] as number) / l;
}

/** The emitter's path in the effect root's space: offset at effect time `t` into `out`; false when it does not move. */
export type Motion = (t: number, out: Float64Array) => boolean;

/**
 * Birth times of one play of a system on its own clock (s from its start, before the start delay): bursts (repeated
 * every duration while it loops) and the rate on the fixed grid, until `until`; at most `max`. `motion` (with its
 * effect time of the system's start and speed) gives rate over distance.
 */
export function spawnTimes(sys: Sys, seed: number, until: number, motionAt?: (tau: number, out: Float64Array) => boolean): number[] {
  const out: number[] = [];
  const dur = sys.duration;
  for (let b = 0; b < sys.bursts.length; b++) {
    const bu = sys.bursts[b] as Sys['bursts'][number];
    const cycles = bu.cycles > 0 ? bu.cycles : 1;
    for (let loop = 0; loop * dur < until; loop++) {
      for (let k = 0; k < cycles; k++) {
        const t = loop * dur + bu.t + k * (bu.interval || 0);
        if (t >= until || (!sys.loop && t > dur)) break;
        const slot = 100000 + b * 4096 + loop * 64 + k;
        if (bu.p < 1 && rnd(seed, sys.index, slot, 1) > bu.p) continue;
        const n = Math.round(mmc(bu.count, (t % dur) / dur, rnd(seed, sys.index, slot, 2)));
        for (let j = 0; j < n; j++) out.push(t);
      }
      if (!sys.loop) break;
    }
  }
  const rate = sys.rate;
  const byTime = rate && (rate.m !== 0 || rate.s > 0);
  const byDistance = sys.rateDist && motionAt && (sys.rateDist.m !== 0 || sys.rateDist.s > 0);
  if (byTime || byDistance) {
    const end = sys.loop ? until : Math.min(until, dur);
    let acc = 0;
    const a = new Float64Array(3), b = new Float64Array(3);
    let moving = byDistance ? (motionAt)(0, a) : false;
    for (let t = 0; t < end - 1e-9; t += STEP) {
      const n = (t % dur) / dur;
      if (byTime) acc += mmc(rate, n, 0.5) * STEP;
      if (byDistance && moving) {
        moving = (motionAt)(t + STEP, b);
        acc += mmc(sys.rateDist, n, 0.5) * Math.hypot((b[0] as number) - (a[0] as number), (b[1] as number) - (a[1] as number), (b[2] as number) - (a[2] as number));
        a.set(b);
      }
      while (acc >= 1) {
        out.push(t + STEP);
        acc -= 1;
      }
    }
  }
  out.sort((x, y) => x - y);
  if (out.length > sys.max) out.length = sys.max;
  return out;
}

/**
 * The scale of a system's particles (size, speeds, forces, limits, all alike): the node's lossy scale under the
 * place for hierarchy, its own scale for local, none for shape.
 */
export function kinOf(sys: Sys, xf: Pose, place: number): number {
  return sys.scaling === 0 ? (xf.s[0] ?? 1) * place : sys.scaling === 1 ? sys.own : 1;
}

/** The scale of the effect's place a system takes for its shape and for its particles (size, speed). */
export function scales(sys: Sys, xf: Pose, place: number): { shape: Vec3; kin: number } {
  const s0 = xf.s[0] ?? 1, s1 = xf.s[1] ?? 1, s2 = xf.s[2] ?? 1;
  const kin = kinOf(sys, xf, place);
  // Local: the node's own scale only, none of its parents' or the place's.
  const [x, y, z] = sys.stretch;
  return sys.scaling === 1 ? { shape: [kin * x, kin * y, kin * z], kin } : { shape: [s0 * place, s1 * place, s2 * place], kin };
}

/** Start values of particles, one row per particle (structure of arrays). */
export interface Births {
  n: number;
  /** Effect time (s) of the birth. */
  born: Float64Array;
  /** Lifetime on the system's clock. */
  life: Float32Array;
  /** Position and velocity at birth (the effect root's space, the place's scale applied). */
  p0: Float32Array;
  v0: Float32Array;
  size: Float32Array;
  rot: Float32Array;
  rdir: Float32Array;
  col: Float32Array;
  r: Float32Array;
  grav: Float32Array;
}

export function births(n: number): Births {
  return {
    n,
    born: new Float64Array(n), life: new Float32Array(n), p0: new Float32Array(n * 3), v0: new Float32Array(n * 3),
    size: new Float32Array(n * 3), rot: new Float32Array(n * 3), rdir: new Float32Array(n), col: new Float32Array(n * 4),
    r: new Float32Array(n), grav: new Float32Array(n),
  };
}

const pos = new Float64Array(3), dir = new Float64Array(3);

/**
 * Writes particle `i` of `b`: born at effect time `born`, `tNorm` into its system's duration; `origin` (the effect
 * root's space) when a sub-emitter plays where its parent is, else at the system's own node.
 */
export function startState(
  sys: Sys, xf: Pose, place: number, seed: number, idx: number, tNorm: number, born: number, b: Births, i: number,
  origin: Readonly<Vec3> | null,
): void {
  const si = sys.index;
  const { shape: ss, kin } = scales(sys, xf, place);
  b.born[i] = born;
  b.life[i] = Math.max(1e-3, mmc(sys.lifetime, tNorm, rnd(seed, si, idx, 1)));
  const speed = mmc(sys.startSpeed, tNorm, rnd(seed, si, idx, 2)) * kin;
  pos[0] = 0; pos[1] = 0; pos[2] = 0; dir[0] = 0; dir[1] = 0; dir[2] = 1;
  if (sys.shape) shapeSample(sys.shape, seed, si, idx, pos, dir);
  const q = xf.q as Quat;
  qrot(q, (pos[0]) * ss[0], (pos[1]) * ss[1], (pos[2]) * ss[2], v3);
  const o0 = origin ? origin[0] : (xf.p[0] ?? 0) * place;
  const o1 = origin ? origin[1] : (xf.p[1] ?? 0) * place;
  const o2 = origin ? origin[2] : (xf.p[2] ?? 0) * place;
  b.p0[i * 3] = (v3[0] as number) + o0;
  b.p0[i * 3 + 1] = (v3[1] as number) + o1;
  b.p0[i * 3 + 2] = (v3[2] as number) + o2;
  const [ax, ay, az] = sys.stretch;
  qrot(q, dir[0] * ax, dir[1] * ay, dir[2] * az, v3);
  b.v0[i * 3] = (v3[0] as number) * speed;
  b.v0[i * 3 + 1] = (v3[1] as number) * speed;
  b.v0[i * 3 + 2] = (v3[2] as number) * speed;
  const m = sys.data.main;
  const rs = rnd(seed, si, idx, 3);
  const s0 = mmc(sys.size[0] ?? null, tNorm, rs) * kin;
  b.size[i * 3] = s0;
  b.size[i * 3 + 1] = m.size3 ? mmc(sys.size[1] ?? null, tNorm, rnd(seed, si, idx, 4)) * kin : s0;
  b.size[i * 3 + 2] = m.size3 ? mmc(sys.size[2] ?? null, tNorm, rnd(seed, si, idx, 5)) * kin : s0;
  b.rot[i * 3] = m.rot3 ? mmc(sys.rot[0] ?? null, tNorm, rnd(seed, si, idx, 6)) : 0;
  b.rot[i * 3 + 1] = m.rot3 ? mmc(sys.rot[1] ?? null, tNorm, rnd(seed, si, idx, 7)) : 0;
  b.rot[i * 3 + 2] = mmc(sys.rot[2] ?? null, tNorm, rnd(seed, si, idx, 8));
  b.rdir[i] = m.flip > 0 && rnd(seed, si, idx, 9) < m.flip * 0.5 ? -1 : 1;
  if (sys.color) mmg(sys.color, tNorm, rnd(seed, si, idx, 10), b.col, i * 4);
  else b.col.fill(1, i * 4, i * 4 + 4);
  b.r[i] = rnd(seed, si, idx, 20);
  b.grav[i] = mmc(sys.gravity, tNorm, rnd(seed, si, idx, 21)) * kin;
}

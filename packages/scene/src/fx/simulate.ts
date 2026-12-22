// Motion of one particle on the fixed 1/60 s grid of its system's clock, from its birth: gravity, force, velocity
// over lifetime (linear and orbital), the speed limit and drag, noise, rotation, collision with (moving) planes. The
// state at an age is cached per particle: playing forward continues it, a jump back restarts it from the birth, so the
// state at a time does not depend on how the clock got there.
import { mmc } from './curves.ts';
import { GRAVITY, kinOf, qrot, rnd, STEP, type Births, type Quat, type Sys, type Timing } from './emit.ts';

/**
 * Integration cache, one row per particle: steps done, then x y z vx vy vz rot life (life shrinks on collisions),
 * the animated velocity of the last step (velocity over lifetime, orbit, noise), which the draw between grid points
 * carries on, and the turns about X and Y over its lifetime (a mesh's; `rot` is the one about Z).
 */
export interface Cache {
  k: Int32Array;
  s: Float64Array;
  dead: Uint8Array;
}

/** Numbers per particle in the cache. */
export const ROW = 13;

export function cache(n: number): Cache {
  return { k: new Int32Array(n).fill(-1), s: new Float64Array(n * ROW), dead: new Uint8Array(n) };
}

/** A particle at an age: position, velocity (for stretched billboards), rotation, normalized age. */
export interface Sample {
  x: number; y: number; z: number; vx: number; vy: number; vz: number; rot: number; n: number;
  /** Turned since its birth about X and Y, rad (a mesh). */
  rx: number; ry: number;
}

export function sample(): Sample {
  return { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, rot: 0, n: 0, rx: 0, ry: 0 };
}

const v3 = new Float64Array(3);
const w3 = new Float64Array(3);

/** Smooth value noise in [-1, 1] of (seed, channel, x). */
function noise1(seed: number, ch: number, x: number): number {
  const i = Math.floor(x);
  const f = x - i;
  const a = rnd(seed, 977, i, ch), b = rnd(seed, 977, i + 1, ch);
  const s = f * f * (3 - 2 * f);
  return (a + (b - a) * s) * 2 - 1;
}

function fbm(seed: number, ch: number, x: number, octaves: number, mul: number, scale: number): number {
  let sum = 0, amp = 1, freq = 1, norm = 0;
  for (let o = 0; o < octaves; o++) {
    sum += noise1(seed, ch + o * 7, x * freq) * amp;
    norm += amp;
    amp *= mul;
    freq *= scale;
  }
  return norm > 0 ? sum / norm : 0;
}

/** Height of a collision plane (the effect root's space, the place applied) at effect time `t`. */
function planeY(pl: Timing['planes'][number], place: number, t: number): number {
  const move = pl.dy ? pl.dy * Math.min(1, Math.max(0, (t - (pl.delay ?? 0)) / (pl.dt ?? 1))) : 0;
  return (pl.y + move) * place;
}

/**
 * Brings particle `i` to `age` (the system's clock) and writes it into `out`; false when it is not alive then. `seed`
 * keys its noise, `place` the scale of the planes and the orbit's centre.
 */
export function advance(sys: Sys, tm: Timing, b: Births, c: Cache, i: number, age: number, place: number, seed: number, out: Sample): boolean {
  const life0 = b.life[i] as number;
  if (age < 0 || age >= life0) return false;
  const s = c.s;
  const o = i * ROW;
  let k = c.k[i] as number;
  if (k < 0 || k * STEP > age + 1e-9) {
    k = 0;
    s[o] = b.p0[i * 3] as number; s[o + 1] = b.p0[i * 3 + 1] as number; s[o + 2] = b.p0[i * 3 + 2] as number;
    s[o + 3] = b.v0[i * 3] as number; s[o + 4] = b.v0[i * 3 + 1] as number; s[o + 5] = b.v0[i * 3 + 2] as number;
    s[o + 6] = b.rot[i * 3 + 2] as number;
    s[o + 7] = life0;
    s[o + 8] = 0; s[o + 9] = 0; s[o + 10] = 0; s[o + 11] = 0; s[o + 12] = 0;
    c.dead[i] = 0;
  }
  const r = b.r[i] as number;
  const q = tm.xf.q as Quat;
  const g = GRAVITY * (b.grav[i] as number);
  const born = b.born[i] as number;
  const { force: frc, vol, limit: lim, rotol, collision: col, noise, rotBySpeed: rbs } = sys;
  const damp = lim ? 1 - Math.pow(1 - Math.min(1, Math.max(0, lim.dampen)), STEP * 30) : 0;
  const rdir = b.rdir[i] as number;
  const kin = kinOf(sys, tm.xf, place);
  const nseed = seed ^ Math.imul(i + 1, 0x9e3779b1) ^ sys.index;
  let x = s[o] as number, y = s[o + 1] as number, z = s[o + 2] as number;
  let vx = s[o + 3] as number, vy = s[o + 4] as number, vz = s[o + 5] as number;
  let rot = s[o + 6] as number, life = s[o + 7] as number;
  let dead = c.dead[i] === 1;
  let ax = s[o + 8] as number, ay = s[o + 9] as number, az = s[o + 10] as number;
  let rx = s[o + 11] as number, ry = s[o + 12] as number;
  while (!dead && (k + 1) * STEP <= age + 1e-9) {
    const a = k * STEP;
    const n = a / life0;
    vy += g * STEP;
    if (frc) {
      let fx = mmc(frc.x, n, r), fy = mmc(frc.y, n, r), fz = mmc(frc.z, n, r);
      if (!frc.world) { qrot(q, fx, fy, fz, v3); fx = v3[0] as number; fy = v3[1] as number; fz = v3[2] as number; }
      vx += fx * STEP * kin; vy += fy * STEP * kin; vz += fz * STEP * kin;
    }
    ax = 0; ay = 0; az = 0;
    if (vol) {
      ax = mmc(vol.x, n, r); ay = mmc(vol.y, n, r); az = mmc(vol.z, n, r);
      if (!vol.world) { qrot(q, ax, ay, az, v3); ax = v3[0] as number; ay = v3[1] as number; az = v3[2] as number; }
      ax *= kin; ay *= kin; az *= kin;
      if (vol.orbital) {
        const ox = mmc(vol.orbital[0] ?? null, n, r), oy = mmc(vol.orbital[1] ?? null, n, r), oz = mmc(vol.orbital[2] ?? null, n, r);
        if (ox !== 0 || oy !== 0 || oz !== 0) {
          qrot(q, ox, oy, oz, w3);
          const cx = (tm.xf.p[0] ?? 0) * place, cy = (tm.xf.p[1] ?? 0) * place, cz = (tm.xf.p[2] ?? 0) * place;
          const dx = x - cx, dy = y - cy, dz = z - cz;
          const wx = w3[0] as number, wy = w3[1] as number, wz = w3[2] as number;
          ax += wy * dz - wz * dy; ay += wz * dx - wx * dz; az += wx * dy - wy * dx;
        }
      }
      if (vol.speedMod) {
        const m = mmc(vol.speedMod, n, r);
        ax += vx * (m - 1); ay += vy * (m - 1); az += vz * (m - 1);
      }
    }
    if (lim) {
      const L = mmc(lim.mag, n, r) * kin;
      const sp = Math.hypot(vx + ax, vy + ay, vz + az);
      if (sp > L && sp > 0) {
        const f = 1 - damp * (1 - L / sp);
        vx *= f; vy *= f; vz *= f;
      }
      if (lim.drag) {
        const d = Math.max(0, 1 - mmc(lim.drag, n, r) * STEP);
        vx *= d; vy *= d; vz *= d;
      }
    }
    if (noise) {
      const st = mmc(noise.x, n, r) * (noise.amount ? mmc(noise.amount, n, r) : 1) * kin;
      if (st !== 0) {
        const sy = noise.y ? mmc(noise.y, n, r) * kin : st, sz = noise.z ? mmc(noise.z, n, r) * kin : st;
        const ph = a * noise.freq + mmc(noise.scroll, n, r) * a;
        ax += st * fbm(nseed, 1, ph, noise.octaves, noise.octaveMul, noise.octaveScale);
        ay += sy * fbm(nseed, 2, ph, noise.octaves, noise.octaveMul, noise.octaveScale);
        az += sz * fbm(nseed, 3, ph, noise.octaves, noise.octaveMul, noise.octaveScale);
      }
    }
    x += (vx + ax) * STEP; y += (vy + ay) * STEP; z += (vz + az) * STEP;
    if (rotol) {
      rot += mmc(rotol.z, n, r) * STEP * rdir;
      rx += mmc(rotol.x, n, r) * STEP * rdir;
      ry += mmc(rotol.y, n, r) * STEP * rdir;
    }
    if (rbs) {
      const sp = Math.hypot(vx + ax, vy + ay, vz + az);
      const u = rbs.hi > rbs.lo ? Math.min(1, Math.max(0, (sp - rbs.lo) / (rbs.hi - rbs.lo))) : 0;
      rot += mmc(rbs.z, u, r) * STEP * rdir;
    }
    if (col) {
      for (const pl of tm.planes) {
        const py = planeY(pl, place, born + (a + STEP) / sys.speed);
        const rad = (b.size[i * 3] as number) * 0.5 * col.radiusScale;
        if (y - rad < py && vy < 0) {
          y = py + rad;
          const bounce = mmc(col.bounce, n, r), dmp = mmc(col.dampen, n, r);
          vy = -vy * bounce;
          vx *= 1 - dmp; vz *= 1 - dmp; vy *= 1 - dmp;
          life -= life0 * mmc(col.loss, n, r);
          if (Math.hypot(vx, vy, vz) < col.minKill * kin || life <= (k + 1) * STEP) dead = true;
        }
      }
    }
    k++;
  }
  s[o] = x; s[o + 1] = y; s[o + 2] = z; s[o + 3] = vx; s[o + 4] = vy; s[o + 5] = vz; s[o + 6] = rot; s[o + 7] = life;
  s[o + 8] = ax; s[o + 9] = ay; s[o + 10] = az; s[o + 11] = rx; s[o + 12] = ry;
  c.k[i] = k;
  c.dead[i] = dead ? 1 : 0;
  if (dead || age >= life) return false;
  // Between grid points: the last state carried on linearly, so drawing stays smooth.
  const frac = age - k * STEP;
  out.x = x + (vx + ax) * frac; out.y = y + (vy + ay) * frac; out.z = z + (vz + az) * frac;
  out.vx = vx + ax; out.vy = vy + ay; out.vz = vz + az; out.rot = rot; out.rx = rx; out.ry = ry; out.n = age / life0;
  return true;
}

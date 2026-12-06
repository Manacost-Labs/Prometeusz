// Unity's MinMaxCurve and MinMaxGradient as the particle systems evaluate them, prepared once from the file into
// flat typed arrays (no objects per evaluation). Curves are AnimationCurves with Hermite keys, clamped outside their
// keys; a key whose out slope or the next key's in slope is infinite holds its value (a stepped key).
import type { ColorData, CurveData, FileNum, GradientData, KeyData } from './types.ts';

/** A number of the file: "Infinity", "-Infinity" and "NaN" are the non-finite floats (docs/assets.md "Material"). */
export function num(v: FileNum | undefined | null, fallback = 0): number {
  if (typeof v === 'number') return v;
  if (v === 'Infinity') return Infinity;
  if (v === '-Infinity') return -Infinity;
  if (v === 'NaN') return NaN;
  return fallback;
}

/** Keys as `[t, v, in, out]` quadruples. */
export type Keys = Float64Array;

export function keysOf(list: readonly KeyData[] | null | undefined): Keys | null {
  if (!list || list.length === 0) return null;
  const out = new Float64Array(list.length * 4);
  list.forEach((k, i) => {
    out[i * 4] = num(k[0]);
    out[i * 4 + 1] = num(k[1]);
    out[i * 4 + 2] = num(k[2]);
    out[i * 4 + 3] = num(k[3]);
  });
  return out;
}

/** The curve at `t` (normalized time). */
export function curveAt(k: Keys, t: number): number {
  const n = k.length >> 2;
  if (n === 1 || t <= (k[0] as number)) return k[1] as number;
  const last = (n - 1) * 4;
  if (t >= (k[last] as number)) return k[last + 1] as number;
  let i = 0;
  while (i < n - 2 && t > (k[(i + 1) * 4] as number)) i++;
  const a = i * 4;
  const t0 = k[a] as number, v0 = k[a + 1] as number, o0 = k[a + 3] as number;
  const t1 = k[a + 4] as number, v1 = k[a + 5] as number, i1 = k[a + 6] as number;
  const dt = t1 - t0;
  if (dt <= 0) return v1;
  if (!Number.isFinite(o0) || !Number.isFinite(i1)) return v0;
  const s = (t - t0) / dt, s2 = s * s, s3 = s2 * s;
  return (2 * s3 - 3 * s2 + 1) * v0 + (s3 - 2 * s2 + s) * dt * o0 + (-2 * s3 + 3 * s2) * v1 + (s3 - s2) * dt * i1;
}

/** A prepared MinMaxCurve. */
export interface Curve {
  readonly m: number;
  readonly s: number;
  readonly n: number;
  readonly c: Keys | null;
  readonly d: Keys | null;
}

export const ZERO: Curve = { m: 0, s: 0, n: 0, c: null, d: null };

export function curveOf(v: CurveData | null | undefined): Curve | null {
  if (!v) return null;
  return { m: v.m, s: num(v.s), n: num(v.n), c: keysOf(v.c), d: keysOf(v.d) };
}

/** The value at normalized time `t` for the particle's random `r` (0..1). */
export function mmc(v: Curve | null, t: number, r: number): number {
  if (!v) return 0;
  switch (v.m) {
    case 0:
      return v.s;
    case 1:
      return v.c ? v.s * curveAt(v.c, t) : v.s;
    case 2: {
      const b = v.c ? curveAt(v.c, t) : 1;
      const a = v.d ? curveAt(v.d, t) : b;
      return v.s * (a + (b - a) * r);
    }
    default:
      return v.n + (v.s - v.n) * r;
  }
}

/** The largest value a MinMaxCurve can take. */
export function maxOf(v: Curve | null): number {
  if (!v) return 0;
  const top = (k: Keys | null): number => {
    if (!k) return 1;
    let m = -Infinity;
    for (let i = 1; i < k.length; i += 4) m = Math.max(m, k[i] as number);
    return m;
  };
  switch (v.m) {
    case 0: return v.s;
    case 1: return v.s * top(v.c);
    case 2: return v.s * Math.max(top(v.c), top(v.d));
    default: return Math.max(v.s, v.n);
  }
}

/** A curve is constant over the life of a particle (its value needs no time). */
export function constant(v: Curve | null): boolean {
  return !v || v.m === 0 || v.m === 3;
}

/** A prepared Gradient: colour keys `[t, r, g, b]`, alpha keys `[t, a]`. */
export interface Gradient {
  readonly c: Float64Array;
  readonly a: Float64Array;
  readonly fixed: boolean;
}

export function gradientOf(g: GradientData | null | undefined): Gradient | null {
  if (!g || g.c.length === 0 || g.a.length === 0) return null;
  const c = new Float64Array(g.c.length * 4);
  g.c.forEach((k, i) => { for (let j = 0; j < 4; j++) c[i * 4 + j] = k[j] ?? 0; });
  const a = new Float64Array(g.a.length * 2);
  g.a.forEach((k, i) => { a[i * 2] = k[0] ?? 0; a[i * 2 + 1] = k[1] ?? 1; });
  return { c, a, fixed: g.f === 1 };
}

/** Index of the key interval holding `t` in keys of `w` numbers each, or -1 / -2 before the first / after the last. */
function interval(k: Float64Array, w: number, t: number): number {
  const n = k.length / w;
  if (n === 1 || t <= (k[0] as number)) return -1;
  if (t >= (k[(n - 1) * w] as number)) return -2;
  let i = 0;
  while (i < n - 2 && t > (k[(i + 1) * w] as number)) i++;
  return i;
}

/** The gradient at `t` into `out` at `o` (r, g, b, a). Fixed: a key's colour holds until the next key's time. */
export function gradAt(g: Gradient, t: number, out: Float32Array | Float64Array, o: number): void {
  const c = g.c;
  const i = interval(c, 4, t);
  if (i < 0) {
    const at = i === -1 ? 0 : c.length - 4;
    out[o] = c[at + 1] as number;
    out[o + 1] = c[at + 2] as number;
    out[o + 2] = c[at + 3] as number;
  } else {
    const a0 = i * 4, a1 = a0 + 4;
    if (g.fixed) {
      out[o] = c[a1 + 1] as number;
      out[o + 1] = c[a1 + 2] as number;
      out[o + 2] = c[a1 + 3] as number;
    } else {
      const s = (t - (c[a0] as number)) / Math.max(1e-6, (c[a1] as number) - (c[a0] as number));
      for (let j = 1; j < 4; j++) out[o + j - 1] = (c[a0 + j] as number) + ((c[a1 + j] as number) - (c[a0 + j] as number)) * s;
    }
  }
  const a = g.a;
  const k = interval(a, 2, t);
  if (k < 0) {
    out[o + 3] = a[k === -1 ? 1 : a.length - 1] as number;
  } else {
    const b0 = k * 2, b1 = b0 + 2;
    out[o + 3] = g.fixed
      ? (a[b1 + 1] as number)
      : (a[b0 + 1] as number) + ((a[b1 + 1] as number) - (a[b0 + 1] as number)) * (t - (a[b0] as number)) / Math.max(1e-6, (a[b1] as number) - (a[b0] as number));
  }
}

/** A prepared MinMaxGradient. */
export interface Color {
  readonly m: number;
  readonly a: Float64Array;
  readonly b: Float64Array;
  readonly ga: Gradient | null;
  readonly gb: Gradient | null;
}

export function colorOf(v: ColorData | null | undefined): Color | null {
  if (!v) return null;
  const four = (x: readonly number[] | undefined): Float64Array => Float64Array.from([x?.[0] ?? 1, x?.[1] ?? 1, x?.[2] ?? 1, x?.[3] ?? 1]);
  return { m: v.m, a: four(v.a), b: four(v.b), ga: gradientOf(v.ga), gb: gradientOf(v.gb) };
}

const tmp = new Float64Array(8);

/** The colour at normalized time `t` for the random `r` into `out` at `o`. */
export function mmg(v: Color, t: number, r: number, out: Float32Array | Float64Array, o: number): void {
  switch (v.m) {
    case 0:
      for (let j = 0; j < 4; j++) out[o + j] = v.a[j] as number;
      return;
    case 1:
      if (v.ga) gradAt(v.ga, t, out, o);
      else for (let j = 0; j < 4; j++) out[o + j] = v.a[j] as number;
      return;
    case 2:
      for (let j = 0; j < 4; j++) out[o + j] = (v.b[j] as number) + ((v.a[j] as number) - (v.b[j] as number)) * r;
      return;
    case 3: {
      if (!v.ga || !v.gb) {
        for (let j = 0; j < 4; j++) out[o + j] = 1;
        return;
      }
      gradAt(v.ga, t, tmp, 0);
      gradAt(v.gb, t, tmp, 4);
      for (let j = 0; j < 4; j++) out[o + j] = (tmp[4 + j] as number) + ((tmp[j] as number) - (tmp[4 + j] as number)) * r;
      return;
    }
    default:
      if (v.ga) gradAt(v.ga, r, out, o);
      else for (let j = 0; j < 4; j++) out[o + j] = 1;
  }
}

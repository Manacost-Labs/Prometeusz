// The ops' values in time: iTween's eases, a float variable's curve, the clip of an `anim` op (`nodes.ts`).
import { sample, type ClipKey } from '../screens/clips.ts';
import type { NodeEffectData, NodeOp } from './node-data.ts';

/** iTween's ease types by the index fsm.json `easeTypes` gives them (37.2); the others are drawn linear. */
export function easeOf(index: number | undefined, x: number): number {
  const t = Math.min(Math.max(x, 0), 1);
  switch (index) {
    case 0: return t * t;
    case 1: return t * (2 - t);
    case 2: return t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t;
    case 3: return t * t * t;
    case 4: return (t - 1) ** 3 + 1;
    case 12: return 1 - Math.cos((t * Math.PI) / 2);
    case 13: return Math.sin((t * Math.PI) / 2);
    case 14: return -(Math.cos(Math.PI * t) - 1) / 2;
    case 15: return t === 0 ? 0 : 2 ** (10 * (t - 1));
    case 16: return t >= 1 ? 1 : 1 - 2 ** (-10 * t);
    case 26: return t * t * (2.70158 * t - 1.70158);
    case 27: { const u = t - 1; return u * u * (2.70158 * u + 1.70158) + 1; }
    case 30: return t === 0 || t === 1 ? t : 2 ** (-10 * t) * Math.sin(((t - 0.075) * 2 * Math.PI) / 0.3) + 1;
    default: return t;
  }
}

/** A `float` op's curve as clip keys (an AnimateFloat), null for an EaseFloat. */
function floatKeys(o: NodeOp): ClipKey[] | null {
  if (!o.keys || o.keys.length === 0) return null;
  return o.keys.map((k) => ({ t: Number(k[0]), v: [Number(k[1])], in: [k[2] ?? 0], out: [k[3] ?? 0] }));
}

const KEYS = new WeakMap<NodeOp, ClipKey[] | null>();
const ONE: number[] = [0];

/** The value of a variable at `t` from its `float` ops (an AnimateFloat curve, an EaseFloat), else its default. */
export function floatAt(ops: readonly NodeOp[], name: string, fallback: number, t: number): number {
  let v = fallback;
  for (const o of ops) {
    if (o.op !== 'float' || o.var !== name || o.t > t) continue;
    const u = t - o.t;
    let keys = KEYS.get(o);
    if (keys === undefined) KEYS.set(o, (keys = floatKeys(o)));
    if (keys) {
      const end = keys[keys.length - 1]?.t ?? 0;
      // AnimateFloatV2 stretches its curve over `time` and divides it by `speed`.
      const stretch = o.time !== undefined && o.time > 0 && end > 0 ? end / o.time : 1;
      v = sample(keys, u * stretch * (o.speed ?? 1), ONE)[0] ?? v;
    } else if (typeof o.from === 'number' && typeof o.to === 'number') {
      v = o.from + (o.to - o.from) * easeOf(o.ease, (o.time ?? 0) > 0 ? u / (o.time ?? 1) : 1);
    }
  }
  return v;
}

/**
 * The clip id of each `anim` op: its own (P2g), else the clip of that name among its node's `animations` (a pack before
 * P2g names the clip only).
 */
export function withClipIds(ops: readonly NodeOp[], data: NodeEffectData): NodeOp[] {
  return ops.map((o) => {
    if (o.op !== 'anim' || o.clip || !o.name) return o;
    const own = data.animations?.find((a) => a.path === o.node)?.clips?.find((id) => id.slice(0, id.lastIndexOf('.')) === o.name);
    return own ? { ...o, clip: own } : o;
  });
}

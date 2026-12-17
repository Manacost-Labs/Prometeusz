// Easing curves by the names the client uses (iTween easeType; research-3d.md section 4) plus the step.
import { VIDEO } from './timings.ts';

export type Ease = 'linear' | 'step' | 'inQuad' | 'outQuad' | 'inOutQuad' | 'inCubic' | 'outExpo' | 'outBack' | 'outElastic' | 'splatPop';

export function ease(kind: Ease, x: number): number {
  const t = Math.min(Math.max(x, 0), 1);
  switch (kind) {
    case 'linear':
      return t;
    case 'step':
      return t < 1 ? 0 : 1;
    case 'inQuad':
      return t * t;
    case 'outQuad':
      return t * (2 - t);
    case 'inOutQuad':
      return t < 0.5 ? 2 * t * t : 1 - (2 - 2 * t) ** 2 / 2;
    case 'inCubic':
      // iTween easeInCubic: a quest's progress shrinking away (`Card_Play_Quest`'s ScaleDown).
      return t * t * t;
    case 'outExpo':
      // iTween's default easeType (a zone move takes 1 s with it in the client).
      return t >= 1 ? 1 : 1 - 2 ** (-10 * t);
    case 'outBack': {
      const s = 1.70158;
      const u = t - 1;
      return u * u * ((s + 1) * u + s) + 1;
    }
    case 'splatPop':
      return splatPop(t);
    case 'outElastic':
      // iTween easeOutElastic: the taunt shield and the divine shield grow in with it (FSM).
      if (t === 0 || t === 1) return t;
      return 2 ** (-10 * t) * Math.sin(((t - 0.075) * (2 * Math.PI)) / 0.3) + 1;
  }
}

/**
 * A damage splat's size over its growth (`VIDEO.splatPop`, x in 0..1 of `VIDEO.splatGrow`): straight between the rows
 * as it comes, eased in and out about its largest and smallest (no corner at either).
 */
function splatPop(x: number): number {
  const rows = VIDEO.splatPop;
  const ms = x * VIDEO.splatGrow;
  let i = 0;
  while (i < rows.length - 2 && ms > (rows[i + 1] as readonly [number, number])[0]) i++;
  const [t0, v0] = rows[i] as readonly [number, number];
  const [t1, v1] = rows[i + 1] as readonly [number, number];
  const u = Math.min(1, Math.max(0, (ms - t0) / (t1 - t0)));
  // From the largest on, a half cosine between rows; before it, straight.
  const w = t0 >= SPLAT_PEAK ? (1 - Math.cos(Math.PI * u)) / 2 : t1 >= SPLAT_PEAK && t0 < SPLAT_PEAK && i > 0 ? Math.sin((Math.PI / 2) * u) : u;
  return v0 + (v1 - v0) * w;
}

/** The row of the splat's largest size. */
const SPLAT_PEAK = 100;

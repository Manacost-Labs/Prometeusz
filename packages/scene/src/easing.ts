// Easing curves by the names the client uses (iTween easeType; research-3d.md section 4) plus the step.

export type Ease = 'linear' | 'step' | 'inQuad' | 'outQuad' | 'inOutQuad' | 'outExpo' | 'outBack' | 'outElastic';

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
    case 'outExpo':
      // iTween's default easeType (a zone move takes 1 s with it in the client).
      return t >= 1 ? 1 : 1 - 2 ** (-10 * t);
    case 'outBack': {
      const s = 1.70158;
      const u = t - 1;
      return u * u * ((s + 1) * u + s) + 1;
    }
    case 'outElastic':
      // iTween easeOutElastic: the taunt shield and the divine shield grow in with it (FSM).
      if (t === 0 || t === 1) return t;
      return 2 ** (-10 * t) * Math.sin(((t - 0.075) * (2 * Math.PI)) / 0.3) + 1;
  }
}

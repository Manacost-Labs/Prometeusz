import type { Builder } from './choreo.ts';
import { KIND_MS, VIDEO } from './timings.ts';

// The replay UI's partner badge, at 93% across the 16:9 board and halfway down. This is a viewing cue.
const portal = { x: 0.25, y: 2.88, z: -5.05, rot: -15, scale: 0.18 };

/** Move only the known card that left or entered our hand. A missing card still has its step and caption. */
export function transfer(b: Builder, key: string | null, kind: 'Pass' | 'Receive'): void {
  if (!key) return;
  const out = kind === 'Pass';
  const card = out ? b.before(key) : b.after(key);
  if (card?.kind !== 'hand' || card.side !== 'L' || (out ? b.after(key) : b.before(key))) return;
  const from = out ? card : portal;
  const to = out ? portal : card;
  const duration = KIND_MS[kind];
  for (const prop of ['x', 'y', 'z', 'rot'] as const) {
    b.add(key, prop, 0, duration, from[prop], to[prop], 'inOutQuad', 'main');
  }
  const half = duration / 2;
  b.add(key, 'scale', 0, half, from.scale, 1, 'outQuad', 'main');
  b.add(key, 'scale', half, half, 1, to.scale, 'inQuad', 'main');
  b.bump(key, 'lift', 0, duration, 1, 'main');
  b.add(key, 'alpha', out ? duration - 130 : 0, 130, out ? 1 : 0, out ? 0 : 1, 'linear', 'main');
}

/** Swap the friendly row whole. Coming into view is neither a summon nor a death. */
export function swapRows(b: Builder): void {
  const hasPartner = (state: Builder['prev']): boolean => Object.values(state.objects).some(o => o.partner);
  if (hasPartner(b.prev) === hasPartner(b.next)) return;
  // The last minion dying to an empty row is still a real death. A handoff can itself be in a Deaths step.
  if (!Object.values(b.next.objects).some(o => o.kind === 'minion' && (o.side === 'P' || o.side === 'L'))) return;
  const at = b.prev.board === b.next.board ? 0 : VIDEO.boardSwap;
  for (const o of Object.values(b.prev.objects)) {
    if (o.kind === 'minion' && (o.side === 'P' || o.side === 'L') && !b.after(o.key)) b.leave(o.key, at, 0, 0, 'leave');
  }
  for (const o of Object.values(b.next.objects)) {
    if (o.kind === 'minion' && (o.side === 'P' || o.side === 'L') && !b.before(o.key)) b.enter(o.key, at, 0, 0, 'main');
  }
}

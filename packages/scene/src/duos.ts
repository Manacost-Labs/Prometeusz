import type { Builder } from './choreo.ts';
import type { Obj, SceneState } from './model.ts';
import { unproject, VIDEO_H, VIDEO_W } from './screens/layout.ts';
import { KIND_MS, VIDEO } from './timings.ts';

/**
 * The replay UI's partner badge, at 93% across what the canvas shows of the 16:9 board (`visible` of its width, around
 * the middle) and halfway down. This is a viewing cue.
 */
function portalAt(visible: number): { x: number; y: number; z: number; rot: number; scale: number } {
  const [x, y, z] = unproject((0.5 + 0.43 * visible) * VIDEO_W, 0.5 * VIDEO_H, 2.88);
  return { x, y, z, rot: -15, scale: 0.18 };
}

/** The visible winning row feeds its stars to the team hero, including after a handoff. */
export function roundSurvivors(state: SceneState, won: boolean): Obj[] {
  return Object.values(state.objects).filter(o => o.kind === 'minion' && (won ? o.side === 'L' || o.side === 'P' : o.side === 'O'));
}

/** Move only the known card that left or entered our hand. A missing card still has its step and caption. */
export function transfer(b: Builder, key: string | null, kind: 'Pass' | 'Receive', visible = 1): void {
  if (!key) return;
  const out = kind === 'Pass';
  const card = out ? b.before(key) : b.after(key);
  if (card?.kind !== 'hand' || card.side !== 'L' || (out ? b.after(key) : b.before(key))) return;
  const portal = portalAt(visible);
  const from = out ? card : portal;
  const to = out ? portal : card;
  const duration = KIND_MS[kind];
  // Bend around the friendly row. The inbound card retraces the same arc in reverse.
  b.add(key, 'x', 0, duration, from.x, to.x, out ? 'outQuad' : 'inQuad', 'main');
  b.add(key, 'z', 0, duration, from.z, to.z, out ? 'inQuad' : 'outQuad', 'main');
  for (const prop of ['y', 'rot'] as const) {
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

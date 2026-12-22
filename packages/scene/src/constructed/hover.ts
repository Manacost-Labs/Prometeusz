import { pointedAt, type FrameBox } from '../hit.ts';
import type { Obj, SceneState } from '../model.ts';
import { SIGNATURE } from './signature.ts';
import { TEXT_DELAY, TEXT_OFF } from './signature-text.ts';

const DURATION = 140;
type Point = { x: number; y: number };

export function hoverableHand(card: Obj | null | undefined): card is Obj {
  return card?.kind === 'hand' && card.side === 'L' && card.cardId !== '' && !card.key.startsWith('cn:');
}

/** `code.hand.mouseOverScale` of the client's hand, and how far up the table the card goes with it (калибровка). */
const OVER = { scale: 1.5, up: 1.98 } as const;

export function handPose(card: Obj, f = 1): Obj {
  return { ...card, z: card.z + OVER.up * f, lift: card.lift + f, rot: card.rot * (1 - f), scale: card.scale * (1 + (OVER.scale - 1) * f) };
}

/** Hover is a display pose. It never writes to the step, changes the card's face, or enters the animation timeline. */
export class HandHover {
  pointer: Point | null = null;
  pose: Obj | null = null;
  moving = false;
  private key: string | null = null;
  private amount = 0;
  private last = 0;
  /** When the pointer came to the card, and whether it is on it. */
  private since = 0;
  private over = false;

  update(state: SceneState, box: FrameBox, now: number, reduced: boolean, enabled: boolean): void {
    if (!enabled || state.phase === 'End') {
      this.key = this.pose = null;
      this.amount = 0;
      this.moving = false;
      this.last = now;
      return;
    }

    const pointer = this.pointer;
    const under = pointer && pointedAt(Object.values(state.objects), pointer.x, pointer.y, box);
    const current = this.key ? state.objects[this.key] : undefined;
    const retained = hoverableHand(current) && current.cardId === this.pose?.cardId && pointer
      && pointedAt([this.pose], pointer.x, pointer.y, box);
    const wanted = hoverableHand(under) ? under : retained ? current : null;
    if (wanted && wanted.key !== this.key) {
      this.key = wanted.key;
      this.amount = 0;
      this.over = false;
      this.last = now;
    }
    if (wanted && !this.over) this.since = now;
    this.over = wanted !== null;
    const card = this.key ? state.objects[this.key] : undefined;
    const delta = Math.min(1, (now - this.last) / DURATION);
    this.last = now;
    this.amount = reduced ? Number(wanted !== null) : wanted ? Math.min(1, this.amount + delta) : Math.max(0, this.amount - delta);
    if (!hoverableHand(card) || (!wanted && this.amount === 0)) {
      this.key = this.pose = null;
      this.amount = 0;
      this.moving = false;
      return;
    }
    const f = this.amount * this.amount * (3 - 2 * this.amount);
    this.pose = handPose(card, f);
    this.moving = this.amount !== Number(wanted !== null);
    if (card.premium !== SIGNATURE) return;
    // Its text comes with the pointer at once and goes `TEXT_DELAY` after, or at once with the pointer. Without motion it stays.
    this.pose.text = !wanted ? TEXT_OFF.whole : reduced ? 0 : now - this.since - TEXT_DELAY;
    this.moving ||= wanted !== null && !reduced && this.pose.text < TEXT_OFF.whole;
  }
}

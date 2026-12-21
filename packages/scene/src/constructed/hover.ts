import { pointedAt, type FrameBox } from '../hit.ts';
import type { Obj, SceneState } from '../model.ts';

const DURATION = 140;
type Point = { x: number; y: number };

function hand(card: Obj | null | undefined): card is Obj {
  return card?.kind === 'hand' && card.side === 'L' && card.cardId !== '' && !card.key.startsWith('cn:');
}

/** Hover is a display pose. It never writes to the step, changes the card's face, or enters the animation timeline. */
export class HandHover {
  pointer: Point | null = null;
  pose: Obj | null = null;
  moving = false;
  private key: string | null = null;
  private amount = 0;
  private last = 0;

  update(state: SceneState, box: FrameBox, now: number, reduced: boolean, enabled: boolean): void {
    if (!enabled || state.objects['cn:end']) {
      this.key = this.pose = null;
      this.amount = 0;
      this.moving = false;
      this.last = now;
      return;
    }

    const pointer = this.pointer;
    const under = pointer && pointedAt(Object.values(state.objects), pointer.x, pointer.y, box);
    const current = this.key ? state.objects[this.key] : undefined;
    const retained = hand(current) && current.cardId === this.pose?.cardId && pointer
      && pointedAt([this.pose], pointer.x, pointer.y, box);
    const wanted = hand(under) ? under : retained ? current : null;
    if (wanted && wanted.key !== this.key) {
      this.key = wanted.key;
      this.amount = 0;
      this.last = now;
    }
    const card = this.key ? state.objects[this.key] : undefined;
    const delta = Math.min(1, (now - this.last) / DURATION);
    this.last = now;
    this.amount = reduced ? Number(wanted !== null) : wanted ? Math.min(1, this.amount + delta) : Math.max(0, this.amount - delta);
    if (!hand(card) || (!wanted && this.amount === 0)) {
      this.key = this.pose = null;
      this.amount = 0;
      this.moving = false;
      return;
    }
    const f = this.amount * this.amount * (3 - 2 * this.amount);
    this.pose = { ...card, z: card.z + 0.84 * f, lift: card.lift + 1.0 * f, rot: card.rot * (1 - f), scale: card.scale * (1 + 0.45 * f) };
    this.moving = this.amount !== Number(wanted !== null);
  }
}

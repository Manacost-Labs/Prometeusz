// What a step healed: by the cards' DAMAGE tags, folded in the file's order (a frame has only the health left, which a
// buff raises too).
import type { CnChange } from '@hearthpulse/hpr';

export class HealFold {
  private readonly damage = new Map<number, number>();

  /** Per card (replay id), the damage the step's tags took off it. */
  step(changes: readonly CnChange[]): ReadonlyMap<number, number> {
    const out = new Map<number, number>();
    for (const ch of changes) {
      if (ch.kind === 'show') this.damage.set(ch.id, ch.tags.DAMAGE ?? 0);
      if (ch.kind !== 'tag' || ch.tag !== 'DAMAGE') continue;
      const off = (this.damage.get(ch.id) ?? 0) - ch.value;
      if (off > 0) out.set(ch.id, (out.get(ch.id) ?? 0) + off);
      this.damage.set(ch.id, ch.value);
    }
    return out;
  }
}

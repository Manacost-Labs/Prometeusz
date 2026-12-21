// The secrets' sheaths and the locations' doors by the file's tags (summary `playDetails`), folded in the file's order.
// The step's number alone gives the state, so seeking shows what playing does.
import type { CnChange } from '@hearthpulse/hpr';

export interface Locks {
  /** Face-up secrets in their sheath (replay ids). */
  sheathed: ReadonlySet<number>;
  /** Locations in play whose doors are shut: LOCATION_ACTION_COOLDOWN. */
  cooling: ReadonlySet<number>;
}

/**
 * EXHAUSTED sheathes a secret and SECRET_LOCKED holds its sheath as it is: the client's FSM leaves both ways (`Sheathed`
 * and `UnSheathed`) for `LockState`, without a clip, while tag 2676 is 1. A secret that comes locked has no sheath (its
 * node is off in the prefab). Once unlocked it follows EXHAUSTED again (допущение: what the client sends then is code).
 */
export class LockFold {
  private readonly secrets = new Map<number, { exhausted: boolean; locked: boolean; sheathed: boolean }>();
  private readonly locations = new Map<number, boolean>();

  /** The state after the step's changes. */
  step(changes: readonly CnChange[]): Locks {
    for (const ch of changes) this.apply(ch);
    return {
      sheathed: new Set([...this.secrets].filter(([, s]) => s.sheathed).map(([id]) => id)),
      cooling: new Set([...this.locations].filter(([, shut]) => shut).map(([id]) => id)),
    };
  }

  private apply(ch: CnChange): void {
    switch (ch.kind) {
      case 'show': {
        // An `E` line replaces the card's tags: one it leaves out is 0.
        const on = (tag: string): boolean => (ch.tags[tag] ?? 0) > 0;
        if (ch.zone === 'SECRET' && ch.cardId !== '') {
          this.secret(ch.id, on('EXHAUSTED'), on('SECRET_LOCKED'));
        } else this.secrets.delete(ch.id);
        if (ch.zone === 'PLAY' && ch.type === 'LOCATION') this.locations.set(ch.id, on('LOCATION_ACTION_COOLDOWN'));
        else this.locations.delete(ch.id);
        return;
      }
      case 'tag': {
        const s = this.secrets.get(ch.id);
        if (s && ch.tag === 'EXHAUSTED') this.secret(ch.id, ch.value > 0, s.locked);
        if (s && ch.tag === 'SECRET_LOCKED') this.secret(ch.id, s.exhausted, ch.value > 0);
        if (ch.tag === 'LOCATION_ACTION_COOLDOWN' && this.locations.has(ch.id)) this.locations.set(ch.id, ch.value > 0);
        return;
      }
      case 'leave':
      case 'die':
      case 'gone':
        this.secrets.delete(ch.id);
        this.locations.delete(ch.id);
        return;
      default:
    }
  }

  private secret(id: number, exhausted: boolean, locked: boolean): void {
    const was = this.secrets.get(id)?.sheathed ?? false;
    this.secrets.set(id, { exhausted, locked, sheathed: locked ? was : exhausted });
  }
}

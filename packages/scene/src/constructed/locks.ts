// The secrets' sheaths and the locations' doors by the file's tags (summary `playDetails`), folded in the file's order.
// The step's number alone gives the state, so seeking shows what playing does.
import type { CnChange, CnFrame, CnSide } from '@hearthpulse/hpr';

export interface Locks {
  /** Face-up secrets in their sheath (replay ids). */
  sheathed: ReadonlySet<number>;
  /** Secrets that cannot go off: SECRET_LOCKED. */
  locked: ReadonlySet<number>;
  /** Locations in play that cannot be used: LOCATION_ACTION_COOLDOWN. Their doors are shut, or ajar (`ajar`). */
  cooling: ReadonlySet<number>;
  /**
   * Those of them whose doors stand ajar. A location rests a whole turn of its side: used, its doors shut; its side's next
   * turn finds them ajar, and it is ready, without doors, for the one after (the players' guides show the three looks:
   * docs/scene.md "The objects' own changes").
   */
  ajar: ReadonlySet<number>;
}

/** The client's `Location_ClosedToAjar` and `Location_AjarToOpen`, ms. */
export const DOORS_MS = { ajar: 350, open: 1417 } as const;
/** `Obj.sheath` of a location whose doors stand ajar: `locationClipAt` opens them ajar first, then wide (0). */
export const AJAR = DOORS_MS.open / (DOORS_MS.open + DOORS_MS.ajar);

interface Cooldown { side: CnSide; left: number; ajar: boolean }

function doorsOf(all: ReadonlyMap<number, Cooldown>): Pick<Locks, 'cooling' | 'ajar'> {
  const cooling = [...all].filter(([, c]) => c.left > 0);
  return { cooling: new Set(cooling.map(([id]) => id)), ajar: new Set(cooling.filter(([, c]) => c.ajar).map(([id]) => id)) };
}

/** The locations' doors in a file without `playDetails`, by the rule: used, shut until its side's next turn, ajar in it. */
export class CooldownFold {
  private readonly locations = new Map<number, Cooldown>();

  step({ kind, active, actor }: CnFrame): Pick<Locks, 'cooling' | 'ajar'> {
    if (kind === 'TurnStart') {
      for (const [id, c] of this.locations) {
        if (c.side !== active) continue;
        if (c.ajar) this.locations.delete(id);
        else this.locations.set(id, { ...c, ajar: true });
      }
    }
    if (kind === 'Use' && actor?.type === 'LOCATION') this.locations.set(actor.id, { side: actor.side, left: 1, ajar: false });
    return doorsOf(this.locations);
  }
}

/**
 * EXHAUSTED sheathes a secret and SECRET_LOCKED holds its sheath as it is: the client's FSM leaves both ways (`Sheathed`
 * and `UnSheathed`) for `LockState`, without a clip, while tag 2676 is 1. A secret that comes locked has no sheath (its
 * node is off in the prefab). Once unlocked it follows EXHAUSTED again (допущение: what the client sends then is code).
 */
export class LockFold {
  private readonly secrets = new Map<number, { exhausted: boolean; locked: boolean; sheathed: boolean }>();
  private readonly locations = new Map<number, Cooldown>();

  /** The state after the step's changes; `turn`, the side whose turn it starts. */
  step(changes: readonly CnChange[], turn: CnSide | null = null): Locks {
    for (const [id, c] of this.locations) if (c.side === turn && c.left > 0) this.locations.set(id, { ...c, ajar: true });
    for (const ch of changes) this.apply(ch);
    return {
      sheathed: new Set([...this.secrets].filter(([, s]) => s.sheathed).map(([id]) => id)),
      locked: new Set([...this.secrets].filter(([, s]) => s.locked).map(([id]) => id)),
      ...doorsOf(this.locations),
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
        if (ch.zone === 'PLAY' && ch.type === 'LOCATION') this.cool(ch.id, ch.side, ch.tags.LOCATION_ACTION_COOLDOWN ?? 0);
        else this.locations.delete(ch.id);
        return;
      }
      case 'tag': {
        const s = this.secrets.get(ch.id);
        if (s && ch.tag === 'EXHAUSTED') this.secret(ch.id, ch.value > 0, s.locked);
        if (s && ch.tag === 'SECRET_LOCKED') this.secret(ch.id, s.exhausted, ch.value > 0);
        const c = this.locations.get(ch.id);
        if (ch.tag === 'LOCATION_ACTION_COOLDOWN' && c) this.cool(ch.id, c.side, ch.value);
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

  /** The tag's value: none, ready; fewer turns than before, ajar; a new cooldown shuts the doors. */
  private cool(id: number, side: CnSide, left: number): void {
    const was = this.locations.get(id);
    const more = left > (was?.left ?? 0);
    this.locations.set(id, { side, left, ajar: left > 0 && !more && (was?.ajar === true || left < (was?.left ?? 0)) });
  }

  private secret(id: number, exhausted: boolean, locked: boolean): void {
    const was = this.secrets.get(id)?.sheathed ?? false;
    this.secrets.set(id, { exhausted, locked, sheathed: locked ? was : exhausted });
  }
}

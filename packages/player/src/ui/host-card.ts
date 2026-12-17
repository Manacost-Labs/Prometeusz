// The card under the pointer, for the app's own card tooltip (`hp-replay-card`): told once the pointer settles on it,
// never more often than four times a second, and only when it changes (another card, or none).

/** What the host hears of a card under the pointer; null: none. */
export interface HostCard {
  cardId: string;
  zone: string;
  side: string | null;
}

/** The pointer has rested this long (ms) before a card is told. */
export const CARD_SETTLE_MS = 150;
/** At most one message in this long (ms): four a second. */
export const CARD_GAP_MS = 250;

const keyOf = (card: HostCard | null): string => (card ? `${card.cardId}|${card.zone}|${card.side ?? ''}` : '');

export class CardTeller {
  private pending: HostCard | null = null;
  private told: HostCard | null = null;
  private toldAt = -Infinity;
  private timer: ReturnType<typeof setTimeout> | undefined;

  private readonly send: (card: HostCard | null) => void;
  private readonly now: () => number;

  constructor(send: (card: HostCard | null) => void, now: () => number = () => performance.now()) {
    this.send = send;
    this.now = now;
  }

  /** The card under the pointer now (null: none); told after the pointer settles, the latest one wins. */
  set(card: HostCard | null): void {
    this.pending = card;
    if (this.timer !== undefined) return;
    if (keyOf(card) === keyOf(this.told)) return;
    const wait = Math.max(CARD_SETTLE_MS, this.toldAt + CARD_GAP_MS - this.now());
    this.timer = setTimeout(this.flush, wait);
  }

  /** Forgets the card without telling (a new replay); `dispose` stops a message on its way. */
  dispose(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
  }

  private readonly flush = (): void => {
    this.timer = undefined;
    const card = this.pending;
    if (keyOf(card) === keyOf(this.told)) return;
    this.told = card;
    this.toldAt = this.now();
    try {
      this.send(card);
    } catch {
      // The host's trouble, not the board's.
    }
  };
}

// hp-replay-card: the card under the pointer is told once the pointer settles, at most four times a second, and only
// when it changes.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CARD_GAP_MS, CARD_SETTLE_MS, CardTeller, type HostCard } from '../src/ui/host-card.ts';

const card = (cardId: string, zone = 'play', side: string | null = 'friendly'): HostCard => ({ cardId, zone, side });

describe('CardTeller', () => {
  let now = 0;
  let told: (HostCard | null)[] = [];
  let teller: CardTeller;
  const pass = (ms: number): void => {
    now += ms;
    vi.advanceTimersByTime(ms);
  };

  beforeEach(() => {
    vi.useFakeTimers();
    now = 0;
    told = [];
    teller = new CardTeller(c => { told.push(c); }, () => now);
  });

  afterEach(() => { vi.useRealTimers(); });

  it('tells a card once the pointer has rested on it, then nothing more for the same card', () => {
    teller.set(card('A'));
    pass(CARD_SETTLE_MS - 1);
    expect(told).toEqual([]);
    pass(1);
    expect(told).toEqual([card('A')]);
    for (let i = 0; i < 10; i++) {
      teller.set(card('A'));
      pass(50);
    }
    expect(told).toEqual([card('A')]);
  });

  it('a card passed over on the way is not told: the latest wins', () => {
    teller.set(card('A'));
    pass(40);
    teller.set(card('B'));
    pass(40);
    teller.set(card('C'));
    pass(CARD_SETTLE_MS);
    expect(told).toEqual([card('C')]);
  });

  it('never more than four a second while the pointer sweeps over cards', () => {
    for (let i = 0; i < 100; i++) {
      teller.set(card(`C${String(i)}`));
      pass(10);
    }
    pass(CARD_GAP_MS);
    expect(told.length).toBeLessThanOrEqual(Math.ceil(1000 / CARD_GAP_MS) + 1);
    expect(told.at(-1)).toEqual(card('C99'));
  });

  it('null as the pointer leaves; nothing when no card was told', () => {
    teller.set(null);
    pass(1000);
    expect(told).toEqual([]);
    teller.set(card('A', 'hand'));
    pass(CARD_SETTLE_MS);
    teller.set(null);
    pass(CARD_GAP_MS);
    expect(told).toEqual([card('A', 'hand'), null]);
  });

  it('the same card in another zone or of another side is another card', () => {
    teller.set(card('A', 'hand'));
    pass(CARD_SETTLE_MS);
    teller.set(card('A', 'play'));
    pass(CARD_GAP_MS);
    expect(told).toEqual([card('A', 'hand'), card('A', 'play')]);
  });

  it('a host that throws does not stop the next message; dispose stops one on its way', () => {
    const bad = new CardTeller(() => { throw new Error('gone'); }, () => now);
    bad.set(card('A'));
    expect(() => { pass(CARD_SETTLE_MS); }).not.toThrow();
    teller.set(card('A'));
    teller.dispose();
    pass(1000);
    expect(told).toEqual([]);
  });
});

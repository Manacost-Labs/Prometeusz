// The tavern's prices (Hearthpulse docs/match-replay.md "What the client draws"): the coins on the refresh, upgrade and
// freeze buttons, on the tavern spells and on our hero power. The frames are Hearthpulse's own and hold no price; this
// reads them per step from the changes, as `sigilsOf` reads the sigil.
import type { BgStep } from './types.ts';

/** The prices shown after a step. */
export interface BgPrices {
  /** The refresh button's price in gold; null when the file has not said it. */
  refresh: number | null;
  /** The tavern upgrade's; null also at the last tier, where the game has no upgrade button. */
  upgrade: number | null;
  /** The freeze button's (0 in every log read). */
  freeze: number | null;
  /** By replay id, the number on the coin of a tavern spell in Bob's offer and of our hero power; no entry: no coin. */
  cards: ReadonlyMap<number, number>;
}

const BUTTONS: Readonly<Record<string, 'refresh' | 'upgrade' | 'freeze'>> = {
  REFRESH_COST: 'refresh', UPGRADE_COST: 'upgrade', FREEZE_COST: 'freeze',
};

/**
 * Per step, the prices shown after it. A step that changes none shares the object of the step before it. The game takes
 * the buttons away for a combat: they keep their last price here, and the next tavern's come before its `TurnStart`.
 * Only a file whose summary has `clientFields` carries prices: in an older one every button is null and no card has one.
 */
export function pricesOf(steps: readonly BgStep[]): BgPrices[] {
  const out: BgPrices[] = [];
  let now: BgPrices = { refresh: null, upgrade: null, freeze: null, cards: new Map() };
  for (const step of steps) {
    const cards = new Map(now.cards);
    const next = { ...now, cards };
    let changed = false;
    for (const c of step.changes) {
      switch (c.kind) {
        case 'player': {
          const button = Object.hasOwn(BUTTONS, c.tag) ? BUTTONS[c.tag] : undefined;
          if (button === undefined) break;
          next[button] = c.value < 0 ? null : c.value;
          changed = true;
          break;
        }
        case 'show':
          if (setPrice(cards, c.id, c.tags.COST ?? -1)) changed = true;
          break;
        case 'tag':
          if (c.tag === 'COST' && setPrice(cards, c.id, c.value)) changed = true;
          break;
        case 'leave':
        case 'die':
          if (cards.delete(c.id)) changed = true;
          break;
        default:
          break;
      }
    }

    if (changed) now = next;
    out.push(now);
  }

  return out;
}

/** Sets a card's price, or takes it away (-1: no coin); false when nothing changed. */
function setPrice(cards: Map<number, number>, id: number, price: number): boolean {
  if (price < 0) return cards.delete(id);
  if (cards.get(id) === price) return false;
  cards.set(id, price);
  return true;
}

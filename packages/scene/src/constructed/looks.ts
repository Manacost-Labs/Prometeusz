// What a Constructed replay takes from the asset pack, in one place (P4r). Until P2l's pack the Battlegrounds pack has
// none of the Constructed cards: a card its `cards.json` does not know is never asked of the pack (no 404). Its render
// (hand, mulligan, Discover, the card being played) comes from the site's CDN as a card the pack lacks always has; its
// portrait (a minion, a hero, a weapon, a hero power, a secret) is cut out of that CDN render by the card's type. Once
// the pack knows a card (P2l: art and text on request), its art and render come from the pack as Battlegrounds cards do.
import type { CnReplay } from '@hearthpulse/hpr';
import { artUrl, cdnRenderUrl, type PackInfo } from '../pack.ts';

/** The pack's fields the card textures read, and where a card's portrait comes from when not from `artPattern`. */
export type TexturePack = Pick<PackInfo, 'base' | 'artPattern' | 'artAlias' | 'artMissing' | 'renders'> & {
  artOf?: (cardId: string) => string;
};

/** A pack's list of missing cards with more: `also` says which other cards count as missing. */
export class MoreMissing extends Set<string> {
  private readonly also: (cardId: string) => boolean;

  constructor(base: Iterable<string>, also: (cardId: string) => boolean) {
    super(base);
    this.also = also;
  }

  override has(cardId: string): boolean {
    return super.has(cardId) || this.also(cardId);
  }
}

/** The mark of a portrait cut out of a CDN render: `#art:<card type>`. */
export const ART_MARK = '#art:';

/** A card's portrait cut out of the CDN's card render of it. */
export function cdnArtUrl(cardId: string, type: string): string {
  return `${cdnRenderUrl(cardId)}${ART_MARK}${/^[A-Z_]{1,24}$/.test(type) ? type : 'MINION'}`;
}

/**
 * Where the portrait is in the CDN's card render (360 x 497 on 06.12, pixels of that size): the square around it, by
 * the card's frame. калибровать: measured on five renders (CS2_189, HERO_08, CS2_106, HERO_08bp, TIME_047).
 */
const ART_BOX: Readonly<Record<string, readonly [x: number, y: number, side: number]>> = {
  MINION: [74, 34, 230],
  LOCATION: [74, 34, 230],
  HERO: [85, 40, 200],
  WEAPON: [106, 56, 156],
  HERO_POWER: [108, 50, 144],
  SPELL: [85, 40, 190],
};

/**
 * The square to cut out of a picture `width` x `height` of the URL `url` (its top left corner and side, px from the
 * picture's top); the whole of a square picture (the CDN sends the bare art for some cards); null for a URL without the
 * mark.
 */
export function artBox(url: string, width: number, height: number): { x: number; y: number; side: number } | null {
  const at = url.lastIndexOf(ART_MARK);
  if (at < 0 || width <= 0 || height <= 0) return null;
  if (height / width < 1.2) return { x: 0, y: 0, side: Math.min(width, height) };
  const [x, y, side] = ART_BOX[url.slice(at + ART_MARK.length)] ?? [74, 34, 230];
  const k = width / 360;
  return { x: x * k, y: y * (height / 497), side: side * k };
}

/** Each card id of the replay and its type (a card back has none). */
export function cardTypes(replay: CnReplay): Map<string, string> {
  const types = new Map<string, string>();
  for (const { frame } of replay.steps) {
    for (const c of [...frame.cards, frame.actor, frame.target]) if (c && c.cardId && c.type) types.set(c.cardId, c.type);
  }
  return types;
}

/**
 * The pack as a Constructed replay reads it: `known` (the pack's cards.json has the card) decides what the pack holds;
 * the rest goes to the CDN (renders) or is cut out of it (portraits).
 */
export function constructedPack(pack: TexturePack, known: (cardId: string) => boolean, typeOf: (cardId: string) => string): TexturePack {
  const renders = pack.renders;
  const placeholder = (id: string): boolean => renders?.cdnPlaceholder.has(id) ?? false;
  return {
    ...pack,
    artMissing: new MoreMissing(pack.artMissing, (id) => !known(id) && placeholder(id)),
    renders: renders && {
      ...renders,
      missing: { ru: new MoreMissing(renders.missing.ru, (id) => !known(id)), en: new MoreMissing(renders.missing.en, (id) => !known(id)) },
    },
    artOf: (id) => (known(id) ? artUrl(pack, id) : cdnArtUrl(id, typeOf(id))),
  };
}

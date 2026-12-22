// What a Constructed replay takes from the asset pack, in one place (P4r). The pack of P2k has none of the Constructed
// cards; P2l's adds `standard/cards.json` (`manifest.standard`, docs/assets.md "The standard game"): each card's names,
// stats and its portrait's file in the common `art/` (`art`, null without a picture). A card with a portrait there is
// drawn with it; any other is never asked of the pack (no 404): its portrait (a minion, a hero, a weapon, a hero power,
// a secret) is cut out of the site's CDN render of it by the card's type. Whole-card renders (hand, mulligan, Discover,
// the card being played) are the CDN's in both packs (P2l: "not in the pack").
import type { AnyReplay } from '@hearthpulse/hpr';
import { artUrl, CARD_IMAGE_BASE, cdnRenderUrl, type PackInfo, type RenderPack } from '../pack.ts';
import type { CardBook } from '../snapshot.ts';

/** A card of P2l's `standard/cards.json`: what the scene and the player read of it. */
export interface StandardCard {
  name?: { ru?: string; en?: string };
  type?: string;
  cost?: number;
  attack?: number;
  health?: number;
  /** A weapon's. */
  durability?: number;
  mechanics?: string[];
  /** Its portrait's file in `art/`, without `.webp` (`art.alias` applied); null without a picture. */
  art?: string | null;
  /** HearthstoneJSON's class (`NEUTRAL`, `MAGE`, …): a hand card's frame (P4t). */
  cardClass?: string;
  /** All the classes of a card that has several. */
  classes?: string[];
  /** `FREE`, `COMMON`, `RARE`, `EPIC`, `LEGENDARY`: the rarity gem (P4t). */
  rarity?: string;
  /** A legendary minion's dragon (P4t). */
  elite?: boolean;
  /** A minion's Spell Damage (packs built since 2026-12-17). */
  spellDamage?: number;
  /** HearthstoneJSON's races (`BEAST`, `UNDEAD`, …): a minion's race plate, the multi-race plate for two (P4t). */
  races?: string[];
  /** The Death Knight's runes (`{ blood, frost, unholy }`, none 0): the hand card's rune banner (P4t). */
  runeCost?: Readonly<Record<string, number>>;
}

/** The rune types in the order the banner shows them, with their number in the client's `Rune.m_runeAssetTable`. */
export const RUNE_TYPES = [['blood', 1], ['frost', 2], ['unholy', 3]] as const;

/**
 * A card's runes as the banner lists them: one rune type a rune (`runeCost` `{ blood: 1, frost: 2 }` → blood, frost,
 * frost), at most three (the banner's widest slot set); empty without runes.
 */
export function runeList(runeCost: StandardCard['runeCost']): number[] {
  const out: number[] = [];
  for (const [rune, type] of RUNE_TYPES) {
    const n = Math.max(0, Math.floor(Number(runeCost?.[rune]) || 0));
    for (let i = 0; i < n && out.length < 3; i++) out.push(type);
  }
  return out;
}

/** P2l's `standard/text.<lang>.json`: a card's text by card id (HearthstoneJSON's markup kept). */
export type StandardText = Readonly<Record<string, string | undefined>>;

/** The file of `standard/text.<lang>.json` the manifest names (`standard.text.<lang>.file`), null without it. */
export function standardTextFile(manifest: unknown, lang: string): string | null {
  const rec = (v: unknown): Record<string, unknown> | null => (typeof v === 'object' && v !== null && !Array.isArray(v) ? v as Record<string, unknown> : null);
  const file = rec(rec(rec(rec(manifest)?.standard)?.text)?.[lang])?.file;
  return typeof file === 'string' && file.length > 0 ? file : null;
}

/** The pack has P2l's table of the standard game (`manifest.standard.board`, P4t). */
export function hasStandardBoard(manifest: unknown): boolean {
  const rec = (v: unknown): Record<string, unknown> | null => (typeof v === 'object' && v !== null && !Array.isArray(v) ? v as Record<string, unknown> : null);
  return typeof rec(rec(manifest)?.standard)?.board === 'string';
}

/** P2l's `standard/cards.json` by card id. */
export type StandardCards = Readonly<Record<string, StandardCard | undefined>>;

/** The file of `standard/cards.json` the manifest names (`standard.cards.file`), or null for a pack without it. */
export function standardCardsFile(manifest: unknown): string | null {
  const rec = (v: unknown): Record<string, unknown> | null => (typeof v === 'object' && v !== null && !Array.isArray(v) ? v as Record<string, unknown> : null);
  const file = rec(rec(rec(manifest)?.standard)?.cards)?.file;
  return typeof file === 'string' && file.length > 0 ? file : null;
}

/** A card's portrait file of `standard/cards.json`, when it has one of the format's card ids' shape. */
export function standardArt(cards: StandardCards, cardId: string): string | null {
  const art = cards[cardId]?.art;
  return typeof art === 'string' && /^[A-Za-z0-9_]{1,64}$/.test(art) ? art : null;
}

/** What the scene compares a card's stats with (the stat colours), from `standard/cards.json`. */
export function standardBook(cards: StandardCards, ids: Iterable<string> = Object.keys(cards)): CardBook {
  const book: Record<string, { attack: number; health: number; golden: null; mechanics: readonly string[]; elite?: boolean }> = {};
  for (const id of ids) {
    const c = Object.hasOwn(cards, id) ? cards[id] : undefined;
    if (!c) continue;
    const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
    book[id] = {
      attack: num(c.attack), health: num(c.health ?? c.durability), golden: null,
      mechanics: Array.isArray(c.mechanics) ? c.mechanics.filter((m): m is string => typeof m === 'string') : [], ...(c.elite === true && { elite: true }),
    };
  }
  return book;
}

/** The pack's fields the card textures read, and where a card's portrait comes from when not from `artPattern`. */
export type TexturePack = RenderPack & Pick<PackInfo, 'artPattern' | 'artAlias' | 'artMissing'> & {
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
export function cdnArtUrl(cardId: string, type: string, base = CARD_IMAGE_BASE): string {
  return `${cdnRenderUrl(cardId, base)}${ART_MARK}${/^[A-Z_]{1,24}$/.test(type) ? type : 'MINION'}`;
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
export function cardTypes(replay: AnyReplay): Map<string, string> {
  const types = new Map<string, string>();
  for (const { frame } of replay.steps) {
    for (const c of [...frame.cards, frame.actor, frame.target]) if (c && c.cardId && c.type) types.set(c.cardId, c.type);
  }
  return types;
}

/** A card of Battlegrounds alone (never collectible): the pack's art has it only when its cards.json does. */
export const BG_ONLY_ID = /^(?:BGS_|BG\d|TB_Bacon)/;

/**
 * The pack as a Battlegrounds replay reads it: a card its cards.json does not know (one gone from the game since the
 * replay, as BGS_019 or AT_121 in a game of 2024) is not asked of the pack for its render (the pack renders its
 * cards.json alone), nor for its portrait when it is a Battlegrounds card alone (a collectible one has its portrait
 * among the standard game's, P2l). Crop a portrait from the configured image host unless the pack has an alias.
 */
export function retiredOut(pack: TexturePack, known: (cardId: string) => boolean,
  typeOf: (cardId: string) => string = () => 'MINION'): TexturePack {
  const renders = pack.renders;
  // An alias names a portrait file of the pack, never a render.
  const gone = (id: string): boolean => !known(id);
  const remote = (id: string): boolean => gone(id) && pack.artAlias[id] === undefined && BG_ONLY_ID.test(id);
  const useDefault = (pack.cardImageBase ?? CARD_IMAGE_BASE) === CARD_IMAGE_BASE;
  return {
    ...pack,
    artMissing: new MoreMissing(pack.artMissing, (id) => useDefault && remote(id) && !!renders?.cdnPlaceholder.has(id)),
    artOf: (id) => remote(id) ? cdnArtUrl(id, typeOf(id), pack.cardImageBase) : artUrl(pack, id),
    renders: renders && {
      ...renders,
      missing: { ru: new MoreMissing(renders.missing.ru, gone), en: new MoreMissing(renders.missing.en, gone) },
    },
  };
}

/**
 * The pack as a Constructed replay reads it: `rendered` (the pack has the card's render: a Battlegrounds card of its
 * cards.json) and `artFile` (its portrait's file in `art/`, P2l) decide what comes from the pack; the rest goes to the
 * CDN (renders) or is cut out of it (portraits).
 */
export function constructedPack(
  pack: TexturePack, rendered: (cardId: string) => boolean, artFile: (cardId: string) => string | null,
  typeOf: (cardId: string) => string,
): TexturePack {
  const renders = pack.renders;
  const placeholder = (id: string): boolean =>
    (pack.cardImageBase ?? CARD_IMAGE_BASE) === CARD_IMAGE_BASE && (renders?.cdnPlaceholder.has(id) ?? false);
  const own = (id: string): string | null => artFile(id) ?? (rendered(id) ? id : null);
  return {
    ...pack,
    artMissing: new MoreMissing(pack.artMissing, (id) => own(id) === null && placeholder(id)),
    renders: renders && {
      ...renders,
      missing: { ru: new MoreMissing(renders.missing.ru, (id) => !rendered(id)), en: new MoreMissing(renders.missing.en, (id) => !rendered(id)) },
    },
    artOf: (id) => {
      const file = own(id);
      if (file === null) return cdnArtUrl(id, typeOf(id), pack.cardImageBase);
      // The pack's file: `art.alias` names another card's file for some ids (the Battlegrounds cards).
      const name = pack.artAlias[file] ?? file;
      return new URL(pack.artPattern.replace('{cardId}', encodeURIComponent(name)), pack.base).href;
    },
  };
}

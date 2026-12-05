// What the scene reads from the asset pack's manifest (contract "Пакет ассетов", docs/assets.md of P2). The
// manifest arrives as `unknown` (contract "Сцена"); every field is checked before use.
import type { PackModel, R3DSource } from './render/kit.ts';

export interface PackInfo {
  base: string;
  artPattern: string;
  /** Cards sharing another card's picture (docs/assets.md: `art/<alias[cardId] ?? cardId>.webp`). */
  artAlias: Readonly<Record<string, string>>;
  artMissing: ReadonlySet<string>;
  cardsFile: string | null;
  numbers: { fnt: string; png: string } | null;
  images: Readonly<Record<string, string>>;
  models: Readonly<Record<string, PackModel | undefined>>;
  scene: R3DSource;
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function str(v: unknown): string | null {
  return typeof v === 'string' && v !== '' ? v : null;
}

/** The base URL as a directory URL. */
function dir(url: string, against: string): string {
  const u = new URL(url, against).href;
  return u.endsWith('/') ? u : `${u}/`;
}

/**
 * Reads the manifest. The tables come from `manifest.scene` (P2b: `{tavern, tavernSpec, combat, combatSpec}`
 * relative to the pack) or, until the pack has that section, from `/scene-data/` of the same host: the dev server
 * serves the R3D export there (docs/scene.md).
 */
export function readPack(baseUrl: string, manifest: unknown, page: string): PackInfo {
  if (!isObject(manifest)) throw new Error('pack: manifest is not an object');
  const base = dir(baseUrl, page);
  const art = isObject(manifest.art) ? manifest.art : {};
  const missing = Array.isArray(art.missing) ? art.missing.filter((x): x is string => typeof x === 'string') : [];
  const alias: Record<string, string> = {};
  if (isObject(art.alias)) for (const [k, v] of Object.entries(art.alias)) if (typeof v === 'string') alias[k] = v;
  const fonts = isObject(manifest.fonts) ? manifest.fonts : {};
  const numbers = isObject(fonts.numbers) ? fonts.numbers : null;
  const page0 = numbers && isObject(numbers.page) ? str(numbers.page.file) : null;
  const fnt = numbers ? str(numbers.file) : null;
  const images: Record<string, string> = {};
  if (isObject(manifest.images)) {
    for (const [k, v] of Object.entries(manifest.images)) {
      const f = isObject(v) ? str(v.file) : null;
      if (f) images[k] = new URL(f, base).href;
    }
  }
  const models = isObject(manifest.models) ? (manifest.models as Record<string, PackModel | undefined>) : {};
  const sc = isObject(manifest.scene) ? manifest.scene : null;
  const fallback = new URL('/scene-data/', page).href;
  const scene: R3DSource = sc
    ? {
      tavern: dir(str(sc.tavern) ?? 'scene/tavern/', base),
      tavernSpec: new URL(str(sc.tavernSpec) ?? 'scene/tavern_spec.json', base).href,
      combat: dir(str(sc.combat) ?? 'scene/combat/', base),
      combatSpec: new URL(str(sc.combatSpec) ?? 'scene/combat_spec.json', base).href,
    }
    : {
      tavern: `${fallback}tavern_full/`,
      tavernSpec: `${fallback}tavern_full_spec.json`,
      combat: `${fallback}combat/`,
      combatSpec: `${fallback}combat_spec.json`,
    };
  return {
    base,
    artPattern: str(art.pattern) ?? 'art/{cardId}.webp',
    artAlias: alias,
    artMissing: new Set(missing),
    cardsFile: str(manifest.cards),
    numbers: fnt && page0 ? { fnt: new URL(fnt, base).href, png: new URL(page0, base).href } : null,
    images,
    models,
    scene,
  };
}

export function artUrl(pack: Pick<PackInfo, 'base' | 'artPattern' | 'artAlias'>, cardId: string): string {
  const file = pack.artAlias[cardId] ?? cardId;
  return new URL(pack.artPattern.replace('{cardId}', encodeURIComponent(file)), pack.base).href;
}

/** Card renders of the hand, the choice and tavern spells (AC9). */
export const CARD_IMAGE_BASE = 'https://cdn.hearthpulse.net/api/card-image/';

export function renderUrl(cardId: string): string {
  return `${CARD_IMAGE_BASE}${encodeURIComponent(cardId)}/thumb.webp`;
}

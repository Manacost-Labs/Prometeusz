// What the scene reads from the asset pack's manifest (contract "Пакет ассетов", docs/assets.md of P2). The
// manifest arrives as `unknown` (contract "Сцена"); every field is checked before use.
import type { PackModel, R3DSource } from './render/kit.ts';

/** The asset pack could not be read: its manifest, its scene or a required texture. `createScene` rejects with it. */
export class PackError extends Error {
  override readonly name = 'PackError';
}

/** The tables: the pack's `scene` section (P2b), or the R3D export until the pack has it. */
export type SceneSource =
  | { kind: 'section'; file: string; fsm: string | null }
  | { kind: 'r3d'; src: R3DSource };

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
  scene: SceneSource;
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function str(v: unknown): string | null {
  return typeof v === 'string' && v !== '' ? v : null;
}

/**
 * A file of the pack as a URL under the pack's base (review m2): no `..` out of it, no absolute path to another
 * host, no backslash or encoded separator a server could turn into one.
 */
export function inPack(file: string, base: string): string {
  let u: URL;
  try {
    u = new URL(file, base);
  } catch {
    throw new PackError(`pack: bad path ${file}`);
  }
  if (!u.href.startsWith(base) || /\\|%5c|%2f|%2e/i.test(file)) throw new PackError(`pack: ${file} is outside the pack`);
  return u.href;
}

/** The base URL as a directory URL. */
function dir(url: string, against: string): string {
  const u = new URL(url, against).href;
  return u.endsWith('/') ? u : `${u}/`;
}

/**
 * Reads the manifest. The tables come from the `scene` section (P2b: `scene.file`, `scene.fsm.file`) or, until the
 * pack has it, from the R3D export at `/scene-data/` of the same host (the dev server serves it; docs/scene.md).
 */
export function readPack(baseUrl: string, manifest: unknown, page: string): PackInfo {
  if (!isObject(manifest)) throw new PackError('pack: manifest is not an object');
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
      if (f) images[k] = inPack(f, base);
    }
  }
  const models = isObject(manifest.models) ? (manifest.models as Record<string, PackModel | undefined>) : {};
  const sc = isObject(manifest.scene) ? manifest.scene : null;
  const fallback = new URL('/scene-data/', page).href;
  const sectionFile = sc ? str(sc.file) : null;
  const fsmFile = sc && isObject(sc.fsm) ? str(sc.fsm.file) : null;
  const scene: SceneSource = sc && sectionFile
    ? { kind: 'section', file: inPack(sectionFile, base), fsm: fsmFile ? inPack(fsmFile, base) : null }
    : {
      kind: 'r3d',
      src: {
        tavern: `${fallback}tavern_full/`,
        tavernSpec: `${fallback}tavern_full_spec.json`,
        combat: `${fallback}combat/`,
        combatSpec: `${fallback}combat_spec.json`,
      },
    };
  const artPattern = str(art.pattern) ?? 'art/{cardId}.webp';
  if (!artPattern.includes('{cardId}')) throw new PackError(`pack: art pattern ${artPattern} has no {cardId}`);
  inPack(artPattern.replace('{cardId}', 'x'), base);
  const cardsFile = str(manifest.cards);
  if (cardsFile) inPack(cardsFile, base);
  return {
    base,
    artPattern,
    artAlias: alias,
    artMissing: new Set(missing),
    cardsFile,
    numbers: fnt && page0 ? { fnt: inPack(fnt, base), png: inPack(page0, base) } : null,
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

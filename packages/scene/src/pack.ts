// What the scene reads from the asset pack's manifest (contract "Пакет ассетов", docs/assets.md of P2). The
// manifest arrives as `unknown` (contract "Сцена"); every field is checked before use.
import { MESH_PACK_MAX } from './fetch.ts';
import type { PackModel, R3DSource } from './render/kit.ts';

/** The asset pack could not be read: its manifest, its scene or a required texture. `createScene` rejects with it. */
export class PackError extends Error {
  override readonly name = 'PackError';
}

/** The tables: the pack's `scene` section (P2b), or the R3D export until the pack has it. */
export type SceneSource =
  | {
    kind: 'section'; file: string; fsm: string | null; portraits?: string | null; clipFiles?: string | null;
    /** The places (`layout.json`) and the crops of the history column's tiles; null in a pack without the column. */
    layout?: string | null; history?: string | null;
    /** The shaders' formulas (`render/formulas.ts`). */
    shaders?: string | null;
    meshPack?: MeshPack | null;
  }
  | { kind: 'r3d'; src: R3DSource };

/**
 * Card renders of the pack (P2c): `pattern` with `{lang}` and `{cardId}`, the cards without one per language, those
 * of them the site's CDN does not draw as a card (`cdnPlaceholder`: no request there) and those the Manacost API has.
 */
export interface PackRenders {
  pattern: string;
  missing: Readonly<Record<Lang, ReadonlySet<string>>>;
  cdnPlaceholder: ReadonlySet<string>;
  /** Of the missing cards, those the Manacost API has a render of (`renders.api.cards`); none in an older pack. */
  api?: ReadonlySet<string>;
}

export type Lang = 'ru' | 'en';

/**
 * The scene's meshes as one file (`scene.meshPack`, docs/assets.md): its URL and, per mesh URL, where its bytes are in
 * it (offset, length). A pack built before it has none: every mesh is its own request.
 */
export interface MeshPack {
  url: string;
  places: ReadonlyMap<string, readonly [number, number]>;
}

/** `scene.meshPack` of the manifest, or null when it is missing or not well formed (the meshes then load one by one). */
export function readMeshPack(entry: unknown, base: string): MeshPack | null {
  if (!isObject(entry) || !isObject(entry.index)) return null;
  const file = str(entry.file);
  if (!file) return null;
  const places = new Map<string, readonly [number, number]>();
  for (const [mesh, place] of Object.entries(entry.index)) {
    if (!Array.isArray(place) || place.length !== 2) return null;
    const [at, length] = place as unknown[];
    if (!Number.isSafeInteger(at) || !Number.isSafeInteger(length) || (at as number) < 0 || (length as number) < 0) return null;
    places.set(inPack(mesh, base), [at as number, length as number]);
  }
  return { url: inPack(file, base), places };
}

/** Only the web pack promises gzip copies. Companion may have just the original local files. */
export function compressedMeshPack(manifest: unknown, base: string): { url: string; size: number; sha256: string } | null {
  if (!base.startsWith('https://') || !isObject(manifest) || !isObject(manifest.scene)) return null;
  const copies = manifest.precompressed;
  if (!isObject(copies) || !Array.isArray(copies.files) || !copies.files.includes('scene/meshes.*.bin')
      || !Array.isArray(copies.suffixes) || !copies.suffixes.includes('.gz')) return null;
  const entry = manifest.scene.meshPack;
  if (!isObject(entry) || typeof entry.file !== 'string' || !/^scene\/meshes\.[a-f0-9]+\.bin$/.test(entry.file)
      || typeof entry.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(entry.sha256)) return null;
  let pack: MeshPack | null;
  try { pack = readMeshPack(entry, base); } catch { return null; }
  if (!pack) return null;
  let size = 0;
  for (const [at, length] of pack.places.values()) {
    if (length <= 0 || at + length > MESH_PACK_MAX) return null;
    size = Math.max(size, at + length);
  }
  return size ? { url: pack.url, size, sha256: entry.sha256 } : null;
}

/** A digits atlas; `outline`: the same glyphs with the outline apart ("Digits atlas" in docs/assets.md), in newer packs. */
export interface NumbersFiles { fnt: string; png: string; outline?: { fnt: string; png: string; spread: number } }

export interface PackInfo {
  base: string;
  artPattern: string;
  /** Cards sharing another card's picture (docs/assets.md: `art/<alias[cardId] ?? cardId>.webp`). */
  artAlias: Readonly<Record<string, string>>;
  artMissing: ReadonlySet<string>;
  cardsFile: string | null;
  numbers: NumbersFiles | null;
  /**
   * A language's own digits (`fonts."numbers.<lang>"`): the font its client draws the stats with (ruRU: Benguiat,
   * `BNT85_Outline`); a language without one uses `numbers`.
   */
  numbersByLang: Partial<Record<Lang, NumbersFiles>>;
  images: Readonly<Record<string, string>>;
  models: Readonly<Record<string, PackModel | undefined>>;
  scene: SceneSource;
  /** Null for a pack built before the renders: they all come from the site's CDN. */
  renders: PackRenders | null;
  /** The hand cards' words drawn in the client's fonts (P2w); null in a pack built before them. */
  words: PackWords | null;
}

/** A rectangle of a words picture in texels from its top left: x, y, width, height. */
export type WordsRect = readonly [number, number, number, number];

/**
 * Where a card type's words lie in its pictures (`standard.words.layout`): the name's glyphs with their outline
 * (`shape`) and its fill (`fill`) for the banner, the text's glyphs; each with the size of its `UberText` box (local
 * units) and the colours the scene paints the grey masks with.
 */
export interface WordsKind {
  name: WordsPlate;
  /** `raced`: the share of the box (from its top) the text keeps on a minion with a race (the plate's underwear). */
  text: { shape: WordsRect; box: readonly [number, number]; colour: readonly number[]; raced?: number };
  /** A minion's race plate (one race) and multi-race plate (two), where the pack has them. */
  race?: WordsPlate;
  multiRace?: WordsPlate;
  size: readonly [number, number];
}

/** Outlined words: their glyphs with the outline (`shape`) and their fill, painted in `colour` over `outline`. */
export interface WordsPlate { shape: WordsRect; fill: WordsRect; box: readonly [number, number]; colour: readonly number[]; outline: readonly number[] }

export interface PackWords {
  /** With `{lang}` and `{cardId}`, relative to the pack. */
  pattern: string;
  /** By language, then card type (`MINION`, `SPELL`, …). */
  layout: Partial<Record<Lang, Readonly<Record<string, WordsKind>>>>;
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
  const numbers = numbersFiles(fonts.numbers, base);
  const numbersByLang: PackInfo['numbersByLang'] = {};
  for (const lang of ['ru', 'en'] as const) {
    const own = numbersFiles(fonts[`numbers.${lang}`], base);
    if (own) numbersByLang[lang] = own;
  }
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
  // The leaderboard tiles' framing and the hero frames (P2g); a pack built before it has none.
  const portraitsFile = sc && isObject(sc.portraits) ? str(sc.portraits.file) : null;
  const clipIndex = sc && isObject(sc.clipFiles) ? str(sc.clipFiles.file) : null;
  const shadersFile = sc && isObject(sc.shaders) ? str(sc.shaders.file) : null;
  const layoutFile = sc && isObject(sc.layout) ? str(sc.layout.file) : null;
  const historyFile = sc && isObject(sc.history) ? str(sc.history.file) : null;
  const scene: SceneSource = sc && sectionFile
    ? {
      kind: 'section', file: inPack(sectionFile, base), fsm: fsmFile ? inPack(fsmFile, base) : null,
      portraits: portraitsFile ? inPack(portraitsFile, base) : null,
      clipFiles: clipIndex ? inPack(clipIndex, base) : null,
      shaders: shadersFile ? inPack(shadersFile, base) : null,
      layout: layoutFile && historyFile ? inPack(layoutFile, base) : null,
      history: historyFile ? inPack(historyFile, base) : null,
      meshPack: readMeshPack(sc.meshPack, base),
    }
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
  const renders = readRenders(manifest.renders, base);
  return {
    base,
    artPattern,
    artAlias: alias,
    artMissing: new Set(missing),
    cardsFile,
    numbers,
    numbersByLang,
    images,
    models,
    scene,
    renders,
    words: readWords(isObject(manifest.standard) ? manifest.standard.words : undefined, base),
  };
}

function numbersFiles(v: unknown, base: string): NumbersFiles | null {
  const files = (o: unknown): { fnt: string; png: string } | null => {
    const fnt = isObject(o) ? str(o.file) : null;
    const png = isObject(o) && isObject(o.page) ? str(o.page.file) : null;
    return fnt && png ? { fnt: inPack(fnt, base), png: inPack(png, base) } : null;
  };
  const own = files(v);
  if (!own || !isObject(v)) return null;
  const outline = files(v.outline);
  const spread = isObject(v.outline) ? v.outline.spread : 0;
  return { ...own, ...(outline && typeof spread === 'number' && spread > 0 && { outline: { ...outline, spread } }) };
}

function numbers(v: unknown, n: number): number[] | null {
  return Array.isArray(v) && v.length === n && v.every((x) => typeof x === 'number' && Number.isFinite(x)) ? (v as number[]) : null;
}

/** Outlined words of a layout, null when a part is missing or a rectangle leaves the picture (`inside`). */
function wordsPlate(v: unknown, inside: (r: number[]) => boolean): WordsPlate | null {
  if (!isObject(v)) return null;
  const shape = numbers(v.shape, 4), fill = numbers(v.fill, 4), box = numbers(v.box, 2);
  const colour = numbers(v.colour, 4) ?? numbers(v.colour, 3);
  const outline = numbers(v.outline, 4) ?? numbers(v.outline, 3) ?? colour;
  if (!shape || !fill || !box || !colour || !outline || !inside(shape) || !inside(fill)) return null;
  return { shape: shape as unknown as WordsRect, fill: fill as unknown as WordsRect, box: box as [number, number], colour, outline };
}

/** One type's layout, null when a part is missing or a rectangle leaves its picture (a bad race plate is left out). */
export function wordsKind(v: unknown): WordsKind | null {
  if (!isObject(v) || !isObject(v.text)) return null;
  const size = numbers(v.size, 2);
  const tShape = numbers(v.text.shape, 4), tBox = numbers(v.text.box, 2);
  const tColour = numbers(v.text.colour, 4) ?? numbers(v.text.colour, 3);
  if (!size || !tShape || !tBox || !tColour) return null;
  const [w, h] = size as [number, number];
  const inside = (r: number[]): boolean => r.every((x) => x >= 0) && (r[0] as number) + (r[2] as number) <= w && (r[1] as number) + (r[3] as number) <= h;
  const name = wordsPlate(v.name, inside);
  if (w <= 0 || h <= 0 || !name || !inside(tShape)) return null;
  const raced = typeof v.text.raced === 'number' && v.text.raced > 0 && v.text.raced <= 1 ? v.text.raced : undefined;
  const race = wordsPlate(v.race, inside), multiRace = wordsPlate(v.multiRace, inside);
  return {
    name,
    text: { shape: tShape as unknown as WordsRect, box: tBox as [number, number], colour: tColour, ...(raced !== undefined && { raced }) },
    ...(race && { race }),
    ...(multiRace && { multiRace }),
    size: [w, h],
  };
}

function readWords(v: unknown, base: string): PackWords | null {
  if (!isObject(v)) return null;
  const pattern = str(v.pattern);
  if (!pattern) return null;
  if (!pattern.includes('{lang}') || !pattern.includes('{cardId}')) throw new PackError(`pack: words pattern ${pattern} needs {lang} and {cardId}`);
  inPack(pattern.replace('{lang}', 'ru').replace('{cardId}', 'x'), base);
  const layout: PackWords['layout'] = {};
  const byLang = isObject(v.layout) ? v.layout : {};
  for (const lang of ['ru', 'en'] as const) {
    const types = byLang[lang];
    if (!isObject(types)) continue;
    const out: Record<string, WordsKind> = {};
    for (const [type, kind] of Object.entries(types)) {
      const k = wordsKind(kind);
      if (k) out[type] = k;
    }
    layout[lang] = out;
  }
  return { pattern, layout };
}

/** The URL of a card's words picture, null for an id the scene does not put into a URL. */
export function wordsUrl(words: PackWords, base: string, cardId: string, lang: Lang): string | null {
  if (!/^[A-Za-z0-9_]+$/.test(cardId)) return null;
  return inPack(words.pattern.replace('{lang}', lang).replace('{cardId}', cardId), base);
}

/** A base the render pattern is checked against when no pack folder is at hand (the player's hover preview). */
const CHECK_BASE = 'https://pack.invalid/build/';

/** The pack's renders for the player's hover preview: null without a section, or with one `readPack` would refuse. */
export function packRenders(manifest: unknown): PackRenders | null {
  if (!isObject(manifest)) return null;
  try {
    return readRenders(manifest.renders, CHECK_BASE);
  } catch {
    return null;
  }
}

/** A card's render file relative to the pack's folder; null when the pack lists the card as missing. */
export function renderFile(renders: PackRenders, cardId: string, lang: Lang): string | null {
  if (renders.missing[lang].has(cardId)) return null;
  return renders.pattern.replace('{lang}', lang).replace('{cardId}', encodeURIComponent(cardId));
}

function readRenders(section: unknown, base: string): PackRenders | null {
  if (!isObject(section)) return null;
  const pattern = str(section.pattern);
  if (!pattern?.includes('{lang}') || !pattern.includes('{cardId}')) throw new PackError(`pack: renders pattern ${pattern ?? ''} needs {lang} and {cardId}`);
  inPack(pattern.replace('{lang}', 'ru').replace('{cardId}', 'x'), base);
  const lists = isObject(section.missing) ? section.missing : {};
  const api = isObject(section.api) ? idSet(section.api.cards) : new Set<string>();
  return { pattern, missing: { ru: idSet(lists.ru), en: idSet(lists.en) }, cdnPlaceholder: idSet(section.cdnPlaceholder), api };
}

function idSet(list: unknown): ReadonlySet<string> {
  return new Set(Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : []);
}

export function artUrl(pack: Pick<PackInfo, 'base' | 'artPattern' | 'artAlias'>, cardId: string): string {
  const file = pack.artAlias[cardId] ?? cardId;
  return new URL(pack.artPattern.replace('{cardId}', encodeURIComponent(file)), pack.base).href;
}

/**
 * The cards a card id reprints, the nearest first: `CORE_RLK_506` is `RLK_506` with the same picture, `CORE_VAN_EX1_563`
 * is `VAN_EX1_563` and `EX1_563`. The client gives some reprints no picture of their own, so the pack has none (11 cards
 * of build 37.2, all of them played in the Arena or Wild).
 */
export function reprints(cardId: string): string[] {
  const out: string[] = [];
  for (let id = cardId; ;) {
    const base = /^(?:CORE|LEG|VAN)_(\w+)$/i.exec(id)?.[1];
    if (base === undefined) return out;
    out.push(id = base);
  }
}

/** The site's card renders: the fallback for cards the pack has no render of (AC9). */
export const CARD_IMAGE_BASE = 'https://cdn.hearthpulse.net/api/card-image/';

/** Width the scene decodes card renders to: the hand and the choice are 150–250 px on screen (review P2c m8). */
export const RENDER_TEXTURE_WIDTH = 360;

/**
 * Whether a picture from the CDN at `cdnBase` is a card: for some cards it answers with the bare art, a square
 * (360×360, 512×512), where a card is upright (360×497, 404×558, 512×776; checked 06.12). Such a picture counts as a
 * failed load. Pictures from elsewhere (the pack) always count.
 */
export function isCardPicture(url: string, width: number, height: number, cdnBase: string = CARD_IMAGE_BASE): boolean {
  return (!url.startsWith(cdnBase) && !url.startsWith(MANACOST_RENDER_BASE)) || (width > 0 && height / width >= 1.2);
}

/** A custom host supplies thumbnail and hover pictures itself. The manifest cannot redirect its requests. */
export type RenderPack = Pick<PackInfo, 'base' | 'renders'> & { cardImageBase?: string };

/** A card render's URL, of the pack or of the CDN: decoded to `RENDER_TEXTURE_WIDTH`. */
export function isRenderUrl(pack: RenderPack, url: string): boolean {
  if (url.startsWith(pack.cardImageBase ?? CARD_IMAGE_BASE) || url.startsWith(MANACOST_RENDER_BASE)) return true;
  const prefix = pack.renders?.pattern.split('{lang}')[0];
  return prefix !== undefined && url.startsWith(new URL(prefix, pack.base).href);
}

export function cdnRenderUrl(cardId: string, base = CARD_IMAGE_BASE): string {
  return `${base}${encodeURIComponent(cardId)}/thumb.webp`;
}

/** The Manacost API's card renders (https://api.hs-manacost.ru/docs, section 09): Russian, any host may load them. The
 * pipeline's `RENDER_BASE` (hp_assets/manacost.py). */
export const MANACOST_RENDER_BASE = 'https://api.hs-manacost.ru/v1/renders/';

/**
 * A card's render of the Manacost API, 512 px wide (the scene decodes it to `RENDER_TEXTURE_WIDTH`): the golden one for
 * a golden Battlegrounds card (`…_G`, `TB_BaconUps_…`; the API keeps it under the golden card's id), else the normal one.
 */
export function manacostRenderUrl(cardId: string, size: '512' | 'full' = '512', premium = 0): string {
  const kind = premium === 3 ? 'signature' : premium === 2 ? 'diamond'
    : premium === 1 || /_G$|^TB_BaconUps_/.test(cardId) ? 'golden' : 'normal';
  return `${MANACOST_RENDER_BASE}${encodeURIComponent(cardId)}/${kind}${size === 'full' ? '' : `_${size}`}.webp`;
}

/** The language of the words on the public card renders, the Manacost API's and the site CDN's: neither takes another. */
export const PUBLIC_RENDER_LANG: Lang = 'ru';

/**
 * A card's renders in the interface's language, in the order to try them: the same sources for the table, zoom and
 * Duos transfers. The public renders are Russian, so another language has the pack's alone and none is a valid answer:
 * the scene then draws the card itself (the client's frame with the pack's words) or its named stand-in, never a card
 * in another language. Explicit private hosts stay private; what language they draw is theirs to choose.
 */
export function renderUrls(pack: RenderPack, cardId: string, lang: Lang, premium = 0, zoom = false): string[] {
  const custom = pack.cardImageBase && pack.cardImageBase !== CARD_IMAGE_BASE;
  const file = pack.renders ? renderFile(pack.renders, cardId, lang) : null;
  const urls = new Set<string>();
  const words = lang === PUBLIC_RENDER_LANG;
  if (!custom && words) {
    urls.add(manacostRenderUrl(cardId, '512', premium));
    // Some Battlegrounds IDs imply golden even without PREMIUM. Fall back within the same card.
    urls.add(`${MANACOST_RENDER_BASE}${encodeURIComponent(cardId)}/normal_512.webp`);
  }
  if (file) urls.add(zoom ? pack.base + file : new URL(file, pack.base).href);
  if (custom || (words && !pack.renders?.cdnPlaceholder.has(cardId))) {
    const cdn = cdnRenderUrl(cardId, pack.cardImageBase);
    urls.add(zoom ? cdn.replace(/thumb\.webp$/, 'full.webp') : cdn);
  }
  return [...urls];
}

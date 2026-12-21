import { inflateGzip } from '@hearthpulse/hpr';
import type { Lang } from '../i18n/index.ts';
import { compressedMeshPack, inPack, standardCardsFile, standardTextFile, type CardsJson, type PackRef, type StandardCards, type StandardText } from '../scene/index.ts';
import { API_TIMEOUT_MS, fetchBody, type Fetch } from './source.ts';

// The asset pack (contract «Пакет ассетов»): `<base>current.json` names the build, every other file is read under
// `<base><build>/`, so a new current.json never mixes two builds.

/** A build folder name: `37.2.0.258741`. Anything else in current.json is not followed. */
const BUILD = /^[0-9A-Za-z][0-9A-Za-z._-]{0,63}$/;

/** Ceilings of the pack's JSON files (on 37.2.0.258741: current.json 26 B, manifest.json 176 KB, cards.json 1.4 MB). */
const MAX_CURRENT_BYTES = 4 * 1024;
const MAX_MANIFEST_BYTES = 4 * 1024 * 1024;
const MAX_CARDS_BYTES = 16 * 1024 * 1024;
/** P2l's standard/cards.json: every card of the standard game (16 757 on 37.2), names, stats and art file. */
const MAX_STANDARD_BYTES = 32 * 1024 * 1024;
/** P2l's standard/text.<lang>.json: the cards' text (≈ 1.7 MB on 37.2). */
const MAX_TEXT_BYTES = 16 * 1024 * 1024;

/**
 * Why the pack did not load: `missing` (current.json or the build's manifest.json not there, or the host not reached),
 * `broken` (a file there but not what the player reads: bad JSON, a bad build name, a manifest without its parts, a
 * scene file that fails), `version` (a manifest of another schema than this player's).
 */
export type PackIssue = 'missing' | 'broken' | 'version';

/** The manifest schema this player reads. */
export const PACK_SCHEMA = 1;

export type PackLoaded = { ok: true; value: PackRef } | { ok: false; error: 'assets'; issue: PackIssue; detail: string };

/** current.json, then the build's manifest.json; any failure is the "board and cards" error with Try again. */
export async function loadPack(assetsBase: string, fetchFn: Fetch, timeoutMs = API_TIMEOUT_MS): Promise<PackLoaded> {
  const fail = (issue: PackIssue, detail: string): PackLoaded => ({ ok: false, error: 'assets', issue, detail });
  const current = await jsonOf(`${assetsBase}current.json`, fetchFn, timeoutMs, MAX_CURRENT_BYTES);
  if (!current.ok) return current.issue === 'missing' ? fail('missing', `current.json: ${current.detail}`) : fail('broken', 'current.json');
  const build = isRecord(current.value) ? current.value['build'] : undefined;
  if (typeof build !== 'string' || !BUILD.test(build)) return fail('broken', 'current.json');

  const baseUrl = `${assetsBase}${build}/`;
  const manifest = await jsonOf(`${baseUrl}manifest.json`, fetchFn, timeoutMs, MAX_MANIFEST_BYTES);
  if (!manifest.ok) return manifest.issue === 'missing' ? fail('missing', `manifest.json: ${manifest.detail}`) : fail('broken', 'manifest.json');
  const value = manifest.value;
  if (!isRecord(value)) return fail('broken', 'manifest.json');
  if (value['schema'] !== PACK_SCHEMA) return fail(typeof value['schema'] === 'number' ? 'version' : 'broken', `schema ${String(value['schema'])}`);
  if (!isRecord(value['images'])) return fail('broken', 'manifest.json');
  return { ok: true, value: { baseUrl, manifest: value } };
}

/**
 * The pack's cards.json (`{ "<cardId>": { "name": { "ru", "en" }, … } }`), for captions and for the scene, which then
 * does not fetch it again. Undefined when it does not come: captions fall back to the site's names, the scene gets null.
 */
export async function loadCards(pack: PackRef, fetchFn: Fetch, timeoutMs = API_TIMEOUT_MS): Promise<CardsJson | undefined> {
  const file = isRecord(pack.manifest) ? pack.manifest['cards'] : undefined;
  if (typeof file !== 'string' || file.includes('..')) return undefined;
  const cards = await json(`${pack.baseUrl}${file}`, fetchFn, timeoutMs, MAX_CARDS_BYTES);
  // Its entries are read defensively (namesOf, the scene): the file is only checked to be an object here.
  return isRecord(cards) ? cards as CardsJson : undefined;
}

/**
 * P2l's `standard/cards.json` (`manifest.standard.cards.file`, docs/assets.md "The standard game"), for a Constructed
 * replay: its names for captions, its portraits and stats for the scene (P4r). Undefined for a pack without it (P2k)
 * or when it does not come: captions keep «Неизвестная карта», the scene the CDN's pictures.
 */
export async function loadStandardCards(pack: PackRef, fetchFn: Fetch, timeoutMs = API_TIMEOUT_MS): Promise<StandardCards | undefined> {
  const file = standardCardsFile(pack.manifest);
  if (file === null || file.includes('..') || file.startsWith('/') || /^[a-z]+:/i.test(file)) return undefined;
  const cards = await json(`${pack.baseUrl}${file}`, fetchFn, timeoutMs, MAX_STANDARD_BYTES);
  return isRecord(cards) ? cards as StandardCards : undefined;
}

/**
 * P2l's `standard/text.<lang>.json` (`manifest.standard.text.<lang>.file`) for a Constructed replay on its table (P4t):
 * the hand cards' text. Undefined for a pack without it or when it does not come: the cards show no text.
 */
export async function loadStandardText(pack: PackRef, lang: Lang, fetchFn: Fetch, timeoutMs = API_TIMEOUT_MS): Promise<StandardText | undefined> {
  const file = standardTextFile(pack.manifest, lang);
  if (file === null || file.includes('..') || file.startsWith('/') || /^[a-z]+:/i.test(file)) return undefined;
  const text = await json(`${pack.baseUrl}${file}`, fetchFn, timeoutMs, MAX_TEXT_BYTES);
  return isRecord(text) ? text as StandardText : undefined;
}

/**
 * The standalone page can open many files from one immutable build. Keep only the last
 * successful card tables (one build, one text language), never a replay or a failed read.
 * Each mount still checks current.json and the manifest before asking for the tables.
 */
export class CardTables {
  private last: {
    base: string;
    cards?: CardsJson;
    standard?: StandardCards;
    text?: { lang: Lang; value: StandardText };
  } | undefined;

  clear(): void { this.last = undefined; }

  private select(pack: PackRef): NonNullable<CardTables['last']> {
    if (this.last?.base !== pack.baseUrl) this.last = { base: pack.baseUrl };
    return this.last;
  }

  async read(pack: PackRef, fetchFn: Fetch): Promise<CardsJson | undefined> {
    const entry = this.select(pack);
    if (entry.cards) return entry.cards;
    const cards = await loadCards(pack, fetchFn);
    if (cards) entry.cards = cards;
    return cards;
  }

  async readStandard(pack: PackRef, lang: Lang, fetchFn: Fetch): Promise<readonly [StandardCards | undefined, StandardText | undefined]> {
    const entry = this.select(pack);
    const [cards, text] = await Promise.all([
      entry.standard ?? loadStandardCards(pack, fetchFn),
      entry.text?.lang === lang ? entry.text.value : loadStandardText(pack, lang, fetchFn),
    ]);
    if (cards) entry.standard = cards;
    if (text) entry.text = { lang, value: text };
    return [cards, text];
  }
}

// The largest file in this set on 37.2 is scene.json (5.5 MB uncompressed).
const MAX_SECTION_BYTES = 32 * 1024 * 1024;

/**
 * Read the section files and optional compressed meshes beside cards.json, once the replay and WebGL work.
 * Give their exact, validated URLs and in-flight reads to the kit. An embedded browser may not
 * cache a response at all. The scene can still fetch a file if its early read failed.
 */
export function prefetchScene(pack: PackRef, fetchFn: Fetch, page: string): Map<string, Promise<Uint8Array | null>> {
  const reads = new Map<string, Promise<Uint8Array | null>>();
  const scene = isRecord(pack.manifest) ? pack.manifest['scene'] : undefined;
  if (!isRecord(scene)) return reads;
  const base = new URL(pack.baseUrl, page).href;
  const canVerify = base.startsWith('https://') && typeof globalThis.DecompressionStream === 'function'
    && typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.subtle !== 'undefined';
  const copies = isRecord(pack.manifest) ? pack.manifest['precompressed'] : undefined;
  const jsonCopies = canVerify && isRecord(copies) && Array.isArray(copies['files']) && copies['files'].includes('*.json')
    && Array.isArray(copies['suffixes']) && copies['suffixes'].includes('.gz');
  for (const part of [scene, scene['fsm'], scene['portraits']]) {
    if (!isRecord(part)) continue;
    const file = part['file'];
    if (typeof file !== 'string') continue;
    let url: string;
    try {
      url = inPack(file, base);
    } catch {
      continue;
    }
    if (reads.has(url)) continue;
    const digest = jsonCopies && file.endsWith('.json') && !/[?#]/.test(file) ? part['sha256'] : undefined;
    reads.set(url, readSection(url, digest, fetchFn).catch(() => null));
  }
  const meshes = compressedMeshPack(pack.manifest, base);
  if (meshes && canVerify && !reads.has(meshes.url)) {
    reads.set(meshes.url, readCopy(meshes, fetchFn).catch(() => null));
  }
  return reads;
}

/** If the proxy interrupts a streamed JSON response, try the pack's static gzip copy before the kit retries. */
async function readSection(url: string, sha256: unknown, fetchFn: Fetch): Promise<Uint8Array | null> {
  const plain = await fetchBody(url, fetchFn, API_TIMEOUT_MS, () => MAX_SECTION_BYTES);
  if (plain.ok) return plain.value;
  if (plain.error !== 'network' || typeof sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(sha256)) return null;
  return readCopy({ url, sha256 }, fetchFn);
}

/** Mesh sizes come from the validated index. JSON sizes come from the gzip trailer, capped before allocation. */
async function readCopy(file: { url: string; size?: number; sha256: string }, fetchFn: Fetch): Promise<Uint8Array | null> {
  const compressed = await fetchBody(file.url + '.gz', fetchFn, API_TIMEOUT_MS, () => MAX_SECTION_BYTES);
  if (!compressed.ok) return null;
  const data = compressed.value;
  const gzip = data[0] === 0x1f && data[1] === 0x8b;
  if (gzip && data.length < 18) return null;
  const size = gzip ? new DataView(data.buffer, data.byteOffset, data.byteLength).getUint32(data.length - 4, true) : data.length;
  if (size === 0 || (file.size !== undefined ? size !== file.size : size > MAX_SECTION_BYTES)) return null;
  const bytes = new Uint8Array(size);
  if (gzip) {
    let at = 0;
    for await (const chunk of inflateGzip(data)) {
      if (chunk.length > bytes.length - at) return null;
      bytes.set(chunk, at);
      at += chunk.length;
    }
    if (at !== bytes.length) return null;
  } else {
    // A server can also send this file with Content-Encoding: gzip. Fetch already decoded that response.
    bytes.set(data);
  }
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  const hash = Array.from(digest, n => n.toString(16).padStart(2, '0')).join('');
  return hash === file.sha256 ? bytes : null;
}

export function cardName(cards: Readonly<Record<string, unknown>> | undefined, id: string, lang: Lang): string | undefined {
  const card = cards && Object.hasOwn(cards, id) ? cards[id] : undefined;
  const name = isRecord(card) && isRecord(card['name']) ? card['name'][lang] : undefined;
  return typeof name === 'string' && name.length > 0 ? name : undefined;
}

/** Card names in the interface language. */
export function namesOf(cards: Readonly<Record<string, unknown>> | undefined, lang: Lang): Record<string, string> {
  const names: Record<string, string> = {};
  for (const cardId of Object.keys(cards ?? {})) {
    const name = cardName(cards, cardId, lang);
    if (name) names[cardId] = name;
  }

  return names;
}

async function json(url: string, fetchFn: Fetch, timeoutMs: number, maxBytes: number): Promise<unknown> {
  const read = await jsonOf(url, fetchFn, timeoutMs, maxBytes);
  return read.ok ? read.value : undefined;
}

/** A JSON file: not there (404, no answer: `missing`, with the error) or there but no JSON or too large (`broken`). */
async function jsonOf(url: string, fetchFn: Fetch, timeoutMs: number, maxBytes: number):
  Promise<{ ok: true; value: unknown } | { ok: false; issue: 'missing' | 'broken'; detail: string }> {
  const body = await fetchBody(url, fetchFn, timeoutMs, () => maxBytes);
  if (!body.ok) return body.error === 'too-large' ? { ok: false, issue: 'broken', detail: 'too-large' } : { ok: false, issue: 'missing', detail: body.error };
  try {
    return { ok: true, value: JSON.parse(new TextDecoder().decode(body.value)) as unknown };
  } catch {
    return { ok: false, issue: 'broken', detail: 'json' };
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

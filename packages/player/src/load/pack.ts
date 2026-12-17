import type { Lang } from '../i18n/index.ts';
import { inPack, standardCardsFile, standardTextFile, type CardsJson, type PackRef, type StandardCards, type StandardText } from '../scene/index.ts';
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
 * Starts the downloads of the scene's first files (`scene.file`, `scene.fsm.file`, `scene.portraits.file`: the effects'
 * meshes wait for the kit, which reads all three; review P4g К2) while cards.json comes: the scene
 * then reads them from the HTTP cache, and on a slow link they no longer come only after cards.json (P4g, AC8 at
 * 50 Mbit/s). Only files inside the pack, by the scene's own rule (`inPack`). Called once the replay is read and WebGL is
 * there, so a replay that does not open downloads nothing more (review P4g m2).
 */
export function prefetchScene(pack: PackRef, fetchFn: Fetch, page: string): void {
  const scene = isRecord(pack.manifest) ? pack.manifest['scene'] : undefined;
  if (!isRecord(scene)) return;
  const base = new URL(pack.baseUrl, page).href;
  const fileOf = (part: unknown): unknown => (isRecord(part) ? part['file'] : undefined);
  for (const file of [scene['file'], fileOf(scene['fsm']), fileOf(scene['portraits'])]) {
    if (typeof file !== 'string') continue;
    let url: string;
    try {
      url = inPack(file, base);
    } catch {
      continue;
    }
    // Read to the end, so the HTTP cache keeps it for the scene.
    void fetchFn(url).then(async r => { await (r.ok ? r.arrayBuffer() : r.body?.cancel()); }).catch(() => undefined);
  }
}

/** Card names in the interface language. */
export function namesOf(cards: Readonly<Record<string, unknown>> | undefined, lang: Lang): Record<string, string> {
  const names: Record<string, string> = {};
  for (const [cardId, card] of Object.entries<unknown>(cards ?? {})) {
    const name = isRecord(card) && isRecord(card['name']) ? card['name'][lang] : undefined;
    if (typeof name === 'string' && name.length > 0) names[cardId] = name;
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

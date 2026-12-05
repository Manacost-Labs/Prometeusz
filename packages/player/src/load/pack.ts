import type { Lang } from '../i18n/index.ts';
import type { PackRef } from '../scene/contract.ts';
import { API_TIMEOUT_MS, get, type Fetch, type Loaded } from './source.ts';

// The asset pack (contract «Пакет ассетов»): `<base>current.json` names the build, every other file is read under
// `<base><build>/`, so a new current.json never mixes two builds.

/** A build folder name: `37.2.0.258741`. Anything else in current.json is not followed. */
const BUILD = /^[0-9A-Za-z][0-9A-Za-z._-]{0,63}$/;

/** current.json, then the build's manifest.json; any failure is the "board and cards" error with Try again. */
export async function loadPack(assetsBase: string, fetchFn: Fetch, timeoutMs = API_TIMEOUT_MS): Promise<Loaded<PackRef>> {
  const current = await json(`${assetsBase}current.json`, fetchFn, timeoutMs);
  const build = isRecord(current) ? current['build'] : undefined;
  if (typeof build !== 'string' || !BUILD.test(build)) return { ok: false, error: 'assets' };

  const baseUrl = `${assetsBase}${build}/`;
  const manifest = await json(`${baseUrl}manifest.json`, fetchFn, timeoutMs);
  if (!isRecord(manifest) || manifest['schema'] !== 1 || !isRecord(manifest['images'])) return { ok: false, error: 'assets' };
  return { ok: true, value: { baseUrl, manifest } };
}

/**
 * Card names in the interface language from the pack's cards.json (`{ "<cardId>": { "name": { "ru", "en" } } }`).
 * Captions only: without it they fall back to the site's names, then to "Unknown card".
 */
export async function loadCardNames(pack: PackRef, lang: Lang, fetchFn: Fetch): Promise<Record<string, string>> {
  const file = isRecord(pack.manifest) ? pack.manifest['cards'] : undefined;
  if (typeof file !== 'string' || file.includes('..')) return {};
  const cards = await json(`${pack.baseUrl}${file}`, fetchFn, API_TIMEOUT_MS);
  const names: Record<string, string> = {};
  if (!isRecord(cards)) return names;
  for (const [cardId, card] of Object.entries(cards)) {
    const name = isRecord(card) && isRecord(card['name']) ? card['name'][lang] : undefined;
    if (typeof name === 'string' && name.length > 0) names[cardId] = name;
  }

  return names;
}

async function json(url: string, fetchFn: Fetch, timeoutMs: number): Promise<unknown> {
  const answer = await get(url, fetchFn, timeoutMs);
  if (!answer.ok) return undefined;
  try {
    return await answer.value.json();
  } catch {
    return undefined;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

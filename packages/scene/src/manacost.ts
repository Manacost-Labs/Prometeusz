/**
 * Only image hosts advertised by the card API. Never follow a URL supplied by a replay. WebGL takes a picture only with
 * CORS: both hosts answer `Access-Control-Allow-Origin: *` (checked 2026-12-22). The API's third host,
 * `d15f34w2p8l1cc.cloudfront.net`, sends no such header and is left out.
 */
export const CARD_DATA = 'https://api.hs-manacost.ru/v1/cards/';
const IMAGE_HOSTS = new Set(['api.hs-manacost.ru', 'api.kolodahearthstone.com']);

/**
 * The card's full art in the API's answer, for a card the pack has no picture of. `images.crop` is not a portrait: it
 * is a deck list's strip of 243x64, `horizontal` and `tile` are strips too, `full_art` is a wiki's.
 */
export function portraitUrls(payload: unknown): string[] {
  const art = (payload as { data?: { images?: { art?: unknown } | null } } | null)?.data?.images?.art;
  if (typeof art !== 'string') return [];
  try {
    const u = new URL(art);
    return u.protocol === 'https:' && !u.username && !u.password && IMAGE_HOSTS.has(u.host) ? [u.href] : [];
  } catch {
    return [];
  }
}

/** The least share of a portrait's square an upright art fills: the actors' ovals show no more of its width. */
const ART_WIDTH = 0.74;

/**
 * Where an art of any shape goes in the square a portrait's mesh expects (shares of its side): the full height, as the
 * client's own textures have it, unless that leaves it narrower than the ovals.
 */
export function portraitBox(width: number, height: number): { x: number; y: number; w: number; h: number } {
  const k = Math.max(1 / height, ART_WIDTH / width);
  const w = width * k, h = height * k;
  return { x: (1 - w) / 2, y: (1 - h) / 2, w, h };
}

/** Share only image URLs between WebGL and the Duos strip. Drop the much larger card response. */
export class Portraits {
  private entries = new Map<string, Promise<string[]>>();
  private pending = new Set<AbortController>();

  get(id: string): Promise<string[]> {
    if (!/^[a-zA-Z0-9_]{1,64}$/.test(id)) return Promise.resolve([]);
    const cached = this.entries.get(id);
    if (cached) return cached;
    const controller = new AbortController();
    this.pending.add(controller);
    const timeout = setTimeout(() => { controller.abort(); }, 1800);
    const request = fetch(CARD_DATA + id, { signal: controller.signal, credentials: 'omit', referrerPolicy: 'no-referrer' })
      .then(async r => r.ok ? portraitUrls(await r.json()) : [])
      .catch(() => [])
      .finally(() => { clearTimeout(timeout); this.pending.delete(controller); });
    if (this.entries.size >= 512) this.entries.delete(this.entries.keys().next().value ?? '');
    this.entries.set(id, request);
    return request;
  }

  dispose(): void {
    for (const c of this.pending) c.abort();
    this.entries.clear();
  }
}

/**
 * A card's portrait from the first source that gives one: the pack (`own`: its art as the client's mesh expects it, no
 * lookup), then the card API's art. The API is asked only once the pack has failed. Rejects when no source has it: the
 * card then gets its named stand-in.
 */
export async function firstPortrait<T>(own: string | null, art: () => Promise<readonly string[]>,
  load: (url: string, remote: boolean) => Promise<T>, wanted: () => boolean): Promise<T> {
  if (own !== null) {
    try { return await load(own, false); } catch { /* the API's */ }
  }
  for (const url of wanted() ? await art() : []) {
    if (!wanted()) break;
    try { return await load(url, true); } catch { /* the next one */ }
  }
  throw new Error('missing portrait');
}

/** Whether every pixel (RGBA) is see-through or plain white: a card drawn without its art. */
export function blankPixels(rgba: ArrayLike<number>): boolean {
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    const [r = 0, g = 0, b = 0, a = 0] = [rgba[i], rgba[i + 1], rgba[i + 2], rgba[i + 3]];
    if (a >= 8 && Math.min(r, g, b) < 250) return false;
  }
  return rgba.length > 0;
}

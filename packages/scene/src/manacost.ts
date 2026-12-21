/** Only image hosts advertised by the card API. Never follow a URL supplied by a replay. */
export const CARD_DATA = 'https://api.hs-manacost.ru/v1/cards/';
const IMAGE_HOSTS = new Set(['api.hs-manacost.ru', 'api.kolodahearthstone.com', 'd15f34w2p8l1cc.cloudfront.net']);

export function portraitUrls(payload: unknown): string[] {
  const images = (payload as { data?: { images?: { crop?: unknown; art?: unknown } } } | null)?.data?.images;
  const urls = new Set<string>();
  for (const value of [images?.crop, images?.art]) {
    if (typeof value !== 'string') continue;
    try {
      const u = new URL(value);
      if (u.protocol === 'https:' && !u.username && !u.password && IMAGE_HOSTS.has(u.host)) urls.add(u.href);
    } catch { /* skip a malformed image */ }
  }
  return [...urls];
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

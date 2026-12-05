import { decodeHpr, parseHpr } from '@hearthpulse/hpr';
import type { BgReplay, ParseError } from '@hearthpulse/hpr';

/** Where the replay comes from (contract «mountReplayPlayer»). */
export type Source = { kind: 'text'; text: string } | { kind: 'url'; url: string } | { kind: 'site'; id: string };

/** Everything that stops the player, one card each (design.md, «Состояния»). */
export type ErrorKind = 'not-replay' | 'unsupported' | 'constructed' | 'no-steps' | 'too-large' | 'not-found' | 'network'
  | 'assets' | 'webgl' | 'unknown';

export type Loaded<T> = { ok: true; value: T } | { ok: false; error: ErrorKind };

export interface LoadedReplay {
  replay: BgReplay;
  /** The site's Russian card names (`cardNames` of `/api/v1/replays/<id>`), for captions without the pack's names. */
  siteNames: Record<string, string>;
}

/** The fetch the loaders use; tests pass a fake. */
export type Fetch = (url: string, init?: { signal?: AbortSignal; headers?: Record<string, string> }) => Promise<Response>;

/** A site replay id: 10 characters of base62, as the site writes them. */
const SITE_ID = /^[0-9A-Za-z]{10}$/;

/** The API answers within 10 s or counts as unreachable. */
export const API_TIMEOUT_MS = 10_000;

export function errorOfParse(error: ParseError): ErrorKind {
  switch (error) {
    case 'NOT_A_REPLAY': return 'not-replay';
    case 'UNSUPPORTED_FORMAT': return 'unsupported';
    case 'NOT_BATTLEGROUNDS': return 'constructed';
    case 'NO_STEPS': return 'no-steps';
    case 'TOO_LARGE': return 'too-large';
  }
}

/** Reads the replay of `source`: the parse error of the file, or what failed to arrive. */
export async function loadReplay(source: Source, fetchFn: Fetch, timeoutMs = API_TIMEOUT_MS): Promise<Loaded<LoadedReplay>> {
  switch (source.kind) {
    case 'text':
      return read(source.text, {});
    case 'url': {
      const answer = await get(source.url, fetchFn, timeoutMs);
      if (!answer.ok) return answer;
      let text: string;
      try {
        text = await decodeHpr(new Uint8Array(await answer.value.arrayBuffer()));
      } catch {
        // No DecompressionStream (Safari before 16.4) or a broken body.
        return { ok: false, error: 'unknown' };
      }

      return read(text, {});
    }
    case 'site': {
      if (!SITE_ID.test(source.id)) return { ok: false, error: 'not-found' };
      const answer = await get(`/api/v1/replays/${source.id}`, fetchFn, timeoutMs, { accept: 'application/json' });
      if (!answer.ok) return answer;
      let body: unknown;
      try {
        body = await answer.value.json();
      } catch {
        // A proxy's error page instead of the API's JSON.
        return { ok: false, error: 'network' };
      }

      if (!isSiteReplay(body)) return { ok: false, error: 'network' };
      return read(body.text, body.cardNames ?? {});
    }
  }
}

function read(text: string, siteNames: Record<string, string>): Loaded<LoadedReplay> {
  const parsed = parseHpr(text);
  return parsed.ok ? { ok: true, value: { replay: parsed.replay, siteNames } } : { ok: false, error: errorOfParse(parsed.error) };
}

/** GET with a timeout: 404 is "not found", any other failure "network". */
export async function get(url: string, fetchFn: Fetch, timeoutMs: number, headers?: Record<string, string>): Promise<Loaded<Response>> {
  const abort = new AbortController();
  const timer = setTimeout(() => { abort.abort(); }, timeoutMs);
  try {
    const response = await fetchFn(url, { signal: abort.signal, ...(headers && { headers }) });
    if (response.status === 404) return { ok: false, error: 'not-found' };
    if (!response.ok) return { ok: false, error: 'network' };
    return { ok: true, value: response };
  } catch {
    return { ok: false, error: 'network' };
  } finally {
    clearTimeout(timer);
  }
}

interface SiteReplay { text: string; cardNames?: Record<string, string> }

function isSiteReplay(value: unknown): value is SiteReplay {
  if (typeof value !== 'object' || value === null) return false;
  const { text, cardNames } = value as Record<string, unknown>;
  return typeof text === 'string' && (cardNames === undefined || (typeof cardNames === 'object' && cardNames !== null));
}

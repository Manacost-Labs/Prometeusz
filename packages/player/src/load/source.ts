import { decodeHpr, parseHpr } from '@hearthpulse/hpr';
import type { BgReplay, ParseError } from '@hearthpulse/hpr';

/** Where the replay comes from (contract «mountReplayPlayer»). */
export type Source = { kind: 'text'; text: string } | { kind: 'url'; url: string } | { kind: 'site'; id: string };

/** The contract's sources and, on the dev page, a file the owner picked. */
export type ReplaySource = Source | { kind: 'file'; file: Blob };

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

/** The site keeps at most 512 KiB of gzip a replay: a gzip file over it is too large before it is read. */
export const MAX_GZIP_BYTES = 512 * 1024;
/** The longest text @hearthpulse/hpr reads (its `maxTextLength`): a plain file over it is too large. */
export const MAX_TEXT_BYTES = 8 * 1024 * 1024;
/** The site's JSON carries the text escaped and the card names: twice the text's limit. */
export const MAX_SITE_BYTES = 2 * MAX_TEXT_BYTES;

const tooLarge = { ok: false, error: 'too-large' } as const;

/** The most a replay file may weigh, by its first two bytes (gzip or text). */
export function replayLimit(head: Uint8Array): number {
  return head[0] === 0x1f && head[1] === 0x8b ? MAX_GZIP_BYTES : MAX_TEXT_BYTES;
}

export function errorOfParse(error: ParseError): ErrorKind {
  switch (error) {
    case 'NOT_A_REPLAY': return 'not-replay';
    case 'UNSUPPORTED_FORMAT': return 'unsupported';
    case 'NOT_BATTLEGROUNDS': return 'constructed';
    case 'NO_STEPS': return 'no-steps';
    case 'TOO_LARGE': return 'too-large';
  }
}

/** Reads the replay of `source`: the parse error of the file, or what failed to arrive. Sizes are checked first. */
export async function loadReplay(source: ReplaySource, fetchFn: Fetch, timeoutMs = API_TIMEOUT_MS): Promise<Loaded<LoadedReplay>> {
  switch (source.kind) {
    case 'text':
      return read(source.text, {});
    case 'file': {
      const head = new Uint8Array(await source.file.slice(0, 2).arrayBuffer());
      if (source.file.size > replayLimit(head)) return tooLarge;
      return decode(new Uint8Array(await source.file.arrayBuffer()));
    }
    case 'url': {
      const answer = await get(source.url, fetchFn, timeoutMs);
      if (!answer.ok) return answer;
      const body = await readCapped(answer.value, replayLimit);
      if (body === 'network') return { ok: false, error: 'network' };
      return body ? decode(body) : tooLarge;
    }
    case 'site': {
      if (!SITE_ID.test(source.id)) return { ok: false, error: 'not-found' };
      const answer = await get(`/api/v1/replays/${source.id}`, fetchFn, timeoutMs, { accept: 'application/json' });
      if (!answer.ok) return answer;
      const bytes = await readCapped(answer.value, () => MAX_SITE_BYTES);
      if (bytes === undefined) return tooLarge;
      if (bytes === 'network') return { ok: false, error: 'network' };
      let body: unknown;
      try {
        body = JSON.parse(new TextDecoder().decode(bytes));
      } catch {
        // A proxy's error page instead of the API's JSON.
        return { ok: false, error: 'network' };
      }

      if (!isSiteReplay(body)) return { ok: false, error: 'network' };
      return read(body.text, body.cardNames ?? {});
    }
  }
}

async function decode(bytes: Uint8Array): Promise<Loaded<LoadedReplay>> {
  let text: string;
  try {
    text = await decodeHpr(bytes);
  } catch {
    // No DecompressionStream (Safari before 16.4).
    return { ok: false, error: 'unknown' };
  }

  return read(text, {});
}

function read(text: string, siteNames: Record<string, string>): Loaded<LoadedReplay> {
  const parsed = parseHpr(text);
  return parsed.ok ? { ok: true, value: { replay: parsed.replay, siteNames } } : { ok: false, error: errorOfParse(parsed.error) };
}

/**
 * The body up to the limit its first bytes set: undefined past it (the rest is not read, a declared Content-Length
 * over it is not read at all), 'network' when the body breaks off.
 */
export async function readCapped(response: Response, limitOf: (head: Uint8Array) => number): Promise<Uint8Array | undefined | 'network'> {
  const declared = Number(response.headers.get('content-length') ?? NaN);
  const reader = response.body?.getReader();
  if (!reader) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let size = 0;
  let limit = Number.POSITIVE_INFINITY;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      size += value.length;
      if (limit === Number.POSITIVE_INFINITY && size >= 2) {
        limit = limitOf(concat(chunks, 2));
      }

      if (size > limit || declared > limit) {
        await reader.cancel();
        return undefined;
      }
    }
  } catch {
    return 'network';
  }

  return concat(chunks, size);
}

function concat(chunks: readonly Uint8Array[], length: number): Uint8Array {
  const out = new Uint8Array(length);
  let at = 0;
  for (const chunk of chunks) {
    if (at >= length) break;
    const part = chunk.subarray(0, length - at);
    out.set(part, at);
    at += part.length;
  }

  return out;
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

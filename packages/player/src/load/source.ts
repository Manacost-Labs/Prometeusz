import { decodeHpr, parseReplay } from '@hearthpulse/hpr';
import type { AnyReplay, ParseError } from '@hearthpulse/hpr';

/** Where the replay comes from (contract «mountReplayPlayer»). */
export type Source = { kind: 'text'; text: string } | { kind: 'url'; url: string } | { kind: 'site'; id: string };

/** The contract's sources and, on the dev page, a file the owner picked. */
export type ReplaySource = Source | { kind: 'file'; file: Blob };

/** Everything that stops the player, one card each (design.md, «Состояния»). */
export type ErrorKind = 'not-replay' | 'unsupported' | 'constructed' | 'no-steps' | 'too-large' | 'no-gzip' | 'not-found'
  | 'network' | 'assets' | 'webgl' | 'webgl-lost' | 'unknown';

export type Loaded<T> = { ok: true; value: T } | { ok: false; error: ErrorKind };

export interface LoadedReplay {
  /** Battlegrounds or, since P4r, Constructed (`parseReplay`). */
  replay: AnyReplay;
  /** The site's Russian card names (`cardNames` of `/api/v1/replays/<id>`), for captions without the pack's names. */
  siteNames: Record<string, string>;
}

/** The fetch the loaders use; tests pass a fake. */
export type Fetch = (url: string, init?: { signal?: AbortSignal; headers?: Record<string, string> }) => Promise<Response>;

/** A site replay id: 10 characters of base62, as the site writes them. */
const SITE_ID = /^[0-9A-Za-z]{10}$/;

/** The headers come within 10 s, and the body never stops for 10 s, or the host counts as unreachable. */
export const API_TIMEOUT_MS = 10_000;

/** The site keeps at most 512 KiB of gzip a replay: a gzip file over it is too large before it is read. */
export const MAX_GZIP_BYTES = 512 * 1024;
/** The longest text @hearthpulse/hpr reads (its `maxTextLength`): a plain file over it is too large. */
export const MAX_TEXT_BYTES = 8 * 1024 * 1024;
/** The site's JSON carries the text escaped and the card names: twice the text's limit. */
export const MAX_SITE_BYTES = 2 * MAX_TEXT_BYTES;

const tooLarge = { ok: false, error: 'too-large' } as const;
const unknown = { ok: false, error: 'unknown' } as const;

function isGzip(head: Uint8Array): boolean {
  return head[0] === 0x1f && head[1] === 0x8b;
}

/** The most a replay file may weigh, by its first two bytes (gzip or text). */
export function replayLimit(head: Uint8Array): number {
  return isGzip(head) ? MAX_GZIP_BYTES : MAX_TEXT_BYTES;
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
      let bytes: Uint8Array;
      try {
        const head = new Uint8Array(await source.file.slice(0, 2).arrayBuffer());
        if (source.file.size > replayLimit(head)) return tooLarge;
        bytes = new Uint8Array(await source.file.arrayBuffer());
      } catch {
        // The file changed, moved or was locked after it was picked (NotReadableError).
        return unknown;
      }

      return decode(bytes);
    }
    case 'url': {
      const body = await fetchBody(source.url, fetchFn, timeoutMs, replayLimit);
      return body.ok ? decode(body.value) : body;
    }
    case 'site': {
      if (!SITE_ID.test(source.id)) return { ok: false, error: 'not-found' };
      const body = await fetchBody(`/api/v1/replays/${source.id}`, fetchFn, timeoutMs, () => MAX_SITE_BYTES,
        { accept: 'application/json' });
      if (!body.ok) return body;
      let json: unknown;
      try {
        json = JSON.parse(new TextDecoder().decode(body.value));
      } catch {
        // A proxy's error page instead of the API's JSON.
        return { ok: false, error: 'network' };
      }

      if (!isSiteReplay(json)) return { ok: false, error: 'network' };
      return read(json.text, json.cardNames ?? {});
    }
  }
}

async function decode(bytes: Uint8Array): Promise<Loaded<LoadedReplay>> {
  // Without DecompressionStream (Safari before 16.4) a gzip file cannot be read here at all.
  if (isGzip(bytes) && typeof globalThis.DecompressionStream !== 'function') return { ok: false, error: 'no-gzip' };
  return read(await decodeHpr(bytes), {});
}

function read(text: string, siteNames: Record<string, string>): Loaded<LoadedReplay> {
  const parsed = parseReplay(text);
  return parsed.ok ? { ok: true, value: { replay: parsed.replay, siteNames } } : { ok: false, error: errorOfParse(parsed.error) };
}

/**
 * GET with `timeoutMs` until the headers and `timeoutMs` without a byte of the body (a slow body that keeps coming is
 * not cut), read only up to the limit its first two bytes set (a Content-Length over it stops after the first chunk):
 * 404 is "not-found", over the limit "too-large", any other failure or a deadline "network".
 */
export async function fetchBody(url: string, fetchFn: Fetch, timeoutMs: number, limitOf: (head: Uint8Array) => number,
  headers?: Record<string, string>): Promise<Loaded<Uint8Array>> {
  const abort = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const arm = (): void => {
    clearTimeout(timer);
    timer = setTimeout(() => { abort.abort(); }, timeoutMs);
  };
  arm();
  const timedOut = new Promise<Loaded<Uint8Array>>(resolve => {
    abort.signal.addEventListener('abort', () => { resolve({ ok: false, error: 'network' }); });
  });
  const work = async (): Promise<Loaded<Uint8Array>> => {
    let response: Response;
    try {
      response = await fetchFn(url, { signal: abort.signal, ...(headers && { headers }) });
    } catch {
      return { ok: false, error: 'network' };
    }

    if (response.status === 404) return { ok: false, error: 'not-found' };
    if (!response.ok) return { ok: false, error: 'network' };
    arm();
    return readCapped(response, limitOf, abort.signal, arm);
  };
  try {
    return await Promise.race([work(), timedOut]);
  } finally {
    clearTimeout(timer);
    abort.abort();
  }
}

async function readCapped(response: Response, limitOf: (head: Uint8Array) => number, signal: AbortSignal,
  progress: () => void): Promise<Loaded<Uint8Array>> {
  const declared = Number(response.headers.get('content-length') ?? NaN);
  const reader = response.body?.getReader();
  if (!reader) return { ok: true, value: new Uint8Array() };
  const stop = (): void => { reader.cancel().catch(() => undefined); };
  signal.addEventListener('abort', stop);
  const chunks: Uint8Array[] = [];
  let size = 0;
  let limit = Number.POSITIVE_INFINITY;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      progress();
      chunks.push(value);
      size += value.length;
      if (limit === Number.POSITIVE_INFINITY && size >= 2) limit = limitOf(concat(chunks, 2));
      if (size > limit || declared > limit) {
        stop();
        return tooLarge;
      }
    }
  } catch {
    return { ok: false, error: 'network' };
  } finally {
    signal.removeEventListener('abort', stop);
  }

  return { ok: true, value: concat(chunks, size) };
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

interface SiteReplay { text: string; cardNames?: Record<string, string> }

function isSiteReplay(value: unknown): value is SiteReplay {
  if (typeof value !== 'object' || value === null) return false;
  const { text, cardNames } = value as Record<string, unknown>;
  return typeof text === 'string' && (cardNames === undefined || (typeof cardNames === 'object' && cardNames !== null));
}

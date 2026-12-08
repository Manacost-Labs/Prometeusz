// The scene's own downloads (cards.json, the `scene` section and its meshes, the R3D export, the pack's models, the
// number atlas) with the player's deadlines: the response headers within `HEADERS_MS`, then no pause in the body
// longer than `STALL_MS` (review m13). A download past either is aborted and rejects. At most `MAX_PARALLEL` run at
// once and a download's clock starts when it runs, so the browser's own queue (6 connections per host over HTTP/1.1)
// never eats the deadline of a slow but live server (review m16).

/** At most this long until the response headers... */
export const HEADERS_MS = 10_000;
/** ...and at most this long without a single byte of the body. */
export const STALL_MS = 10_000;
/** Downloads of the scene running at once; the rest wait their turn. */
export const MAX_PARALLEL = 6;

let running = 0;
const queue: (() => void)[] = [];

/** Waits for a free place; the returned function gives it to the next download in line. */
async function place(): Promise<() => void> {
  if (running < MAX_PARALLEL) running++;
  else await new Promise<void>((r) => queue.push(r));
  let given = false;
  return () => {
    if (given) return;
    given = true;
    const next = queue.shift();
    if (next) next();
    else running--;
  };
}

/** A download that missed a deadline (`HEADERS_MS`, `STALL_MS`): slow, not broken. */
export class Timeout extends Error {
  override readonly name = 'Timeout';
}

/**
 * Settles as `p`, or rejects when `ms` pass first and aborts the download with the same error, so the message keeps
 * the address and what was missing whichever of the two the caller hears first (review N12).
 */
export function within<T>(p: Promise<T>, ms: number, what: string, abort: AbortController): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const e = new Timeout(`${what} in ${String(ms / 1000)} s`);
      reject(e);
      abort.abort(e);
    }, ms);
  });
  return Promise.race([p, late]).finally(() => { clearTimeout(timer); });
}

/** The bytes at `url` within the deadlines, in turn with the scene's other downloads; more than `maxBytes` rejects. */
export async function fetchBytes(url: string, maxBytes = Infinity): Promise<Uint8Array> {
  const free = await place();
  try {
    const chunks = await download(url, maxBytes);
    const bytes = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
    let at = 0;
    for (const c of chunks) {
      bytes.set(c, at);
      at += c.length;
    }
    return bytes;
  } finally {
    free();
  }
}

/** A picture at `url` within the same deadlines and queue (P4g: a step waits for its pictures, so each has an end). */
export async function fetchBlob(url: string): Promise<Blob> {
  const free = await place();
  try {
    return new Blob(await download(url, Infinity));
  } finally {
    free();
  }
}

async function download(url: string, maxBytes: number): Promise<Uint8Array<ArrayBuffer>[]> {
  const abort = new AbortController();
  const r = await within(fetch(url, { signal: abort.signal }), HEADERS_MS, `${url}: no response`, abort);
  if (!r.ok) {
    // An unread body keeps its request open (and on HTTP/1.1 its connection) until the response is collected.
    await r.body?.cancel().catch(() => undefined);
    throw new Error(`${url}: HTTP ${String(r.status)}`);
  }
  const declared = Number(r.headers.get('content-length') ?? NaN);
  if (declared > maxBytes) {
    abort.abort();
    throw new Error(`${url}: ${String(declared)} bytes, at most ${String(maxBytes)}`);
  }
  if (!r.body) {
    const all = new Uint8Array(await within(r.arrayBuffer(), STALL_MS, `${url}: no data`, abort));
    if (all.length > maxBytes) throw new Error(`${url}: more than ${String(maxBytes)} bytes`);
    return [all];
  }
  const reader = r.body.getReader();
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await within(reader.read(), STALL_MS, `${url}: no data`, abort);
      if (done) break;
      total += value.length;
      if (total > maxBytes) throw new Error(`${url}: more than ${String(maxBytes)} bytes`);
      chunks.push(value);
    }
  } catch (e) {
    abort.abort();
    void reader.cancel().catch(() => undefined);
    throw e;
  }
  return chunks;
}

export async function fetchText(url: string, maxBytes = Infinity): Promise<string> {
  return new TextDecoder().decode(await fetchBytes(url, maxBytes));
}

export async function fetchJson<T>(url: string): Promise<T> {
  return JSON.parse(await fetchText(url)) as T;
}

/** The bytes as an ArrayBuffer of their own (typed views of meshes need one that starts at 0). */
export async function fetchBuffer(url: string): Promise<ArrayBuffer> {
  const b = await fetchBytes(url);
  return b.byteOffset === 0 && b.byteLength === b.buffer.byteLength ? (b.buffer as ArrayBuffer) : b.slice().buffer;
}

// The scene's own downloads (cards.json, the `scene` section and its meshes, the R3D export, the pack's models, the
// number atlas) with the player's deadlines: the response headers within `HEADERS_MS`, then no pause in the body
// longer than `STALL_MS` (review m13). A download past either is aborted and rejects; callers turn it into `PackError`.

/** At most this long until the response headers... */
export const HEADERS_MS = 10_000;
/** ...and at most this long without a single byte of the body. */
export const STALL_MS = 10_000;

/** Settles as `p`, or rejects when `ms` pass first (and aborts the download). */
export function within<T>(p: Promise<T>, ms: number, what: string, abort: AbortController): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      abort.abort();
      reject(new Error(`${what} in ${String(ms / 1000)} s`));
    }, ms);
  });
  return Promise.race([p, late]).finally(() => { clearTimeout(timer); });
}

/** The bytes at `url` within the deadlines; more than `maxBytes` rejects. */
export async function fetchBytes(url: string, maxBytes = Infinity): Promise<Uint8Array> {
  const abort = new AbortController();
  const r = await within(fetch(url, { signal: abort.signal }), HEADERS_MS, `${url}: no response`, abort);
  if (!r.ok) throw new Error(`${url}: HTTP ${String(r.status)}`);
  const declared = Number(r.headers.get('content-length') ?? NaN);
  if (declared > maxBytes) {
    abort.abort();
    throw new Error(`${url}: ${String(declared)} bytes, at most ${String(maxBytes)}`);
  }
  if (!r.body) {
    const all = new Uint8Array(await within(r.arrayBuffer(), STALL_MS, `${url}: no data`, abort));
    if (all.length > maxBytes) throw new Error(`${url}: more than ${String(maxBytes)} bytes`);
    return all;
  }
  const reader = r.body.getReader();
  const chunks: Uint8Array[] = [];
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
  const bytes = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    bytes.set(c, at);
    at += c.length;
  }
  return bytes;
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

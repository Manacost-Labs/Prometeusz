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
    return await download(url, maxBytes);
  } finally {
    free();
  }
}

/**
 * A picture may wait behind the others in the browser's own queue (six connections a host over HTTP/1.1): its
 * headers within this long of the request, its body within as long again. Pictures do not queue here: handed to the
 * browser at once, they keep their order there (a line here put the steps' textures behind later requests).
 */
export const PICTURE_MS = 3 * HEADERS_MS;

/**
 * A picture at `url` (P4g review M1: a step waits for its pictures, so each has an end). The browser reads the body,
 * off the page's thread; a picture past `PICTURE_MS` rejects with `Timeout`.
 */
export async function fetchBlob(url: string): Promise<Blob> {
  const abort = new AbortController();
  const r = await within(fetch(url, { signal: abort.signal }), PICTURE_MS, `${url}: no response`, abort);
  if (!r.ok) {
    // An unread body keeps its request open (and on HTTP/1.1 its connection) until the response is collected.
    await r.body?.cancel().catch(() => undefined);
    throw new Error(`${url}: HTTP ${String(r.status)}`);
  }
  return within(r.blob(), PICTURE_MS, `${url}: no picture`, abort);
}

async function download(url: string, maxBytes: number): Promise<Uint8Array> {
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

/** The largest meshes file read whole (`scene.meshPack`, 3.6 MB in build 37.2). */
export const MESH_PACK_MAX = 64 * 1024 * 1024;

interface Packed {
  url: string;
  at: number;
  length: number;
  bytes: () => Promise<Uint8Array | null>;
}

/** Mesh URL -> its place in a meshes file (`useMeshPack`). */
const packed = new Map<string, Packed>();

/**
 * Lets `fetchBuffer` read the meshes `places` names from the one file at `url` (docs/scene.md "Loading"): the file is
 * asked once, on the first mesh, and every later mesh is a slice of it. A file that does not arrive, or is shorter
 * than a place, sends its meshes back to their own requests. Registering the same file again keeps the first.
 */
export function useMeshPack(
  url: string, places: ReadonlyMap<string, readonly [number, number]>, early?: Promise<Uint8Array | null>,
): void {
  let bytes: Promise<Uint8Array | null> | undefined;
  const load = async () => {
    const prefetched = await early?.catch(() => null);
    return prefetched ?? fetchBytes(url, MESH_PACK_MAX).catch(() => null);
  };
  const read = () => (bytes ??= load());
  for (const [mesh, [at, length]] of places) {
    if (packed.get(mesh)?.url === url) continue;
    packed.set(mesh, { url, at, length, bytes: read });
  }
}

/** Forgets every meshes file (tests). */
export function clearMeshPacks(): void {
  packed.clear();
}

/** The bytes as an ArrayBuffer of their own (typed views of meshes need one that starts at 0). */
export async function fetchBuffer(url: string): Promise<ArrayBuffer> {
  const place = packed.get(url);
  if (place) {
    const all = await place.bytes();
    if (all && place.at + place.length <= all.length) return all.slice(place.at, place.at + place.length).buffer;
  }
  const b = await fetchBytes(url);
  return b.byteOffset === 0 && b.byteLength === b.buffer.byteLength ? (b.buffer as ArrayBuffer) : b.slice().buffer;
}

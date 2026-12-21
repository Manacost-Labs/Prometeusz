/** The longest text read, as the site's `REPLAY_MAX_TEXT_BYTES` (the files are ASCII: a character is a byte). */
export const maxTextLength = 8 * 1024 * 1024;

const chunkSize = 64 * 1024;

/**
 * The gzip input goes to the inflater this much at a time: Chromium inflates a whole input chunk before the first
 * read (a 510 KB bomb from one Blob: +130 to 260 MB; by 4 KiB: +13 MB, review P3 m3).
 */
export const inflateInputSize = 4096;

/**
 * The text of a replay file: gzip when it starts with the gzip magic `1f 8b` (how Hearthpulse stores `.hpr`), else
 * UTF-8 as it is. A gzip stream that does not inflate gives an empty text (`parseHpr`: NOT_A_REPLAY). Reading stops
 * once the text is past `maxTextLength`, so a gzip bomb costs no more than that (`parseHpr`: TOO_LARGE).
 */
export async function decodeHpr(bytes: Uint8Array): Promise<string> {
  if (bytes.length < 2 || bytes[0] !== 0x1f || bytes[1] !== 0x8b) return textOf(slices(bytes));
  try {
    return await textOf(inflateGzip(bytes));
  } catch {
    return '';
  }
}

async function textOf(chunks: Iterable<Uint8Array> | AsyncIterable<Uint8Array>): Promise<string> {
  const decoder = new TextDecoder();
  let text = '';
  for await (const chunk of chunks) {
    text += decoder.decode(chunk, { stream: true });
    if (text.length > maxTextLength) return text;
  }

  return text + decoder.decode();
}

function* slices(bytes: Uint8Array): Generator<Uint8Array> {
  for (let at = 0; at < bytes.length; at += chunkSize) yield bytes.subarray(at, at + chunkSize);
}

/** Inflate a gzip file incrementally. The caller stops reading at the limit for its format. */
export async function* inflateGzip(bytes: Uint8Array): AsyncGenerator<Uint8Array> {
  let at = 0;
  const input = new ReadableStream<Uint8Array<ArrayBuffer>>({
    pull(controller) {
      if (at >= bytes.length) {
        controller.close();
        return;
      }

      // A copy (`slice`): the inflater takes a view of an ArrayBuffer, and `bytes` may view a SharedArrayBuffer.
      controller.enqueue(bytes.slice(at, at + inflateInputSize));
      at += inflateInputSize;
    },
  });
  const reader = input.pipeThrough(new DecompressionStream('gzip')).getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      yield value;
    }
  } finally {
    // Stops the inflating when the reader leaves early (the text is past the ceiling).
    await reader.cancel().catch(() => undefined);
  }
}

/**
 * The text of a replay file: gzip when it starts with the gzip magic `1f 8b` (how Hearthpulse stores `.hpr`), else
 * UTF-8 as it is. A gzip stream that does not inflate gives an empty text, which `parseHpr` reports as NOT_A_REPLAY.
 */
export async function decodeHpr(bytes: Uint8Array): Promise<string> {
  if (bytes.length < 2 || bytes[0] !== 0x1f || bytes[1] !== 0x8b) {
    return new TextDecoder().decode(bytes);
  }

  try {
    // A copy: Blob takes a view of an ArrayBuffer, and `bytes` may view a SharedArrayBuffer.
    const inflated = new Blob([bytes.slice()]).stream().pipeThrough(new DecompressionStream('gzip'));
    return await new Response(inflated).text();
  } catch {
    return '';
  }
}

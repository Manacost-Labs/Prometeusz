import { detectRenderer } from './render/quality.ts';

// The player and the scene share a preflight. The real canvas needs its own alpha and antialias settings.
/** The renderer's name by the document whose probe succeeded. */
const webGl2Documents = new WeakMap<Document, string>();

/** Three requires WebGL 2. A failed probe is retried if the device later releases a context. */
export function supportsWebGL2(doc: Document): boolean {
  if (webGl2Documents.has(doc)) return true;
  try {
    const gl = doc.createElement('canvas').getContext('webgl2');
    if (!gl) return false;
    webGl2Documents.set(doc, detectRenderer(gl));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return true;
  } catch {
    return false;
  }
}

/** The renderer the preflight saw, '' before it: known before the real canvas gets its antialias. */
export function probedRenderer(doc: Document): string {
  return webGl2Documents.get(doc) ?? '';
}

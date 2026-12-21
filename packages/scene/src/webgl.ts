// The player and the scene share a preflight. The real canvas needs its own alpha and antialias settings.
const webGl2Documents = new WeakSet<Document>();

/** Three requires WebGL 2. A failed probe is retried if the device later releases a context. */
export function supportsWebGL2(doc: Document): boolean {
  if (webGl2Documents.has(doc)) return true;
  try {
    const gl = doc.createElement('canvas').getContext('webgl2');
    if (!gl) return false;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    webGl2Documents.add(doc);
    return true;
  } catch {
    return false;
  }
}

// The glow round a card's picture: the picture's own outline grown outwards, so it hugs a card of any size, frame and
// place in its picture (512 x 776 pack renders with an empty top, 512 x 691 and 512 x 705 Manacost ones, a stand-in).
import * as THREE from 'three';

/** Pixels of the halo's picture across the card's picture, and how far the light reaches past the outline. */
export const HALO = { width: 128, reach: 11, core: 3 } as const;

/**
 * The light round what `alpha` (`w` x `h`, 0..255) covers: 255 on the card and up to `core` px from it, then fading to 0
 * at `reach`. The result is `reach` px larger on every side.
 */
export function haloMask(alpha: ArrayLike<number>, w: number, h: number, reach: number = HALO.reach, core: number = HALO.core): Uint8ClampedArray {
  const W = w + 2 * reach;
  const H = h + 2 * reach;
  // The distance to the nearest covered pixel: along the row first, then the nearest over the rows around.
  const far = reach + 1;
  const row = new Float32Array(W * H).fill(far);
  for (let y = 0; y < h; y++) {
    const at = (y + reach) * W;
    let last = -far;
    for (let x = 0; x < W; x++) {
      const i = x - reach;
      // The card's own cut (its shader discards below a half).
      if (i >= 0 && i < w && (alpha[y * w + i] ?? 0) >= 128) last = x;
      row[at + x] = Math.min(far, x - last);
    }
    last = W + far;
    for (let x = W - 1; x >= 0; x--) {
      if (row[at + x] === 0) last = x;
      row[at + x] = Math.min(row[at + x] ?? far, last - x);
    }
  }
  const out = new Uint8ClampedArray(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let best = far * far;
      for (let j = Math.max(0, y - reach); j <= Math.min(H - 1, y + reach); j++) {
        const d = row[j * W + x] ?? far;
        if (d < far) best = Math.min(best, d * d + (j - y) * (j - y));
      }
      const t = Math.min(1, Math.max(0, (Math.sqrt(best) - core) / (reach - core)));
      out[y * W + x] = 255 * (1 - t) * (1 - t);
    }
  }
  return out;
}

/**
 * The halo of a card's picture as a white texture whose alpha is the light, and its size as a share of the picture's;
 * null while the picture is not decoded or where no canvas is. The caller frees it.
 */
export function haloTexture(card: THREE.Texture): { texture: THREE.Texture; w: number; h: number } | null {
  const image = card.image as (CanvasImageSource & { width: number; height: number }) | null | undefined;
  if (!image?.width || !image.height || typeof document === 'undefined') return null;
  const w = HALO.width;
  const h = Math.max(1, Math.round((w * image.height) / image.width));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext('2d', { willReadFrequently: true });
  if (!g) return null;
  // The texture's rows go bottom up; a decoded bitmap (`flipY` off) lies so already.
  if (card.flipY) g.setTransform(1, 0, 0, -1, 0, h);
  g.drawImage(image, 0, 0, w, h);
  const px = g.getImageData(0, 0, w, h).data;
  const light = haloMask(px.filter((_, i) => i % 4 === 3), w, h);
  const W = w + 2 * HALO.reach;
  const H = h + 2 * HALO.reach;
  const data = new Uint8Array(W * H * 4).fill(255);
  for (let i = 0; i < light.length; i++) data[i * 4 + 3] = light[i] ?? 0;
  const texture = new THREE.DataTexture(data, W, H);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return { texture, w: W / w, h: H / h };
}

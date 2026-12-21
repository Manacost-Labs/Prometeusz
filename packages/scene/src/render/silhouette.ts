// The silhouette mask of a card's outline (P2j, scene/shaders.json `silhouette`; docs/assets.md "Shader programs"): the
// client's HighlightRender draws the actor's renderers whose shader has the `Highlight` tag in greys at several sizes
// into small render textures, blurs and merges them, then cuts the card itself out, so the outline's `_MainTex` holds
// the halo around the card only. Here the same ten steps run once per actor template on the CPU: the meshes are
// projected from above (the client's camera looks down the plane's normal with a square orthographic projection) and
// rasterized, the blits sample bilinearly as the GPU does, every target is 8-bit as the client's R8 ones.
import * as THREE from 'three';
import type { Part } from './kit.ts';

/** The shaders with the `Highlight` tag (shaders.json 37.2 `tags`): their renderers are the silhouette. */
export const HIGHLIGHT_SHADERS: ReadonlySet<string> = new Set([
  'Custom/Card/Diffuse', 'Custom/Card/SelfIlluminDiffuse', 'Custom/Card/UnlitDualClassTextureTint', 'Custom/Card/UnlitTexture',
  'Custom/Card/UnlitTextureDualClass', 'Custom/Card/UnlitTextureReflection', 'Custom/Card/UnlitTextureTint',
  'Custom/Card/Unlit_2Texture2uv', 'Custom/Card/Unlit_Desaturate_2Texture2uv', 'Custom/Card/Unlit_Portrait',
  'Custom/Unlit/Color/DarkGrey', 'Custom/Unlit/Color/Grey', 'Custom/Unlit/Color/LightGrey', 'Custom/Unlit/Color/White',
  'Custom/UnlitColor', 'Hero/Diffuse/DiffuseReflection', 'Uber/UberCardBack',
]);

/** One step (shaders.json `silhouette.steps`, 37.2): a draw of the meshes in a grey, or a blit of the client's shaders. */
export type SilhouetteStep =
  | { draw: number; into: Slot; scale: number; ortho?: number; clip?: number }
  | { blit: 'blend' | 'blur' | 'mask'; main: Slot; blend?: Slot; into: Slot | 'mask'; scale: number; blur: number };
type Slot = 'a' | 'b' | 'c';

/**
 * The ten steps of 37.2: dark grey (0.25) and grey (0.5) at 0.3 of the size, the silhouette grown (the half height
 * less 0.2 and 0.25 times the render size), merged by max after a blur; light grey (0.75) at half size and at full
 * size, each merged in; blurred again; the white card at 0.92 of the size and shrunk (+0.1 times the clip size); the
 * card subtracted from the glow (`HighlightMaskBlend`).
 */
export const SILHOUETTE_STEPS: readonly SilhouetteStep[] = [
  { draw: 0.25, into: 'a', scale: 0.3, ortho: -0.2 },
  { draw: 0.5, into: 'b', scale: 0.3, ortho: -0.25 },
  { blit: 'blend', main: 'a', blend: 'b', into: 'c', scale: 0.3, blur: 1.25 },
  { draw: 0.75, into: 'a', scale: 0.5, ortho: -0.01 },
  { blit: 'blend', main: 'c', blend: 'a', into: 'b', scale: 0.5, blur: 1.25 },
  { draw: 0.75, into: 'a', scale: 1, ortho: 0.05 },
  { blit: 'blend', main: 'b', blend: 'a', into: 'c', scale: 1, blur: 1 },
  { blit: 'blur', main: 'c', into: 'a', scale: 1, blur: 1.5 },
  { draw: 1, into: 'b', scale: 0.92, clip: 0.1 },
  { blit: 'mask', main: 'a', blend: 'b', into: 'mask', scale: 1, blur: 0.8 },
];

/** The mask's size: 256 px on the plane's longer side (the plane of a card is square). */
export const SILHOUETTE_SIZE = 256;

/** An 8-bit target of the steps. */
interface Target { w: number; h: number; v: Float32Array }

function target(size: number, scale: number): Target {
  const w = Math.max(1, Math.round(size * scale));
  return { w, h: w, v: new Float32Array(w * w) };
}

/** Bilinear sample at (u, v) in 0..1, edges clamped (pixel centres at (i + 0.5) / w). */
function sample(t: Target, u: number, v: number): number {
  const x = Math.min(Math.max(u * t.w - 0.5, 0), t.w - 1);
  const y = Math.min(Math.max(v * t.h - 0.5, 0), t.h - 1);
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const x1 = Math.min(x0 + 1, t.w - 1);
  const y1 = Math.min(y0 + 1, t.h - 1);
  const fx = x - x0;
  const fy = y - y0;
  const at = (i: number, j: number): number => t.v[j * t.w + i] ?? 0;
  return (at(x0, y0) * (1 - fx) + at(x1, y0) * fx) * (1 - fy) + (at(x0, y1) * (1 - fx) + at(x1, y1) * fx) * fy;
}

/** 8 bits per value, as the client's render textures keep them. */
const byte = (v: number): number => Math.round(Math.min(Math.max(v, 0), 1) * 255) / 255;

/** A triangle on the plane: x along its uv0's u, z along its v, in root units from its centre. */
export type Tri = [number, number, number, number, number, number];

/**
 * The triangles of the silhouette's renderers on the outline's plane (`Highlight_Card_Plane`, its matrix relative to
 * the actor's root): seen down the plane's normal, in root units from its centre, along its uv0 (the plane's u is
 * 0.5 - x and v 0.5 - z of its mesh). Only the submeshes whose shader has the `Highlight` tag.
 */
export function projected(parts: readonly Part[], plane: THREE.Matrix4): Tri[] {
  const out: Tri[] = [];
  const size = new THREE.Vector3().setFromMatrixScale(plane).x;
  const inverse = plane.clone().invert();
  const p = new THREE.Vector3();
  for (const part of parts) {
    const pos = part.geometry.getAttribute('position') as THREE.BufferAttribute | undefined;
    if (!pos || !part.mats.some((m) => HIGHLIGHT_SHADERS.has(m.shader))) continue;
    const xz = new Float64Array(pos.count * 2);
    for (let i = 0; i < pos.count; i++) {
      p.fromBufferAttribute(pos, i).applyMatrix4(part.matrix).applyMatrix4(inverse);
      xz[i * 2] = -p.x * size;
      xz[i * 2 + 1] = -p.z * size;
    }
    const index = part.geometry.index;
    const n = index ? index.count : pos.count;
    const groups = part.geometry.groups.length > 0 ? part.geometry.groups : [{ start: 0, count: n, materialIndex: 0 }];
    for (const g of groups) {
      const mat = part.mats[g.materialIndex ?? 0] ?? part.mats[0];
      if (!mat || !HIGHLIGHT_SHADERS.has(mat.shader)) continue;
      for (let k = g.start; k + 2 < Math.min(g.start + g.count, n); k += 3) {
        const a = index ? index.getX(k) : k;
        const b = index ? index.getX(k + 1) : k + 1;
        const c = index ? index.getX(k + 2) : k + 2;
        out.push([xz[a * 2] ?? 0, xz[a * 2 + 1] ?? 0, xz[b * 2] ?? 0, xz[b * 2 + 1] ?? 0, xz[c * 2] ?? 0, xz[c * 2 + 1] ?? 0]);
      }
    }
  }
  return out;
}

/** Pixels whose centre a triangle covers get `value` (an unlit shader of one grey, no antialiasing). */
function rasterize(t: Target, tris: readonly Tri[], half: number, value: number): void {
  const k = t.w / (2 * half);
  for (const [ax, az, bx, bz, cx, cz] of tris) {
    // To pixel space: u = 0.5 + x / (2 half).
    const px = [ax * k + t.w / 2, bx * k + t.w / 2, cx * k + t.w / 2];
    const pz = [az * k + t.h / 2, bz * k + t.h / 2, cz * k + t.h / 2];
    const [x0, x1, x2] = px as [number, number, number];
    const [z0, z1, z2] = pz as [number, number, number];
    const area = (x1 - x0) * (z2 - z0) - (x2 - x0) * (z1 - z0);
    if (area === 0) continue;
    const minX = Math.max(0, Math.floor(Math.min(x0, x1, x2) - 0.5));
    const maxX = Math.min(t.w - 1, Math.ceil(Math.max(x0, x1, x2) - 0.5));
    const minZ = Math.max(0, Math.floor(Math.min(z0, z1, z2) - 0.5));
    const maxZ = Math.min(t.h - 1, Math.ceil(Math.max(z0, z1, z2) - 0.5));
    for (let j = minZ; j <= maxZ; j++) {
      const z = j + 0.5;
      for (let i = minX; i <= maxX; i++) {
        const x = i + 0.5;
        const w0 = ((x1 - x) * (z2 - z) - (x2 - x) * (z1 - z)) / area;
        const w1 = ((x2 - x) * (z0 - z) - (x0 - x) * (z2 - z)) / area;
        const w2 = 1 - w0 - w1;
        if (w0 >= 0 && w1 >= 0 && w2 >= 0) t.v[j * t.w + i] = value;
      }
    }
  }
}

/** A card's picture as a silhouette: its opaque pixels, the first row at the top (+z), and its box on the plane. */
export interface Picture { w: number; h: number; opaque: (i: number, j: number) => boolean; x: number; z: number; width: number; height: number }

/** `rasterize` for a picture: pixels whose centre falls on an opaque one. */
function stamp(t: Target, p: Picture, half: number, value: number): void {
  const unit = (2 * half) / t.w;
  for (let j = 0; j < t.h; j++) {
    const row = Math.floor((0.5 - ((j + 0.5 - t.h / 2) * unit - p.z) / p.height) * p.h);
    if (row < 0 || row >= p.h) continue;
    for (let i = 0; i < t.w; i++) {
      const column = Math.floor((((i + 0.5 - t.w / 2) * unit - p.x) / p.width + 0.5) * p.w);
      if (column >= 0 && column < p.w && p.opaque(column, row)) t.v[j * t.w + i] = value;
    }
  }
}

/** Project opaque card meshes straight down into one channel of the shared shadow texture. The outline
 * plane looks along -X/-Z, so turn it around to keep the actor's +X/+Z in table space. */
export function shadowChannel(parts: readonly Part[], pixels: Uint8Array, channel: number, size: number, half: number): boolean {
  const tris = projected(parts, new THREE.Matrix4().makeRotationY(Math.PI));
  if (!tris.length) return false;
  const mask = target(size, 1);
  rasterize(mask, tris, half, 1);
  for (let i = 0; i < mask.v.length; i++) pixels[4 * i + channel] = mask.v[i] ? 255 : 0;
  return true;
}

/** Four diagonal taps around (u, v), `o` apart in uv (the main texture's texel size times the blur). */
function taps(t: Target, u: number, v: number, ox: number, oy: number): number {
  return sample(t, u + ox, v + oy) + sample(t, u - ox, v - oy) + sample(t, u + ox, v - oy) + sample(t, u - ox, v + oy);
}

/**
 * The mask of the outline: `shape` the silhouette's triangles around the plane's centre (`projected`) or a card's picture, `half` the
 * plane's half size (its orthographic half height), `renderSize` and `clipSize` the HighlightRender's (1 by default).
 * Values 0..1 row by row, v (+z) growing with the row.
 */
export function silhouetteMask(
  shape: readonly Tri[] | Picture, half: number, renderSize = 1, clipSize = 1, size = SILHOUETTE_SIZE, steps: readonly SilhouetteStep[] = SILHOUETTE_STEPS,
): Float32Array {
  const slots: Partial<Record<Slot | 'mask', Target>> = {};
  for (const s of steps) {
    const into = target(size, s.scale);
    if ('draw' in s) {
      const h = half + (s.ortho ?? 0) * renderSize + (s.clip ?? 0) * clipSize;
      if ('opaque' in shape) stamp(into, shape, h, s.draw);
      else rasterize(into, shape, h, s.draw);
    } else {
      const main = slots[s.main];
      const blend = s.blend ? slots[s.blend] : undefined;
      if (!main) throw new Error(`silhouette: ${s.main} is empty`);
      const ox = s.blur / main.w;
      const oy = s.blur / main.h;
      for (let j = 0; j < into.h; j++) {
        const v = (j + 0.5) / into.h;
        for (let i = 0; i < into.w; i++) {
          const u = (i + 0.5) / into.w;
          const sum = taps(main, u, v, ox, oy);
          let out: number;
          if (s.blit === 'blur') out = sum / 4;
          else if (s.blit === 'blend') out = Math.max(sum / 4, blend ? sample(blend, u, v) : 0);
          else out = 0.3 * sum - (blend ? 0.3 * taps(blend, u, v, ox, oy) : 0);
          into.v[j * into.w + i] = out;
        }
      }
    }
    for (let k = 0; k < into.v.length; k++) into.v[k] = byte(into.v[k] ?? 0);
    slots[s.into] = into;
  }
  return slots.mask?.v ?? new Float32Array(size * size);
}

/** The mask's values as the texture's bytes. */
export function maskBytes(mask: Float32Array): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(mask, (v) => Math.round(v * 255));
}

/** The mask as the outline's `_MainTex`: an R8 texture, filtered, clamped. */
export function maskTexture(mask: Float32Array, size = SILHOUETTE_SIZE): THREE.DataTexture {
  const tex = new THREE.DataTexture(maskBytes(mask), size, size, THREE.RedFormat, THREE.UnsignedByteType);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

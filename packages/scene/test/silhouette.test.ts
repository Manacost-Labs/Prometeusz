// The silhouette mask of a minion's outline (P4l; P2j's ten steps of the client's HighlightRender, scene/shaders.json
// `silhouette`): the halo around the card, the card cut out.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { Part } from '../src/render/kit.ts';
import type { MatDef } from '../src/render/materials.ts';
import { HIGHLIGHT_SHADERS, projected, SILHOUETTE_SIZE, SILHOUETTE_STEPS, silhouetteMask } from '../src/render/silhouette.ts';

const mat = (shader: string): MatDef => ({ name: shader, shader, queue: -1, tex: {}, floats: {}, colors: {} });
/** A flat quad lying on the table, w x d, centred at (x, z), its triangles split in two groups (two submeshes). */
function card(w: number, d: number, x: number, z: number, shaders: readonly string[]): Part {
  const g = new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2).translate(x, 0.05, z);
  g.clearGroups();
  g.addGroup(0, 3, 0);
  g.addGroup(3, 3, shaders.length > 1 ? 1 : 0);
  return { name: 'Card/Mesh', geometry: g, matrix: new THREE.Matrix4(), mats: shaders.map(mat), portrait: null, order: 0 };
}
/** The plane as 37.2's: 3.007 wide, its centre 0.164 above the card's in z, turned about Y. */
const PLANE = new THREE.Matrix4().compose(new THREE.Vector3(0, 0.17, 0.164), new THREE.Quaternion(0, 1, 0, 0), new THREE.Vector3(3.007, 3.007, 3.007));
const HALF = 3.007 / 2;
const TAGGED = 'Custom/Card/Unlit_Desaturate_2Texture2uv';

/** The mask's value at a point of the actor root (x, z), as the plane's uv0 maps it (u = 0.5 + dx / S, v = 0.5 + dz / S). */
function at(mask: Float32Array, x: number, z: number): number {
  const u = 0.5 + x / 3.007;
  const v = 0.5 + (z - 0.164) / 3.007;
  const i = Math.min(Math.max(Math.floor(u * SILHOUETTE_SIZE), 0), SILHOUETTE_SIZE - 1);
  const j = Math.min(Math.max(Math.floor(v * SILHOUETTE_SIZE), 0), SILHOUETTE_SIZE - 1);
  return mask[j * SILHOUETTE_SIZE + i] ?? NaN;
}

describe("the outline's silhouette mask (P2j's steps)", () => {
  const mask = silhouetteMask(projected([card(1.4, 1.9, 0, 0, [TAGGED, TAGGED])], PLANE), HALF);

  it('the card itself cut out, a halo just outside it, nothing far from it', () => {
    expect(at(mask, 0, 0)).toBe(0);
    expect(at(mask, 0.5, 0.7)).toBe(0);
    // Just past the card's edges (0.7 and 0.95 from its centre).
    for (const [x, z] of [[0.75, 0], [-0.75, 0], [0, 1.0], [0, -1.0]] as const) expect(at(mask, x, z), `${String(x)}, ${String(z)}`).toBeGreaterThan(0.3);
    for (const [x, z] of [[1.2, 0], [0, 1.45], [1.3, 1.5]] as const) expect(at(mask, x, z)).toBe(0);
    const max = Math.max(...mask);
    expect(max).toBeGreaterThan(0.8);
    expect(max).toBeLessThanOrEqual(1);
  });

  it("wider on the side away from the plane's centre: the grown silhouettes are scaled about it", () => {
    const reach = (dir: 1 | -1): number => {
      let d = 0.95;
      while (at(mask, 0, dir * d) > 0.02 || d < 0.96) d += 0.005;
      return d - 0.95;
    };
    expect(reach(-1)).toBeGreaterThan(reach(1));
  });

  it('8-bit, as the client\'s R8 targets: every value a multiple of 1/255', () => {
    expect(mask.every((v) => Math.abs(v * 255 - Math.round(v * 255)) < 1e-4)).toBe(true);
  });

  it('only the submeshes whose shader has the Highlight tag: an untagged part or group adds nothing', () => {
    const gem = { ...card(0.4, 0.4, 0.9, -0.9, ['Hero/Diffuse/DiffuseAlphaMaskScroller']), name: 'Gem' };
    expect(projected([gem], PLANE)).toEqual([]);
    expect(projected([card(1.4, 1.9, 0, 0, [TAGGED, 'Hero/Diffuse/DiffuseAlphaMaskScroller'])], PLANE)).toHaveLength(1);
    expect(silhouetteMask(projected([card(1.4, 1.9, 0, 0, [TAGGED, TAGGED]), gem], PLANE), HALF)).toEqual(mask);
    expect(HIGHLIGHT_SHADERS.has('Custom/Card/UnlitTexture')).toBe(true);
    expect(HIGHLIGHT_SHADERS.has('Hero/Diffuse/DiffuseAlphaMaskScroller')).toBe(false);
  });

  it('a card at the plane\'s far side lands there: the mask follows the plane\'s own axes (turned about Y)', () => {
    const off = silhouetteMask(projected([card(0.6, 0.6, 0.5, -0.4, [TAGGED])], PLANE), HALF);
    expect(at(off, 0.5, -0.4)).toBe(0);
    expect(at(off, 0.85, -0.4)).toBeGreaterThan(0.3);
    expect(at(off, -0.5, 0.7)).toBe(0);
  });

  it("the steps of 37.2: four draws in greys, the white card shrunk by the clip size, a mask blend last", () => {
    expect(SILHOUETTE_STEPS).toHaveLength(10);
    expect(SILHOUETTE_STEPS.flatMap((s) => ('draw' in s ? [s.draw] : []))).toEqual([0.25, 0.5, 0.75, 0.75, 1]);
    expect(SILHOUETTE_STEPS.at(-1)).toMatchObject({ blit: 'mask', into: 'mask', blur: 0.8 });
    // A larger clip size shrinks the card cut out: more halo over the card's edge.
    const clipped = silhouetteMask(projected([card(1.4, 1.9, 0, 0, [TAGGED, TAGGED])], PLANE), HALF, 1, 2);
    expect(at(clipped, 0.66, 0)).toBeGreaterThan(at(mask, 0.66, 0));
  });
});

describe("a card's picture as the silhouette (a render in a hand)", () => {
  it('gives the mask of the same card in triangles, the picture\'s first row at the top', () => {
    // 1 wide and 1.5 high, its upper left quarter transparent.
    const tris = projected([card(1, 0.75, 0, -0.375, [TAGGED]), card(0.5, 0.75, 0.25, 0.375, [TAGGED])], PLANE);
    const picture = { w: 100, h: 150, opaque: (i: number, j: number) => j >= 75 || i >= 50, x: 0, z: -0.164, width: 1, height: 1.5 };
    const a = silhouetteMask(tris, HALF, 1, 1, 128);
    const b = silhouetteMask(picture, HALF, 1, 1, 128);
    expect(Math.max(...a)).toBeGreaterThan(0.3);
    const off = a.reduce((n, v, i) => n + (Math.abs(v - (b[i] ?? 0)) > 0.15 ? 1 : 0), 0);
    expect(off / a.length).toBeLessThan(0.01);
  });
});

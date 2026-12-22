// Stat digits from the pack's atlas (`manifest.fonts.numbers`: the client's Belwe rasterised by the pipeline, white
// with a dark outline, BMFont text format). Buffed and damaged values are the same glyphs tinted (design.md §Э4).
// Without the atlas the digits come from a canvas in the OFL fallback stack (design.md §Э3).
import * as THREE from 'three';
import { PALETTE } from '../palette.ts';
import { STAT_LOOK, type NumLook } from './num-look.ts';

export interface Glyph { x: number; y: number; w: number; h: number; xo: number; yo: number; adv: number }

export interface BmFont {
  lineHeight: number;
  base: number;
  scaleW: number;
  scaleH: number;
  /** Pixels per em the font was rasterised at (`info size`); 0 or absent when the descriptor does not say. */
  size?: number;
  glyphs: Map<string, Glyph>;
}

/** Parses the text form of a BMFont descriptor (`info`, `common`, `char` lines). */
export function parseFnt(text: string): BmFont {
  const font: BmFont = { lineHeight: 0, base: 0, scaleW: 1, scaleH: 1, size: 0, glyphs: new Map() };
  for (const line of text.split(/\r?\n/)) {
    const tag = line.split(' ', 1)[0];
    const kv = new Map<string, number>();
    for (const m of line.matchAll(/(\w+)=(-?\d+)/g)) kv.set(m[1] as string, Number(m[2]));
    const n = (k: string): number => kv.get(k) ?? 0;
    // A negative size asks for the cell height instead of the em; its magnitude is the em all the same.
    if (tag === 'info') font.size = Math.abs(n('size'));
    if (tag === 'common') {
      font.lineHeight = n('lineHeight');
      font.base = n('base');
      font.scaleW = n('scaleW') || 1;
      font.scaleH = n('scaleH') || 1;
    } else if (tag === 'char') {
      font.glyphs.set(String.fromCharCode(n('id')), {
        x: n('x'), y: n('y'), w: n('width'), h: n('height'), xo: n('xoffset'), yo: n('yoffset'), adv: n('xadvance'),
      });
    }
  }
  return font;
}

/** How a number is written: thousands as "1,4k" (ru) or "1.4k" (en), then "12k", "1,2M" (design.md §Э1). */
export function formatStat(value: number, lang: 'ru' | 'en'): string {
  const sep = lang === 'ru' ? ',' : '.';
  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : '';
  const short = (v: number, unit: string): string => {
    const s = v >= 10 ? String(Math.floor(v)) : (Math.floor(v * 10) / 10).toString().replace('.', sep);
    return `${sign}${s}${unit}`;
  };
  if (abs < 1000) return String(value);
  if (abs < 1e6) return short(abs / 1e3, 'k');
  if (abs < 1e9) return short(abs / 1e6, 'M');
  return short(abs / 1e9, 'B');
}

// Drawn where the number is, tested against the depth `lift` units above its plane (-z of the text: up from the table):
// lifting the number itself would slide it off its gem in perspective, by up to 1 % of its distance from the middle.
const VERT = /* glsl */ `
uniform float lift; varying vec2 vUv;
void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  vec4 above = projectionMatrix * modelViewMatrix * vec4(position.xy, position.z - lift, 1.0);
  gl_Position.z = above.z / above.w * gl_Position.w; }`;
const FRAG = /* glsl */ `
uniform sampler2D map; uniform vec3 color; uniform float uFade; varying vec2 vUv;
void main(){ vec4 t = texture2D(map, vUv); gl_FragColor = vec4(t.rgb * color, t.a * uFade); }`;

// The atlas with the outline apart: red is the fill, green 1 on the glyph and 0 `spread` px from its edge. The outline of
// `w` px is where green is above 1 - w / spread, `edge` here; it keeps its colour whatever the tone.
const SHARP_FRAG = /* glsl */ `
uniform sampler2D map; uniform vec3 color; uniform float uFade; uniform vec3 outline; uniform float edge; varying vec2 vUv;
void main(){ vec4 t = texture2D(map, vUv); float soft = max(fwidth(t.g) * 0.7, 0.001);
  float line = edge < 1.0 ? smoothstep(edge - soft, edge + soft, t.g) : 0.0;
  gl_FragColor = vec4(mix(outline, color, t.r), max(line, t.r) * uFade); }`;

/** The same glyphs with the outline apart (`fonts.numbers.outline`). */
export interface SharpDigits { readonly font: BmFont; readonly texture: THREE.Texture; readonly spread: number }

/** Glyph atlas plus the material digits are drawn with. */
export class Digits {
  readonly font: BmFont;
  /** The glyphs with 5 px of outline in the picture: what a pack without the other atlas is drawn with, and the page's panels. */
  readonly texture: THREE.Texture;
  readonly sharp: SharpDigits | null;

  constructor(font: BmFont, texture: THREE.Texture, sharp: SharpDigits | null = null) {
    this.font = font;
    this.texture = texture;
    this.sharp = sharp && sharp.spread > 0 && [...font.glyphs.keys()].every((ch) => sharp.font.glyphs.has(ch)) ? sharp : null;
  }

  dispose(): void {
    this.texture.dispose();
    this.sharp?.texture.dispose();
  }

  /**
   * `onTop`: drawn over everything (damage numbers); otherwise depth-tested, so a card above hides it. `lift`: how far
   * above its place the depth is taken, clear of the gem under the number. `look`: its outline, for the atlas that has it apart.
   */
  material(color: { value: THREE.Color }, fade: { value: number }, onTop = false, lift = 0, look: NumLook = STAT_LOOK): THREE.ShaderMaterial {
    const { sharp } = this;
    return new THREE.ShaderMaterial({
      uniforms: {
        map: { value: sharp?.texture ?? this.texture }, color, uFade: fade, lift: { value: lift },
        ...(sharp && { outline: { value: new THREE.Vector3(...look.color) }, edge: { value: 1 - Math.min(look.px / sharp.spread, 1) } }),
      },
      vertexShader: VERT,
      fragmentShader: sharp ? SHARP_FRAG : FRAG,
      transparent: true,
      depthTest: !onTop,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
  }

  /**
   * Quads of `text` in the XY plane, the glyphs' box centered on the origin, one em = `em` units high, at most
   * `maxWidth` units wide: a longer number is set narrower first, down to `condense` of its width at full height, and
   * only past that shrinks whole. Writes into `geo` so a changing number reuses its geometry.
   */
  layout(text: string, em: number, geo: THREE.BufferGeometry, maxWidth = Infinity, condense = 1): void {
    const full = em / this.font.lineHeight;
    this.write(text, geo, (ink) => {
      const x = Math.min(full, ink > 0 ? maxWidth / ink : Infinity);
      return [x, Math.min(full, x / condense)];
    });
  }

  /** An `UberText`'s em as the height of the atlas's line, what `layout` takes: `info size` pixels are one em. */
  line(em: number): number {
    const { size = 0, lineHeight } = this.font;
    return size > 0 ? (em * lineHeight) / size : em;
  }

  /**
   * The same quads with an `UberText`'s size (docs/assets.md "Text pictures"): one em of the font (`info size` pixels)
   * is `em` units, and with `fit` (`m_ResizeToFit`) a number whose advance is wider than `box` shrinks to it.
   */
  layoutEm(text: string, em: number, geo: THREE.BufferGeometry, box = Infinity): void {
    const { font } = this;
    const px = font.size !== undefined && font.size > 0 ? font.size : font.lineHeight;
    let advance = 0;
    for (const ch of text) advance += font.glyphs.get(ch)?.adv ?? 0;
    const k = Math.min(em / px, advance > 0 ? box / advance : Infinity);
    this.write(text, geo, () => [k, k]);
  }

  /** Writes the quads of `text` centred on the origin at `scale(ink width)` units per atlas pixel, across and up. */
  private write(text: string, geo: THREE.BufferGeometry, scale: (ink: number) => readonly [number, number]): void {
    const { font } = this;
    // Digits and ASCII signs only: one UTF-16 unit per glyph.
    const chars = text.split('').filter((ch) => font.glyphs.has(ch));
    const glyphs = chars.map((ch) => font.glyphs.get(ch) as Glyph);
    let left = Infinity;
    let right = -Infinity;
    let top = Infinity;
    let bottom = -Infinity;
    let at = 0;
    for (const g of glyphs) {
      left = Math.min(left, at + g.xo);
      right = Math.max(right, at + g.xo + g.w);
      at += g.adv;
      top = Math.min(top, g.yo);
      bottom = Math.max(bottom, g.yo + g.h);
    }
    const ink = glyphs.length ? right - left : 0;
    const [k, ky] = scale(ink);
    const midY = glyphs.length ? (top + bottom) / 2 : 0;
    const pos = new Float32Array(glyphs.length * 12);
    const uv = new Float32Array(glyphs.length * 8);
    const idx = new Uint16Array(glyphs.length * 6);
    let pen = glyphs.length ? -(left + right) / 2 : 0;
    // A number's size and place are the first atlas's: the other's wider boxes reach out of them.
    const page = this.sharp?.font ?? font;
    glyphs.forEach(({ adv, ...own }, i) => {
      const g = this.sharp?.font.glyphs.get(chars[i] as string) ?? own;
      const x0 = (pen + g.xo) * k;
      const x1 = x0 + g.w * k;
      const y0 = -(g.yo - midY) * ky;
      const y1 = y0 - g.h * ky;
      pos.set([x0, y0, 0, x1, y0, 0, x1, y1, 0, x0, y1, 0], i * 12);
      const u0 = g.x / page.scaleW;
      const u1 = (g.x + g.w) / page.scaleW;
      const v0 = 1 - g.y / page.scaleH;
      const v1 = 1 - (g.y + g.h) / page.scaleH;
      uv.set([u0, v0, u1, v0, u1, v1, u0, v1], i * 8);
      idx.set([i * 4, i * 4 + 2, i * 4 + 1, i * 4, i * 4 + 3, i * 4 + 2], i * 6);
      pen += adv;
    });
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    geo.computeBoundingSphere();
  }
}

/**
 * A soft dark pill under a number that reaches past its gem: over a card's art and frame the outline alone does not hold
 * the tinted digits together at a phone's size.
 */
export function plateMaterial(fade: { value: number }, lift = 0): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uFade: fade, aspect: { value: 1 }, lift: { value: lift } },
    vertexShader: VERT,
    fragmentShader: /* glsl */ `
uniform float uFade; uniform float aspect; varying vec2 vUv;
void main(){ vec2 p = (vUv - 0.5) * vec2(2.0 * aspect, 2.0); p.x = max(abs(p.x) - aspect + 1.0, 0.0);
  gl_FragColor = vec4(0.05, 0.03, 0.02, 0.72 * (1.0 - smoothstep(0.45, 1.0, length(p))) * uFade); }`,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

/** The fallback atlas: white digits with a dark outline drawn by the browser (no file of the client). */
export function canvasDigits(): Digits {
  const chars = '0123456789+-,./kMB?';
  const size = 64;
  const cell = 80;
  const canvas = document.createElement('canvas');
  canvas.width = cell * chars.length;
  canvas.height = cell + 16;
  const g = canvas.getContext('2d');
  const font: BmFont = { lineHeight: cell, base: size, scaleW: canvas.width, scaleH: canvas.height, size, glyphs: new Map() };
  if (g) {
    g.font = `900 ${size}px "HP Numbers", Georgia, serif`;
    g.textBaseline = 'alphabetic';
    g.lineJoin = 'round';
    g.lineWidth = 9;
    g.strokeStyle = PALETTE.statOutline;
    g.fillStyle = PALETTE.statPlain;
    chars.split('').forEach((ch, i) => {
      const w = Math.ceil(g.measureText(ch).width) + 12;
      g.strokeText(ch, i * cell + 6, size + 6);
      g.fillText(ch, i * cell + 6, size + 6);
      font.glyphs.set(ch, { x: i * cell, y: 0, w, h: cell, xo: 0, yo: 0, adv: w - 10 });
    });
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace;
  tex.flipY = true;
  return new Digits(font, tex);
}

/** Tints of design.md §Э4: white, buffed green, damaged red. Калибровать against the game. */
export const TONES = {
  plain: new THREE.Color(PALETTE.statPlain),
  buffed: new THREE.Color(PALETTE.statBuffed),
  damaged: new THREE.Color(PALETTE.statDamaged),
} as const;

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { lookOf, numLook, outlinePx, STAT_LOOK } from '../src/render/num-look.ts';
import { Digits, type BmFont } from '../src/render/numbers.ts';
import type { SecScene } from '../src/render/section.ts';

/** Ten digits whose boxes reach `pad` px past a 30 x 40 glyph, side by side in one line of the page. */
function font(pad: number): BmFont {
  const glyphs = new Map('0123456789'.split('').map((ch, i) => [ch,
    { x: i * (32 + 2 * pad), y: 0, w: 30 + 2 * pad, h: 40 + 2 * pad, xo: -pad, yo: 25 - pad, adv: 34 }] as const));
  return { lineHeight: 89, base: 68, scaleW: 512, scaleH: 128, size: 64, glyphs };
}
const page = new THREE.Texture();
const sharp = { font: font(9), texture: new THREE.Texture(), spread: 9 };
const color = { value: new THREE.Color(1, 0.2, 0.1) };
const text = (size: number, fontSize: number, c: object = {}) =>
  ({ m_Outline: 1, m_OutlineSize: size, m_FontSize: fontSize, m_OutlineColor: { r: 0, g: 0, b: 0, a: 1, ...c } });

describe('the outline of a number (111)', () => {
  it('is so many texels of a raster of `m_FontSize`: the widths the recording has', () => {
    // docs/assets.md "Text pictures": 0.064 em of "Choose a Hero", 0.55 and 0.53 of 0.032 an outline unit for the stats.
    expect(outlinePx(2, 35) / 64).toBeCloseTo(0.064);
    expect(outlinePx(2.5, 65) / 64).toBeCloseTo(2.5 * 0.032 * 0.55, 2);
    expect(outlinePx(3.2, 65) / 64).toBeCloseTo(3.2 * 0.032 * 0.53, 2);
  });

  it('comes from the `UberText` by its path, in an actor, a spell or a board', () => {
    const inst = (path: string, fields: object) => ({ transforms: [], nodes: [], behaviours: [{ path, class: 'UberText', fields }] });
    const section = {
      actors: { 'hand.minion': inst('Card_Hand/HealthUberText', text(2.5, 65, { r: 0.08 })) },
      spells: { 'hero.armor': inst('Hero_Armor/ArmorText', text(3.2, 65)) },
      boards: { standard: inst('Board/ManaCounter_Friendly', text(2.2, 40)) },
    } as unknown as SecScene;
    expect(numLook(section, 'hand.minion', '/HealthUberText').color).toEqual([0.08, 0, 0]);
    expect(numLook(section, 'hero.armor', '/ArmorText').px).toBeCloseTo(3.53, 2);
    expect(numLook(section, 'standard', '/ManaCounter_Friendly').px).toBeCloseTo(3.94, 2);
    // What the pack does not say is as the gems of the table are.
    expect(numLook(section, 'hand.minion', '/CostUberText')).toBe(STAT_LOOK);
    expect(numLook(null, 'hand.minion', '/HealthUberText')).toBe(STAT_LOOK);
    expect(lookOf({ ...text(2, 65), m_Outline: 0 }).px).toBe(0);
  });

  it('is drawn by the atlas that has it apart, in its own width and colour under any tone', () => {
    const m = new Digits(font(5), page, sharp).material(color, { value: 1 }, false, 0, { px: 4.5, color: [0.1, 0.2, 0.3] });
    expect(m.uniforms.map?.value).toBe(sharp.texture);
    expect(m.uniforms.edge?.value).toBeCloseTo(0.5);
    expect((m.uniforms.outline?.value as THREE.Vector3).toArray()).toEqual([0.1, 0.2, 0.3]);
    expect(m.uniforms.color).toBe(color);
  });

  it('leaves a number its size and place: only the boxes round its glyphs are wider', () => {
    const box = (d: Digits, max?: number) => {
      const geo = new THREE.BufferGeometry();
      d.layout('145', 0.5, geo, max);
      geo.computeBoundingBox();
      return geo.boundingBox as THREE.Box3;
    };
    const k = 0.5 / 89;
    for (const max of [undefined, 0.4]) {
      const [a, b] = [box(new Digits(font(5), page), max), box(new Digits(font(5), page, sharp), max)];
      expect(a.getCenter(new THREE.Vector3()).distanceTo(b.getCenter(new THREE.Vector3()))).toBeCloseTo(0);
      const wide = b.max.x - b.min.x - (a.max.x - a.min.x);
      if (max === undefined) expect(wide).toBeCloseTo(8 * k);
      else expect(wide).toBeLessThan(8 * k);
    }
  });

  it('without that atlas, or with one short of a glyph, is the older picture', () => {
    const short = { ...sharp, font: { ...sharp.font, glyphs: new Map([...sharp.font.glyphs].slice(1)) } };
    for (const d of [new Digits(font(5), page), new Digits(font(5), page, short)]) {
      const m = d.material(color, { value: 1 });
      expect(m.uniforms.map?.value).toBe(page);
      expect(m.uniforms.edge).toBeUndefined();
    }
  });
});

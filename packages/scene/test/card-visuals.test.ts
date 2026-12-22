// The cards' faces: the glow of a picked card, the hero power's gem, a changed cost and large numbers.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { stdActor } from '../src/constructed/actors.ts';
import { costGem, handCost, upright } from '../src/constructed/cost-gem.ts';
import type { Obj, ObjKind } from '../src/model.ts';
import { createActor, GEM_CONDENSE, GEM_FIT, type ActorContext } from '../src/render/actors.ts';
import { HALO, haloMask } from '../src/render/halo.ts';
import type { Kit, Part, Template } from '../src/render/kit.ts';
import { templatesOf } from '../src/render/needs.ts';
import type { MatDef } from '../src/render/materials.ts';
import { Digits, TONES, type BmFont } from '../src/render/numbers.ts';
import { ChoiceActor } from '../src/screens/actors.ts';
import { blank } from '../src/snapshot.ts';

const font: BmFont = { lineHeight: 89, base: 68, scaleW: 512, scaleH: 128, size: 64, glyphs: new Map() };
'0123456789,k'.split('').forEach((ch, i) => { font.glyphs.set(ch, { x: i * 40, y: 0, w: 44, h: 50, xo: -5, yo: 24, adv: 39 }); });
font.glyphs.set(',', { x: 400, y: 0, w: 27, h: 24, xo: -5, yo: 54, adv: 22 });
const digits = new Digits(font, new THREE.Texture());

const GEM: MatDef = {
  name: 'Gem_Mana_Blue', shader: 'Custom/Card/Diffuse', queue: -1,
  tex: { _MainTex: { url: 'gem.webp', scale: [1, 1], offset: [0, 0], clamp: [false, false] } }, floats: {}, colors: {},
};
/** A hexagon of the client's gem: 0.36 x 0.37, its middle off the pivot. */
function gemPart(name: string): Part {
  const geometry = new THREE.CircleGeometry(0.18, 6).rotateX(-Math.PI / 2).translate(0.01, 0.06, 0.02);
  return { name, geometry, matrix: new THREE.Matrix4().makeScale(1.4, 0.35, 1.4), mats: [GEM], portrait: null, order: 0 };
}

function context(templates: Kit['templates'], render: { width: number; height: number } = { width: 512, height: 776 }): ActorContext {
  const kit: Kit = { boards: { tavern: [], combat: [] }, templates, ensure: () => Promise.resolve() };
  const tex = new THREE.Texture();
  const card = new THREE.Texture();
  card.image = render;
  return {
    kit, tex: () => tex, digits, lang: 'ru', partnerWord: '', art: () => tex, render: () => card, image: () => null, goldenOf: (id) => id,
  };
}

const obj = (kind: ObjKind, o: Partial<Obj>): Obj => ({ ...blank(`t:${kind}`, kind, [0, 0, 0], 1), side: 'L', cardId: 'TEST', ...o });
const meshes = (root: THREE.Object3D, take: (m: THREE.Mesh) => boolean): THREE.Mesh[] => {
  const out: THREE.Mesh[] = [];
  root.traverseVisible((ob) => { if (ob instanceof THREE.Mesh && take(ob as THREE.Mesh)) out.push(ob as THREE.Mesh); });
  return out;
};

describe('the glow of a picked card (audit 6)', () => {
  it('goes round what the picture shows by the same reach on every side, wherever the card lies in it', () => {
    const [w, h] = [40, 60];
    // A card off the middle, as a pack render: more empty rows above it than below.
    const alpha = new Uint8Array(w * h);
    for (let y = 20; y < 55; y++) for (let x = 4; x < 30; x++) alpha[y * w + x] = 255;
    const mask = haloMask(alpha, w, h);
    const W = w + 2 * HALO.reach;
    const at = (x: number, y: number): number => mask[(y + HALO.reach) * W + x + HALO.reach] ?? -1;
    for (const d of [1, HALO.core + 2, HALO.reach - 1]) {
      const left = at(4 - d, 40);
      expect(at(29 + d, 40)).toBe(left);
      expect(at(15, 20 - d)).toBe(left);
      expect(at(15, 54 + d)).toBe(left);
      expect(left).toBeGreaterThan(0);
    }
    expect(at(4 - HALO.reach, 40)).toBe(0);
    expect(at(15, 40)).toBe(255);
  });

  it('the card keeps the proportions of its picture', () => {
    for (const height of [776, 705, 691]) {
      const a = new ChoiceActor(context({}, { width: 512, height }));
      a.apply(obj('choice', {}));
      const [card] = meshes(a.root, (m) => m.renderOrder === 4_200_000);
      expect(card?.scale.z).toBeCloseTo(height / 512);
      a.dispose();
    }
  });
});

describe('a used hero power (audit 14)', () => {
  it('shows neither the mana gem nor its cost on its back, and both again face up', () => {
    const power: Part = { ...gemPart('Card_Play_HeroPower/RootObject/Mesh') };
    const a = stdActor('heroPower', context({ 'std:heroPower': { parts: [power, gemPart('Card_Play_HeroPower/RootObject/Gem_Mana')], anchors: {} } }));
    if (!a) throw new Error('no actor');
    const names = (): string[] => meshes(a.root, () => true).map((m) => m.name.split('/').pop() ?? '');
    const look = 'HERO_POWER|||2||2';
    a.apply(obj('heroPower', { look, roll: 0 }));
    expect(names()).toEqual(['Mesh', 'Gem_Mana', '']);
    a.apply(obj('heroPower', { look, roll: 180, used: true }));
    expect(names()).toEqual(['Mesh']);
    a.apply(obj('heroPower', { look, roll: 0 }));
    expect(names()).toHaveLength(3);
  });
});

describe('a golden hero power of the Battlegrounds', () => {
  const parts = (prefab: string): Template => ({ parts: [gemPart(`${prefab}/RootObject/Mesh`)], anchors: {} });
  const plain = parts('Card_Play_HeroPower'), golden = parts('Card_Play_HeroPower_Premium');
  const seen = (templates: Kit['templates'], ...looks: Partial<Obj>[]): string[] => {
    const a = createActor('heroPower', context(templates));
    return looks.map((o) => { a.apply(obj('heroPower', o)); return meshes(a.root, () => true).map((m) => m.name.split('/')[0]).join(); });
  };

  it('is the premium prefab, face up and turned over; the plain one stays as it was', () => {
    expect(seen({ heroPower: plain, heroPowerGolden: golden }, { golden: true }, { golden: true, used: true }, { golden: false }, { golden: true }))
      .toEqual(['Card_Play_HeroPower_Premium', 'Card_Play_HeroPower_Premium', 'Card_Play_HeroPower', 'Card_Play_HeroPower_Premium']);
    expect(seen({ heroPower: plain }, { golden: true })).toEqual(['Card_Play_HeroPower']);
  });

  it('is asked of the pack only for a golden one', () => {
    expect(templatesOf(obj('heroPower', { golden: true }))).toEqual(['heroPowerGolden', 'heroPower']);
    expect(templatesOf(obj('heroPower', {}))).toEqual(['heroPower']);
  });
});

describe('large numbers (audit 15)', () => {
  const size = (m: THREE.Mesh): [number, number] => {
    m.geometry.computeBoundingBox();
    const s = (m.geometry.boundingBox as THREE.Box3).getSize(new THREE.Vector3());
    return [s.x, s.y];
  };
  const at = (x: number): THREE.Matrix4 => new THREE.Matrix4().makeTranslation(x, 0, -0.7);
  const drawn = (attack: number): { number: THREE.Mesh; plates: THREE.Mesh[] } => {
    const a = createActor('minion', context({ minion: { parts: [], anchors: { AttackUberText: at(-0.6), HealthUberText: at(0.6) } } }));
    a.apply(obj('minion', { attack, health: 1 }));
    const all = meshes(a.root, () => true);
    const [number] = all.filter((m) => (m.material as THREE.ShaderMaterial).uniforms.map?.value === digits.texture);
    if (!number) throw new Error('no number');
    return { number, plates: all.filter((m) => (m.material as THREE.ShaderMaterial).uniforms.aspect !== undefined) };
  };

  it('"145" stands as tall as "55" within the gem\'s room, "1,2k" no lower than at the size once accepted; a pill lies under them alone', () => {
    const short = drawn(55);
    const [, tall] = size(short.number);
    expect(short.plates).toEqual([]);
    // Four signs are held by the width: a line of 0.5, before the digits took the client's size.
    const before = new THREE.Mesh(new THREE.BufferGeometry());
    digits.layout('1,2k', 0.5, before.geometry, GEM_FIT, GEM_CONDENSE);
    const [, accepted] = size(before);
    for (const n of [145, 1240]) {
      const { number, plates } = drawn(n);
      const [w, h] = size(number);
      expect(w).toBeLessThanOrEqual(GEM_FIT + 1e-6);
      expect(h).toBeGreaterThanOrEqual((n === 145 ? tall : accepted) - 1e-6);
      expect(plates).toHaveLength(1);
      expect(plates[0]?.renderOrder).toBeLessThan(number.renderOrder);
    }
  });

  it('a number too wide even so gets lower too', () => {
    const geo = new THREE.BufferGeometry();
    const mesh = new THREE.Mesh(geo);
    digits.layout('99999999', 0.5, geo);
    const [w, h] = size(mesh);
    digits.layout('99999999', 0.5, geo, GEM_FIT, GEM_CONDENSE);
    const [w2, h2] = size(mesh);
    expect(w2).toBeCloseTo(GEM_FIT);
    expect(h2 / h).toBeCloseTo(w2 / w / GEM_CONDENSE);
  });
});

describe('a hand card whose cost has changed (audit 11)', () => {
  const kit = { 'std:hand:minion': { parts: [gemPart('Card_Hand_Ally/RootObject/CostObject/Gem_Mana')], anchors: {} } };
  const hand = (cost: number, render?: { width: number; height: number }): THREE.Object3D => {
    const a = stdActor('hand', context(kit, render));
    if (!a) throw new Error('no actor');
    a.apply(obj('hand', { look: `MINION|NEUTRAL|COMMON|${String(cost)}||4` }));
    a.root.updateMatrixWorld(true);
    return a.root;
  };
  const gems = (root: THREE.Object3D): THREE.Mesh[] => meshes(root, (m) => m.name.endsWith('/Gem_Mana'));
  const number = (root: THREE.Object3D): THREE.ShaderMaterial | undefined =>
    meshes(root, (m) => (m.material as THREE.ShaderMaterial).uniforms.map?.value === digits.texture)[0]?.material as THREE.ShaderMaterial | undefined;

  it("lies under the client's gem with the number in the game's colour; a printed cost stays the render's", () => {
    expect(gems(hand(4))).toEqual([]);
    expect(gems(hand(1))).toHaveLength(1);
    expect(number(hand(1))?.uniforms.color?.value).toEqual(TONES.buffed);
    expect(number(hand(7))?.uniforms.color?.value).toEqual(TONES.damaged);
  });

  it('covers the printed gem of a render of any height', () => {
    for (const [render, type, premium, x, y] of [
      [{ width: 360, height: 546 }, 'MINION', 0, 88, 176], [{ width: 512, height: 776 }, 'LOCATION', 1, 88, 181],
      [{ width: 512, height: 725 }, 'MINION', 1, 79, 102], [{ width: 360, height: 480 }, 'SPELL', 1, 68, 69],
      [{ width: 512, height: 715 }, 'MINION', 1, 73, 134], [{ width: 512, height: 716 }, 'MINION', 3, 80, 89],
      [{ width: 512, height: 717 }, 'LOCATION', 3, 66, 78], [{ width: 404, height: 558 }, 'MINION', 1, 81, 108],
    ] as const) expect(costGem(render.width, render.height, { type, premium })).toMatchObject({ x, y });
    const [gem] = gems(hand(1, { width: 512, height: 725 }));
    const box = new THREE.Box3().setFromObject(gem as THREE.Mesh);
    const mid = box.getCenter(new THREE.Vector3());
    const at = costGem(512, 725, { type: 'MINION' });
    expect(mid.x).toBeCloseTo(((at.x - 256) * 2) / 512);
    expect(box.max.x - box.min.x).toBeCloseTo((at.w * 2) / 512);
  });

  it("the preview's picture of the gem: rows top down, the smoothed edge in the gem's own colour", () => {
    // Two rows of one pixel, the bottom one first.
    const px = Uint8Array.from([10, 20, 30, 255, 50, 60, 70, 127]);
    const { data } = upright(px, { width: 1, height: 2, data: new Uint8ClampedArray(8) });
    expect([...data]).toEqual([100, 120, 141, 127, 10, 20, 30, 255]);
  });

  it('the card under the pointer tells its live cost when it is not the printed one', () => {
    const card = obj('hand', { look: 'SPELL|MAGE|RARE|1||4', premium: 1 });
    expect(handCost(card)).toEqual({ value: 1, tone: 'buffed', type: 'SPELL', premium: 1 });
    expect(handCost({ ...card, look: 'SPELL|MAGE|RARE|4||4' })).toBeUndefined();
    expect(handCost({ ...card, cardId: '' })).toBeUndefined();
    expect(handCost({ ...card, kind: 'choice' })).toBeUndefined();
  });
});

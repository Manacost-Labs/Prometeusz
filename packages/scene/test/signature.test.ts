// The signature cards (docs/scene.md "Signature cards"): which frame a card has, what an unlisted one and an older pack
// look like, how the text goes, and the numbers of the code against the pack's own files.
import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Obj } from '../src/model.ts';
import { textureUrls } from '../src/scene.ts';
import { blank } from '../src/snapshot.ts';
import { BESIDE_RENDERS, CLASS_COLORS, classRibbon, facePlain, faceScale, GEM_TINT, gemMaterial, gemRarity, LOCATION_COLORS } from '../src/constructed/signature-card.ts';
import { portraitMat, signatureRecipes, withPicture } from '../src/constructed/signature-recipes.ts';
import { loadSignatures, signatureProbes } from '../src/constructed/signature-scene.ts';
import {
  readSignature, SIGNATURE, SIGNATURE_ACTORS, SIGNATURE_TAUNTS, signatureIds, signatureOf, signatureTemplates, signatureUrl, type SignatureCard,
} from '../src/constructed/signature.ts';
import { TEXT_DELAY, TEXT_OFF, textShareAt } from '../src/constructed/signature-text.ts';
import { HandHover, handPose } from '../src/constructed/hover.ts';
import { PREVIEW_KEY } from '../src/constructed/preview.ts';
import { snapshotStandard, stdLook } from '../src/constructed/standard.ts';
import type { MatDef } from '../src/render/materials.ts';
import type { Kit } from '../src/render/kit.ts';
import { anchors, hierarchy, parts, sectionMaterials, spellPose, uberLabel, type FsmDoc, type SecScene } from '../src/render/section.ts';
import { HIGHLIGHT_SHADERS } from '../src/render/silhouette.ts';
import { outline } from '../src/hit.ts';
import { CARDS, game } from './cn-game.ts';
import { packFile } from './pack-data.ts';

const BASE = 'https://x/pack/';
const FRAMES = {
  9: { hand: 'std.hand.minion.signature', play: 'std.minion.signature', shader: 'Uber/UberGoldenCard', shadow: 'dark' },
  1: { hand: 'std.hand.minion.signature.25', play: 'std.minion.signature.25', shader: 'Custom/Card/Unlit_Portrait', shadow: 'dark', tint: [0.5, 0.5, 0.5, 0.4], blend: 2 },
  10: { hand: 'std.hand.spell.signature', shader: 'Uber/UberGoldenCard', shadow: 'dark' },
  77: { hand: 'std.hand.new.frame', shader: 'Uber/UberGoldenCard' },
};
const DOC = {
  version: 1, pattern: 'signature/{cardId}.webp', frames: FRAMES,
  cards: { MINION_1: { frame: 9, st: [1.1, 1.1, -0.05, 0] }, CORE_1: { frame: 9, art: 'MINION_1', shadow: null }, OLD_1: { frame: 1 }, SPELL_1: { frame: 10 }, NEW_1: { frame: 77 } },
};
const MANIFEST = { scene: { signature: { file: 'scene/signature.json', sha256: '0' } } };
const book = readSignature(DOC, BASE);
const obj = (kind: Obj['kind'], cardId: string, premium: number): Obj => ({ ...blank('c9', kind, [0, 0, 0], 1), side: 'L', cardId, premium, golden: premium > 0 });

describe('the frame of a signature card', () => {
  it('is what the file says of the card and its frame', () => {
    expect(book.of('MINION_1')).toEqual({
      hand: 'std.hand.minion.signature', play: 'std.minion.signature', url: `${BASE}signature/MINION_1.webp`, st: [1.1, 1.1, -0.05, 0],
      shader: 'Uber/UberGoldenCard', shadow: 'dark',
    });
    expect(book.of('CORE_1')).toMatchObject({ url: `${BASE}signature/MINION_1.webp`, st: [1, 1, 0, 0], shadow: null });
    expect(book.of('OLD_1')).toMatchObject({ play: 'std.minion.signature.25', tint: [0.5, 0.5, 0.5, 0.4], blend: 2 });
    expect(book.of('SPELL_1')).toMatchObject({ hand: 'std.hand.spell.signature', play: null });
    // A card or a frame it does not know, a name of every object.
    for (const id of ['OTHER_1', 'NEW_1', 'constructor']) expect(book.of(id)).toBeUndefined();
    expect(() => readSignature({ ...DOC, version: 2 }, BASE)).toThrow(/signature\.json/);
  });

  it('is drawn only of premium 3, a listed card and an actor the kit has', () => {
    const templates = { 'sig:std.hand.minion.signature': { parts: [], anchors: {} }, 'sig:std.minion.signature': { parts: [], anchors: {} } };
    const ctx = { kit: { templates } as unknown as Kit, signature: { of: (id: string) => book.of(id), picture: () => new THREE.Texture() } };
    expect(signatureOf(ctx, obj('minion', 'MINION_1', SIGNATURE), 'play')).toBe(book.of('MINION_1'));
    expect(signatureOf(ctx, obj('hand', 'MINION_1', 1), 'hand')).toBeNull();
    expect(signatureOf(ctx, obj('hand', 'OTHER_1', SIGNATURE), 'hand')).toBeNull();
    expect(signatureOf(ctx, obj('hand', 'OLD_1', SIGNATURE), 'hand')).toBeNull();
    expect(signatureOf({ kit: ctx.kit }, obj('hand', 'MINION_1', SIGNATURE), 'hand')).toBeNull();
  });

  it('asks for the actors of the replay\'s cards alone, a minion\'s with its shields', () => {
    expect(signatureTemplates(['SPELL_1', 'OTHER_1'], book)).toEqual(['sig:std.hand.spell.signature']);
    expect(signatureTemplates(['OLD_1'], book)).toEqual([
      'sig:std.hand.minion.signature.25', 'sig:std.minion.signature.25', 'sig:taunt.signature.25', 'sig:taunt.signature.25:fx',
      'sig:taunt.signature.25.stealth', 'sig:taunt.signature.25.stealth:fx',
    ]);
  });
});

const LINES = [
  'E 10 L HAND 1 MINION_1 MINION COST=1 ATK=2 HEALTH=3 PREMIUM=3', 'E 11 L HAND 2 OTHER_1 MINION COST=1 ATK=2 HEALTH=3 PREMIUM=3',
  'E 12 L HAND 3 OLD_1 MINION COST=1 ATK=2 HEALTH=3 PREMIUM=1', 'T 2 L 1',
];
const cards = { ...CARDS, OTHER_1: { type: 'MINION' }, OLD_1: { type: 'MINION' } };

describe('a replay with signature cards', () => {
  const { replay } = game(LINES, cards);
  const frame = replay.steps.map((s) => s.frame).find((f) => f.cards.some((c) => c.id === 12));
  if (!frame) throw new Error('no frame with the cards');

  it('asks for the list only with such a card and a pack that has it', async () => {
    const asked: string[] = [];
    const fetch = (url: string): Promise<unknown> => { asked.push(url); return Promise.resolve(DOC); };
    expect([...signatureIds(replay)].sort()).toEqual(['MINION_1', 'OTHER_1']);
    expect((await loadSignatures(MANIFEST, BASE, replay, fetch))?.book.of('MINION_1')?.play).toBe('std.minion.signature');
    expect(asked).toEqual([`${BASE}scene/signature.json`]);
    // A pack before them, and a replay without one.
    expect(signatureUrl({ scene: {} }, BASE)).toBeNull();
    expect(await loadSignatures({ scene: {} }, BASE, replay, fetch)).toBeNull();
    expect(await loadSignatures(MANIFEST, BASE, game(['E 10 L HAND 1 MINION_1 MINION PREMIUM=1', 'T 2 L 1']).replay, fetch)).toBeNull();
    expect(asked).toHaveLength(1);
  });

  it('draws one the list does not have golden, and leaves an older pack as it was', () => {
    const std = stdLook(cards);
    const premiums = (look: typeof std): number[] => [10, 11, 12].map((id) => snapshotStandard(frame, { powerUsed: { L: false, O: false } }, look).objects[`c${String(id)}`]?.premium ?? -1);
    expect(premiums({ ...std, signature: (id) => book.of(id) !== undefined })).toEqual([3, 1, 1]);
    expect(premiums(std)).toEqual([3, 3, 1]);
  });

  it('asks for the picture of a signature card in place of its render and its art', () => {
    const state = snapshotStandard(frame, { powerUsed: { L: false, O: false } }, stdLook(cards));
    const pack = { base: BASE, artMissing: new Set<string>(), artAlias: {}, artPattern: 'art/{cardId}.webp', renders: null } as unknown as Parameters<typeof textureUrls>[1];
    const urls = textureUrls(state, pack, (id) => id, 'ru', { spellArt: false, signature: (o) => (o.premium === SIGNATURE ? book.of(o.cardId)?.url ?? null : null) });
    expect(urls).toContain(`${BASE}signature/MINION_1.webp`);
    expect(urls.filter((u) => u.includes('MINION_1'))).toHaveLength(1);
    expect(urls.some((u) => u.includes('OTHER_1'))).toBe(true);
  });

  it('warms up one card of each frame, in the hand and in play', () => {
    const probes = signatureProbes({ ids: signatureIds(replay), book }, stdLook(cards));
    expect(probes.map((o) => [o.kind, o.cardId, o.premium])).toEqual([['hand', 'MINION_1', 3], ['minion', 'MINION_1', 3]]);
  });
});

const mat = (shader: string, more: Partial<MatDef> = {}): MatDef => ({ name: shader, shader, queue: -1, tex: {}, floats: {}, colors: {}, ...more });
const ref = (url: string, offset: [number, number] = [0, 0]): NonNullable<MatDef['tex'][string]> => ({ url, scale: [1, 1], offset, clamp: [true, true] });

describe('the materials of a signature card', () => {
  const card = book.of('MINION_1') as SignatureCard;

  it('put the picture under the shadow of its frame, by the card\'s shader', () => {
    const m = portraitMat(mat('Custom/Card/Unlit_Portrait'), card, () => ref('dark.webp'));
    expect(m).toMatchObject({ shader: 'Uber/UberGoldenCard', signature: true, tex: { _MainTex: { url: '', scale: [1.1, 1.1], offset: [-0.05, 0] }, _ShadowTex: { url: 'dark.webp' } } });
    expect(portraitMat(mat('x'), book.of('CORE_1') as SignatureCard, () => ref('dark.webp')).tex._ShadowTex).toBeUndefined();
    const old = portraitMat(mat('x'), book.of('OLD_1') as SignatureCard, () => ref('dark.webp'));
    expect(old).toMatchObject({ tex: { _SecondTex: { url: 'dark.webp' } }, floats: { _BlendIntensity: 2 }, colors: { _SecondTint: [0.5, 0.5, 0.5, 0.4] } });
    const part = { name: 'p', geometry: new THREE.BufferGeometry(), matrix: new THREE.Matrix4(), mats: [mat('frame'), mat('stand-in')], portrait: 1, order: 0 };
    expect(withPicture([part], card, () => null)[0]?.mats.map((x) => x.shader)).toEqual(['frame', 'Uber/UberGoldenCard']);
  });

  it('wear the class\'s colour, two classes a half each', () => {
    const def = mat('Custom/Card/UnlitDualClassTextureTint');
    expect(classRibbon(def, { type: 'MINION', cardClass: 'HUNTER', second: '' })).toMatchObject({ floats: { _EnableDualClass: 0 }, colors: { _Color: [0.26, 0.54, 0.18, 1] } });
    expect(classRibbon(def, { type: 'MINION', cardClass: 'HUNTER', second: 'MAGE' })).toMatchObject({ floats: { _EnableDualClass: 1 }, colors: { _SecondColor: [0.44, 0.48, 0.69, 1] } });
    expect(classRibbon(def, { type: 'LOCATION', cardClass: 'HUNTER', second: '' }).colors._Color).toEqual([0.1492, 0.3679, 0.0885, 1]);
    expect(classRibbon(def, { type: 'MINION', cardClass: 'WHIZBANG', second: '' }).colors._Color).toEqual([0.7, 0.7, 0.7, 1]);
  });

  it('have the gem of the rarity', () => {
    expect(['FREE', 'COMMON', 'LEGENDARY', '', 'INVALID'].map(gemRarity)).toEqual(['COMMON', 'COMMON', 'LEGENDARY', '', '']);
    const gem = mat('Hero/Diffuse/DiffuseAlphaMaskScroller', { tex: { _MainTex: ref('gems.webp') } });
    expect(gemMaterial(gem, null).colors._tint).toEqual([GEM_TINT, GEM_TINT, GEM_TINT, 1]);
    const usual = mat('x', { tex: { _MainTex: ref('usual.webp', [0.5, 0.5]) }, colors: { _tint: [1, 0.5, 0, 1] } });
    expect(gemMaterial(gem, usual)).toMatchObject({ tex: { _MainTex: { url: 'gems.webp', offset: [0.5, 0.5] } }, colors: { _tint: [1, 0.5, 0, 1] } });
  });
});

describe('the text of a signature card', () => {
  const at = (ms: number): Record<string, number> => ({ ...textShareAt(ms, { text: 0, race: 0, sunk: 0, slid: 0 }) });

  it('is whole before it goes, then fades and sinks, the name sliding down after it', () => {
    expect(at(-10)).toEqual({ text: 1, race: 1, sunk: 0, slid: 0 });
    expect(at(50)).toMatchObject({ race: 0, slid: 0 });
    expect(at(50).text).toBeCloseTo(0.75);
    expect(at(TEXT_OFF.fade)).toMatchObject({ text: 0, sunk: 1 });
    expect(at(125).slid).toBeCloseTo(0.75);
    expect(at(TEXT_OFF.whole)).toEqual({ text: 0, race: 0, sunk: 1, slid: 1 });
  });

  const box = { x: 0, y: 0, w: 1600, h: 900, ratio: 1 };
  const over = (card: Obj): { hover: HandHover; state: Parameters<HandHover['update']>[0] } => {
    const [l, t, r, b] = outline(card, box.w, box.h);
    const hover = new HandHover();
    hover.pointer = { x: (l + r) / 2, y: (t + b) / 2 };
    return { hover, state: { phase: 'Combat', objects: { [card.key]: card } } as unknown as Parameters<HandHover['update']>[0] };
  };

  it('comes with the pointer, stays four seconds and goes; at once when the pointer goes', () => {
    const { hover, state } = over(obj('hand', 'MINION_1', SIGNATURE));
    const step = (now: number, reduced = false): number | undefined => { hover.update(state, box, now, reduced, true); return hover.pose?.text; };
    expect(step(1000)).toBe(-TEXT_DELAY);
    expect(step(1000 + TEXT_DELAY + 50)).toBe(50);
    expect(hover.moving).toBe(true);
    expect(step(1000 + TEXT_DELAY + TEXT_OFF.whole)).toBe(TEXT_OFF.whole);
    expect(hover.moving).toBe(false);
    const { pointer } = hover;
    hover.pointer = null;
    expect(step(5216)).toBe(TEXT_OFF.whole);
    // Back before the card is down again: the text is there anew.
    hover.pointer = pointer;
    expect(step(5232)).toBe(-TEXT_DELAY);
    // Without motion it stays.
    expect(step(60_000, true)).toBe(0);
    expect(hover.moving).toBe(false);
  });

  it('is no matter of another card', () => {
    const { hover, state } = over(obj('hand', 'MINION_1', 1));
    hover.update(state, box, 0, false, true);
    hover.update(state, box, 1000, false, true);
    expect(hover.pose).toEqual(handPose(obj('hand', 'MINION_1', 1)));
    expect(hover.moving).toBe(false);
  });
});

it('is as wide as the ready renders beside it, but in our hand and in the preview', () => {
  // A render's frame is 204 of its 250 px, and its picture 2 wide; the prefab's frame is 1.978.
  expect(1.978 * BESIDE_RENDERS).toBeCloseTo(1.632, 3);
  expect(faceScale({ kind: 'choice', key: 'c1' }, true)).toBe(BESIDE_RENDERS);
  expect(faceScale({ kind: 'spell', key: 'c1' }, true)).toBe(BESIDE_RENDERS);
  expect(faceScale({ kind: 'choice', key: 'c1' }, false)).toBe(1);
  expect(faceScale({ kind: 'hand', key: 'c1' }, true)).toBe(1);
  expect(faceScale({ kind: 'choice', key: PREVIEW_KEY }, true)).toBe(1);
});

const layout = packFile('layout.json') as { code?: { signature?: { classColors: unknown; locationClassColors: unknown; gemTint: number[]; textDelay: number } } } | null;
const list = packFile('signature.json') as { cards: Record<string, unknown> } | null;

describe.runIf(layout?.code?.signature && list)('the pack\'s own data', () => {
  const code = layout?.code?.signature;
  // Read in a hook: the body of a skipped `describe` runs too, and without the pack there is nothing to read.
  let scene: SecScene;
  let fsm: FsmDoc;
  let defs: ReturnType<typeof sectionMaterials>;
  beforeAll(() => {
    scene = packFile('scene.json') as SecScene;
    fsm = packFile('fsm.json') as FsmDoc;
    defs = sectionMaterials(scene, BASE);
  });
  const recipes = signatureRecipes({ parts, anchors, hierarchy, spellPose, uberLabel });
  /** The meshes are not read; a hand frame's outline plane has the size of `Highlight_Card_Plane_Mesh`. */
  const geometry = (id: string): THREE.BufferGeometry => (id.startsWith('Highlight_Card_Plane_Mesh.')
    ? new THREE.PlaneGeometry(4.086, 4.176).rotateX(-Math.PI / 2).translate(-0.087, 0.029, 0.024) : new THREE.BufferGeometry());
  const make = (name: keyof typeof recipes): NonNullable<ReturnType<(typeof recipes)[typeof name]>> => {
    const t = recipes[name](scene, { geometry, material: (id) => defs.get(id) }, fsm);
    if (!t) throw new Error(`no ${name}`);
    return t;
  };

  it('has the colours and the times of the code', () => {
    expect(CLASS_COLORS).toEqual(code?.classColors);
    expect(LOCATION_COLORS).toEqual(code?.locationClassColors);
    expect(code?.gemTint).toEqual([GEM_TINT, GEM_TINT, GEM_TINT]);
    expect(code?.textDelay).toBe(TEXT_DELAY / 1000);
  });

  it('lists every card with a hand and a picture the code can draw', () => {
    const real = readSignature(list, BASE);
    const ids = Object.keys(list?.cards ?? {});
    expect(ids.length).toBeGreaterThan(600);
    expect(ids.filter((id) => !real.of(id))).toEqual([]);
  });

  it('builds every actor: the portrait, the outline\'s plane, the numbers, and the text\'s two places', () => {
    for (const actor of SIGNATURE_ACTORS) {
      const t = make(`sig:${actor}`);
      expect(t.parts.some((p) => p.portrait !== null), actor).toBe(true);
      expect(t.outline?.plane.name, actor).toMatch(/Highlight_Card_Plane/);
      if (!actor.startsWith('std.hand.')) continue;
      expect(t.anchors.CostUberText, actor).toBeDefined();
      // The unit square of the plain cards' plane: the silhouette is measured by its matrix.
      const plane = t.outline?.plane;
      const unit = new THREE.Box3().setFromBufferAttribute(plane?.geometry.getAttribute('position') as THREE.BufferAttribute).getSize(new THREE.Vector3());
      expect([unit.x, unit.z].map((v) => Number(v.toFixed(3))), actor).toEqual([1, 1]);
      // The picture closes the hole of the frame in the silhouette.
      const picture = facePlain(withPicture(t.parts, { ...(list && readSignature(list, BASE).of('AT_132')) as SignatureCard }, undefined)).find((p) => p.portrait !== null);
      expect(HIGHLIGHT_SHADERS.has(picture?.mats[picture.portrait ?? 0]?.shader ?? ''), actor).toBe(true);
      expect(new THREE.Vector3().setFromMatrixScale(plane?.matrix ?? new THREE.Matrix4()).x, actor).toBeCloseTo(4.086, 2);
      expect(t.texts === undefined, actor).toBe(actor.endsWith('.25'));
      if (!t.texts) continue;
      const z = (m: THREE.Matrix4 | undefined): number => m?.elements[14] ?? 0;
      expect(z(t.texts.off.name), actor).toBeLessThan(z(t.texts.on.name) - 0.7);
      expect(z(t.texts.off.text), actor).toBeLessThan(z(t.texts.on.text));
    }
  });

  it('leaves a taunt shield at the size its birth ends with, and the pieces as its end sets them', () => {
    const size = (m: THREE.Matrix4 | undefined): number => new THREE.Vector3().setFromMatrixScale(m ?? new THREE.Matrix4()).x;
    for (const key of SIGNATURE_TAUNTS) {
      const shield = make(`sig:${key}`);
      expect(shield.parts, key).toHaveLength(1);
      expect(size(shield.parts[0]?.matrix), key).toBeCloseTo(key.endsWith('.stealth') ? 1 : 0.9775, 3);
      const fx = make(`sig:${key}:fx`).parts;
      expect(fx.filter((p) => /_Gleam_Mesh$/.test(p.name)), key).toHaveLength(1);
      expect(size(fx.find((p) => !/_Gleam_Mesh$/.test(p.name))?.matrix), key).toBeCloseTo(key.includes('.25') ? 0.977574 : 1, 3);
    }
  });
});

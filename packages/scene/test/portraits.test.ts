import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { Obj } from '../src/model.ts';
import { readPack } from '../src/pack.ts';
import { createActor, type ActorContext } from '../src/render/actors.ts';
import type { Kit, Part, TemplateName } from '../src/render/kit.ts';
import { actorFx, layer1Uniforms, makeMaterial, shared, type MatDef, type TexRef } from '../src/render/materials.ts';
import { screenMaterial } from '../src/screens/materials.ts';
import { Digits, type BmFont } from '../src/render/numbers.ts';
import { readPortraits, tileST } from '../src/render/portraits.ts';
import { StepScenes } from '../src/scene.ts';
import { fixtureReplay } from './fixtures.ts';

// P4h: the leaderboard tiles framed by `portraits.json`, their armor over the health bar, the hero frames by rarity (P2g).

const digits = new Digits({ lineHeight: 80, base: 64, scaleW: 64, scaleH: 64, glyphs: new Map() } satisfies BmFont, new THREE.Texture());
const def = (shader: string, extra: Partial<MatDef> = {}): MatDef => ({
  name: shader, shader, queue: -1, tex: { _MainTex: { url: 'tex', scale: [1, 1], offset: [0, 0], clamp: [false, false] } },
  floats: {}, colors: {}, ...extra,
});
const part = (name: string, mats: MatDef[], portrait: number | null = null): Part => ({
  name, geometry: new THREE.BufferGeometry(), matrix: new THREE.Matrix4(), mats, portrait, order: 0,
});
const TILE = 'PlayerLeaderboardTeamSolo/HistoryTile_Player/PlayerCard 1/RootObject';

/** N'Zoth's tile material (docs/assets.md "Leaderboard"): st (1.648, 1.648, -0.260, -0.376). */
const NZOTH = { from: 'leaderboard', art: 'HS21-104A', st: [1.648, 1.648, -0.26, -0.376], scale: 1, offset: [0, 0], color: [0.5, 0.75, 1, 1], frame: 'epic' };
const PORTRAITS = {
  version: 1, sceneVersion: 1, shader: 'Custom/HistoryTilePortrait',
  cards: {
    TB_BaconShop_HERO_93_SKIN_D: NZOTH,
    TB_BaconShop_HERO_35: { from: 'leaderboard', tex: 'HS7-053_D.abc', st: [1, 1, 0, 0], scale: 1.5, offset: [-0.1, 0.2], color: [1, 1, 1, 1], frame: 'default' },
    BG_LEGEND: { from: 'historyTile', art: 'BG_LEGEND', st: [1, 1, 0, 0], scale: 1, offset: [0, 0], color: [1, 1, 1, 1], frame: 'legendary' },
    BROKEN: { from: 'leaderboard', art: 'A', tex: 'B', st: [1, 1, 0, 0] },
    BG_DEFAULT: { from: 'default', art: 'BG_DEFAULT_ART', st: [1, 1, 0, 0], scale: 1, offset: [0, 0], color: [1, 1, 1, 1], frame: 'default' },
    SKIN_OLD: { from: 'parent', parent: 'TB_BaconShop_HERO_93_SKIN_D', frame: 'default' },
  },
};

const steps = new StepScenes(fixtureReplay('battlegrounds-steps'));
const firstOf = (kind: Obj['kind']): Obj => {
  for (let i = 0; i < steps.count; i++) {
    const o = Object.values(steps.snapshot(i).objects).find((x) => x.kind === kind);
    if (o) return o;
  }
  throw new Error(kind);
};

function context(templates: Partial<Record<TemplateName, { parts: Part[]; anchors: Record<string, THREE.Matrix4> }>>, portraits = true): ActorContext & { asked: string[]; texAsked: TexRef[] } {
  const asked: string[] = [];
  const texAsked: TexRef[] = [];
  const book = readPortraits(PORTRAITS);
  const kit: Kit = {
    boards: { tavern: [], combat: [] }, templates, ensure: () => Promise.resolve(),
    ...(portraits && book ? { portraits: book } : {}),
    poolTexture: (id) => (id.startsWith('HS7') ? { url: `pool/${id}`, scale: [1, 1], offset: [0, 0], clamp: [false, false] } : null),
  };
  const tex = new THREE.Texture();
  return {
    kit, digits, lang: 'en', partnerWord: '', image: () => null, goldenOf: (id) => id, render: () => tex,
    tex: (ref) => { texAsked.push(ref); return tex; },
    art: (id) => { asked.push(id); return tex; },
    asked, texAsked,
  };
}

const leaderTemplate = (): { parts: Part[]; anchors: Record<string, THREE.Matrix4> } => ({
  parts: [
    part(`${TILE}/Mesh`, [def('Hero/Diffuse/DiffuseColor'), def('Hero/Unlit/Unlit_Texture', { floats: { _LightingBlend: 1 }, tex: { _MainTex: { url: 'tpl', scale: [1, 1], offset: [0.25, 0], clamp: [false, false] } } })], 1),
    part(`${TILE}/XPBar`, [def('Custom/FX/FX_XPBar')]),
    part(`${TILE}/ArmorBar`, [def('Custom/BaconLeaderboardArmor', { tex: { _MainTex: { url: 'armor', scale: [1, 0.5], offset: [0, 0.5], clamp: [false, false] } } })]),
    part(`${TILE}/Bacon_Skull`, [def('Obsolete/Pegasus/UnlitTransparent')]),
  ],
  anchors: {},
});

function meshNamed(root: THREE.Object3D, name: string): THREE.Mesh {
  let found: THREE.Mesh | undefined;
  root.traverse((ob) => { if (ob instanceof THREE.Mesh && ob.name === name) found = ob; });
  if (!found) throw new Error(name);
  return found;
}
const shown = (ob: THREE.Object3D): boolean => {
  for (let p: THREE.Object3D | null = ob; p; p = p.parent) if (!p.visible) return false;
  return true;
};
const uniforms = (m: THREE.Mesh, i = 0): Record<string, THREE.IUniform> => {
  const mat: unknown = Array.isArray(m.material) ? m.material[i] : m.material;
  return (mat as { uniforms: Record<string, THREE.IUniform> }).uniforms;
};

describe('portraits.json (P2g): the tiles\' framing and the heroes\' frames', () => {
  it('reads version 1 only; an entry with both pictures or none is left out; a parent without numbers takes its hero\'s', () => {
    expect(readPortraits({ version: 2, cards: {} })).toBeNull();
    expect(readPortraits([])).toBeNull();
    const book = readPortraits(PORTRAITS);
    expect(book?.tile('BROKEN')).toBeNull();
    expect(book?.tile('UNKNOWN')).toBeNull();
    expect(book?.frame('UNKNOWN')).toBe('default');
    expect(book?.tile('SKIN_OLD')).toMatchObject({ from: 'parent', art: 'HS21-104A', st: [1.648, 1.648, -0.26, -0.376], frame: 'default' });
    expect(book?.frame('TB_BaconShop_HERO_93_SKIN_D')).toBe('epic');
    expect(book?.frame('BG_LEGEND')).toBe('legendary');
  });

  it("the shader's UVs: ((uv + offset) x scale) x st.xy + st.zw; N'Zoth's tile shows u 0.207-0.885, v 0.003-0.745", () => {
    const st = new THREE.Vector4();
    tileST(readPortraits(PORTRAITS)?.tile('TB_BaconShop_HERO_93_SKIN_D') ?? (null as never), st);
    // The portrait UVs of the tile mesh (submesh 1 of History_Tile_Full_mesh): u 0.284-0.695, v 0.230-0.680.
    const uv = (u: number, v: number): [number, number] => [u * st.x + st.z, v * st.y + st.w];
    expect(uv(0.284, 0.23).map((x) => +x.toFixed(3))).toEqual([0.208, 0.003]);
    expect(uv(0.695, 0.68).map((x) => +x.toFixed(3))).toEqual([0.885, 0.745]);
    // Offset and scale before the texture's own scale and offset.
    const own = readPortraits(PORTRAITS)?.tile('TB_BaconShop_HERO_35');
    if (!own) throw new Error('tile');
    tileST({ ...own, st: [2, 3, 0.1, 0.2] }, st);
    expect([st.x, st.y, st.z, st.w].map((x) => +x.toFixed(4))).toEqual([3, 4.5, -0.2, 1.1]);
  });

  it('the manifest names the file inside the pack; a pack without it has none', () => {
    const base = 'https://pack.test/p/';
    const withIt = readPack(base, { scene: { file: 'scene/scene.json', portraits: { file: 'scene/portraits.json' } } }, base);
    expect(withIt.scene).toMatchObject({ kind: 'section', portraits: `${base}scene/portraits.json` });
    const without = readPack(base, { scene: { file: 'scene/scene.json' } }, base);
    expect(without.scene).toMatchObject({ kind: 'section', portraits: null });
    expect(() => readPack(base, { scene: { file: 'scene/scene.json', portraits: { file: '../x.json' } } }, base)).toThrow();
  });
});

describe('a leaderboard tile with portraits.json (P2g; QA P2g: video 9:08, 9:23, 20.5 s)', () => {
  const leader = firstOf('leader');

  it("the hero's own framing, unlit with its colour (Custom/HistoryTilePortrait): N'Zoth's art by its alias at the material's UVs", () => {
    const ctx = context({ leaderTile: leaderTemplate() });
    const a = createActor('leader', ctx);
    a.apply({ ...leader, cardId: 'TB_BaconShop_HERO_93_SKIN_D' });
    const mesh = meshNamed(a.root, `${TILE}/Mesh`);
    const u = uniforms(mesh, 1);
    expect((u.st0?.value as THREE.Vector4).toArray().map((x) => +x.toFixed(3))).toEqual([1.648, 1.648, -0.26, -0.376]);
    expect((u.tint?.value as THREE.Vector4).toArray()).toEqual([0.5, 0.75, 1, 1]);
    const shader = ((mesh.material as THREE.Material[])[1] as unknown as { fragmentShader: string }).fragmentShader;
    expect(shader).toContain('texture2D(map, vUv) * vCol * tint');
    expect(shader).not.toContain('* cardL()');
    expect(ctx.asked).toContain('HS21-104A');
  });

  it('a `default` entry (its own art, no framing) keeps the UVs and light, as before (review P4h m5)', () => {
    const ctx = context({ leaderTile: leaderTemplate() });
    const a = createActor('leader', ctx);
    a.apply({ ...leader, cardId: 'BG_DEFAULT' });
    const u = uniforms(meshNamed(a.root, `${TILE}/Mesh`), 1);
    expect((u.st0?.value as THREE.Vector4).toArray()).toEqual([1, 1, 0.25, 0]);
    expect(u.lightBlend?.value).toBe(1);
    expect(ctx.asked).toContain('BG_DEFAULT_ART');
  });

  it('a tile texture of its own comes from the scene pool; a hero without an entry keeps the prefab\'s UVs and light', () => {
    const ctx = context({ leaderTile: leaderTemplate() });
    const a = createActor('leader', ctx);
    a.apply({ ...leader, cardId: 'TB_BaconShop_HERO_35' });
    expect(ctx.texAsked.map((r) => r.url)).toContain('pool/HS7-053_D.abc');
    expect(ctx.asked).not.toContain('TB_BaconShop_HERO_35');
    a.apply({ ...leader, cardId: 'TB_BaconShop_HERO_01' });
    const u = uniforms(meshNamed(a.root, `${TILE}/Mesh`), 1);
    expect((u.st0?.value as THREE.Vector4).toArray()).toEqual([1, 1, 0.25, 0]);
    expect(u.lightBlend?.value).toBe(1);
    expect(ctx.asked).toContain('TB_BaconShop_HERO_01');
  });

  it('a pack without portraits.json draws every tile as before', () => {
    const ctx = context({ leaderTile: leaderTemplate() }, false);
    const a = createActor('leader', ctx);
    a.apply({ ...leader, cardId: 'TB_BaconShop_HERO_93_SKIN_D' });
    expect((uniforms(meshNamed(a.root, `${TILE}/Mesh`), 1).st0?.value as THREE.Vector4).toArray()).toEqual([1, 1, 0.25, 0]);
    expect(ctx.asked).toEqual(['TB_BaconShop_HERO_93_SKIN_D']);
  });

  it('the armor: grey over the red health from the left, armor / 21 of its bar (video 0:14.5, 0:20.5, 9:08); none at 0 or dead', () => {
    const a = createActor('leader', context({ leaderTile: leaderTemplate() }));
    const bar = meshNamed(a.root, `${TILE}/ArmorBar`);
    a.apply({ ...leader, armor: 12, health: 30, maxHealth: 30, used: false });
    expect(shown(bar)).toBe(true);
    expect(uniforms(bar).pct?.value).toBeCloseTo(12 / 21, 6);
    expect(uniforms(meshNamed(a.root, `${TILE}/XPBar`)).pct?.value).toBe(1);
    expect((bar.material as THREE.Material).depthTest).toBe(false);
    a.apply({ ...leader, armor: 5, health: 27, maxHealth: 30, used: false });
    expect(uniforms(bar).pct?.value).toBeCloseTo(5 / 21, 6);
    expect(uniforms(meshNamed(a.root, `${TILE}/XPBar`)).pct?.value).toBeCloseTo(0.9, 6);
    a.apply({ ...leader, armor: 40, health: 27, maxHealth: 30, used: false });
    expect(uniforms(bar).pct?.value).toBe(1);
    a.apply({ ...leader, armor: 0, health: 27, maxHealth: 30, used: false });
    expect(shown(bar)).toBe(false);
    a.apply({ ...leader, armor: 5, health: 0, maxHealth: 30, used: true });
    expect(shown(bar)).toBe(false);
  });
});

describe('the hero frame by the card\'s rarity (P2g; QA P2g Q1: video 0:02, 20.5 s)', () => {
  const hero = firstOf('hero');
  const heroTemplate = (frame: string): { parts: Part[]; anchors: Record<string, THREE.Matrix4> } => ({
    parts: [part('Card_Play_Bacon_Hero/RootObject/Mesh', [def('Custom/Card/Unlit_Portrait')], 0), part(`${frame}/Frame`, [def('Hero/Diffuse/Diffuse')])],
    anchors: {},
  });
  const frames = (root: THREE.Object3D): string[] => {
    const out: string[] = [];
    root.traverse((ob) => { if (ob instanceof THREE.Mesh && ob.name.endsWith('/Frame') && shown(ob)) out.push(ob.name); });
    return out;
  };

  it('an Epic skin wears the Epic frame, a hero without an entry the Default; the frame follows a new card', () => {
    const ctx = context({ hero: heroTemplate('Bacon_HeroFrame_Default'), 'hero:epic': heroTemplate('Bacon_HeroFrame_Epic'), 'hero:legendary': heroTemplate('Bacon_HeroFrame_Legendary') });
    const a = createActor('hero', ctx);
    a.apply({ ...hero, cardId: 'TB_BaconShop_HERO_93_SKIN_D' });
    expect(frames(a.root)).toEqual(['Bacon_HeroFrame_Epic/Frame']);
    a.apply({ ...hero, cardId: 'BG_LEGEND' });
    expect(frames(a.root)).toEqual(['Bacon_HeroFrame_Legendary/Frame']);
    a.apply({ ...hero, cardId: 'TB_BaconShop_HERO_01' });
    expect(frames(a.root)).toEqual(['Bacon_HeroFrame_Default/Frame']);
  });

  it('a pack without the Epic frame or without portraits.json: the Default frame', () => {
    const a = createActor('hero', context({ hero: heroTemplate('Bacon_HeroFrame_Default') }));
    a.apply({ ...hero, cardId: 'TB_BaconShop_HERO_93_SKIN_D' });
    expect(frames(a.root)).toEqual(['Bacon_HeroFrame_Default/Frame']);
    const b = createActor('hero', context({ hero: heroTemplate('Bacon_HeroFrame_Default'), 'hero:epic': heroTemplate('Bacon_HeroFrame_Epic') }, false));
    b.apply({ ...hero, cardId: 'TB_BaconShop_HERO_93_SKIN_D' });
    expect(frames(b.root)).toEqual(['Bacon_HeroFrame_Default/Frame']);
  });
});

describe("the first place's flame (layer 1 of Uber/UberCardBack, P2g)", () => {
  const slot = (url: string): TexRef => ({ url, scale: [1, 1], offset: [0, 0], clamp: [true, true] });
  const crown: MatDef = {
    name: 'Bacon_VictoryFrame1', shader: 'Uber/UberCardBack', queue: -1,
    tex: { _MainTex: slot('frame'), _MaskTex: slot('mask'), _Layer1_Tex: slot('flames'), _Layer1_FlowTex: slot('flow') },
    floats: {}, colors: { _Layer1_Color: [1, 0.27, 0, 1], _Layer1_Blend: [0.41, 0.41, 0, 0], _Layer1_Mask: [1, 0, 0, 0] },
  };
  it('the crown and the end frame draw the flame where the mask\'s red is, tinted orange, blended by _Layer1_Blend', () => {
    const asked: TexRef[] = [];
    const u = layer1Uniforms(crown, (r) => { asked.push(r); return new THREE.Texture(); });
    expect(u).not.toBeNull();
    expect((u?.l1Blend?.value as THREE.Vector4).toArray()).toEqual([0.41, 0.41, 0, 0]);
    expect((u?.l1Sel?.value as THREE.Vector4).toArray()).toEqual([1, 0, 0, 0]);
    // The flame and its flow repeat as they scroll; the mask stays clamped.
    expect(asked.filter((r) => r.url === 'flames' || r.url === 'flow').every((r) => !r.clamp[0])).toBe(true);
    expect(asked.find((r) => r.url === 'mask')?.clamp).toEqual([true, true]);
    expect(makeMaterial(crown, () => new THREE.Texture()).fragmentShader).toContain('layer1(t.rgb, vUv, time)');
    // The end screen's frame builds its own program round the same flame: it declares and sets all the flame reads.
    const frame = screenMaterial(crown, () => new THREE.Texture(), actorFx());
    expect(frame.fragmentShader).toContain('layer1(t.rgb, vUv, time)');
    for (const name of ['uSimple', 'time', ...Object.keys(u ?? {})]) {
      expect(frame.fragmentShader, name).toMatch(new RegExp(`uniform \\w+ ${name};`));
      expect(frame.uniforms, name).toHaveProperty(name);
    }
    expect(frame.uniforms.uSimple).toBe(shared.simple);
    const icon: MatDef = { ...crown, tex: { _MainTex: slot('icon') } };
    expect(layer1Uniforms(icon, () => new THREE.Texture())).toBeNull();
    expect(makeMaterial(icon, () => new THREE.Texture()).fragmentShader).not.toContain('layer1(');
  });
});

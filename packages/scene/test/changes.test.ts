// The looks that change on the table (docs/scene.md "The changes of a look"): legendary dragons, the hero power's flip, the
// digits' size, keywords coming and going, the armor's shield. The section is synthetic, the clips cut to what is told apart.
import * as THREE from 'three';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { readFormulas } from '../src/render/formulas.ts';
import { DETAILS_AT_REST, NUM_PROPS, STEP_PROPS, type Obj } from '../src/model.ts';
import { ARMOR_EM, createActor, STAT_EM, type Actor, type ActorContext } from '../src/render/actors.ts';
import { flipInto } from '../src/render/changes.ts';
import {
  DETAIL_CLIPS, DETAIL_MS, detailClipFiles, glintAt, shakeAt, shieldBirth, shieldDeath, tauntGleam, tauntGrowth, tauntShards,
} from '../src/render/details.ts';
import type { Kit } from '../src/render/kit.ts';
import { shared } from '../src/render/materials.ts';
import { templatesOf } from '../src/render/needs.ts';
import { Digits, parseFnt } from '../src/render/numbers.ts';
import { clipFloats } from '../src/render/rig.ts';
import { ALL_TEMPLATES, sectionKit, type FsmDoc, type SecInstance, type SecScene } from '../src/render/section.ts';
import type { Clip, ClipCurve } from '../src/screens/clips.ts';
import { loadInstanceClips } from '../src/screens/kit.ts';
import { DEITY_FLIP } from '../src/screens/timings.ts';
import { blank } from '../src/snapshot.ts';
import { packFile } from './pack-data.ts';

const I = { p: [0, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1] };
const TRIANGLE = (() => {
  const buf = new ArrayBuffer(48);
  new Float32Array(buf, 0, 9).set([0, 0, 0, 1, 0, 0, 0, 0, 1]);
  new Uint32Array(buf, 36, 3).set([0, 1, 2]);
  return buf;
})();

type Row = [path: string, mat?: string | undefined, visible?: boolean, own?: Partial<typeof I>];
/** An instance of `root` with these nodes (a node without a material only moves what is under it). */
function inst(root: string, rows: Row[], more: Partial<SecInstance> = {}): SecInstance {
  const transforms: SecInstance['transforms'] = [{ path: root, parent: -1, ...I }];
  const nodes: SecInstance['nodes'] = [];
  for (const [rel, mat, visible = true, own = {}] of rows) {
    const path = `${root}/${rel}`;
    const parent = Math.max(0, transforms.findIndex((t) => t.path === path.slice(0, path.lastIndexOf('/'))));
    transforms.push({ path, parent, ...I, ...own });
    if (mat) nodes.push({ path, t: transforms.length - 1, mesh: 'tri', mats: [mat], m: [], visible });
  }
  return { transforms, nodes, ...more };
}

const mat = (id: string, shader: string, colors: Record<string, number[]> = {}, floats: Record<string, number> = {}): SecScene['materials'][number] =>
  ({ id, name: id, shader, queue: -1, tex: { _MainTex: { tex: 't', scale: [1, 1], offset: [0, 0] } }, floats, colors });

const DRAGON: Row[] = [['RootObject/Mesh', 'plain'], ['RootObject/Unique_Ally_Dragon', 'plain', false], ['RootObject/Unique_Ally_Dragon/Unique_Ally_Dragon_shadow', 'plain', false]];
const TEXTS: Row[] = [['RootObject/AttackUberText'], ['RootObject/HealthUberText']];
const TAUNT: Row[] = [
  ['GameObjectContainer'], ['GameObjectContainer/Taunt_Shield_mesh', 'plain', false, { s: [0.1, 0.1, 0.1] }],
  ['GameObjectContainer/Taunt_Shield_Gleam_mesh', 'gleam'], ['GameObjectContainer/Taunt_Shield_Death2', undefined, true, { s: [0.01, 0.01, 0.01] }],
  ['GameObjectContainer/Taunt_Shield_Death2/TauntShield_mesh0', 'shard', false],
];
const G = 'GameObjectContainer';

const SCENE: SecScene = {
  boards: { tavern: inst('Board', [['Table', 'plain']]), combat: inst('Board', [['Table', 'plain']]) },
  actors: {
    minion: inst('Card_Play_Ally', [...DRAGON, ...TEXTS]),
    'minion.premium': inst('Card_Play_Ally_Premium', [...DRAGON, ...TEXTS, ['RootObject/Glints'], ['RootObject/Glints/FX_Glint1', 'flare', false]]),
    hero: inst('Card_Play_Bacon_Hero', [['RootObject/Mesh', 'plain'], ['RootObject/AttackObject'], ['RootObject/AttackObject/Gem', 'plain'],
      ['RootObject/AttackObject/AttackUberText', undefined, true, { s: [0.9, 0.9, 0.9] }], ['RootObject/HealthObject'], ['RootObject/HealthObject/HealthUberText', undefined, true, { s: [0.9, 0.9, 0.9] }]]),
    'bob.spell': inst('Card_Play_Bacon_Spell', [['RootObject/Card_InPlay_Ability/Mesh', 'plain'], ['RootObject/Unique_Ability_Dragon', 'plain', false]]),
    'hero.power': inst('Card_Play_HeroPower', [['RootObject/Mesh', 'plain']]),
  },
  spells: {
    taunt: inst('Card_Play_Ally_Taunt', TAUNT, { fsm: ['taunt'] }),
    // The golden shards' program is an opaque one.
    'taunt.premium': inst('Card_Play_Ally_Taunt', TAUNT.map(([path, m, ...r]): Row => [path, m === 'shard' ? 'plain' : m, ...r]), { fsm: ['taunt'] }),
    'taunt.stealth': inst('Card_Play_Ally_Taunt', TAUNT.map(([path, m, ...r]): Row => [path, path.endsWith('Taunt_Shield_mesh') ? 'seen' : m, ...r]), { fsm: ['taunt'] }),
    'divine.shield': inst('Card_Play_Ally_DivineShield', [[G, undefined, true, { s: [0.92, 0.92, 0.92] }], [`${G}/RegularDivineShield_Root`, undefined, true, { s: [0, 0, 0] }],
      [`${G}/RegularDivineShield_Root/DivineShield_card1_mesh`, 'veil', false], [`${G}/RegularDivineShield_Root/DivineShield_card3Glow_mesh`, 'glow', false]], { fsm: ['shield'] }),
    stealth: inst('Card_Play_Ally_Stealth', [[G], [`${G}/Stealth`, 'veil']]),
    reborn: inst('Card_Play_Ally_Reborn', [[G], [`${G}/Shatter`], [`${G}/Shatter/mesh_EdgeGlow`, 'rim'], [`${G}/Shatter/mesh_EdgeGlow_Underlay`, 'under'], [`${G}/Shatter/FX_Reborn_Minion_Fragments`], [`${G}/Shatter/FX_Reborn_Minion_Fragments/mesh_Fragment_01`, 'fresnel']]),
    'std.silence': inst('Card_Play_Ally_Silence', [[G], [`${G}/RingHalfFade1`, 'ring']]),
    'std.dormant': inst('Card_Play_Ally_Dormant', [[G], [`${G}/mesh_Dormant_Glass`, 'glass'], [`${G}/mesh_Dormant_Glass/mesh_Dormant_Glass_Gleam`, 'gleam', false], [`${G}/mesh_Dormant_Glass/mesh_Dormant_Cracks`, 'cracks', false]]),
    'std.spellburst': inst('Card_Play_Ally_Spellburst', [[G], [`${G}/SpellburstModel`, 'crack']]),
    'std.frenzy': inst('Card_Play_Ally_Frenzy', [[G], [`${G}/SpellburstModel`, 'crack']]),
    'std.elusive': inst('Card_Play_Ally_Untargetable', [[G], [`${G}/Normal`], [`${G}/Normal/Untargetable`, 'rim'], [`${G}/Normal/Untargetable_Motes`, 'gleam']]),
    'std.battlecry': inst('Card_Play_Ally_BattleCry', [[G], [`${G}/FX_BattlecryGlowQuad`, 'cry', false]]),
    'hero.armor': inst('Hero_Armor', [['Armor'], ['Armor/Armor_L_mesh', 'plain', false], ['Armor/Armor_R_mesh', 'plain', false], ['Armor/ArmorText', undefined, true, { s: [0.5, 0.5, 0.5] }],
      ['Armor_broken'], ['Armor_broken/Armor_Broken_L_mesh', 'halves', false], ['Armor_broken/Armor_Broken_R_mesh', 'halves', false],
      ['FX_FlareStar_Quad', 'flare', false], ['FX_FlareStar2_Quad', 'flare', false], ['FX_FlareVertical_Quad', 'flare']]),
  },
  meshes: [{ id: 'tri', vcount: 3, sub: [[0, 3]], file: 'scene/mesh/tri.bin', pos: [0, 3] }],
  materials: [
    mat('seen', 'Custom/Card/UnlitTransparent', { _Color: [1, 1, 1, 0.294] }),
    mat('plain', 'Custom/Card/UnlitTexture'), mat('gleam', 'Hero/AddMultiply/AddMultiplyFXScrollingManual', { _Color: [0.3, 0.4, 0.5, 1] }, { _ScrollX: 0.4 }),
    mat('shard', 'Hero/Unlit/Unlit_TransparentColor'), mat('veil', 'Hero/Unlit/Unlit_TransparentColor', { _Color: [1, 1, 1, 0.549] }),
    mat('glow', 'Hero/Additive/Additive', { _TintColor: [0, 0, 0, 1] }), mat('flare', 'Hero/Additive/Additive', { _TintColor: [0, 0, 0, 0.5] }),
    mat('rim', 'Hero/AddMultiply/AddMultiplyFXRotation', {}, { _Intensity: 1 }),
    mat('fresnel', 'Hero/Additive/AdditiveFresnelScroll', {}, { _Intensity: 0 }), mat('ring', 'Hero/Particle/Particle Additive Rotate UV', { _Color: [1, 0.2, 0.5, 0.5] }),
    mat('glass', 'Hero/Particle/Particles_Transparent', { _TintColor: [0.5, 0.5, 0.5, 0.6] }, { _Intensity: 1 }), mat('cracks', 'Hero/Additive/AdditivePower', {}, { _power: 1, _Intensity: 1 }),
    mat('crack', 'Hero/Unlit_Transparent', {}, { _LightingBlend: 1 }), mat('cry', 'Hero/AddMultiply/AddMultiplyFXRotation', { _Color: [0, 0, 0, 1] }, { _Intensity: 1.7 }),
    mat('halves', 'Hero/Diffuse/Diffuse_Transparent'), mat('under', 'Hero/Particle/Particles_Transparent_ColorAsAlpha', {}, { _Intensity: 1, _AlphaIntensity: 0 }),
    mat('GenFX_Card_InHand_BannerAtlas_Premium', 'Custom/Card/UnlitTextureReflection'), mat('GenFX_Card_InHand_DragonShadow_Premium', 'Hero/Particle/Particle Multiply'),
  ],
  textures: [{ id: 't', file: 'scene/tex/t.png' }],
};

const tween = (node: string, scale: number[]) => ({ action: 'iTweenScaleTo', enabled: true, params: { gameObject: { node }, vectorScale: scale } });
const see = (node: string) => ({ action: 'SetVisibility', enabled: true, params: { gameObject: { node }, visible: true } });
const FSM: FsmDoc = {
  fsms: {
    taunt: { states: [{ name: 'State 6', actions: [see('Card_Play_Ally_Taunt/GameObjectContainer/Taunt_Shield_mesh'), tween('Card_Play_Ally_Taunt/GameObjectContainer/Taunt_Shield_mesh', [0.977574, 0.977574, 0.977574])] }] },
    shield: {
      states: [{ name: 'State 1', actions: [tween(`Card_Play_Ally_DivineShield/${G}/RegularDivineShield_Root`, [1, 1, 1]),
        see(`x/DivineShield_card1_mesh`), see(`x/DivineShield_card3Glow_mesh`)] }],
    },
  },
};

const curve = (path: string, prop: string, keys: [number, number[]][], attr?: string): ClipCurve =>
  ({ path, prop, ...(attr && { attr }), keys: keys.map(([t, v]) => ({ t, v, in: v.map(() => 'Infinity'), out: v.map(() => 'Infinity') })) });
const line = (path: string, prop: string, a: number[], b: number[], length: number, attr?: string): ClipCurve => {
  const m = a.map((x, i) => ((b[i] ?? 0) - x) / length);
  return { path, prop, ...(attr && { attr }), keys: [{ t: 0, v: a, in: m, out: m }, { t: length, v: b, in: m, out: m }] };
};
const GLASS = 'mesh_Dormant_Glass';
const CLIPS: Record<string, Clip> = {
  [DETAIL_CLIPS.shards]: { name: 'Take 001', length: 1.5, curves: [line('TauntShield_mesh0', 'position', [0, 0, 0], [0, 15, 0], 1.5)] },
  [DETAIL_CLIPS.rebornBirth]: { name: 'FX_Reborn_Birth', length: 1.333, curves: [line('Shatter/mesh_EdgeGlow', 'float', [0], [0.4], 1.333, 'material._Intensity'), line('Shatter/mesh_EdgeGlow_Underlay', 'float', [0], [1], 1.333, 'material._AlphaIntensity'), line('Shatter/FX_Reborn_Minion_Fragments/mesh_Fragment_01', 'position', [1, 0, 0], [0, 0, 0], 1.333)] },
  [DETAIL_CLIPS.rebornIdle]: { name: 'FX_Reborn_Idle', length: 7, curves: [line('Shatter/mesh_EdgeGlow', 'float', [0.4], [0.2], 7, 'material._Intensity'), line('Shatter/mesh_EdgeGlow_Underlay', 'float', [1], [1.5], 7, 'material._AlphaIntensity'), line('Shatter/FX_Reborn_Minion_Fragments/mesh_Fragment_01', 'euler', [0, 0, 0], [70, 0, 0], 7), line('Shatter/FX_Reborn_Minion_Fragments/mesh_Fragment_01', 'float', [0], [0.8], 7, 'material._Intensity')] },
  [DETAIL_CLIPS.dormantBirth]: { name: 'Birth', length: 1.833, curves: [line(GLASS, 'float', [0], [1], 1.833, 'material._Alpha'), curve(`${GLASS}/mesh_Dormant_Glass_Gleam`, 'float', [[0, [0]], [0.983, [1]], [1.833, [0]]], 'm_Enabled'), line(`${GLASS}/mesh_Dormant_Glass_Gleam`, 'float', [0.5], [-0.5], 1.833, 'material._ScrollX')] },
  [DETAIL_CLIPS.dormantDeath]: { name: 'Death', length: 1, curves: [line('', 'position', [0, 0, 0], [1, 0, 0], 1), line(GLASS, 'float', [1], [0], 1, 'material._Alpha'), curve(`${GLASS}/mesh_Dormant_Cracks`, 'float', [[0, [1]], [0.667, [0]]], 'm_Enabled'), line(`${GLASS}/mesh_Dormant_Cracks`, 'float', [0], [3], 0.5, 'material._power')] },
  [DETAIL_CLIPS.glint]: { name: 'AllyInPlay_GlintIdle', length: 2.166667, curves: [line('FX_Glint1', 'position', [0, 0, 0], [2, 0, 0], 2), line('FX_Glint1', 'float', [0], [1], 2, '_TintColor.r')] },
  [DETAIL_CLIPS.armor]: { name: 'ArmorShield', length: 1.133, curves: [line('Armor_L_mesh', 'scale', [1, 0, 1], [1, 1, 1], 0.6)] },
  [DETAIL_CLIPS.armorSplit]: { name: 'ArmorShield', length: 0.233, curves: [line('Armor_Broken_R_mesh', 'position', [0, 0, 0], [-0.2, 0, 0], 0.2)] },
  [DETAIL_CLIPS.armorFlash]: { name: 'Armor_Spawn_flash', length: 0.5, curves: [line('', 'scale', [9, 9, 9], [3, 3, 3], 0.5), line('', 'float', [0.5], [0], 0.5, '_TintColor.r')] },
  [DETAIL_CLIPS.armorWeld]: { name: 'Armor_Spawn_weld', length: 0.25, curves: [line('', 'float', [0], [1], 0.25, '_TintColor.r')] },
};

const FNT = 'info face="Belwe_Outline" size=64\ncommon lineHeight=89 base=68 scaleW=512 scaleH=128\n'
  + '0123456789'.split('').map((c) => `char id=${String(c.charCodeAt(0))} x=0 y=0 width=44 height=49 xoffset=-5 yoffset=24 xadvance=39`).join('\n');
const digits = new Digits(parseFnt(FNT), new THREE.Texture());

let kit: Kit;
let clips: (name: string) => Clip | undefined;
beforeAll(async () => {
  const want = ALL_TEMPLATES.filter((t) => t !== 'screens' && !t.startsWith('std:'));
  kit = await sectionKit(SCENE, FSM, 'http://host/pack/', () => Promise.resolve(TRIANGLE), want);
});
afterEach(() => { shared.time.value = 0; shared.simple.value = 0; });

function actor(kind: Obj['kind'], over: Partial<ActorContext> = {}): Actor {
  const tex = new THREE.Texture();
  clips = (name) => CLIPS[name];
  return createActor(kind, {
    kit, tex: () => tex, digits, lang: 'ru', partnerWord: '', art: () => tex, render: () => tex, image: () => null, goldenOf: (id) => id, clip: clips, ...over,
  });
}
const obj = (kind: Obj['kind'], o: Partial<Obj>): Obj => ({ ...blank('x', kind, [0, 0, 0], 1), id: 7, ...o });

/** The mesh of the node whose path ends with `end` when it and what holds it show, else undefined. */
function shown(a: Actor, end: string): THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> | undefined {
  let found: THREE.Object3D | undefined;
  a.root.traverseVisible((ob) => { if (ob.name.endsWith(end)) found = ob; });
  return found as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> | undefined;
}
const uniform = (m: ReturnType<typeof shown>, name: string): unknown => m?.material.uniforms[name]?.value;
const size = (m: ReturnType<typeof shown>): number => (m ? new THREE.Vector3().setFromMatrixScale(m.matrix).x : 0);
const place = (m: ReturnType<typeof shown>): THREE.Vector3 => new THREE.Vector3().setFromMatrixPosition(m?.matrix ?? new THREE.Matrix4());

describe('the fields a track sets', () => {
  it('stand at rest in every new object, and each can be tracked', () => {
    const o = blank('k', 'minion', [0, 0, 0], 1);
    expect(o).toMatchObject(DETAILS_AT_REST);
    const props: string[] = [...NUM_PROPS, ...STEP_PROPS];
    for (const p of Object.keys(DETAILS_AT_REST)) expect(props).toContain(p);
  });

  it('a resting minion draws none of the parts of a change', () => {
    const a = actor('minion');
    a.apply(obj('minion', { taunt: true, shield: 1, stealth: true, silenced: true, dormant: true }));
    for (const end of ['_Gleam_mesh', '/TauntShield_mesh0', '/mesh_Dormant_Cracks', '/mesh_Dormant_Glass_Gleam', '/SpellburstModel', '/FX_BattlecryGlowQuad', '/Unique_Ally_Dragon']) expect(shown(a, end)).toBeUndefined();
    a.dispose();
  });
});

describe('row 5: the dragon of a legendary', () => {
  it.each([false, true])('stands round the frame of an elite minion only (golden: %s)', (golden) => {
    const a = actor('minion');
    a.apply(obj('minion', { golden }));
    expect(shown(a, '/Unique_Ally_Dragon')).toBeUndefined();
    a.apply(obj('minion', { golden, elite: true }));
    expect(shown(a, '/Unique_Ally_Dragon')).toBeDefined();
    expect(shown(a, '/Unique_Ally_Dragon_shadow')).toBeDefined();
    expect(templatesOf(obj('minion', { golden, elite: true }))).toContain(golden ? 'dragonGolden' : 'dragon');
    a.dispose();
  });

  it("a golden one's comes from the golden banner atlas its mesh is laid out on, not the blank texture it lists", () => {
    const a = actor('minion');
    a.apply(obj('minion', { golden: true, elite: true }));
    const name = (end: string): string => (shown(a, end)?.material.userData as { def: { name: string } }).def.name;
    expect(name('/Unique_Ally_Dragon')).toBe('GenFX_Card_InHand_BannerAtlas_Premium');
    expect(name('/Unique_Ally_Dragon_shadow')).toBe('GenFX_Card_InHand_DragonShadow_Premium');
    a.dispose();
  });
});

describe('row 115: the dragon of a legendary tavern spell', () => {
  it('stands round the token of an elite spell only', () => {
    const a = actor('spell');
    a.apply(obj('spell', {}));
    expect(shown(a, '/Card_InPlay_Ability/Mesh')).toBeDefined();
    expect(shown(a, '/Unique_Ability_Dragon')).toBeUndefined();
    a.apply(obj('spell', { elite: true }));
    expect(shown(a, '/Unique_Ability_Dragon')).toBeDefined();
    a.apply(obj('spell', {}));
    expect(shown(a, '/Unique_Ability_Dragon')).toBeUndefined();
    expect(templatesOf(obj('spell', { elite: true }))).toContain('dragonSpell');
    expect(templatesOf(obj('spell', {}))).not.toContain('dragonSpell');
    a.dispose();
  });
});

describe('row 27: the hero power turns over', () => {
  const at = (a: Actor): THREE.Matrix4 => (a.root.children[0] as THREE.Object3D).matrix;
  const up = (m: THREE.Matrix4): number => m.elements[5];

  it('lies face down once used, not darkened, and flat again after', () => {
    const a = actor('heroPower');
    a.apply(obj('heroPower', { used: true }));
    expect(up(at(a))).toBeCloseTo(-1);
    expect(at(a).elements[13]).toBeCloseTo(0.145);
    expect(a.fx.death.value).toBe(0);
    a.apply(obj('heroPower', { used: false }));
    expect(at(a).equals(new THREE.Matrix4())).toBe(true);
    a.dispose();
  });

  it("rises to the clip's 1.334 over its rest as it turns, from the face up", () => {
    const m = flipInto(DEITY_FLIP.used, 0, new THREE.Matrix4());
    expect(up(m)).toBeCloseTo(1);
    expect(flipInto(DEITY_FLIP.used, 233, m).elements[13]).toBeCloseTo(1.334);
    const a = actor('heroPower');
    a.apply(obj('heroPower', { used: true, usedTurn: 233 / DETAIL_MS.used.on }));
    expect(at(a).elements[13]).toBeCloseTo(1.334);
    a.dispose();
  });
});

describe('rows 83 and 84: digits by the size of their `UberText`', () => {
  const heights = (a: Actor): number[] => {
    const out: number[] = [];
    a.root.updateMatrixWorld(true);
    a.root.traverseVisible((ob) => {
      const m = ob as Partial<THREE.Mesh>;
      if (m.geometry && m.material instanceof THREE.ShaderMaterial && m.material.uniforms.map?.value === digits.texture) {
        m.geometry.computeBoundingBox();
        const b = m.geometry.boundingBox as THREE.Box3;
        out.push(b.max.y - b.min.y);
      }
    });
    return out;
  };

  it('a minion: 0.323 of a unit for the 49 px of a digit, at both gems', () => {
    const a = actor('minion');
    a.apply(obj('minion', { attack: 5, health: 3 }));
    const want = (STAT_EM * 49) / 64;
    expect(want).toBeCloseTo(0.3235, 3);
    expect(heights(a)).toHaveLength(2);
    for (const h of heights(a)) expect(h).toBeCloseTo(want, 5);
    a.dispose();
  });

  it("a hero's numbers count the scale of their node; armor has its own size", () => {
    const a = actor('hero');
    a.apply(obj('hero', { health: 30, armor: 5 }));
    const [health, armor] = heights(a);
    expect(health).toBeCloseTo((STAT_EM * 0.9 * 49) / 64, 5);
    expect(armor).toBeCloseTo((ARMOR_EM * 0.5 * 49) / 64, 5);
    a.dispose();
  });
});

describe('row 48: taunt', () => {
  it('waits 0.6 s, grows from 0.1 past its size and settles; the gleam crosses it for a second', () => {
    expect(tauntGrowth(0.59)).toBe(0);
    expect(tauntGrowth(0.6)).toBeCloseTo(0.1 / 0.977574);
    expect(Math.max(...[...Array(40).keys()].map((i) => tauntGrowth(0.6 + i / 100)))).toBeGreaterThan(1.2);
    expect(tauntGrowth(1)).toBeCloseTo(1);
    expect([tauntGleam(0.5), tauntGleam(1), tauntGleam(1.5), tauntGleam(2)]).toEqual([null, 0.4, expect.closeTo(0) as number, null]);
  });

  it('comes: nothing, the shield, the gleam over it', () => {
    const a = actor('minion');
    a.apply(obj('minion', { taunt: true, tauntTurn: 0.1 }));
    expect(shown(a, '/Taunt_Shield_mesh')).toBeUndefined();
    a.apply(obj('minion', { taunt: true, tauntTurn: 0.6 }));
    expect(size(shown(a, '/Taunt_Shield_mesh'))).toBeCloseTo(0.977574);
    const st1 = uniform(shown(a, '_Gleam_mesh'), 'st1') as THREE.Vector4;
    expect(st1.z).toBeCloseTo(tauntGleam(1.2) as number);
    // The offset is the clip's own: the program's scroll by time stands still.
    expect((uniform(shown(a, '_Gleam_mesh'), 'scroll') as THREE.Vector2).toArray()).toEqual([0, 0]);
    a.dispose();
  });

  it('breaks: the whole shield gives way to its shards, which slow down and fade in 0.5 s', () => {
    expect(tauntShards(0).clip).toBe(0);
    expect(tauntShards(0).fade).toBeCloseTo(1);
    expect(tauntShards(0.3).clip).toBe(tauntShards(1).clip);
    expect(tauntShards(0.1).clip).toBeGreaterThan(0);
    expect(tauntShards(0.5).fade).toBe(0);
    const a = actor('minion');
    a.apply(obj('minion', { taunt: false, tauntTurn: 0.1 }));
    expect(shown(a, '/Taunt_Shield_mesh')).toBeUndefined();
    const shard = shown(a, '/TauntShield_mesh0');
    const t = tauntShards(0.12);
    expect(place(shard).y).toBeCloseTo(t.clip * 10 * 0.977574);
    expect(uniform(shard, 'uFade')).toBeCloseTo(t.fade);
    a.apply(obj('minion', { taunt: false }));
    expect(shown(a, '/TauntShield_mesh0')).toBeUndefined();
    a.dispose();
  });

  it('of a hidden minion is seen through, and whole again as it shows itself (108)', () => {
    const a = actor('minion');
    const alpha = () => (uniform(shown(a, '/Taunt_Shield_mesh'), 'tint') as THREE.Vector4 | undefined)?.w;
    a.apply(obj('minion', { taunt: true, stealth: true }));
    expect(alpha()).toBeCloseTo(0.294);
    expect(size(shown(a, '/Taunt_Shield_mesh'))).toBeCloseTo(0.977574);
    a.apply(obj('minion', { taunt: true }));
    let shields = 0;
    a.root.traverseVisible((o) => { if (o.name.endsWith('/Taunt_Shield_mesh')) shields++; });
    expect(shields).toBe(1);
    expect(alpha()).not.toBeCloseTo(0.294);
    a.apply(obj('minion', { stealth: true }));
    expect(shown(a, '/Taunt_Shield_mesh')).toBeUndefined();
    a.dispose();
  });

  it("a golden one's fading shards hide no number behind them", () => {
    const a = actor('minion');
    a.apply(obj('minion', { golden: true, taunt: false, tauntTurn: 0.2 }));
    expect(shown(a, '/TauntShield_mesh0')?.material).toMatchObject({ transparent: true, depthWrite: false });
    a.dispose();
  });
});

describe('row 50: divine shield', () => {
  it('blows up after 0.6 s, its veil thinning to its rest; a pop of a combat is as it was', () => {
    expect(shieldBirth(0.5).size).toBe(0);
    expect(shieldBirth(1.1)).toEqual({ size: 1, veil: expect.closeTo(0.549, 3) as number });
    const a = actor('minion');
    a.apply(obj('minion', { shield: 1, shieldTurn: 0.5 }));
    expect(shown(a, '/DivineShield_card1_mesh')).toBeUndefined();
    a.apply(obj('minion', { shield: 1, shieldTurn: 0.65 }));
    const born = shieldBirth(0.65 * 1.1);
    expect(size(shown(a, '/DivineShield_card1_mesh'))).toBeCloseTo(0.92 * born.size);
    expect((uniform(shown(a, '/DivineShield_card1_mesh'), 'tint') as THREE.Vector4).w).toBeCloseTo(born.veil);
    a.apply(obj('minion', { shield: 0.5 }));
    expect(shown(a, '/DivineShield_card1_mesh')?.parent?.scale.x).toBeCloseTo(1.175);
    expect((uniform(shown(a, '/DivineShield_card1_mesh'), 'tint') as THREE.Vector4).w).toBeCloseTo(0.549);
    a.dispose();
  });

  it('dies swelling from 0.92 to 1 with a glow', () => {
    expect(shieldDeath(0.6)).toEqual({ size: expect.closeTo(1 / 0.92) as number, glow: 0.192157 });
    const a = actor('minion');
    a.apply(obj('minion', { shield: 0, shieldTurn: 0.999999 }));
    expect(size(shown(a, '/DivineShield_card1_mesh'))).toBeCloseTo(1, 4);
    expect((uniform(shown(a, '/DivineShield_card3Glow_mesh'), 'tint2') as THREE.Vector4).x).toBeCloseTo(0.192, 3);
    a.apply(obj('minion', { shield: 0 }));
    expect(shown(a, '/DivineShield_card1_mesh')).toBeUndefined();
    a.dispose();
  });
});

describe('rows 51 and 107: stealth and silence fade', () => {
  it('stealth is there at once and goes in a straight line', () => {
    const a = actor('minion');
    a.apply(obj('minion', { stealth: true, stealthTurn: 0.2 }));
    expect(uniform(shown(a, '/Stealth'), 'uFade')).toBe(1);
    a.apply(obj('minion', { stealth: false, stealthTurn: 0.75, alpha: 0.5 }));
    expect(uniform(shown(a, '/Stealth'), 'uFade')).toBeCloseTo(0.125);
    a.apply(obj('minion', {}));
    expect(shown(a, '/Stealth')).toBeUndefined();
    a.dispose();
  });

  it("silence's rings come and go in a straight line", () => {
    const a = actor('minion');
    a.apply(obj('minion', { silenced: true, silenceTurn: 0.4 }));
    expect(uniform(shown(a, '/RingHalfFade1'), 'uFade')).toBeCloseTo(0.4);
    a.apply(obj('minion', { silenced: false, silenceTurn: 0.4 }));
    expect(uniform(shown(a, '/RingHalfFade1'), 'uFade')).toBeCloseTo(0.6);
    a.dispose();
  });
});

describe('row 52: reborn', () => {
  it("sways and breathes by the scene's clock, the same after a loop of 7 s", () => {
    const a = actor('minion');
    const look = (time: number): [number, number] => {
      shared.time.value = time;
      a.apply(obj('minion', { reborn: true }));
      return [uniform(shown(a, '/mesh_EdgeGlow'), 'inten') as number, shown(a, '/mesh_Fragment_01')?.matrix.elements[6] ?? 0];
    };
    expect(look(0)[0]).toBeCloseTo(1);
    const [rim, sway] = look(3.5);
    expect(rim).toBeCloseTo(0.75);
    expect(sway).toBeCloseTo(Math.sin((35 * Math.PI) / 180));
    expect(look(10.5)[0]).toBeCloseTo(rim);
    // The light under the rim keeps its fitted look: whole, its alpha untouched.
    expect(uniform(shown(a, '/mesh_EdgeGlow_Underlay'), 'inten')).toBe(1);
    expect(uniform(shown(a, '/mesh_EdgeGlow_Underlay'), 'alphaI')).toBe(0);
    a.dispose();
  });

  it('its idle starts where its birth ended, whatever the scene\'s clock says', () => {
    const a = actor('minion');
    const rim = (time: number, turn: number): number => {
      shared.time.value = time;
      a.apply(obj('minion', { reborn: true, rebornTurn: turn }));
      return uniform(shown(a, '/mesh_EdgeGlow'), 'inten') as number;
    };
    // The birth's 1.733 s end at 103 of the clock.
    rim(103 - 0.01 * 1.733, 0.99);
    expect(rim(103, 1)).toBeCloseTo(1);
    expect(rim(106.5, 1)).toBeCloseTo(0.75);
    expect(rim(110, 1)).toBeCloseTo(1);
    a.dispose();
  });

  it('its shards gather after 0.4 s; it is gone at once', () => {
    const a = actor('minion');
    a.apply(obj('minion', { reborn: true, rebornTurn: 0.2 }));
    expect(shown(a, '/mesh_EdgeGlow')).toBeUndefined();
    a.apply(obj('minion', { reborn: true, rebornTurn: 0.5 }));
    expect(place(shown(a, '/mesh_Fragment_01')).x).toBeCloseTo(1 - (0.5 * 1.733 - 0.4) / 1.333);
    expect(uniform(shown(a, '/mesh_EdgeGlow_Underlay'), 'inten')).toBeCloseTo((0.5 * 1.733 - 0.4) / 1.333);
    a.apply(obj('minion', { reborn: false, rebornTurn: 0.5 }));
    expect(shown(a, '/mesh_EdgeGlow')).toBeUndefined();
    a.dispose();
  });
});

describe('row 89: reborn by the formulas of its shaders', () => {
  it('the shards take the clip\'s own `_Intensity`, the light under the rim its `_AlphaIntensity`', () => {
    readFormulas({ shaders: { 'Hero/Additive/AdditiveFresnelScroll': { formula: {} }, 'Hero/Particle/Particles_Transparent_ColorAsAlpha': { formula: {} } } });
    const a = actor('minion');
    shared.time.value = 3.5;
    a.apply(obj('minion', { reborn: true }));
    expect(uniform(shown(a, '/mesh_Fragment_01'), 'inten')).toBeCloseTo(0.4);
    expect(uniform(shown(a, '/mesh_EdgeGlow_Underlay'), 'alphaI')).toBeCloseTo(1.25);
    expect(uniform(shown(a, '/mesh_EdgeGlow_Underlay'), 'inten')).toBe(1);
    // The rim's shader has none: its fitted look stays.
    expect(uniform(shown(a, '/mesh_EdgeGlow'), 'inten')).toBeCloseTo(0.75);
    a.dispose();
    readFormulas(null);
  });

  const file = packFile('clips/spells.reborn_Card_Play_Ally_Reborn_GameObjectContainer.json') as { clips: Record<string, Clip & { name: string }> } | null;
  const idle = Object.values(file?.clips ?? {}).find((c) => c.name === DETAIL_CLIPS.rebornIdle);
  it.runIf(idle)('the pack\'s own strength and period: the net comes for 3.75 s of 7, the rim dims under it', () => {
    const c = idle as Clip;
    const key = (end: string, attr: string, t: number): number => {
      let v = Number.NaN;
      clipFloats(c, t, (path, a, value) => { if (path.endsWith(end) && a === attr) v = value; });
      return +v.toFixed(3);
    };
    expect(c.length).toBe(7);
    expect([0, 1, 2, 3.3, 4, 6.9].map((t) => key('/mesh_Fragment_01', '_Intensity', t))).toEqual([0, 0.6, 0.6, 0.6, 0, 0]);
    expect([0, 1.9, 2.5, 3.4, 6.9].map((t) => key('/mesh_EdgeGlow', '_Intensity', t))).toEqual([0.4, 0.2, 0.2, 0.4, 0.4]);
  });

  it('the simple tier leaves the elusive dome without its motes, white without their second texture', () => {
    const a = actor('minion');
    const o = obj('minion', { elusive: true });
    a.apply(o);
    expect(shown(a, '/Untargetable_Motes')).toBeDefined();
    shared.simple.value = 1;
    a.apply(o);
    expect([shown(a, '/Untargetable_Motes'), shown(a, '/Untargetable') !== undefined]).toEqual([undefined, true]);
    shared.simple.value = 0;
    a.apply(o);
    expect(shown(a, '/Untargetable_Motes')).toBeDefined();
    a.dispose();
  });

  it('the rim takes the clip\'s own `_Intensity`, 0.4 and less, and stands over the light', () => {
    readFormulas({ shaders: { 'Hero/AddMultiply/AddMultiplyFXRotation': { formula: {} }, 'Hero/Particle/Particles_Transparent_ColorAsAlpha': { formula: {} } } });
    const a = actor('minion');
    const rim = (time: number): unknown => { shared.time.value = time; a.apply(obj('minion', { reborn: true })); return uniform(shown(a, '/mesh_EdgeGlow'), 'inten'); };
    expect(rim(0)).toBeCloseTo(0.4);
    expect(rim(3.5)).toBeCloseTo(0.3);
    expect(shown(a, '/mesh_EdgeGlow')?.renderOrder).toBeGreaterThan(shown(a, '/mesh_EdgeGlow_Underlay')?.renderOrder ?? Infinity);
    a.dispose();
    readFormulas(null);
  });
});

describe('row 56: Spellburst and Frenzy', () => {
  it('the crack stays while it waits and 0.4 s of its burst', () => {
    const a = actor('minion');
    for (const o of [{ spellburst: true }, { frenzy: true }, { burstTurn: 0.5 }]) {
      a.apply(obj('minion', o));
      expect(shown(a, '/SpellburstModel')).toBeDefined();
    }
    // Its program is see-through: as an unknown one it was an opaque square.
    expect(shown(a, '/SpellburstModel')?.material.transparent).toBe(true);
    a.apply(obj('minion', {}));
    expect(shown(a, '/SpellburstModel')).toBeUndefined();
    a.dispose();
  });
});

describe('row 58: battlecry', () => {
  it('glows by its level, in the colour of its FSM', () => {
    const a = actor('minion');
    a.apply(obj('minion', { battlecry: 0.5 }));
    expect((uniform(shown(a, '/FX_BattlecryGlowQuad'), 'tint') as THREE.Vector4).toArray()).toEqual([0, expect.closeTo(0.454) as number, 0.5, 1]);
    a.apply(obj('minion', { battlecry: 0 }));
    expect(shown(a, '/FX_BattlecryGlowQuad')).toBeUndefined();
    a.dispose();
  });
});

describe('row 67: dormant', () => {
  it('the glass clears up, then a gleam crosses it', () => {
    const a = actor('minion');
    a.apply(obj('minion', { dormant: true, dormantTurn: 0.25 }));
    expect((uniform(shown(a, '/mesh_Dormant_Glass'), 'tint2') as THREE.Vector4).w).toBeCloseTo(0.15);
    expect(shown(a, '/mesh_Dormant_Glass_Gleam')).toBeUndefined();
    a.apply(obj('minion', { dormant: true, dormantTurn: 0.75 }));
    expect((uniform(shown(a, '/mesh_Dormant_Glass_Gleam'), 'st1') as THREE.Vector4).z).toBeCloseTo(-0.25);
    a.apply(obj('minion', { dormant: true }));
    expect((uniform(shown(a, '/mesh_Dormant_Glass'), 'tint2') as THREE.Vector4).w).toBeCloseTo(0.6);
    expect(shown(a, '/mesh_Dormant_Glass_Gleam')).toBeUndefined();
    a.dispose();
  });

  it('awake it cracks, shakes and clears; without the clips it is simply gone', () => {
    const a = actor('minion');
    a.apply(obj('minion', { dormant: false, dormantTurn: 0.25 }));
    expect(uniform(shown(a, '/mesh_Dormant_Cracks'), 'pw')).toBeCloseTo(1.5);
    expect(place(shown(a, '/mesh_Dormant_Glass')).x).toBeCloseTo(0.25);
    a.apply(obj('minion', { dormant: false, dormantTurn: 0.7 }));
    expect(shown(a, '/mesh_Dormant_Cracks')).toBeUndefined();
    a.dispose();
    const bare = actor('minion', { clip: () => undefined });
    bare.apply(obj('minion', { dormant: false, dormantTurn: 0.25 }));
    expect(shown(bare, '/mesh_Dormant_Glass')).toBeUndefined();
    bare.dispose();
  });
});

describe('row 55: the glint of a golden minion', () => {
  const times = [...Array(4000).keys()].map((i) => i / 20);

  it('plays its clip through with a pause between, by the clock and the card alone', () => {
    const on = times.filter((t) => glintAt(t, 7) !== null).length / times.length;
    // One chance in two of a 2.17 s clip in each 8.7 s.
    expect(on).toBeGreaterThan(0.05);
    expect(on).toBeLessThan(0.25);
    expect(times.map((t) => glintAt(t, 7))).toEqual(times.map((t) => glintAt(t, 7)));
    expect(times.some((t) => (glintAt(t, 7) === null) !== (glintAt(t, 8) === null))).toBe(true);
  });

  it('is drawn on a golden minion only', () => {
    const time = times.find((t) => (glintAt(t, 7) ?? 0) > 1) as number;
    shared.time.value = time;
    const a = actor('minion');
    a.apply(obj('minion', { golden: true }));
    const at = glintAt(time, 7) as number;
    expect(place(shown(a, '/FX_Glint1')).x).toBeCloseTo(at);
    expect((uniform(shown(a, '/FX_Glint1'), 'tint2') as THREE.Vector4).x).toBeCloseTo(at / 2);
    a.apply(obj('minion', { golden: false }));
    expect(shown(a, '/FX_Glint1')).toBeUndefined();
    a.dispose();
  });
});

describe('rows 94 and 117: the armor of a hero', () => {
  const hero = (armor: number, ms: number): Obj => obj('hero', { armor, armorTurn: ms / (armor > 0 ? DETAIL_MS.armor.on : DETAIL_MS.armor.off) });

  it('comes: the halves unfold under a star, then a seam flares', () => {
    const a = actor('hero');
    a.apply(hero(5, 300));
    expect(new THREE.Vector3().setFromMatrixScale(shown(a, '/Armor_L_mesh')?.matrix ?? new THREE.Matrix4()).y).toBeCloseTo(0.5);
    expect(shown(a, '/FX_FlareStar_Quad')).toBeDefined();
    expect(shown(a, '/FX_FlareVertical_Quad')).toBeUndefined();
    a.apply(hero(5, 600));
    expect(shown(a, '/FX_FlareStar_Quad')).toBeUndefined();
    expect((uniform(shown(a, '/FX_FlareVertical_Quad'), 'tint2') as THREE.Vector4).x).toBeCloseTo(0.4);
    a.apply(obj('hero', { armor: 5 }));
    expect(shown(a, '/FX_FlareVertical_Quad')).toBeUndefined();
    expect(place(shown(a, '/Armor_L_mesh')).x).toBeCloseTo(0.177746);
    a.dispose();
  });

  it('goes: the shield shakes for 0.3 s, splits and fades', () => {
    const out: [number, number, number] = [0, 0, 0];
    shakeAt(0.1, out);
    expect(Math.max(...out.map(Math.abs))).toBeGreaterThan(0);
    expect(Math.max(...out.map(Math.abs))).toBeLessThanOrEqual(0.1);
    const a = actor('hero');
    a.apply(hero(0, 100));
    expect(place(shown(a, '/Armor_L_mesh')).x).toBeCloseTo(0.177746 + out[0]);
    expect(shown(a, '/Armor_Broken_R_mesh')).toBeUndefined();
    a.apply(hero(0, 400));
    expect(shown(a, '/Armor_L_mesh')).toBeUndefined();
    expect(place(shown(a, '/Armor_Broken_R_mesh')).x).toBeCloseTo(-0.1);
    a.apply(hero(0, 800 + 1000 / 6));
    expect((uniform(shown(a, '/Armor_Broken_R_mesh'), 'tint') as THREE.Vector4).w).toBeCloseTo(0.5);
    a.apply(obj('hero', { armor: 0 }));
    expect(shown(a, '/Armor_Broken_R_mesh')).toBeUndefined();
    a.dispose();
  });
});

describe('the clips of the changes', () => {
  it('are asked for by what the replay shows, an Animator by its own name, two of one name told apart', async () => {
    expect(detailClipFiles(new Set(['minion', 'taunt', 'tauntGolden', 'reborn']))).toEqual(['spells.taunt', 'spells.reborn|Card_Play_Ally_Reborn/GameObjectContainer']);
    const files: Record<string, unknown> = {
      'http://host/pack/scene/clips/index.json': { instances: { a: { file: 'scene/clips/a.json' } }, animators: { 'b|B/C': { file: 'scene/clips/b.json' } } },
      'http://host/pack/scene/clips/a.json': { clips: { 'ArmorShield.1': CLIPS[DETAIL_CLIPS.armorSplit], 'ArmorShield.2': CLIPS[DETAIL_CLIPS.armor] } },
      'http://host/pack/scene/clips/b.json': { clips: { 'FX_Reborn_Idle.1': CLIPS[DETAIL_CLIPS.rebornIdle] } },
    };
    const into = new Map<string, Clip>();
    await loadInstanceClips({ scene: { clipFiles: { file: 'scene/clips/index.json' } } }, 'http://host/pack/', ['a', 'b|B/C', 'none'], into, (url) => Promise.resolve(files[url]));
    expect(into.get(DETAIL_CLIPS.armor)?.length).toBe(1.133);
    expect(into.get(DETAIL_CLIPS.armorSplit)?.length).toBe(0.233);
    expect(into.get(DETAIL_CLIPS.rebornIdle)?.length).toBe(7);
  });
});

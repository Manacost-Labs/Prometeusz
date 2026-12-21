import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { armorShift, sectionKit, type FsmDoc, type SecInstance, type SecScene } from '../src/render/section.ts';

// A synthetic `scene` section in P2b's format (docs/assets.md "scene"): one triangle mesh, two materials.
const TRIANGLE = (() => {
  const pos = new Float32Array([0, 0, 0, 1, 0, 0, 0, 0, 1]);
  const idx = new Uint32Array([0, 1, 2]);
  const buf = new ArrayBuffer(pos.byteLength + idx.byteLength);
  new Float32Array(buf, 0, 9).set(pos);
  new Uint32Array(buf, pos.byteLength, 3).set(idx);
  return buf;
})();

const I = { p: [0, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1] };
const node = (path: string, t: number, mats: (string | null)[], visible = true): SecInstance['nodes'][number] => ({
  path, t, mesh: 'tri', mats, m: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], visible,
});

function splatSpell(prefab: string, text: string, scale: number): SecInstance {
  return {
    transforms: [
      { path: prefab, parent: -1, p: [-0.076654, 0.36, 0.26], r: [0, 0, 0, 1], s: [scale, scale, scale] },
      { path: `${prefab}/BloodSplat_mesh`, parent: 0, p: [0.063, 0, -0.277], r: [0, 1, 0, 0], s: [14.487, 14.487, 14.487] },
      { path: `${prefab}/HealSplat_mesh`, parent: 0, ...I },
      { path: `${prefab}/${text}`, parent: 0, p: [0.065086, 0.015753, -0.181393], r: [0.701323, -0.090252, 0.090252, 0.701323], s: [1.027027, 1.027027, 1.027027] },
    ],
    nodes: [node(`${prefab}/BloodSplat_mesh`, 1, ['frame'], false), node(`${prefab}/HealSplat_mesh`, 2, ['frame'], false)],
    behaviours: [
      { path: prefab, class: 'DamageSplatSpell' },
      { path: `${prefab}/${text}`, class: 'UberText', fields: { m_FontSize: 70, m_CharacterSize: 7.79, m_Width: 1, m_Height: 1, m_ResizeToFit: 1 } },
    ],
  };
}

const SCENE: SecScene = {
  boards: {
    tavern: { transforms: [{ path: 'Board', parent: -1, ...I, p: [-8, 0, -5] }], nodes: [node('Board', 0, ['frame'])] },
    combat: { transforms: [{ path: 'Board', parent: -1, ...I }], nodes: [node('Board', 0, ['frame'])] },
  },
  actors: {
    minion: {
      transforms: [
        { path: 'Card_Play_Ally', parent: -1, ...I, p: [5, 5, 5] },
        { path: 'Card_Play_Ally/RootObject/Card_InPlay_Ally/Mesh', parent: 0, ...I, p: [0, 0, -0.03] },
        { path: 'Card_Play_Ally/RootObject/AttackObject/AttackUberText', parent: 0, ...I, p: [-0.42, 0.3, -0.54] },
        { path: 'Card_Play_Ally/RootObject/Highlight', parent: 0, ...I },
      ],
      nodes: [node('Card_Play_Ally/RootObject/Card_InPlay_Ally/Mesh', 1, ['portrait', 'frame']), node('Card_Play_Ally/RootObject/Highlight', 3, ['frame'], false)],
      behaviours: [{ path: 'Card_Play_Ally', class: 'Actor', fields: { m_portraitMesh: { node: 'Card_Play_Ally/RootObject/Card_InPlay_Ally/Mesh' }, m_portraitMatIdx: 0 } }],
    },
    hero: {
      transforms: [{ path: 'Card_Play_Bacon_Hero', parent: -1, ...I }, { path: 'Card_Play_Bacon_Hero/RootObject/Mesh', parent: 0, ...I, p: [0, 0.2, 0] }],
      nodes: [node('Card_Play_Bacon_Hero/RootObject/Mesh', 1, ['portrait'])],
    },
    'hero.frame': {
      transforms: [{ path: 'Bacon_HeroFrame_Default', parent: -1, ...I, p: [9, 9, 9] }, { path: 'Bacon_HeroFrame_Default/GenFX_Portrait_Hero', parent: 0, ...I }],
      nodes: [node('Bacon_HeroFrame_Default/GenFX_Portrait_Hero', 1, ['frame'])],
      attach: { actor: 'hero', node: '*/Mesh', offset: [0, 0.1, 0] },
    },
  },
  spells: {
    taunt: {
      transforms: [
        { path: 'Card_Play_Ally_Taunt', parent: -1, ...I, p: [0, 0.05, 0] },
        { path: 'Card_Play_Ally_Taunt/GameObjectContainer/Taunt_Shield_mesh', parent: 0, ...I, s: [0.1, 0.1, 0.1] },
      ],
      nodes: [node('Card_Play_Ally_Taunt/GameObjectContainer/Taunt_Shield_mesh', 1, ['frame'], false)],
      fsm: ['taunt'],
    },
    // `Card_Play_Ally_DamageSplat` as 37.2 has it: the root off the actor's origin, the star (hidden: the code shows it)
    // and the number's UberText tilted 14.67° in its plane and stood flat.
    damage: splatSpell('Card_Play_Ally_DamageSplat', 'DamageText', 1),
    'hero.damage': splatSpell('Card_Play_BG_Hero_DamageSplat', 'SplatText', 0.877193),
  },
  meshes: [{ id: 'tri', vcount: 3, sub: [[36, 3]], pos: [0, 3], file: 'scene/mesh/tri.bin' }],
  materials: [
    { id: 'portrait', name: 'GenFX_Card_InPlay-AllyPortrait InPlay', shader: 'Custom/Card/Unlit_Desaturate_2Texture2uv', queue: -1, tex: {}, floats: {}, colors: {} },
    { id: 'frame', name: 'Frame', shader: 'Custom/Card/UnlitTexture', queue: -1, tex: { _MainTex: { tex: 'ft', scale: [1, 1], offset: [0, 0] } }, floats: {}, colors: {} },
  ],
  textures: [{ id: 'ft', wrap: [1, 0], file: 'scene/tex/ft.webp' }],
};

const FSM: FsmDoc = {
  fsms: {
    taunt: {
      states: [{
        name: 'Birth',
        actions: [
          { action: 'SetScale', enabled: true, params: { gameObject: { node: 'Card_Play_Ally_Taunt/GameObjectContainer/Taunt_Shield_mesh' } } },
          { action: 'iTweenScaleTo', enabled: true, params: { gameObject: { node: 'Card_Play_Ally_Taunt/GameObjectContainer/Taunt_Shield_mesh' }, vectorScale: [0.9776, 0.9776, 0.9776] } },
          { action: 'SetVisibility', enabled: true, params: { gameObject: { node: 'Card_Play_Ally_Taunt/GameObjectContainer/Taunt_Shield_mesh' }, visible: true } },
        ],
      }],
    },
  },
};

const position = (m: THREE.Matrix4): number[] => new THREE.Vector3().setFromMatrixPosition(m).toArray().map((v) => +v.toFixed(4));
const scale = (m: THREE.Matrix4): number => +new THREE.Vector3().setFromMatrixScale(m).x.toFixed(4);

describe('the pack scene section (P2b)', async () => {
  const requested: string[] = [];
  const kit = await sectionKit(SCENE, FSM, 'http://localhost/replay-assets/b/', (url) => {
    requested.push(url);
    return Promise.resolve(TRIANGLE.slice(0));
  });

  it('reads meshes and textures by their file in the pack', () => {
    expect(requested).toEqual(['http://localhost/replay-assets/b/scene/mesh/tri.bin']);
    const frame = kit.boards.tavern[0]?.mats[0];
    expect(frame?.tex._MainTex?.url).toBe('http://localhost/replay-assets/b/scene/tex/ft.webp');
    expect(frame?.tex._MainTex?.clamp).toEqual([true, false]);
  });

  it('boards keep their world transform; actor roots are not applied', () => {
    expect(position(kit.boards.tavern[0]?.matrix ?? new THREE.Matrix4())).toEqual([-8, 0, -5]);
    const mesh = kit.templates.minion?.parts[0];
    expect(position(mesh?.matrix ?? new THREE.Matrix4())).toEqual([0, 0, -0.03]);
  });

  it('the portrait slot comes from Actor.m_portraitMesh / m_portraitMatIdx; hidden nodes stay out', () => {
    expect(kit.templates.minion?.parts.map((p) => [p.name, p.portrait])).toEqual([['Card_Play_Ally/RootObject/Card_InPlay_Ally/Mesh', 0]]);
    expect(position(kit.templates.minion?.anchors.AttackUberText ?? new THREE.Matrix4())).toEqual([-0.42, 0.3, -0.54]);
  });

  it('draws only the trinket and its own shadow, never another medallion or a shadow alone', async () => {
    const path = 'Banner/BaconTrinketMedalion/RootObject/Trinket_UI_Models/Trinket_Medallion';
    const face = path + '/Trinket_Medallion_Mesh';
    const shadow = path + '/Trinket_Medallion_Shadow_Mesh';
    const deity = 'Banner/DeityMedallion/Deity_Medallion/Trinket_Medallion_Shadow_Mesh';
    const load = async (portrait: string | null) => {
      const banner: SecInstance = {
        transforms: [
          { path: 'Banner', parent: -1, ...I }, { path, parent: 0, ...I },
          { path: face, parent: 1, ...I }, { path: shadow, parent: 1, ...I },
          { path: deity, parent: 0, ...I, p: [3.5, 0, -1.1] },
        ],
        nodes: [node(face, 2, ['frame', portrait], false), node(shadow, 3, ['frame'], false), node(deity, 4, ['frame'], false)],
      };
      const scene = { ...SCENE, actors: { 'hero.choice.banner': banner } };
      const result = await sectionKit(scene, FSM, 'http://localhost/b/', () => Promise.resolve(TRIANGLE.slice(0)), ['trinket']);
      return result.templates.trinket?.parts.map(p => [p.name, p.portrait]);
    };
    expect(await load('portrait')).toEqual([[face, 1], [shadow, null]]);
    expect(await load(null)).toBeUndefined();
  });

  it('a frame hangs under its actor node with the offset of attach', () => {
    const frame = kit.templates.hero?.parts.find((p) => p.name.endsWith('GenFX_Portrait_Hero'));
    expect(position(frame?.matrix ?? new THREE.Matrix4())).toEqual([0, 0.3, 0]);
  });

  it("a damage splat: its star relative to the prefab root, the root as saved, the number's UberText by its fields", () => {
    for (const [name, s] of [['splat', 1], ['heroSplat', 0.877193]] as const) {
      const t = kit.templates[name];
      expect(t?.parts.map((p) => p.name.split('/').pop())).toEqual(['BloodSplat_mesh']);
      expect(position(t?.parts[0]?.matrix ?? new THREE.Matrix4())).toEqual([0.063, 0, -0.277]);
      expect(position(t?.root ?? new THREE.Matrix4())).toEqual([-0.0767, 0.36, 0.26]);
      expect(scale(t?.root ?? new THREE.Matrix4())).toBeCloseTo(s, 3);
      // One em: m_FontSize 70 x m_CharacterSize 7.79 x the pipeline's emScale 0.001.
      expect(t?.label?.em).toBeCloseTo(0.5453, 6);
      expect([t?.label?.box, t?.label?.fit]).toEqual([[1, 1], true]);
      const at = t?.label?.at ?? new THREE.Matrix4();
      expect(position(at)).toEqual([0.0651, 0.0158, -0.1814]);
      expect(scale(at)).toBe(1.027);
    }
  });

  it('a spell keeps its prefab root and takes the idle pose of its FSM birth state', () => {
    const shield = kit.templates.taunt?.parts[0];
    expect(shield?.name).toBe('Card_Play_Ally_Taunt/GameObjectContainer/Taunt_Shield_mesh');
    expect(position(shield?.matrix ?? new THREE.Matrix4())).toEqual([0, 0.05, 0]);
    expect(scale(shield?.matrix ?? new THREE.Matrix4())).toBe(0.9776);
  });
});

describe('the combat table in its combat pose (gaps.md B8, S1)', async () => {
  const corner = (c: string, extra: SecInstance['transforms'] = []): SecInstance['transforms'] => [
    { path: `Default_C_Board/Corners/${c}_Corner`, parent: 0, ...I, p: [-3, -0.07, -1.97] },
    { path: `Default_C_Board/Corners/${c}_Corner/${c}_ShopPhase`, parent: 1, ...I, p: [2.83, 0, 2] },
    // The prefab keeps the combat half turned over under the table.
    { path: `Default_C_Board/Corners/${c}_Corner/${c}_CombatPhase`, parent: 1, ...I, p: [2.83, 0, -2], r: [-1, 0, 0, 0] },
    ...extra,
  ];
  const board: SecInstance = {
    transforms: [
      { path: 'Default_C_Board/Corners', parent: -1, ...I },
      ...corner('TL', [{ path: 'Default_C_Board/Corners/TL_Corner/TL_CombatPhase/Root', parent: 3, ...I, p: [0, 0.4, 0], s: [1, 0.1, 1] }]),
    ],
    nodes: [
      node('Default_C_Board/Corners/TL_Corner/TL_ShopPhase', 2, ['frame'], false),
      node('Default_C_Board/Corners/TL_Corner/TL_CombatPhase/Root', 4, ['frame']),
    ],
  };
  const kit = await sectionKit({ ...SCENE, boards: { ...SCENE.boards, combat: board } }, FSM, 'http://localhost/replay-assets/b/', () => Promise.resolve(TRIANGLE));

  it('the corner is turned over: its combat half stands where the tavern half was, face up; the prefab scale stays', () => {
    const part = kit.boards.combat.find((p) => p.name.endsWith('TL_CombatPhase/Root'));
    const m = part?.matrix ?? new THREE.Matrix4();
    // Corner (-3, -0.07, -1.97) + its combat half (2.83, 0, 2 after the turn) + the root (0, 0.4, 0) above it.
    expect(position(m)).toEqual([-0.17, 0.33, 0.03]);
    const up = new THREE.Vector3(0, 1, 0).transformDirection(m);
    expect(up.y).toBeCloseTo(1, 6);
    // The PC client keeps the prefab's scale y 0.1 of the TL root (the board's FSM squashes it on phones only).
    expect(+new THREE.Vector3().setFromMatrixScale(m).y.toFixed(4)).toBe(0.1);
  });

  it('the tavern table is left as the prefab has it', () => {
    expect(kit.boards.tavern.map((p) => position(p.matrix))).toEqual([[-8, 0, -5]]);
  });

  it("with the corners' Animators in the pack (P2d), the pose their FlipToCombat state ends in, each node's own scale kept", async () => {
    const animated: SecInstance = {
      ...board,
      nodes: [...board.nodes, node('Default_C_Board/Corners/TL_Corner/TL_CombatPhase/Root/Extra', 4, ['frame'])],
      animators: [{
        path: 'Default_C_Board/Corners/TL_Corner',
        layers: [{ states: [
          { name: 'Bacon_TL_Shop_Entry', pose: null },
          { name: 'Bacon_TL_FlipToCombat', pose: {
            'Default_C_Board/Corners/TL_Corner': { p: [-3, 2, -1.97], r: [-1, 0, 0, 0] },
            'Default_C_Board/Corners/TL_Corner/TL_CombatPhase/Root': { s: [1, 0.5, 1] },
            'Default_C_Board/Corners/TL_Corner/TL_CombatPhase/Root/Extra': { active: false },
          } },
        ] }],
      }],
    };
    const k = await sectionKit({ ...SCENE, boards: { ...SCENE.boards, combat: animated } }, FSM, 'http://localhost/replay-assets/b/', () => Promise.resolve(TRIANGLE));
    // The corner rig of the screens draws such a corner (it turns by its clips): the still table leaves it out.
    expect(k.boards.combat.some((p) => p.name.includes('/TL_Corner/'))).toBe(false);
    const rig = k.screens?.corners[0];
    const end = rig?.ends.combat;
    const root = rig?.nodes.find((n) => n.part.name.endsWith('TL_CombatPhase/Root'));
    if (!rig || !end || !root) throw new Error('no corner rig');
    const local = new THREE.Matrix4().compose(new THREE.Vector3(...end.p), new THREE.Quaternion(...end.r), new THREE.Vector3(...rig.rest.s));
    const m = rig.parent.clone().multiply(local).multiply(root.rel);
    expect(position(m)).toEqual([-0.17, 2.4, 0.03]);
    // docs/assets.md "Animators": p, r and active from the pose, the node keeps its own s (TL root y 0.1 on PC).
    expect(+new THREE.Vector3().setFromMatrixScale(m).y.toFixed(4)).toBe(0.1);
    expect(rig.nodes.some((n) => n.part.name.endsWith('/Extra'))).toBe(false);
  });
});

describe("the sockets' back plates the combat table borrows from the tavern (P4i, QA P4i Q1, review P4i m1)", async () => {
  const tavern: SecInstance = {
    transforms: [{ path: 'Board', parent: -1, ...I }],
    nodes: [node('Board', 0, ['frame']), node('Board/HeroBackPlate_opponent', 0, ['frame']), node('Board/HeroBackPlate_player', 0, ['frame'])],
  };
  const kit = await sectionKit({ ...SCENE, boards: { ...SCENE.boards, tavern } }, FSM, 'http://localhost/replay-assets/b/', () => Promise.resolve(TRIANGLE));

  it('drawn as decals after the combat table, each named by the side of its socket', () => {
    const plates = kit.boards.combat.filter((p) => p.name.includes('HeroBackPlate_'));
    expect(plates.map((p) => [p.name, p.socket, p.decal, p.order])).toEqual([
      ['Board/HeroBackPlate_opponent', 'O', true, 999], ['Board/HeroBackPlate_player', 'L', true, 999],
    ]);
    // The combat's own table is no socket.
    expect(kit.boards.combat.filter((p) => !p.name.includes('HeroBackPlate_')).every((p) => p.socket === undefined && p.decal !== true)).toBe(true);
  });
});

describe('the tier flag of Card_Play_Ally (gaps.md S7, B3)', async () => {
  const minion = SCENE.actors.minion as SecInstance;
  const withFlag: SecInstance = {
    ...minion,
    transforms: [
      ...minion.transforms,
      { path: 'Card_Play_Ally/TierShield', parent: 0, ...I, p: [0, 0.33, 1.28] },
      { path: 'Card_Play_Ally/TierShield/Root/Bacon_TechLevel_Shield', parent: 4, ...I, p: [0.04, 0, -0.31] },
      { path: 'Card_Play_Ally/TierShield/Root/Stars/Lv2/Bacon_TechLevel_Star (2)', parent: 4, ...I, p: [0.1, 0.05, -0.2] },
    ],
    nodes: [
      ...minion.nodes,
      node('Card_Play_Ally/TierShield/Root/Bacon_TechLevel_Shield', 5, ['frame'], false),
      node('Card_Play_Ally/TierShield/Root/Stars/Lv2/Bacon_TechLevel_Star (2)', 6, ['frame'], false),
    ],
  };
  const kit = await sectionKit({ ...SCENE, actors: { ...SCENE.actors, minion: withFlag } }, FSM, 'http://localhost/replay-assets/b/', () => Promise.resolve(TRIANGLE));

  it('the hidden flag becomes a template around the shield center; the minion keeps it out of its own parts', () => {
    const flag = kit.templates.tierShield;
    expect(flag?.parts.map((p) => [p.name.slice(p.name.lastIndexOf('/') + 1), position(p.matrix)])).toEqual([
      ['Bacon_TechLevel_Shield', [0, 0, 0]],
      ['Bacon_TechLevel_Star (2)', [0.06, 0.05, 0.11]],
    ]);
    expect(position(flag?.anchors.TierShield ?? new THREE.Matrix4())).toEqual([0.04, 0.33, 0.97]);
    expect(kit.templates.minion?.parts.some((p) => p.name.includes('TierShield'))).toBe(false);
  });
});

describe('only the meshes of what is built are downloaded (review P2d m6)', async () => {
  // The hero has a mesh of its own: asked for only when the hero is built.
  const scene: SecScene = {
    ...SCENE,
    actors: {
      ...SCENE.actors,
      hero: { ...(SCENE.actors.hero as SecInstance), nodes: [{ ...(SCENE.actors.hero as SecInstance).nodes[0] as SecInstance['nodes'][number], mesh: 'tri2' }] },
    },
    meshes: [...SCENE.meshes, { id: 'tri2', vcount: 3, sub: [[36, 3]], pos: [0, 3], file: 'scene/mesh/tri2.bin' }],
  };
  const asked: string[] = [];
  const kit = await sectionKit(scene, FSM, 'http://localhost/replay-assets/b/', (url) => { asked.push(url); return Promise.resolve(TRIANGLE.slice(0)); }, ['minion']);

  it('a kit for the minion alone: the boards and the minion, not the hero', () => {
    expect(asked).toEqual(['http://localhost/replay-assets/b/scene/mesh/tri.bin']);
    expect(kit.templates.minion).toBeDefined();
    expect(kit.templates.hero).toBeUndefined();
  });

  it('ensure builds the hero later, downloading its mesh once', async () => {
    await kit.ensure(['hero', 'hero']);
    await kit.ensure(['hero']);
    expect(asked).toEqual(['http://localhost/replay-assets/b/scene/mesh/tri.bin', 'http://localhost/replay-assets/b/scene/mesh/tri2.bin']);
    expect(kit.templates.hero?.parts).toHaveLength(2);
  });
});

describe("the armor shield's place by the client's bone (`TransformOverride`)", () => {
  const xyz = (x: number, y: number, z: number) => ({ x, y, z });
  const bone = 'Hero/RootObject/ArmorSpellBone';
  const hero = (category: number[]): SecInstance => ({
    transforms: [{ path: 'Hero', parent: -1, ...I, s: [1.11, 1.11, 1.11] }, { path: 'Hero/RootObject', parent: 0, ...I }, { path: bone, parent: 1, ...I }],
    nodes: [],
    behaviours: [{
      path: bone, class: 'TransformOverride',
      fields: { m_screenCategory: category, m_localPosition: [xyz(0.7, 0.37, -0.2), xyz(0.77, 0.5, 0.1)], m_localScale: [xyz(0.9, 0.9, 0.9), xyz(1, 1, 1)] },
    }],
  });
  const scene = (h: SecInstance): SecScene => ({
    ...SCENE, actors: { ...SCENE.actors, 'std.hero': h },
    spells: { ...SCENE.spells, 'hero.armor': { transforms: [{ path: 'Hero_Armor', parent: -1, r: [0, 0, 0, 1], p: [0.8, 0.4, -0.25], s: [0.97, 0.97, 0.97] }], nodes: [] } },
  });

  it("puts the shield's root on the PC's bone or the phone's, in the units of the hero's parts", () => {
    const at = (phone: boolean) => {
      const root = new THREE.Matrix4().compose(new THREE.Vector3(0.8, 0.4, -0.25), new THREE.Quaternion(), new THREE.Vector3(0.97, 0.97, 0.97));
      const m = armorShift(scene(hero([4, 1])), 'std.hero', phone)?.multiply(root) ?? new THREE.Matrix4();
      return [...new THREE.Vector3().setFromMatrixPosition(m).toArray(), new THREE.Vector3().setFromMatrixScale(m).x].map((v) => Math.round(v * 1e6) / 1e6);
    };
    expect(at(false)).toEqual([0.7, 0.37, -0.2, 0.9]);
    expect(at(true)).toEqual([0.77, 0.5, 0.1, 1]);
  });

  it('leaves the shield without the data', () => {
    expect(armorShift(SCENE, 'std.hero', true)).toBeNull();
    expect(armorShift(scene(hero([4])), 'std.hero', true)).toBeNull();
    expect(armorShift(null, 'std.hero', false)).toBeNull();
  });
});

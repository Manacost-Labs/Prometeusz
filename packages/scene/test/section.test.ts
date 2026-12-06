import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { sectionKit, type FsmDoc, type SecInstance, type SecScene } from '../src/render/section.ts';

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

  it('a frame hangs under its actor node with the offset of attach', () => {
    const frame = kit.templates.hero?.parts.find((p) => p.name.endsWith('GenFX_Portrait_Hero'));
    expect(position(frame?.matrix ?? new THREE.Matrix4())).toEqual([0, 0.3, 0]);
  });

  it('a spell keeps its prefab root and takes the idle pose of its FSM birth state', () => {
    const shield = kit.templates.taunt?.parts[0];
    expect(shield?.name).toBe('Card_Play_Ally_Taunt/GameObjectContainer/Taunt_Shield_mesh');
    expect(position(shield?.matrix ?? new THREE.Matrix4())).toEqual([0, 0.05, 0]);
    expect(scale(shield?.matrix ?? new THREE.Matrix4())).toBe(0.9776);
  });
});

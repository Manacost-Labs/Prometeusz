// The standard table itself (docs/visual-audit.md 7, 10, 12, 13, 16): what of the client's board is drawn, the hay's
// cutout, the opponent's mana counter, the mulligan's row, the end's veil and the end turn button's word.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { stdActor } from '../src/constructed/actors.ts';
import { STD } from '../src/constructed/layout.ts';
import { STD_KEYS } from '../src/constructed/standard.ts';
import type { ActorContext } from '../src/render/actors.ts';
import { Digits } from '../src/render/numbers.ts';
import { blank } from '../src/snapshot.ts';
import { makeMaterial, type MatDef } from '../src/render/materials.ts';
import { sectionKit, type SecInstance, type SecScene } from '../src/render/section.ts';

const TRIANGLE = (() => {
  const buf = new ArrayBuffer(48);
  new Float32Array(buf, 0, 9).set([0, 0, 0, 1, 0, 0, 0, 0, 1]);
  new Uint32Array(buf, 36, 3).set([0, 1, 2]);
  return buf;
})();

const board = (nodes: readonly (readonly [string, boolean])[]): SecInstance => ({
  transforms: nodes.map(([path]) => ({ path, parent: -1, p: [0, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1] })),
  nodes: nodes.map(([path, visible], t) => ({ path, t, mesh: 'tri', mats: ['plain'], m: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], visible })),
});

describe('the board of the standard table', () => {
  it('draws the board\'s own play surface, not WeaponSocketMgr\'s nor the gryphon', async () => {
    const scene: SecScene = {
      boards: {
        tavern: board([['Board', true]]), combat: board([['Board', true]]),
        standard: board([
          ['STW/Board_STW/STW_PlaySurfaceProjected/PlaySurface1', true],
          ['STW/Board_STW/STW_GryphonTowerProjected/Hay_Mesh', true],
          ['STW/Board_STW/STW_Gryphon_Animated/gryphon_mesh', true],
          ['BoardStandardGame/WeaponSocketMgr/PlaySurface_WepNone', false],
          ['BoardStandardGame/WeaponSocketMgr/PlaySurface_WepBoth', false],
        ]),
      },
      actors: {}, spells: {},
      meshes: [{ id: 'tri', vcount: 3, sub: [[36, 3]], pos: [0, 3], file: 'scene/mesh/tri.bin' }],
      materials: [{ id: 'plain', name: 'Plain', shader: 'Hero/Diffuse/Diffuse', queue: -1, tex: {}, floats: {}, colors: {} }],
      textures: [],
    };
    const kit = await sectionKit(scene, { fsms: {} }, 'http://localhost/replay-assets/b/', () => Promise.resolve(TRIANGLE.slice(0)), ['std:board']);
    expect(kit.templates['std:board']?.parts.map((p) => p.name)).toEqual([
      'STW/Board_STW/STW_PlaySurfaceProjected/PlaySurface1', 'STW/Board_STW/STW_GryphonTowerProjected/Hay_Mesh',
    ]);
  });

  it('cuts the hay by its alpha below _Cutoff, blended and writing depth as its shader does', () => {
    const def: MatDef = {
      name: 'STW_GriffenTowerMaskedProj_D 1', shader: 'Hero/Diffuse/Diffuse_Cutout', queue: -1,
      tex: { _MainTex: { url: 'hay', scale: [1, 1], offset: [0, 0], clamp: [false, false] } }, floats: { _Cutoff: 0.6343 }, colors: { _Color: [0.83, 0.83, 0.83, 1] },
    };
    const mat = makeMaterial(def, () => new THREE.Texture());
    expect(mat.uniforms.cutoff?.value).toBe(0.6343);
    expect(mat.fragmentShader).toContain('discard');
    expect([mat.transparent, mat.depthWrite, mat.blendSrc, mat.blendDst]).toEqual([true, true, THREE.OneFactor, THREE.OneMinusSrcAlphaFactor]);
    mat.dispose();
  });
});

/** A context whose kit has one plain part for each named template. */
function context(names: readonly string[]): ActorContext {
  const tex = new THREE.Texture();
  const def: MatDef = { name: 'Plain', shader: 'Hero/Diffuse/Diffuse', queue: -1, tex: {}, floats: {}, colors: {} };
  const part = (name: string) => ({ name: `Root/${name}`, geometry: new THREE.PlaneGeometry(1, 1), matrix: new THREE.Matrix4(), mats: [def], portrait: null, order: 0 });
  return {
    kit: { boards: { tavern: [], combat: [] }, templates: Object.fromEntries(names.map((n) => [n, { parts: [part(n)], anchors: {} }])), ensure: () => Promise.resolve() },
    tex: () => tex, digits: new Digits({ lineHeight: 80, base: 64, scaleW: 64, scaleH: 64, glyphs: new Map() }, tex), lang: 'ru', partnerWord: '',
    art: () => tex, render: () => tex, image: () => null, goldenOf: (id) => id,
  };
}

const named = (root: THREE.Object3D, name: string): THREE.Mesh[] => {
  const out: THREE.Mesh[] = [];
  root.traverseVisible((ob) => { if (ob instanceof THREE.Mesh && ob.name.endsWith(name)) out.push(ob as THREE.Mesh); });
  return out;
};

describe('the mana of both sides', () => {
  const rack = (side: 'L' | 'O'): number => {
    const actor = stdActor('mana', context(['std:mana', 'std:manaLock']));
    const at = side === 'L' ? STD.mana.first : STD.manaCounter.O;
    actor?.apply({ ...blank(STD_KEYS.mana(side), 'mana', at, STD.mana.scale), side, attack: 4, health: 10, armor: 2, tier: 1, look: '0' });
    const n = actor ? named(actor.root, 'std:mana').length : -1;
    actor?.dispose();
    return n;
  };

  it('our ten crystals; the opponent\'s number alone, as the client\'s one ManaCrystalMgr', () => {
    expect(rack('L')).toBe(10);
    expect(rack('O')).toBe(0);
  });
});

// The standard table itself (docs/visual-audit.md 7, 10, 12, 13, 16): what of the client's board is drawn, the hay's
// cutout, the opponent's mana counter, the mulligan's row, the end's veil and the end turn button's word.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { buttonWord, stdActor } from '../src/constructed/actors.ts';
import { STD, STD_BANNER, STD_CARD_W, STD_MULLIGAN_SCALE, stdMulligan } from '../src/constructed/layout.ts';
import { project } from '../src/layout.ts';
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

describe('the screens over a dark table', () => {
  /** The veil of a screen: its height in the world and its strength, as the screen pops up at `alpha`. */
  const veil = (key: string, look: string, alpha: number): { y: number; opacity: number; name: string } | null => {
    const actor = stdActor('cnScreen', context(['std:victory', 'std:defeat', 'std:hero', 'std:banner', 'std:turn']));
    if (!actor) return null;
    actor.apply({ ...blank(key, 'cnScreen', [1, 2, 3], 0.9), look, alpha, pop: 0.5 });
    actor.root.updateMatrixWorld(true);
    let out: ReturnType<typeof veil> = null;
    actor.root.traverse((ob) => {
      if (!(ob instanceof THREE.Mesh) || !ob.name.startsWith('veil:')) return;
      const mat = ob.material as THREE.ShaderMaterial;
      out = { y: new THREE.Vector3().setFromMatrixPosition(ob.matrixWorld).y, opacity: mat.uniforms.opacity?.value as number, name: ob.name };
    });
    actor.dispose();
    return out;
  };

  it('the end screens grey the table, the mulligan darkens it, Your Turn leaves it', () => {
    for (const look of ['victory', 'defeat']) {
      const v = veil(STD_KEYS.end, look, 1);
      expect(v?.name).toBe('veil:grey');
      expect(v?.y).toBeCloseTo(STD.veil[1], 6);
      expect(v?.opacity).toBeCloseTo(0.75, 6);
    }
    expect(veil(STD_KEYS.end, 'victory', 0.5)?.opacity).toBeCloseTo(0.375, 6);
    expect(veil(STD_KEYS.banner, '', 1)?.name).toBe('veil:dim');
    expect(veil(STD_KEYS.yourTurn, '', 1)).toBeNull();
  });

  it('the row and the banner stand over the veil; the banner where the client\'s bone is seen', () => {
    expect(stdMulligan(0, 4)[1]).toBeGreaterThan(STD.veil[1]);
    expect(STD_BANNER.at[1]).toBeGreaterThan(STD.veil[1]);
    const [x, y] = project(STD_BANNER.at, 1920, 1080), [bx, by] = project(STD.banner, 1920, 1080);
    expect(x).toBeCloseTo(bx, 3);
    expect(y).toBeCloseTo(by, 3);
  });

  it('the mulligan\'s cards stay in StartingHandZone, apart, the last one and its X clear of the end turn button', () => {
    const px = (at: readonly [number, number, number], dx: number): number => project([at[0] + dx, at[1], at[2]], 1920, 1080)[0];
    const half = (STD_CARD_W * STD_MULLIGAN_SCALE) / 2;
    const button = px(STD.endTurn, -0.85);
    for (const n of [3, 4]) {
      const row = Array.from({ length: n }, (_, i) => stdMulligan(i, n));
      row.slice(1).forEach((at, i) => { expect(px(at, -half)).toBeGreaterThan(px(row[i] ?? at, half) - 20); });
      const last = row[n - 1] ?? [0, 0, 0];
      expect(px(last, half)).toBeLessThan(1405 + 10);
      expect(px(last, 0.5 * STD_MULLIGAN_SCALE + 0.4)).toBeLessThan(button);
      expect(px(row[0] ?? last, -half)).toBeGreaterThan(530 - 10);
    }
  });
});

describe('the end turn button\'s words', () => {
  it('lie on their face, in its middle, with a margin on both sides', () => {
    const node = (s: number, y: number): THREE.Matrix4 => new THREE.Matrix4().makeScale(s, s, s).setPosition(0.0139, y, 0.007);
    for (const [side, width, m] of [['Mine', 1, node(1.195, 0.1402)], ['Theirs', 1.06, node(1.2557, -0.1699)]] as const) {
      const at = buttonWord(m, side) ?? new THREE.Matrix4();
      const word = width * new THREE.Vector3().setFromMatrixScale(at).x;
      const p = new THREE.Vector3().setFromMatrixPosition(at), was = new THREE.Vector3().setFromMatrixPosition(m);
      expect(word).toBeCloseTo(0.84 * 1.302, 3);
      expect(Math.abs(p.x)).toBeLessThan(0.01);
      expect(p.y).toBeLessThan(was.y);
      expect(p.z).toBeCloseTo(was.z, 6);
    }
    expect(buttonWord(undefined, 'Mine')).toBeUndefined();
  });
});

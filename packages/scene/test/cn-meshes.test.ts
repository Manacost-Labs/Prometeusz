// The meshes of a Constructed game's effects (docs/fidelity.md, session 4): what the rigs pose and the materials show.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CN_MESH_EFFECTS } from '../src/fx/constructed.ts';
import { EffectMeshes, type MeshAssets, type PoolMatDef } from '../src/fx/meshes.ts';
import { labelSecret } from '../src/fx/secret-words.ts';
import { NodeRig, type NodeEffectData, type NodeOp } from '../src/fx/nodes.ts';

const PLACE = { at: [0, 0, 0], yaw: 0, scale: 1 } as const;

function assets(material: PoolMatDef): MeshAssets {
  return {
    geometry: () => new THREE.PlaneGeometry(1, 1), material: () => material,
    slot: (id) => ({ url: id, clamp: [false, false] }), texture: () => new THREE.Texture(),
  };
}

const material = (shader: string, floats: Record<string, number> = {}, colors: Record<string, number[]> = {}): PoolMatDef =>
  ({ id: 'm', shader, tex: { _MainTex: { tex: 't' } }, floats, colors });

/** An effect `Fx` with one mesh `Fx/Quad`. */
function effect(ops: readonly NodeOp[], visible = true): NodeEffectData {
  return {
    prefab: 'Fx', root: 'Fx', length: 1, runLength: 1, span: 1, ops, systems: [], materials: [],
    transforms: [{ path: 'Fx', parent: -1, p: [0, 0, 0], s: [1, 1, 1] }, { path: 'Fx/Quad', parent: 0, p: [0, 0, 0], s: [1, 1, 1] }] as unknown as NodeEffectData['transforms'],
    nodes: [{ path: 'Fx/Quad', t: 1, mesh: 'q', mats: ['m'], visible }],
  };
}

const quad = (m: EffectMeshes): THREE.Mesh => m.group.children[0] as THREE.Mesh;
const uniforms = (m: EffectMeshes): Record<string, THREE.IUniform> => (quad(m).material as THREE.ShaderMaterial).uniforms;

describe('the banner of a secret that goes off (row 9)', () => {
  it('is drawn for every class', () => {
    for (const k of ['mage', 'hunter', 'paladin', 'rogue', 'wanderer']) expect(CN_MESH_EFFECTS.has(`std.secret.banner.${k}`)).toBe(true);
  });

  it('grows past its size and settles on it in 1 s, and is gone at 2.5 s', () => {
    const ops: NodeOp[] = [
      { t: 0, op: 'scale', node: 'Fx', to: [0, 0, 0] }, { t: 0, op: 'scale', node: 'Fx', to: [1, 1, 1], time: 1, ease: 30 },
      { t: 2, op: 'scale', node: 'Fx', to: [0, 0, 0], time: 0.5, ease: 15 }, { t: 2.5, op: 'active', node: 'Fx', value: false },
    ] as NodeOp[];
    const m = new EffectMeshes(new NodeRig(effect(ops), new Map(), ops, true), assets(material('Hero/Unlit_Transparent')));
    const size = (t: number): number => { m.frame(t, PLACE, null); return new THREE.Vector3().setFromMatrixScale(quad(m).matrix).x; };
    expect(size(0)).toBe(0);
    expect(size(0.15)).toBeGreaterThan(1.3);
    expect(size(1)).toBeCloseTo(1, 5);
    expect(size(2.4)).toBeLessThan(0.8);
    m.frame(2.5, PLACE, null);
    expect(quad(m).visible).toBe(false);
  });

  it('says "Secret!" on its band: the pack\'s three pictures on the prefab\'s nodes, grown and gone with it', () => {
    const ops = [
      { t: 0, op: 'scale', node: 'Fx', to: [0, 0, 0] }, { t: 0, op: 'scale', node: 'Fx', to: [1, 1, 1], time: 1, ease: 30 },
      { t: 2.5, op: 'active', node: 'Fx', value: false },
    ] as NodeOp[];
    const data = effect(ops);
    const at = (path: string, parent: number, p: number[], s: number) => ({ path, parent, p, r: [0, 0, 0, 1], s: [s, s, s] });
    const banner = {
      ...data,
      transforms: [at('Fx', -1, [0, 0, 0], 1), at('Fx/Root', 0, [0, 0, 0], 1), at('Fx/Root/Secret_Banner', 1, [0, 0, 0], 1),
        ...['Bottom', 'Middle', 'Top'].map((l) => at(`Fx/Root/UberText/${l}`, 1, [0, 0.4, -0.7], 16))],
      nodes: [{ path: 'Fx/Root/Secret_Banner', t: 2, mesh: 'q', mats: ['m'], visible: true }],
    } as unknown as NodeEffectData;
    const made = (): EffectMeshes => new EffectMeshes(new NodeRig(banner, new Map(), ops, true), assets(material('Hero/Unlit_Transparent')));
    const loaded = new THREE.Texture();
    loaded.image = { width: 436, height: 124 };
    const m = made();
    const label = labelSecret(m, (key) => ({ texture: loaded, size: key === 'secret.bottom' ? [0.16, 0.05] : [0.14, 0.04] }));
    const words = m.group.children.filter((o) => o.name.startsWith('secret.'));
    expect(words.map((o) => o.name)).toEqual(['secret.bottom', 'secret.middle', 'secret.top']);
    expect(words.map((o) => o.renderOrder)).toEqual([...words.map((o) => o.renderOrder)].sort((a, b) => a - b));
    expect(words[0]?.renderOrder).toBeGreaterThan(quad(m).renderOrder);
    m.frame(1, PLACE, null);
    expect(words.every((o) => o.visible)).toBe(true);
    expect(new THREE.Vector3().setFromMatrixPosition(words[0]?.matrix as THREE.Matrix4).toArray()).toEqual([0, 0.4, -0.7].map((v): unknown => expect.closeTo(v, 5)));
    expect(new THREE.Vector3().setFromMatrixScale(words[0]?.matrix as THREE.Matrix4).x).toBeCloseTo(16, 4);
    m.frame(2.5, PLACE, null);
    expect(words.some((o) => o.visible)).toBe(false);
    label?.dispose();
    // A picture still on its way is not drawn; an older pack has none.
    const early = made();
    labelSecret(early, () => ({ texture: new THREE.Texture(), size: [0.14, 0.04] }));
    early.frame(1, PLACE, null);
    expect(early.group.children.filter((o) => o.name.startsWith('secret.')).some((o) => o.visible)).toBe(false);
    expect(labelSecret(made(), () => null)).toBeNull();
  });

  it('its pictures keep their alpha; its rings turn by the effect\'s own time', () => {
    const flat = new EffectMeshes(new NodeRig(effect([]), new Map(), [], true), assets(material('Hero/Unlit_Transparent')));
    expect((quad(flat).material as THREE.ShaderMaterial).transparent).toBe(true);
    const ring = new EffectMeshes(new NodeRig(effect([]), new Map(), [], true), assets(material('Hero/Unlit/Unlit_TransparentRotation', { _RotSpeed: -8, _Intensity: 1.1 })));
    ring.frame(1.5, PLACE, null);
    expect(uniforms(ring).spin?.value).toBeCloseTo(-0.4, 6);
    expect(uniforms(ring).inten?.value).toBe(1.1);
    expect(uniforms(ring).cTime?.value).toBe(1.5);
  });
});

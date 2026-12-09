import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { EffectMeshes, type MeshAssets } from '../src/fx/meshes.ts';
import { floatAt, NodeRig, type NodeEffectData, type NodeOp } from '../src/fx/nodes.ts';
import type { Clip } from '../src/screens/clips.ts';

// P4h, item 8: the meshes of an effect posed by its FSM's ops (show, active, move, scale {var} with a float curve,
// anim with its clip), the crater and debris of a knocked-out hero, the sold coin.

const T = (path: string, parent: number, p: number[] = [0, 0, 0], s: number[] = [1, 1, 1]): { path: string; parent: number; p: number[]; r: number[]; s: number[] } => ({ path, parent, p, r: [0, 0, 0, 1], s });

function effect(ops: NodeOp[], extra: Partial<NodeEffectData> = {}): NodeEffectData {
  return {
    prefab: 'Fx', length: 2, runLength: 2, span: 2, systems: [], materials: [], ops,
    transforms: [T('Fx', -1, [0, 0, 0], [2, 2, 2]), T('Fx/Crater', 0, [0, 0.1, 0]), T('Fx/Debris', 0), T('Fx/Debris/A', 2, [1, 0, 0]), T('Fx/Coin', 0)] as never,
    nodes: [
      { path: 'Fx/Crater', t: 1, mesh: 'crater', mats: ['m'], visible: false },
      { path: 'Fx/Debris/A', t: 3, mesh: 'a', mats: ['m'], visible: false },
      { path: 'Fx/Coin', t: 4, mesh: 'coin', mats: ['m'], visible: true },
    ],
    ...extra,
  };
}

const at = (rig: NodeRig, t: number): { world: Float64Array; drawn: number[] } => {
  const world = new Float64Array(rig.transforms.length * 16);
  const drawn = new Uint8Array(rig.nodes.length);
  rig.pose(t, world, drawn);
  return { world, drawn: [...drawn] };
};
const pos = (w: Float64Array, i: number): number[] => [w[i * 16 + 12] ?? NaN, w[i * 16 + 13] ?? NaN, w[i * 16 + 14] ?? NaN].map((v) => +v.toFixed(4));

const EXPLODE: Clip = {
  name: 'Explode', length: 1,
  curves: [{ path: 'A', prop: 'position', keys: [{ t: 0, v: [1, 0, 0], in: [0, 0, 0], out: [0, 0, 0] }, { t: 1, v: [1, 10, 0], in: [0, 0, 0], out: [0, 0, 0] }] }],
};

describe('the meshes of an effect posed by its ops', () => {
  it('show ops switch a renderer and, with children, those under it; the prefab root\'s scale is in the pose', () => {
    const rig = new NodeRig(effect([
      { t: 0.5, op: 'show', node: 'Fx/Crater', visible: true },
      { t: 0.5, op: 'show', node: 'Fx/Debris', visible: true, children: true },
      { t: 1.5, op: 'show', node: 'Fx/Crater', visible: false },
    ]), new Map());
    expect(at(rig, 0.4).drawn).toEqual([0, 0, 1]);
    expect(at(rig, 0.5).drawn).toEqual([1, 1, 1]);
    expect(at(rig, 1.5).drawn).toEqual([0, 1, 1]);
    expect(pos(at(rig, 1).world, 1)).toEqual([0, 0.2, 0]);
  });

  it('a clip moves the node it plays on and those under it from the op\'s time, held at its end; a pose is a function of t', () => {
    const rig = new NodeRig(effect([{ t: 0.5, op: 'anim', node: 'Fx/Debris', name: 'Explode', clip: 'Explode.1' }]), new Map([['Explode.1', EXPLODE]]));
    expect(pos(at(rig, 0.25).world, 3)).toEqual([2, 0, 0]);
    expect(pos(at(rig, 1).world, 3)).toEqual([2, 10, 0]);
    expect(pos(at(rig, 3).world, 3)).toEqual([2, 20, 0]);
    // The same pose whatever was asked before (seeking back).
    expect(at(rig, 1).world).toEqual(at(rig, 1).world);
    const fresh = new NodeRig(effect([{ t: 0.5, op: 'anim', node: 'Fx/Debris', clip: 'Explode.1' }]), new Map([['Explode.1', EXPLODE]]));
    expect(at(fresh, 1).world).toEqual(at(rig, 1).world);
    // A clip that did not load leaves the node where it stands.
    expect(pos(at(new NodeRig(effect([{ t: 0.5, op: 'anim', node: 'Fx/Debris', clip: 'Explode.1' }]), new Map()), 1).world, 3)).toEqual([2, 0, 0]);
  });

  it('the sold coin: a move in the world over 0.3 s, its scale following CoinScale\'s curve every frame (0.4 -> 1 -> 0.4)', () => {
    const keys = [[0, 0.4, 0, 0], [0.145, 1, 0, 0], [0.29, 0.4, 0, 0]];
    const ops: NodeOp[] = [
      { t: 0, op: 'float', var: 'CoinScale', keys },
      { t: 0, op: 'scale', node: 'Fx/Coin', to: { var: 'CoinScale', value: 0 }, everyFrame: true },
      { t: 0, op: 'move', node: 'Fx/Coin', to: [-7.8, 0.5, -8.1], space: 0, time: 0.3, ease: 21 },
    ];
    const rig = new NodeRig(effect(ops), new Map());
    expect(floatAt(ops, 'CoinScale', 0, 0.145)).toBeCloseTo(1, 6);
    expect(floatAt(ops, 'CoinScale', 0, 0.29)).toBeCloseTo(0.4, 6);
    // The variable's default (0) is not the coin's size: the curve drives it from its start.
    const scaleAt = (t: number): number => new THREE.Vector3().setFromMatrixScale(new THREE.Matrix4().fromArray(at(rig, t).world, 4 * 16)).x;
    expect(scaleAt(0)).toBeCloseTo(0.8, 6);
    expect(scaleAt(0.145)).toBeCloseTo(2, 6);
    // In the world (the place) halfway at 0.15 s, there at 0.3 s.
    expect(pos(at(rig, 0.3).world, 4)).toEqual([-7.8, 0.5, -8.1]);
    expect(pos(at(rig, 0.15).world, 4)).toEqual([-3.9, 0.25, -4.05]);
  });

  it('a coin flies from where its container was put (QA on hs-assets-next: from Bob down the middle, 189.6-189.87)', () => {
    // `Bacon_Sell_AE_CoinThrow`: the container to Bob in 0.01 s, the coin (0.4 over it) to our hero in the world.
    const R = 'Bacon_Sell_AE_CoinThrow';
    const ops: NodeOp[] = [
      { t: 0, op: 'move', node: `${R}/GameObjectContainer`, to: [-7.8, 0.5, -0.9], space: 0, time: 0.01, ease: 21 },
      { t: 0, op: 'show', node: `${R}/GameObjectContainer/Coin_mesh`, visible: true },
      { t: 0, op: 'move', node: `${R}/GameObjectContainer/Coin_mesh`, to: [-7.8, 0.5, -8.1], space: 0, time: 0.3, ease: 21 },
    ];
    const sell: NodeEffectData = {
      prefab: R, length: 0, runLength: 0, span: 0.3, systems: [], materials: [],
      transforms: [T(R, -1), T(`${R}/GameObjectContainer`, 0), T(`${R}/GameObjectContainer/Coin_mesh`, 1, [0, 0.4, 0])] as never,
      nodes: [{ path: `${R}/GameObjectContainer/Coin_mesh`, t: 2, mesh: 'coin', mats: ['m'], visible: false }],
      ops,
    };
    const rig = new NodeRig(sell, new Map());
    expect(pos(at(rig, 0).world, 2)).toEqual([-7.8, 0.9, -0.9]);
    expect(pos(at(rig, 0.3).world, 2)).toEqual([-7.8, 0.5, -8.1]);
    for (const t of [0.05, 0.1, 0.15, 0.2, 0.25]) expect(pos(at(rig, t).world, 2)[0]).toBe(-7.8);
  });

  it("the prefab root stands at the effect's place, turned as the place, with its own scale (P4i; review P4i m1)", () => {
    // The frost nova's root keeps the world position and turn it was authored at: they are not the scene's.
    const turned = Math.SQRT1_2;
    const rig = new NodeRig(effect([], {
      transforms: [{ path: 'Fx', parent: -1, p: [5, 1, -3], r: [0, turned, 0, turned], s: [2, 2, 2] }, T('Fx/Crater', 0, [1, 0.1, 0])] as never,
      nodes: [{ path: 'Fx/Crater', t: 1, mesh: 'crater', mats: ['m'], visible: true }],
    }), new Map());
    const { world } = at(rig, 0);
    expect(pos(world, 0)).toEqual([0, 0, 0]);
    expect(pos(world, 1)).toEqual([2, 0.2, 0]);
  });

  it("a clip's `_Intensity` fades its node's materials against the clip's first key (the frost ring 1 -> 0; P4i; review P4i m1)", () => {
    const fade: Clip = {
      name: 'Fade', length: 0.5,
      curves: [{ path: '', prop: 'float', attr: '_Intensity', keys: [{ t: 0, v: [2], in: [0], out: [0] }, { t: 0.5, v: [0], in: [0], out: [0] }] }],
    };
    const rig = new NodeRig(effect([{ t: 0, op: 'anim', node: 'Fx/Crater', clip: 'Fade.1' }], {
      nodes: [{ path: 'Fx/Crater', t: 1, mesh: 'crater', mats: ['m'], visible: true }, { path: 'Fx/Coin', t: 4, mesh: 'coin', mats: ['m'], visible: true }],
    }), new Map([['Fade.1', fade]]));
    const level = (t: number): number[] => {
      const out = new Float32Array(rig.nodes.length);
      rig.pose(t, new Float64Array(rig.transforms.length * 16), new Uint8Array(rig.nodes.length), out);
      return [...out].map((v) => +v.toFixed(3));
    };
    expect(level(0)).toEqual([1, 1]);
    expect(level(0.25)[0]).toBeGreaterThan(0.05);
    expect(level(0.25)[0]).toBeLessThan(0.95);
    expect(level(0.5)).toEqual([0, 1]);
    // In the frame: the node's materials fade with it.
    const assets: MeshAssets = {
      geometry: () => new THREE.BufferGeometry(),
      material: (id) => ({ id, name: id, shader: 'Hero/Diffuse/Diffuse', tex: {}, floats: {}, colors: {} }),
      slot: () => null,
      texture: () => new THREE.Texture(),
    };
    const meshes = new EffectMeshes(rig, assets);
    const fadeOf = (k: number): unknown => ((meshes.group.children[k] as THREE.Mesh).material as THREE.ShaderMaterial).uniforms.uFade?.value;
    meshes.frame(0.5, { at: [0, 0, 0], yaw: 0, scale: 1 }, null);
    expect([fadeOf(0), fadeOf(1)]).toEqual([0, 1]);
    meshes.dispose();
  });

  it('the meshes of a playing event: shown as posed, the portrait slot taking the card\'s art', () => {
    const geo = new THREE.BufferGeometry();
    const tex = new THREE.Texture();
    const assets: MeshAssets = {
      geometry: () => geo,
      material: (id) => ({ id, name: id === 'p' ? 'Hero_portrait_template' : id, shader: 'Hero/Diffuse/Diffuse', tex: {}, floats: {}, colors: {} }),
      slot: () => null,
      texture: () => tex,
    };
    const rig = new NodeRig(effect([{ t: 0.5, op: 'show', node: 'Fx/Debris', visible: true, children: true }], {
      nodes: [{ path: 'Fx/Debris/A', t: 3, mesh: 'a', mats: ['m', 'p'], visible: false }],
    }), new Map());
    const meshes = new EffectMeshes(rig, assets);
    const art = new THREE.Texture();
    meshes.frame(0.2, { at: [1, 0, 2], yaw: 0, scale: 1 }, art);
    const mesh = meshes.group.children[0] as THREE.Mesh;
    expect(mesh.visible).toBe(false);
    meshes.frame(0.6, { at: [1, 0, 2], yaw: 0, scale: 1 }, art);
    expect(mesh.visible).toBe(true);
    const mats = mesh.material as THREE.ShaderMaterial[];
    expect(mats[1]?.uniforms.map?.value).toBe(art);
    expect(mats[0]?.uniforms.map?.value).not.toBe(art);
    expect(new THREE.Vector3().setFromMatrixPosition(meshes.group.matrix).toArray()).toEqual([1, 0, 2]);
    meshes.dispose();
  });
});

// The pack's hero.death and its clips when at hand: the crater opens at State 3, the debris fly up by HeroExplode.
const PACK = process.env.HP_ASSETS_DIR ?? 'D:/HeartLens-main/hs-assets';
function packBuild(): string | null {
  try {
    const current = JSON.parse(readFileSync(join(PACK, 'current.json'), 'utf8')) as { build: string };
    const dir = join(PACK, current.build, 'scene');
    return existsSync(join(dir, 'particles.json')) && existsSync(join(dir, 'clips', 'effects.hero.death.json')) ? dir : null;
  } catch {
    return null;
  }
}
const dir = packBuild();

describe.skipIf(dir === null)('hero.death of the pack: crater and debris', () => {
  it('hidden before State 3, then the crater shown by its op (the scene leaves it out by the recording) and the debris rise', () => {
    const doc = JSON.parse(readFileSync(join(dir as string, 'particles.json'), 'utf8')) as { effects: Record<string, NodeEffectData> };
    const clips = JSON.parse(readFileSync(join(dir as string, 'clips', 'effects.hero.death.json'), 'utf8')) as { clips: Record<string, Clip> };
    const data = doc.effects['hero.death'] as NodeEffectData;
    const rig = new NodeRig(data, new Map(Object.entries(clips.clips)));
    const ops = (data.ops ?? []) as NodeOp[];
    const state3 = ops.find((o) => o.op === 'show' && o.var === 'Actor' && o.visible === false)?.t ?? 0;
    const crater = rig.nodes.findIndex((n) => n.path.endsWith('/EndGame_CraterPlayer'));
    const debris = rig.nodes.map((n, k) => (n.path.includes('/HeroBombDebris/') ? k : -1)).filter((k) => k >= 0);
    expect(crater).toBeGreaterThanOrEqual(0);
    expect(debris.length).toBeGreaterThan(10);
    const before = at(rig, Math.max(state3 - 0.05, 0));
    if (state3 > 0) expect(before.drawn[crater]).toBe(0);
    const after = at(rig, state3 + 0.5);
    expect(after.drawn[crater]).toBe(1);
    for (const k of debris) expect(after.drawn[k]).toBe(1);
    const first = debris[0] as number;
    const t = rig.nodes[first]?.t ?? 0;
    expect(pos(at(rig, state3 + 1).world, t)[1] ?? 0).toBeGreaterThan(pos(at(rig, state3 + 0.05).world, t)[1] ?? 0);
  });
});

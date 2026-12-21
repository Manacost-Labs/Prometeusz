import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { clipFloats, EffectMeshes, type MeshAssets } from '../src/fx/meshes.ts';
import { CLIP_FLOATS, floatAt, NodeRig, type NodeEffectData, type NodeOp } from '../src/fx/nodes.ts';
import { makeMaterial, type SceneMaterial } from '../src/render/materials.ts';
import type { Clip, ClipKey } from '../src/screens/clips.ts';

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

describe("the coin's RotateOverTime (P2k: the purchase's and the sale's coin seen round, then edge on, in its flight)", () => {
  const spin = { path: 'Fx/Coin', class: 'RotateOverTime', enabled: true, fields: { RotateSpeedX: 600, RotateSpeedY: 100, RotateSpeedZ: 100, RandomStartX: 1, RandomStartY: 1, RandomStartZ: 1 } };
  /** The coin's rotation (its world matrix less the root's scale 2) as a quaternion. */
  const turn = (rig: NodeRig, t: number, seed: number): THREE.Quaternion => {
    const world = new Float64Array(rig.transforms.length * 16);
    rig.pose(t, world, new Uint8Array(rig.nodes.length), null, null, seed);
    const m = new THREE.Matrix4().fromArray(world, 4 * 16);
    const q = new THREE.Quaternion();
    m.decompose(new THREE.Vector3(), q, new THREE.Vector3());
    return q;
  };
  const frame = (dx: number, dy: number, dz: number): THREE.Quaternion => {
    const r = (x: number, y: number, z: number, deg: number): THREE.Quaternion => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(x, y, z), THREE.MathUtils.degToRad(deg));
    return r(-1, 0, 0, dx).multiply(r(0, 1, 0, dy)).multiply(r(0, 0, 1, dz));
  };

  it("turns in its own axes as the client's frames do: about -X 600°/s, +Y 100°/s, +Z 100°/s, after a random start by the seed", () => {
    const rig = new NodeRig(effect([], { behaviours: [spin] } as never), new Map());
    const start = turn(rig, 0, 7);
    // Every frame of 60 fps: one turn about -X by 10°, then +Y by 1.667°, then +Z by 1.667° (local axes).
    let expected = start.clone();
    for (let k = 0; k < 21; k++) expected = expected.multiply(frame(10, 100 / 60, 100 / 60));
    expect(turn(rig, 21 / 60, 7).angleTo(expected)).toBeLessThan(1e-6);
    // The flight of 0.35 s turns it 216° (616°/s, mostly about its X; 144° the short way): its face, then its edge.
    expect(THREE.MathUtils.radToDeg(turn(rig, 0, 7).angleTo(turn(rig, 0.35, 7)))).toBeCloseTo(360 - 0.35 * Math.hypot(600, 100, 100), -1);
    // The start: whole degrees by the seed, the same every time, another for another seed.
    expect(turn(rig, 0, 7).angleTo(start)).toBe(0);
    expect(turn(rig, 0, 8).angleTo(start)).toBeGreaterThan(0.01);
  });

  it('a node without the behaviour, or with it switched off, keeps its rotation', () => {
    const still = new NodeRig(effect([], { behaviours: [{ ...spin, enabled: false }] } as never), new Map());
    expect(turn(still, 0.2, 7).angleTo(new THREE.Quaternion())).toBeLessThan(1e-9);
    const none = new NodeRig(effect([]), new Map());
    expect(turn(none, 0.2, 7).angleTo(new THREE.Quaternion())).toBeLessThan(1e-9);
  });
});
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

  it('drives the triple glow with the material curve, colour and card motion, including a backwards seek', () => {
    const color = [0.5, 0.9, 0.2, 1];
    const rig = new NodeRig(effect([
      { t: 0, op: 'material', node: 'Fx/Coin', prop: '_Color', value: color, index: 0 },
      { t: 0, op: 'float', var: 'Glow', keys: [[0, 0, 0, 0], [0.1, 3.5, 0, 0], [0.25, 0, 0, 0]] },
      { t: 0, op: 'material', node: 'Fx/Coin', prop: '_Intensity', value: { var: 'Glow', value: 0 }, everyFrame: true },
    ], { nodes: [{ path: 'Fx/Coin', t: 4, mesh: 'rays', mats: ['m'], visible: true }] }), new Map());
    const geo = new THREE.BufferGeometry();
    const meshes = new EffectMeshes(rig, {
      geometry: () => geo,
      material: (id) => ({ id, shader: 'Hero/AddMultiply/AddMultiplyFXRotation', tex: {},
        floats: { _RotSpeed: 90, _Intensity: 0, _FxIntensity: 1 }, colors: {} }),
      slot: () => null, texture: () => new THREE.Texture(),
    });
    const m = (meshes.group.children[0] as THREE.Mesh).material as SceneMaterial;
    expect((m.uniforms.tint?.value as THREE.Vector4).toArray()).toEqual(color);
    expect(m.uniforms.spin?.value).toBeCloseTo(Math.PI / 2);
    for (const [t, intensity] of [[0, 0], [0.1, 3.5], [0.25, 0], [0.1, 3.5]] as const) {
      meshes.frame(t, { at: [3, 0, 2], yaw: 0, scale: 1 }, null, 0, (time, out) => {
        out.set([-time * 10, time, 0]);
        return true;
      });
      expect(m.uniforms.inten?.value).toBeCloseTo(intensity);
      expect(m.uniforms.uFade?.value).toBe(1);
      expect(meshes.group.matrix.elements.slice(12, 15)).toEqual([3 - t * 10, t, 2]);
    }
    meshes.frame(0, { at: [1, 2, 3], yaw: 0, scale: 1 }, null);
    expect(meshes.group.matrix.elements.slice(12, 15)).toEqual([1, 2, 3]);
    meshes.dispose();
    geo.dispose();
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

// P4l: the programs that take a clip's float as it is (P2j, docs/assets.md "Shader programs"): the frost ring's
// `_Intensity` (`Hero/AddMultiply/AddMultiply`), the cracks' `_Strength` (`Hero/Additive/AdditivePower`).
describe('clip floats of the P2j programs', () => {
  const line = (a: number, b: number, len: number): ClipKey[] => {
    const slope = (b - a) / len;
    return [{ t: 0, v: [a], in: [slope], out: [slope] }, { t: len, v: [b], in: [slope], out: [slope] }];
  };
  const SHOCKWAVE: Clip = { name: 'FX_FrostNovaShockwave1', length: 0.5, curves: [{ path: '', prop: 'float', attr: '_Intensity', keys: line(1, 0, 0.5) }] };
  const CRACKS: Clip = { name: 'HeroCrackQuad_FadeIn', length: 0.5, curves: [{ path: '', prop: 'float', attr: '_Strength', keys: line(15.88, 0, 0.483) }] };
  const floats = (rig: NodeRig, t: number): number[] => {
    const out = new Float32Array(rig.nodes.length * CLIP_FLOATS.length);
    rig.pose(t, new Float64Array(rig.transforms.length * 16), new Uint8Array(rig.nodes.length), null, out);
    return [...out].map((v) => (Number.isNaN(v) ? v : +v.toFixed(3)));
  };

  it('the clip\'s _Intensity and _Strength per node as numbers, NaN where no clip sets them', () => {
    const rig = new NodeRig(effect([
      { t: 0.5, op: 'anim', node: 'Fx/Crater', clip: 'Shock.1' },
      { t: 0.5, op: 'anim', node: 'Fx/Debris/A', clip: 'Cracks.1' },
    ]), new Map([['Shock.1', SHOCKWAVE], ['Cracks.1', CRACKS]]));
    expect(floats(rig, 0.4)).toEqual([NaN, NaN, NaN, NaN, NaN, NaN]);
    expect(floats(rig, 0.75)).toEqual([0.5, NaN, NaN, 7.661, NaN, NaN]);
    // Held at the clip's end.
    expect(floats(rig, 2)).toEqual([0, NaN, NaN, 0, NaN, NaN]);
  });

  const mat = (shader: string, floats: Record<string, number>, colors: Record<string, number[]> = {}): SceneMaterial =>
    makeMaterial({ name: 'M', shader, queue: -1, tex: {}, floats, colors }, () => new THREE.Texture());

  it('the frost ring: its program takes _Intensity (k = vc * 2 * _Intensity, saturate), not faded by the clip', () => {
    const ring = mat('Hero/AddMultiply/AddMultiply', { _Intensity: 1.04 }, { _Color: [0.1486, 0.2646, 0.549, 1] });
    expect(ring.userData.clip).toEqual({ _Intensity: 'inten' });
    expect(ring.userData.family).toBe('premultiplied');
    expect(ring.fragmentShader).toMatch(/vec4 k = vCol \* 2\.0 \* inten;/);
    expect(ring.fragmentShader).toMatch(/clamp\(t\.rgb \* tint\.rgb \* k\.rgb, 0\.0, 1\.0\)/);
    expect(ring.fragmentShader).toMatch(/clamp\(t\.a \* \(tint\.a - t\.a\) \* k\.a, 0\.0, 1\.0\)/);
    const k = new Float32Array([0.25, NaN]);
    clipFloats(ring, k, 0, 0.25);
    expect([ring.uniforms.inten?.value, ring.uniforms.uFade?.value]).toEqual([0.25, 1]);
    // No clip on it: the material's own 1.04.
    clipFloats(ring, new Float32Array([NaN, NaN]), 0, 1);
    expect(ring.uniforms.inten?.value).toBeCloseTo(1.04, 6);
    // Other add-multiply programs (FXScrolling...) keep their reading and the clip's share as their fade.
    const other = mat('Hero/AddMultiply/AddMultiplyFXScrolling', { _Intensity: 1 });
    expect(other.userData.clip).toBeUndefined();
    clipFloats(other, k, 0, 0.25);
    expect(other.uniforms.uFade?.value).toBe(0.25);
  });

  it('the cracks: _Strength is a threshold the clip lowers, (t * _power * _Intensity - _Strength) * 2 * _Color clamped', () => {
    const cracks = mat('Hero/Additive/AdditivePower', { _power: 8.59, _Intensity: 2, _Strength: 0.42, _Brightness: 4.9 }, { _Color: [0.0295, 0.0828, 0.6275, 1] });
    expect(cracks.userData.clip).toEqual({ _Strength: 'strength' });
    expect(cracks.userData.family).toBe('additive');
    // The texture read as linear first (t^2.2, P4m: калибровка по видео 880.183-880.25), then the program's formula.
    expect(cracks.fragmentShader).toMatch(/vec4 t = texture2D\(map, vUv\); t\.rgb = pow\(t\.rgb, vec3\(2\.2\)\);/);
    expect(cracks.fragmentShader).toMatch(/clamp\(\(t \* pw \* inten - strength\) \* c, 0\.0, 1\.0\)/);
    expect(cracks.fragmentShader).toMatch(/vec4 c = 2\.0 \* tint;/);
    expect(cracks.fragmentShader).not.toMatch(/bright/);
    clipFloats(cracks, new Float32Array([NaN, 7.5]), 0, 1);
    expect([cracks.uniforms.strength?.value, cracks.uniforms.inten?.value, cracks.uniforms.uFade?.value]).toEqual([7.5, 2, 1]);
    clipFloats(cracks, new Float32Array([NaN, NaN]), 0, 1);
    expect(cracks.uniforms.strength?.value).toBeCloseTo(0.42, 6);
  });
});

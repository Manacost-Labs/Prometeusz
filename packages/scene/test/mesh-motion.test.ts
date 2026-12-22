// What moves on the meshes of the effects by the data's own rules (docs/fidelity.md rows 30 and 54).
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { prepareSystem } from '../src/fx/emit.ts';
import { readParticles, type SystemData } from '../src/fx/types.ts';
import { EffectMeshes, type MeshAssets, type PoolMatDef } from '../src/fx/meshes.ts';
import { materialCurve, NodeRig, type NodeEffectData } from '../src/fx/nodes.ts';
import { EffectDef, EffectInstance, ParticleWorld } from '../src/fx/world.ts';
import type { Clip } from '../src/screens/clips.ts';
import { packFile } from './pack-data.ts';

const particles = packFile('particles.json');
const doc = particles === null ? null : readParticles(particles);

describe.skipIf(doc === null)('a mesh as a particle', () => {
  const arrow = doc?.effects['triple.last'];
  if (!arrow) return;

  it('turns about X as its data says: the arrow of a triple from -45° by 60° a second', () => {
    const world = new ParticleWorld({ texture: () => null, geometry: () => new THREE.BoxGeometry(1, 1, 1) });
    const inst = new EffectInstance(new EffectDef('triple.last', arrow, () => null), { seed: 3, place: { at: [0, 0, 0], yaw: 0, scale: 1 } });
    const turned = (t: number): number => {
      world.frame([{ inst, t }], 1, false);
      const g = (world.group.children[0] as THREE.Mesh).geometry;
      return (g.getAttribute('iVel').getW(0) * 180) / Math.PI;
    };
    expect(turned(0)).toBeCloseTo(-45, 3);
    expect(turned(1.4)).toBeCloseTo(-45 + 60 * 1.4, 0);
    // Back at an earlier time, the same turn as before.
    expect(turned(0.5)).toBeCloseTo(-15, 0);
    const material = (world.group.children[0] as THREE.Mesh).material as THREE.ShaderMaterial;
    expect((material.uniforms.uStretch?.value as THREE.Vector3).toArray()).toEqual([1, 0.01, 1]);
  });

  it('is flattened by its own node only when it takes that scale, and never a picture', () => {
    const s = arrow.systems[0] as SystemData;
    const stretch = (data: SystemData): readonly number[] => prepareSystem(data, 0, () => null, [2, 1, 4]).stretch;
    expect(stretch(s)).toEqual([1, 0.5, 2]);
    expect(stretch({ ...s, scaling: 0 })).toEqual([1, 1, 1]);
    expect(stretch({ ...s, render: { ...s.render, mode: 0 } })).toEqual([1, 1, 1]);
    expect(prepareSystem(s, 0, () => null).stretch).toEqual([1, 1, 1]);
  });
});

describe('a clip on a material', () => {
  it('is read by both names the pack gives its curves', () => {
    expect(materialCurve('_Color.g')).toEqual(materialCurve('material._Color.g'));
    expect(materialCurve('_MainTex_ST.a')).toEqual({ prop: '_MainTex_ST', comp: 3 });
    expect(materialCurve('_UScroll')).toEqual({ prop: '_UScroll', comp: 0 });
    for (const other of ['_Intensity', '_Strength', '_MainTex.scale.x', 'm_Enabled', 'm_Color.r']) expect(materialCurve(other)).toBeNull();
  });

  it('shifts the picture by its _UScroll and leaves the scroll of a material no clip sets a speed', () => {
    const key = (t: number, v: number, slope: number): object => ({ t, v: [v], in: [slope], out: [slope] });
    const clip = { length: 1, curves: [
      { path: 'Curl', prop: 'float', attr: '_UScroll', keys: [key(0, -0.25, 2), key(1, 1.75, 2)] },
      { path: 'Curl', prop: 'float', attr: '_Color.r', keys: [key(0, 0.5, 0), key(1, 0.5, 0)] },
    ] } as unknown as Clip;
    const node = (path: string, t: number): object => ({ path, t, mesh: 'm', mats: ['wind'], visible: true });
    const place = { p: [0, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1], active: true };
    const data = {
      root: 'Fx', transforms: [{ path: 'Fx', parent: -1, ...place }, { path: 'Fx/Curl', parent: 0, ...place }, { path: 'Fx/Free', parent: 0, ...place }],
      nodes: [node('Fx/Curl', 1), node('Fx/Free', 2)], ops: [{ op: 'anim', t: 0, node: 'Fx', clip: 'c' }], systems: [],
    } as unknown as NodeEffectData;
    const wind: PoolMatDef = { id: 'wind', shader: 'Hero/Additive/AdditiveFresnelScroll', tex: { _MainTex: { tex: 'w', scale: [1, 1], offset: [0.1, 0.2] } },
      floats: { _UScroll: 3, _VScroll: 4 }, colors: { _Color: [1, 1, 1, 1] } };
    const assets = { geometry: () => new THREE.PlaneGeometry(1, 1), material: () => wind, texture: () => null, slot: () => ({ file: 'w' }) } as unknown as MeshAssets;
    const meshes = new EffectMeshes(new NodeRig(data, new Map([['c', clip]]), undefined, true), assets);
    const uniforms = (k: number): Record<string, THREE.IUniform> => ((meshes.group.children[k] as THREE.Mesh).material as THREE.ShaderMaterial).uniforms;
    const at = (t: number): void => { meshes.frame(t, { at: [0, 0, 0], yaw: 0, scale: 1 }, null); };
    for (const [t, shift] of [[0.5, 0.75], [1, 1.75], [0, -0.25]] as const) {
      at(t);
      expect((uniforms(0).st0?.value as THREE.Vector4).z).toBeCloseTo(0.1 + shift, 5);
      expect((uniforms(0).st0?.value as THREE.Vector4).w).toBeCloseTo(0.2, 5);
      expect((uniforms(0).scroll?.value as THREE.Vector2).toArray()).toEqual([0, 4]);
      expect((uniforms(0).tint2?.value as THREE.Vector4).x).toBeCloseTo(0.5, 5);
    }
    expect((uniforms(1).st0?.value as THREE.Vector4).z).toBeCloseTo(0.1, 5);
    expect((uniforms(1).scroll?.value as THREE.Vector2).toArray()).toEqual([3, 4]);
    meshes.dispose();
  });
});

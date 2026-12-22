// What moves on the meshes of the effects by the data's own rules (docs/fidelity.md rows 30 and 54).
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { prepareSystem } from '../src/fx/emit.ts';
import { readParticles, type SystemData } from '../src/fx/types.ts';
import { EffectDef, EffectInstance, ParticleWorld } from '../src/fx/world.ts';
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

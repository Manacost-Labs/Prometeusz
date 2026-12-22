// What lies on what over the table (`render/order.ts`): a finisher's fire over the numbers and under the hero's damage
// and the hand.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { EffectMeshes } from '../src/fx/meshes.ts';
import { NodeRig } from '../src/fx/nodes.ts';
import { ParticleWorld, EffectDef } from '../src/fx/world.ts';
import type { EffectData } from '../src/fx/types.ts';
import { COVERS, LAYER, raiseHand } from '../src/render/order.ts';

const C = (s: number): { m: number; s: number; n: number } => ({ m: 0, s, n: s });
const DATA = {
  prefab: 'A', length: 1, runLength: 1, span: 1, ops: [], materials: [null],
  transforms: [{ path: 'A', parent: -1, p: [0, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1], active: true }],
  systems: [{
    path: 'A/S', t: 0, xf: { p: [0, 0, 0], q: [0, 0, 0, 1], s: [1, 1, 1] }, space: 0, scaling: 1, seed: 1, playAt: 0, stopAt: null, hideAt: null, end: 1,
    main: { duration: 1, loop: false, simSpeed: 1, delay: C(0), lifetime: C(1), speed: C(0), size: [C(1), C(1), C(1)], size3: false, rot: [C(0), C(0), C(0)], rot3: false, flip: 0, color: { m: 0, a: [1, 1, 1, 1], b: [1, 1, 1, 1] }, gravity: C(0), max: 1 },
    emission: { rate: C(0), bursts: [] }, shape: null,
    render: { mode: 0, mat: 0, visible: true, lengthScale: 1, velocityScale: 0, fudge: 0, order: 0, align: 0, minSize: 0, maxSize: 1 },
  }],
} as unknown as EffectData;

/** The layer the particles of the effect `key` draw at. */
function particles(key: string): number {
  const world = new ParticleWorld({ texture: () => null, geometry: () => null });
  const def = new EffectDef(key, DATA, () => null);
  (def.drawn as boolean[])[0] = true;
  world.batch(def, 0, 1);
  return world.group.children[0]?.renderOrder ?? 0;
}

describe('what lies on what over the table', () => {
  it('a finisher covers the numbers, the damage of the hero and the hand stay over it; other effects are under the numbers', () => {
    const fire = particles('finisher.CATAFX_Cataclysm_Large');
    expect(fire).toBeGreaterThan(LAYER.number);
    expect(fire).toBeLessThan(LAYER.handOverCover);
    expect(LAYER.heroSplat).toBeGreaterThan(LAYER.handOverCover);
    expect(LAYER.heroSplatNumber).toBeGreaterThan(LAYER.heroSplat);
    for (const key of ['impact', 'hero.impact', 'triple.merge', 'end.round.hero']) expect(particles(key), key).toBeLessThan(LAYER.splat);
  });

  it('its meshes lie among its particles', () => {
    const rig = new NodeRig({
      ...DATA, nodes: [{ path: 'A', t: 0, mesh: 'q', mats: [null], sort: [0, 0], visible: true }],
    }, new Map(), [], true);
    rig.order = [3];
    const m = new EffectMeshes(rig, { geometry: () => new THREE.PlaneGeometry(1, 1), material: () => undefined, slot: () => null, texture: () => new THREE.Texture() });
    expect(m.group.children[0]?.renderOrder).toBe(LAYER.cover + 3);
  });

  it('the hand is over a covering effect only while it plays, the parts added meanwhile too', () => {
    const root = new THREE.Group(), body = new THREE.Group();
    const part = (order: number): THREE.Mesh => { const m = new THREE.Mesh(); m.renderOrder = order; body.add(m); return m; };
    root.add(body);
    const card = part(LAYER.hand), number = part(LAYER.handNumber);
    raiseHand(root, false);
    expect(card.renderOrder).toBe(LAYER.hand);
    raiseHand(root, true);
    const late = part(LAYER.handGem);
    raiseHand(root, true);
    expect([card, late, number].map((m) => m.renderOrder)).toEqual([0, 1, 2].map((k) => LAYER.handOverCover + k));
    raiseHand(root, false);
    expect([card, late, number].map((m) => m.renderOrder)).toEqual([LAYER.hand, LAYER.handGem, LAYER.handNumber]);
  });

  it('only the finishers and the Fatigue card\'s smoke cover', () => {
    expect(['finisher.Silvermoon_Strike_Small_Friendly', 'std.fatigue.death', 'hero.impact', 'std.hero.fatigue'].map(COVERS)).toEqual([true, true, false, false]);
  });
});

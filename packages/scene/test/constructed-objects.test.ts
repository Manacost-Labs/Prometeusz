// The standard table's objects as the client's prefabs and clips have them (S2 of docs/fidelity.md).
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { overrideShift } from '../src/constructed/actors.ts';
import { eliteNode } from '../src/constructed/recipes.ts';
import type { SecInstance, SecScene } from '../src/render/section.ts';

describe('a card\'s own parts', () => {
  it('the dragon of a legendary, by its node in every prefab; nothing else', () => {
    for (const path of [
      'Card_Play_Weapon/RootObject/Unique_Weapon_Dragon', 'Card_Play_Location/RootObject/Unique_Ally_Dragon/Mesh',
      'Card_Hand_Ability/RootObject/InHand_Ability_Unique_Dragon', 'Card_Hand_Ability/RootObject/InHand_Ability_Unique_Dragon_Premium',
      'Card_Hand_Hero/RootObject/HeroCard_InHand_EliteDragon (1)',
    ]) expect(eliteNode(path), path).toBe(true);
    for (const path of ['Card_Play_Weapon/RootObject/Mesh', 'Card_Play_Weapon/RootObject/AttackObject/Weapon_Attack_mesh', 'Card/Unique_Ally_Dragonfly']) {
      expect(eliteNode(path), path).toBe(false);
    }
  });

  it('a node goes from the prefab\'s place to its override for the screen, with what is under it', () => {
    const at = (path: string, parent: number, p: number[], s: number[]) => ({ path, parent, p, r: [0, 0, 0, 1], s, active: true });
    const xyz = (x: number, y: number, z: number) => ({ x, y, z });
    const weapon = {
      transforms: [at('W', -1, [0, 0, 0], [2, 2, 2]), at('W/AttackObject', 0, [-0.6, 0.4, -0.45], [1.5, 1.5, 1.5]), at('W/AttackObject/Text', 1, [1, 0, 0], [1, 1, 1])],
      nodes: [],
      behaviours: [{
        class: 'TransformOverride', path: 'W/AttackObject',
        fields: {
          m_screenCategory: [4, 1], m_localPosition: [xyz(-0.538, 0.202, -0.385), xyz(-0.6, 0.4, -0.45)],
          m_localScale: [xyz(1, 1, 1), xyz(1.5, 1.5, 1.5)], m_localRotation: [{ ...xyz(0, 0, 0), w: 1 }, { ...xyz(0, 0, 0), w: 1 }],
        },
      }],
    } as unknown as SecInstance;
    const section = { actors: { 'std.weapon': weapon } } as unknown as SecScene;
    // The section leaves the root out: the word one unit to the right of the prefab's sword.
    const word = new THREE.Vector3(-0.6 + 1.5, 0.4, -0.45);
    const pc = overrideShift(section, 'std.weapon', '/AttackObject', false);
    const moved = word.clone().applyMatrix4(pc ?? new THREE.Matrix4());
    expect(moved.toArray().map((v) => Number(v.toFixed(3)))).toEqual([0.462, 0.202, -0.385]);
    const phone = overrideShift(section, 'std.weapon', '/AttackObject', true);
    expect(word.clone().applyMatrix4(phone ?? new THREE.Matrix4()).distanceTo(word)).toBeLessThan(1e-6);
    expect(overrideShift(section, 'std.weapon', '/HealthObject', false)).toBeNull();
    expect(overrideShift(null, 'std.weapon', '/AttackObject', false)).toBeNull();
  });
});

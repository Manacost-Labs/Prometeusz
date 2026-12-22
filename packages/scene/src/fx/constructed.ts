// The effects of a Constructed game whose meshes the scene draws (docs/fidelity.md, session 4), apart from the shared
// ones of `MESH_EFFECTS` (`fx/index.ts`): their clips move their materials too (`NodeRig` with `materials`).
import type { Clip } from '../screens/clips.ts';
import type { NodeOp } from './nodes.ts';
import type { EffectData } from './types.ts';

/** Effects of particles.json drawn with their meshes on P2l's table alone. */
export const CN_MESH_EFFECTS: ReadonlySet<string> = new Set([
  // The class banner of a secret that goes off: its shield, rings and daggers.
  'std.secret.banner.mage', 'std.secret.banner.hunter', 'std.secret.banner.paladin', 'std.secret.banner.rogue', 'std.secret.banner.wanderer',
  'std.mana.spawn',
]);

/**
 * A new crystal (`ManaCrystal`, clips.json): the comets and shards of `mana_spawn_edit` fly together, its flash comes at
 * 1.0 s, the gem shows at 1.017 s (`ManaGemBirth`), falls into its place and lies still from 1.55 s: the rack's own
 * crystal takes over there. A temporary one has `mana_spawn_edit_temp`; its gem is the rack's from the flash on.
 */
export const MANA_BIRTH = { gem: 1.017, still: 1.55 } as const;

const SPAWN = 'Resource/ManaSpawnEffects/ManaSpawn1';
const TEMP = 'Resource/Temp_ManaSpawnEffects/ManaTempSpawn';

const MANA_OPS: Readonly<Record<string, readonly NodeOp[]>> = {
  '': [
    { t: 0, op: 'show', node: SPAWN, visible: true, children: true }, { t: 0, op: 'anim', node: SPAWN, clip: 'mana_spawn_edit.f2f8d21d' },
    { t: 0, op: 'anim', node: 'Resource/Gem_Mana', clip: 'ManaGemBirth.ba2ce0e2' },
    { t: MANA_BIRTH.still, op: 'active', node: 'Resource', value: false },
  ],
  temp: [
    { t: 0, op: 'show', node: `${SPAWN}/FakeShadow_Quad`, visible: false }, { t: 0, op: 'show', node: 'Resource/Gem_Mana', visible: false },
    { t: 0, op: 'show', node: TEMP, visible: true, children: true }, { t: 0, op: 'anim', node: TEMP, clip: 'mana_spawn_edit_temp.cb8ba3f3' },
  ],
};

/** A clip with its colours named as `NodeRig` reads a material's (`_Color.a` -> `material._Color.a`): the pack names both ways. */
export function cnClip(clip: Clip): Clip {
  return { ...clip, curves: clip.curves.map((c) => (c.prop === 'float' && c.attr && /^_\w+\.[xyzwrgba]$/.test(c.attr) ? { ...c, attr: `material.${c.attr}` } : c)) };
}

/**
 * An effect of particles.json as a Constructed game plays it. `ManaCrystal`'s birth is code: its prefab has no FSM, so
 * the pack plays every system of it, the shatter of a crystal destroyed and the motes of one spent among them.
 */
export function cnEffect(key: string, data: EffectData): EffectData {
  if (key !== 'std.mana.spawn') return data;
  const { '': ops = [], ...variants } = MANA_OPS;
  return {
    ...data, systems: [], ops, runLength: MANA_BIRTH.still, length: MANA_BIRTH.still,
    variants: Object.fromEntries(Object.entries(variants).map(([name, list]) => [name, { length: MANA_BIRTH.still, systems: [], ops: list }])),
  };
}

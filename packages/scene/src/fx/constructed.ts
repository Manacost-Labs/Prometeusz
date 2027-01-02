// The effects of a Constructed game whose meshes the scene draws (docs/fidelity.md, session 4), apart from the shared
// ones of `MESH_EFFECTS` (`fx/index.ts`): their clips move their materials too (`NodeRig` with `materials`).
import type { Clip } from '../screens/clips.ts';
import { rotate, type Vec3 } from '../layout.ts';
import { withClipIds, type NodeEffectData, type NodeOp, type NodeTransform } from './nodes.ts';
import type { EffectData } from './types.ts';

/** Effects of particles.json drawn with their meshes on P2l's table alone. */
export const CN_MESH_EFFECTS: ReadonlySet<string> = new Set([
  // The class banner of a secret that goes off: its shield, rings and daggers.
  'std.secret.banner.mage', 'std.secret.banner.hunter', 'std.secret.banner.paladin', 'std.secret.banner.rogue', 'std.secret.banner.wanderer',
  'std.mana.spawn',
  // A weapon equipped: the glow it comes out of.
  'std.weapon.summon', 'std.weapon.summon.opponent',
  // A weapon destroyed: its pieces.
  'std.weapon.death',
  // A card played: the lines over ours, the red glow of the opponent's back.
  'std.hand.out', 'std.hand.out.weapon', 'std.hand.out.location', 'std.hand.out.hero', 'std.hand.out.spell',
  'std.hidden.out', 'std.hidden.out.weapon', 'std.hidden.out.hero',
  // A card into a hand: the lines and the echo over ours, the red glow of the opponent's.
  'std.hand.summon', 'std.hand.summon.spell', 'std.hand.summon.weapon', 'std.hand.summon.location', 'std.hand.summon.hero', 'std.hidden.summon',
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

/** The ops of an effect's variants, each a rig of its own beside the effect's. */
export function cnRuns(key: string, d: NodeEffectData): (readonly [string, readonly NodeOp[]])[] {
  if (!CN_MESH_EFFECTS.has(key)) return [];
  return Object.entries(d.variants ?? {}).map(([name, v]) => [name, withClipIds((v.ops ?? []) as readonly NodeOp[], d)] as const);
}

/** The effect's ops with a renderer hidden in the prefab shown as its clip starts: these clips switch it on themselves. */
function lit(data: EffectData): readonly NodeOp[] {
  const hidden = new Set((data as NodeEffectData).nodes?.filter((n) => !n.visible).map((n) => n.path));
  const ops = (data.ops ?? []) as readonly NodeOp[];
  return ops.flatMap((o) => (o.op === 'anim' && o.node && hidden.has(o.node) ? [{ t: o.t, op: 'show', node: o.node, visible: true }, o] : [o]));
}

const HERO_ICE = 'Card_Play_Hero_Frozen/GameObjectContainer';

/**
 * The shards of a hero's ice where its birth has put them: `Regular Frame` sets the container's size to 1, and the pack
 * writes the systems its `Death` plays as the prefab has them, before that (1.29, 1.21, 1.246).
 */
function regularIce(data: EffectData): EffectData {
  const transforms = data.transforms as unknown as readonly NodeTransform[];
  const place = (t: NodeTransform): Vec3 => {
    const parent = transforms[t.parent];
    const [x = 0, y = 0, z = 0] = t.p;
    // The root's own size is the actor's (`EffectInstance.scale`).
    if (!parent || t.parent === 0) return [x, y, z];
    const s = t.path.startsWith(`${HERO_ICE}/`) && parent.path !== HERO_ICE ? parent.s : [1, 1, 1];
    const [rx, ry, rz] = rotate((parent.r ?? [0, 0, 0, 1]) as [number, number, number, number], [x * (s[0] ?? 1), y * (s[1] ?? 1), z * (s[2] ?? 1)]);
    const at = place(parent);
    return [at[0] + rx, at[1] + ry, at[2] + rz];
  };
  return {
    ...data,
    systems: data.systems.map((s) => {
      const t = transforms.find((n) => n.path === s.path);
      return t && 'playOn' in s ? { ...s, xf: { ...s.xf, p: place(t), s: t.s } } : s;
    }),
  };
}

/**
 * A weapon's pieces (`effect:std.weapon.death`): they show at 1.0 s where the prefab has them (the clip that would move
 * them is a null reference in the client) and iTween takes them, evenly over a second, from their `_Color` to nothing.
 */
const PIECES = 'Card_Play_Weapon_Death/Card_InPlay_HeroWeapon_Destruction';
const PIECES_AT = 1;
export const PIECES_FADE = 'std.weapon.death.fade';
const PIECE_NAMES = Array.from({ length: 12 }, (_, i) => `Weapon_InPlay_Debris${String(i + 1)}`);

/** The clips the pack does not have, written after the FSM's own tweens. */
export const CN_CLIPS: ReadonlyMap<string, Clip> = new Map([[PIECES_FADE, {
  name: PIECES_FADE, length: 1,
  curves: PIECE_NAMES.map((path) => ({
    path, prop: 'float', attr: 'material._Color.a', keys: [{ t: 0, v: [1], in: [-1], out: [-1] }, { t: 1, v: [0], in: [-1], out: [-1] }],
  })),
}]]);

/** The dragon's pieces of a legendary weapon move by an Animator's state the pack has no clip of: not drawn. */
function pieces(data: EffectData): EffectData {
  const d = data as NodeEffectData;
  return {
    ...data, variants: null, nodes: (d.nodes ?? []).filter((n) => n.path.startsWith(`${PIECES}/`)),
    ops: [...(data.ops ?? []).filter((o) => o.op !== 'anim'), { t: PIECES_AT, op: 'anim', node: PIECES, clip: PIECES_FADE }],
  } as EffectData;
}

/**
 * An effect of particles.json as a Constructed game plays it. `ManaCrystal`'s birth is code: its prefab has no FSM, so
 * the pack plays every system of it, the shatter of a crystal destroyed and the motes of one spent among them.
 */
export function cnEffect(key: string, data: EffectData): EffectData {
  if (key === 'std.hero.frozen') return regularIce(data);
  if (key === 'std.weapon.death') return pieces(data);
  if (!CN_MESH_EFFECTS.has(key)) return data;
  if (key !== 'std.mana.spawn') return { ...data, ops: lit(data) };
  const { '': ops = [], ...variants } = MANA_OPS;
  return {
    ...data, systems: [], ops, runLength: MANA_BIRTH.still, length: MANA_BIRTH.still,
    variants: Object.fromEntries(Object.entries(variants).map(([name, list]) => [name, { length: MANA_BIRTH.still, systems: [], ops: list }])),
  };
}

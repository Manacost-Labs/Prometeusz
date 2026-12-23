// What the client shows on the table only while a look changes, and the badges its code switches on (docs/scene.md "The
// changes of a look"): the templates cut from the scene section, how long each change plays, and its curves. Every number
// is the pack's (fsm.json, clips.json); `render/changes.ts` draws them.
import type { FsmDoc, Loaded, PlaceOptions, SecInstance, SecScene } from './section.ts';
import { ease } from '../easing.ts';
import { easeOf } from '../fx/nodes.ts';
import { ARMOR_CLOSED } from '../screens/kit.ts';
import type { DetailTemplate, Part, Template, TemplateName } from './kit.ts';
import type { TauntName } from '../constructed/signature.ts';

/**
 * How long each change plays, ms: a track takes its `*Turn` from 0 to 1 in a straight line over it. `on`: the look comes;
 * `off`: it goes.
 */
export const DETAIL_MS = {
  /** `HeroPower_Used`, `HeroPower_Restore`. */
  used: { on: 533, off: 433 },
  /** `effect:taunt`: 0.6 s of nothing, 0.4 s of growth, 1.0 s of gleam; the shards 1.2 s. */
  taunt: { on: 2000, off: 1200 },
  /** `spell:divine.shield`: 0.6 s of nothing, 0.5 s of growth; its death 0.6 s. */
  shield: { on: 1100, off: 600 },
  /** `spell:stealth`: there at once; `Fade` 0.5 s. */
  stealth: { on: 0, off: 500 },
  /** `spell:reborn`: 0.4 s, then `FX_Reborn_Birth`; gone at once. */
  reborn: { on: 1733, off: 0 },
  /** `spell:std.silence`. */
  silence: { on: 500, off: 500 },
  /** `Card_Play_Ally_Dormant_Birth`, `_Death`. */
  dormant: { on: 1833, off: 1000 },
  /** `spell:std.spellburst`, `spell:std.frenzy`: `ActionState` holds the crack this long. */
  burst: { on: 0, off: 400 },
  /** `spell:hero.armor`: State 3 (0.5 s) and State 2 (0.65 s); the shake 0.3 s and the split until its colour is gone. */
  armor: { on: 1150, off: 1133 },
  /** `spell:std.hero.taunt`: Idle State's tween (`easeOutElastic`); Death's 0.4 s. */
  heroTaunt: { on: 700, off: 400 },
  /** `spell:std.hero.windfury`: the second curl comes 0.2 s after the first; Cancel fades both in 0.5 s. */
  heroWindfury: { on: 200, off: 500 },
  /** `spell:std.secret.locked`: shut at once (the doors' clip is not in the pack), gone 0.5 s into Death. */
  lock: { on: 0, off: 500 },
  /** `actor:tier.badge`, Action: its longest punch, the shield's 3.2 s after 0.05 s (`TIER_BADGE`). */
  badge: { on: 3250, off: 0 },
  /** `Bacon_TilePlayer_Spawn_glow`. */
  reveal: { on: 1900, off: 0 },
  /** `spell:duo.portal`: green while the card goes in (`Card_Hand_Ally_PortalEnter`, 1 s), then back to blue (`scaleTime`). */
  pass: { on: 1400, off: 0, card: 1000 },
  /** `spell:std.battlecry`: `battlecry` itself, 0.08 to 1 (`inQuad`) and, at the cry, 1 to 0 (`outQuad`). */
  battlecry: { on: 100, off: 500 },
} as const;

/** The seconds a change has played: `turn` of its `ms`. */
export const played = (turn: number, ms: number): number => (Math.min(Math.max(turn, 0), 1) * ms) / 1000;

const share = (t: number, from: number, length: number): number => Math.min(Math.max((t - from) / length, 0), 1);

/** The taunt shield's size as its FSM leaves it, and what it grows from (`SetScale`). */
const TAUNT = { scale: 0.977574, from: 0.1, wait: 0.6, grow: 0.4 } as const;

/** The taunt shield `t` s into its birth, of its size at rest; 0 before it shows. */
export function tauntGrowth(t: number): number {
  if (t < TAUNT.wait) return 0;
  return (TAUNT.from + (TAUNT.scale - TAUNT.from) * ease('outElastic', share(t, TAUNT.wait, TAUNT.grow))) / TAUNT.scale;
}

/** The gleam over a new taunt shield: null while it is off, else its `_ScrollX` (0.4 to -0.4 in 1 s, flat at both ends). */
export function tauntGleam(t: number): number | null {
  if (t < TAUNT.wait || t >= DETAIL_MS.taunt.on / 1000) return null;
  const u = share(t, TAUNT.wait + TAUNT.grow, 1);
  return 0.4 - 0.8 * u * u * (3 - 2 * u);
}

/** The shards' clip is played this long; its speed is the curve below, from 1 to 0 over it (`CurveFloat`, `MultiplyValue`). */
const SHARDS = { time: 0.2, from: 0.7, slope: 9.758723, to: -0.5, fade: 0.5 } as const;
const SHARD_STEPS = 40;
/** The time of `Take 001` at each step of `SHARDS.time`: the sum of its speed (допущение: how the action joins the two). */
const SHARD_TIMES = (() => {
  const out = [0];
  const speed = (t: number): number => {
    const u = t / SHARDS.time;
    const h = (2 * u ** 3 - 3 * u ** 2 + 1) * SHARDS.from + (u ** 3 - 2 * u ** 2 + u) * SHARDS.time * SHARDS.slope + (3 * u ** 2 - 2 * u ** 3) * SHARDS.to;
    return h * (1 - u);
  };
  const dt = SHARDS.time / SHARD_STEPS;
  for (let i = 0; i < SHARD_STEPS; i++) out.push((out[i] ?? 0) + Math.max(speed((i + 0.5) * dt), 0) * dt);
  return out;
})();

/** Where in `Take 001` the shards of a broken taunt are at `t` s, and how much of them is left (`iTweenFadeTo` 0.5 s). */
export function tauntShards(t: number): { clip: number; fade: number } {
  const x = share(t, 0, SHARDS.time) * SHARD_STEPS;
  const i = Math.min(Math.floor(x), SHARD_STEPS - 1);
  const a = SHARD_TIMES[i] ?? 0;
  return { clip: a + ((SHARD_TIMES[i + 1] ?? a) - a) * (x - i), fade: t >= SHARDS.fade ? 0 : Math.min(Math.max(1 - easeOf(27, t / SHARDS.fade), 0), 1) };
}

/** The divine shield `t` s into its birth: its size, and the veil's alpha (1 to its rest 0.549 in 0.3 s). */
export function shieldBirth(t: number): { size: number; veil: number } {
  return { size: t < 0.6 ? 0 : ease('outElastic', share(t, 0.6, 0.5)), veil: 1 + (0.54902 - 1) * share(t, 0.6, 0.3) };
}

/** The divine shield `t` s into its death: its container's size of its rest (0.92 to 1) and the glow's `_TintColor`. */
export function shieldDeath(t: number): { size: number; glow: number } {
  const u = share(t, 0, 0.6);
  return { size: 1 + (1 / 0.92 - 1) * u * u, glow: 0.192157 * u * u };
}

/** The crack of the armor's end: what moves it (`iTweenShakePosition` 0.1 in 0.3 s) and how much of the halves is left. */
export const ARMOR_END = { shake: 0.1, shaken: 0.3, fadeAt: 0.8, fade: 1 / 3 } as const;

/** One frame of a shake at 60 a second: iTween's random step, smaller to its end; the same for the same time. */
export function shakeAt(t: number, out: [number, number, number]): void {
  const left = t < ARMOR_END.shaken ? ARMOR_END.shake * (1 - t / ARMOR_END.shaken) : 0;
  const frame = Math.floor(t * 60 + 1e-6);
  for (let k = 0; k < 3; k++) out[k] = left * (2 * noise(frame, k) - 1);
}

/** 0..1 by two whole numbers, always the same. */
export function noise(a: number, b: number): number {
  let h = Math.imul(a ^ Math.imul(b + 1, 0x9e3779b1), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 0x100000000;
}

/**
 * When a golden minion glints: `AllyInPlay_GlintIdle` (2.167 s). The pause of `RandomPlayAnimation` is not in the pack
 * (its fields came empty): this is the one of a golden location's glints, whose FSM is (`std.location.premium`: 1.55 s and
 * 2 to 5 s more, one chance in two; допущение). The seconds into the clip at scene time `time`, null in a pause.
 */
export function glintAt(time: number, seed: number): number | null {
  const cell = GLINT.clip + GLINT.wait + GLINT.max;
  const at = time + noise(seed, 0) * cell;
  const n = Math.floor(at / cell);
  if (noise(seed, n * 2 + 1) < 0.5) return null;
  const t = at - n * cell - GLINT.wait - GLINT.min - noise(seed, n * 2 + 2) * (GLINT.max - GLINT.min);
  return t >= 0 && t < GLINT.clip ? t : null;
}
const GLINT = { clip: 2.166667, wait: 1.55, min: 2, max: 5 } as const;

/** The clips the changes play, by `loadInstanceClips`' names (`<clip>:<its first curve's node>` tells two of a name apart). */
export const DETAIL_CLIPS = {
  shards: 'Take 001:TauntShield_mesh0',
  rebornBirth: 'FX_Reborn_Birth',
  rebornIdle: 'FX_Reborn_Idle',
  dormantBirth: 'Card_Play_Ally_Dormant_Birth',
  dormantDeath: 'Card_Play_Ally_Dormant_Death',
  glint: 'AllyInPlay_GlintIdle',
  armor: 'ArmorShield:Armor_L_mesh',
  armorSplit: 'ArmorShield:Armor_Broken_R_mesh',
  armorFlash: 'Armor_Spawn_flash',
  armorWeld: 'Armor_Spawn_weld',
  tileGlow: 'Bacon_TilePlayer_Spawn_glow',
} as const;

/** The broken pieces of a taunt shield: their clip's name and the node it plays on. */
export type Shards = { clip: string; node: string } | null;

/**
 * The pieces of the plain shield and of the signature frames' own (`constructed/signature.ts`). The clip of the usual
 * signature frame is a Mecanim one on a legacy component: whether the client plays it is not known, its pieces fade
 * where they are.
 */
export const TAUNT_SHARDS: Readonly<Record<'plain' | TauntName, Shards>> = {
  plain: { clip: DETAIL_CLIPS.shards, node: '/Taunt_Shield_Death2' },
  'taunt.signature': null,
  'taunt.signature.25': { clip: 'Taunt_Signature25_Destroyed_Anim', node: '/Taunt_Signature25/Taunt_Signature25_Destroyed_Model' },
  'taunt.signature.26': { clip: 'Signature26_Taunt_Shield_Destroyed_Anim', node: '/Taunt_Signature26_Shield_Destroyed_Model' },
};

/** The clip files (`scene/clips/index.json`) of the changes a replay with these templates can show. */
export function detailClipFiles(templates: ReadonlySet<TemplateName>): string[] {
  const of: [TemplateName, string][] = [
    ['taunt', 'spells.taunt'], ['tauntGolden', 'spells.taunt'], ['armor', 'spells.hero.armor'],
    ['reborn', 'spells.reborn|Card_Play_Ally_Reborn/GameObjectContainer'],
    ['dormant', 'spells.std.dormant|Card_Play_Ally_Dormant/GameObjectContainer'], ['minionGolden', 'actors.minion.premium'],
    ['teamGlow', `actors.leaderboard.team|PlayerLeaderboardTeamDuo${TEAM_GLOW} Full`],
    ['rope', 'spells.turn.timer|TurnTimer'], ['rope', 'spells.turn.timer|TurnTimer/TurnTimer_Spiral'], ['rope', 'spells.turn.timer|TurnTimer/TurnTimer_Wick'],
  ];
  return [...new Set(of.filter(([t]) => templates.has(t)).map(([, file]) => file))];
}

const TEAM_GLOW = '/HistoryTile_Team/RootObject/Scaler/SpawnFX/Glow_plane';
const GOLD_DRAGON = { dragon: 'GenFX_Card_InHand_BannerAtlas_Premium', shadow: 'GenFX_Card_InHand_DragonShadow_Premium' } as const;

type Recipe = (s: SecScene, l: Loaded, fsm: FsmDoc | null) => Template | null;

/** The transparent quad's program by its properties (`_MainTex`, `_Color`, `_LightingBlend`): the one of `Unlit_TextureColor`. */
const quadShader = (list: Part[]): Part[] => list.map((p) => ({
  ...p, mats: p.mats.map((m) => (m.shader === 'Hero/Unlit_Transparent' ? { ...m, shader: 'Hero/Unlit/Unlit_TextureColor' } : m)),
}));

/** The recipes of `DetailTemplate` (`parts` passed in: `render/section.ts` imports this file). */
export function detailRecipes(parts: (inst: SecInstance, loaded: Loaded, o?: PlaceOptions) => Part[]): Record<DetailTemplate, Recipe> {
  const some = (list: Part[], rig?: Template['rig']): Template | null => (list.length > 0 ? { parts: list, anchors: {}, ...(rig && { rig }) } : null);
  /** The nodes of a spell under `under`, its tree with them. */
  const spell = (key: string, take: PlaceOptions): Recipe => (s, l) => {
    const a = s.spells[key];
    return a ? some(quadShader(parts(a, l, { keepRoot: true, all: true, ...take })), { transforms: a.transforms, ...(take.poses && { poses: take.poses }) }) : null;
  };
  /**
   * The golden prefab's dragon is laid out on the golden cards' banner atlas, but lists a texture that is blank there (a flat
   * grey shape), its shadow too: both take the atlas's own materials (as `handDragon` of a golden hand card).
   */
  const dragon = (key: string, golden: boolean, under = '/Unique_Ally_Dragon'): Recipe => (s, l) => {
    const a = s.actors[key];
    if (!a) return null;
    const list = parts(a, l, { under, golden });
    if (!golden) return some(list);
    return some(list.map((p) => {
      const id = s.materials.find((m) => m.name === (p.name.endsWith('_shadow') ? GOLD_DRAGON.shadow : GOLD_DRAGON.dragon))?.id;
      const mat = id === undefined ? undefined : l.material(id);
      return mat ? { ...p, mats: p.mats.map(() => mat) } : p;
    }));
  };
  const taunt = (key: string): Recipe => (s, l, fsm) => {
    const a = s.spells[key];
    const shards = a?.transforms.find((t) => t.path.endsWith('/Taunt_Shield_Death2'));
    if (!a || !shards) return null;
    const k = TAUNT.scale;
    return spell(key, { skip: ['/Taunt_Shield_mesh'], poses: { [shards.path]: { s: [k, k, k] } } })(s, l, fsm);
  };
  return {
    dragon: dragon('minion', false),
    dragonGolden: dragon('minion.premium', true),
    dragonSpell: dragon('bob.spell', false, '/Unique_Ability_Dragon'),
    tauntFx: taunt('taunt'),
    tauntFxGolden: taunt('taunt.premium'),
    rebornShards: spell('reborn', { under: '/GameObjectContainer/Shatter/FX_Reborn_Minion_Fragments/' }),
    dormantFx: spell('std.dormant', { under: '/mesh_Dormant_Glass/' }),
    spellburst: spell('std.spellburst', {}),
    frenzy: spell('std.frenzy', {}),
    battlecry: spell('std.battlecry', {}),
    glints: (s, l) => {
      const a = s.actors['minion.premium'];
      return a ? some(parts(a, l, { under: '/Glints/' }), { transforms: a.transforms.map((t, i) => (i === 0 ? { ...t, p: [0, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1] } : t)) }) : null;
    },
    teamGlow: (s, l) => {
      const a = s.actors['leaderboard.team'];
      return a ? some(parts(a, l, { under: TEAM_GLOW })) : null;
    },
    // Read when it is cut, not as the files load: `screens/kit.ts` imports `render/section.ts`, which calls this.
    armorFx: (...a) => spell('hero.armor', { skip: ['/Armor/'], poses: ARMOR_CLOSED })(...a),
  };
}

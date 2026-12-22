// The templates of the signature cards (docs/assets.md "Signature cards"), cut out of the scene section as the standard
// game's are (`recipes.ts`): the full-height hand cards, the actors in play and their taunt shields. Every material is
// marked `signature`: it is drawn by its formula (`render/signature-formulas.ts`). The portrait's material still wears
// the prefab's stand-in: `portraitMat` gives it the card's shader and shadow.
import * as THREE from 'three';
import type { Kit, Part, Template } from '../render/kit.ts';
import type { MatDef, TexRef } from '../render/materials.ts';
import type { SecBehaviour, SecInstance } from '../render/section.ts';
import {
  LOCATION_FRAME, LOCATION_PIVOTS, LOCATION_SHOWN, RUNE_SKIP, runeSlots, TEXTS, type Helpers, type Loaded, type PlaceOptions, type Recipe,
} from './recipes.ts';
import {
  SIGNATURE_ACTORS, SIGNATURE_TAUNTS, type SignatureActor, type SignatureCard, type SignatureTaunt, type SignatureTemplate,
} from './signature.ts';
import { textStates } from './signature-text.ts';

/** The texts' anchors by the fields of `Actor` that hold them: the frames name their nodes each its own way. */
const FIELDS = {
  NameUberText: 'm_nameTextMesh', PowersUberText: 'm_powersTextMesh', RaceUberText: 'm_raceTextMesh', MultiRaceUberText: 'm_multiRaceTextMesh',
  CostUberText: 'm_costTextMesh', AttackUberText: 'm_attackTextMesh', HealthUberText: 'm_healthTextMesh', ArmorUberText: 'm_armorTextMesh',
} as const;

/** What a hand prefab keeps off and the code shows by the card: the gem of its rarity, the oldest frame's race plates. */
const HAND_SHOWN: ReadonlySet<string> = new Set([
  'RarityGem_Common_Mesh', 'RarityGem_Rare_Mesh', 'RarityGem_Epic_Mesh', 'RarityGem_Legendary_Mesh', 'RacePlate_Mesh', 'Multi_RacePlate_Mesh ',
]);
/**
 * What no signature card of the table shows: the states' and the ghost's planes, the shadows of a card on the table (the
 * plain cards' neither), the Battlegrounds', the Mercenaries' and the quests' parts, a card's back side, and the minion
 * card kept inside the hero's.
 */
const HAND_SKIP = [
  '/CardStateMgr/', '/GhostCard/', 'VFX/', '/Shadow_Mesh', '/ShadowUnique', '/Shadow_Unique', 'NonQuestObjects', 'Quest_Text_Tray', 'CardTypeBannerAnchor',
  'Card_Hidden', 'MulticlassRibbon', 'EventBanner', 'SpeedWing', 'LockIcon', 'RuneBanner/', 'RuneTray/', 'FactionBannerContainer', '/Card_Hand_Ally_Signature_Evergreen/',
];
const PLAY_SKIP = ['/CardStateMgr/', 'AttackObject'] as const;

/** Its card back (`DiffuseColor`) looks down, and Deathwing's lies over the picture: only its own side is drawn. */
const signed = (m: MatDef): MatDef => ({ ...m, signature: true, ...(m.shader === 'Hero/Diffuse/DiffuseColor' && { oneSided: true }) });
/** The materials marked, the same object for the same material. */
function marked(l: Loaded): Loaded {
  const made = new Map<string, MatDef | undefined>();
  return {
    geometry: (id) => l.geometry(id),
    material(id) {
      if (!made.has(id)) {
        const m = l.material(id);
        made.set(id, m && signed(m));
      }
      return made.get(id);
    },
  };
}

/** The minion card a hero's prefab keeps inside: none of it is the hero's. */
const NESTED = '/Card_Hand_Ally_Signature_Evergreen/';

const actorFields = (a: SecInstance): Record<string, unknown> => a.behaviours?.find((b: SecBehaviour) => b.class === 'Actor')?.fields ?? {};

/** The anchors and the ems of the actor's texts. */
function texts(h: Helpers, a: SecInstance): Pick<Template, 'anchors'> & { ems: Record<string, number> } {
  const fields = actorFields(a);
  const anchors: Record<string, THREE.Matrix4> = {};
  const ems: Record<string, number> = {};
  for (const [key, field] of Object.entries(FIELDS)) {
    const node = (fields[field] as { node?: string } | null | undefined)?.node;
    const label = node ? h.uberLabel(a, node) : null;
    if (!label) continue;
    anchors[key] = label.at;
    ems[key] = label.em;
  }
  return { anchors, ems };
}

/**
 * The plane the outline of the card is drawn on. A hand frame's own mesh has the size and the place of the card in its
 * points: here it is the unit square of the plain cards' plane, turned as theirs is, and the rest is its matrix's.
 */
function outlinePlane(h: Helpers, a: SecInstance, l: Loaded): Part | undefined {
  const plane = h.parts(a, l, { under: '/CardStateMgr/Highlight/', skip: [NESTED] }).find((p) => /\/Highlight_Card_Plane(_Mesh)?$/.test(p.name));
  const points = plane?.geometry.getAttribute('position') as THREE.BufferAttribute | undefined;
  if (!plane || !points) return plane;
  const box = new THREE.Box3().setFromBufferAttribute(points);
  const size = box.getSize(new THREE.Vector3());
  if (Math.abs(size.x - 1) < 0.01) return plane;
  const unit = new THREE.Matrix4().compose(box.getCenter(new THREE.Vector3()), new THREE.Quaternion(0, 1, 0, 0), new THREE.Vector3(size.x, 1, size.z));
  const geometry = plane.geometry.clone().applyMatrix4(unit.clone().invert());
  return { ...plane, geometry, matrix: plane.matrix.clone().multiply(unit) };
}

/** The picture's child mesh (`Portrait_Mesh_BG`: the same picture on the frame's rim) is a portrait too. */
const portraits = (list: Part[]): Part[] => list.map((p) => (p.name.endsWith('/Portrait_Mesh_BG') ? { ...p, portrait: 0 } : p));

export function signatureRecipes(h: Helpers): Record<SignatureTemplate, Recipe> {
  const hand = (key: SignatureActor): Recipe => (s, plain, fsm) => {
    const a = s.actors[key];
    if (!a) return null;
    const l = marked(plain);
    const node = a.nodes.find((n) => n.path.endsWith('_CurvedText_Mesh'));
    const geometry = node ? l.geometry(node.mesh) : undefined;
    const matrix = node ? h.hierarchy(a, false)[node.t] : undefined;
    const plane = outlinePlane(h, a, l);
    const states = textStates(a, fsm, (...of) => h.hierarchy(...of));
    return {
      parts: portraits([...h.parts(a, l, { skip: HAND_SKIP, show: HAND_SHOWN }), ...h.parts(a, l, { under: '/RuneBanner/', skip: [...RUNE_SKIP, NESTED] })]),
      ...texts(h, a), runes: runeSlots(a, l),
      ...(geometry && matrix && { strip: { geometry, matrix } }),
      ...(plane && { outline: { plane, masks: new Map<string, THREE.Texture>() } }),
      ...(states && { texts: states }),
    };
  };
  const play = (key: SignatureActor): Recipe => (s, plain) => {
    const a = s.actors[key];
    if (!a) return null;
    const l = marked(plain);
    const o: PlaceOptions = key === 'std.location.signature' ? { show: LOCATION_SHOWN }
      : key === 'std.weapon.signature' ? { show: new Set(['Unique_Weapon_Dragon']) }
        // The hero's attack gem is `std:heroAttack`, the same mesh at the same place.
        : key === 'std.hero.signature' ? { skip: PLAY_SKIP } : {};
    const own = texts(h, a);
    const plane = outlinePlane(h, a, l);
    const parts = h.parts(a, l, o);
    return {
      parts, ems: own.ems,
      anchors: {
        ...h.anchors(a, TEXTS), ...own.anchors,
        ...(key === 'std.location.signature' && h.anchors(a, { [LOCATION_FRAME]: LOCATION_FRAME, ...Object.fromEntries(LOCATION_PIVOTS.map((p) => [p, p])) })),
      },
      ...(plane && { outline: { plane, masks: new Map<string, THREE.Texture>() } }),
    };
  };
  /**
   * A taunt's shield, or (`fx`) its gleam and its pieces, at the sizes its FSM leaves them: the shield's birth ends its
   * growth (`iTweenScaleTo`), its Death sets the pieces' (`SetScale`).
   */
  const taunt = (key: SignatureTaunt, fx: boolean): Recipe => (s, plain, fsm) => {
    const a = s.spells[key];
    if (!a) return null;
    const { poses } = h.spellPose(a, fsm);
    const death = fsm?.fsms[a.fsm?.[0] ?? '']?.states.find((x) => x.name === 'Death');
    for (const { action, params } of death?.actions ?? []) {
      const node = (params.gameObject as { node?: string } | undefined)?.node;
      const { x, y, z } = params;
      if (action === 'SetScale' && node && typeof x === 'number' && typeof y === 'number' && typeof z === 'number') poses[node] = { s: [x, y, z] };
    }
    const list = h.parts(a, marked(plain), { keepRoot: true, all: true, poses }).filter((p) => p.name.endsWith('_Shield_Mesh') !== fx);
    return list.length > 0 ? { parts: list, anchors: {}, rig: { transforms: a.transforms, poses } } : null;
  };
  return Object.fromEntries([
    ...SIGNATURE_ACTORS.map((key) => [`sig:${key}`, key.startsWith('std.hand.') ? hand(key) : play(key)] as const),
    ...SIGNATURE_TAUNTS.flatMap((key) => [[`sig:${key}`, taunt(key, false)] as const, [`sig:${key}:fx`, taunt(key, true)] as const]),
  ]) as Record<SignatureTemplate, Recipe>;
}

/** The shadow's slot of each picture's shader. */
const SHADOW_SLOT: Readonly<Record<string, string>> = { 'Custom/Card/Unlit_Portrait': '_SecondTex' };

/** The portrait's material as the card has it: its shader and the frame's shadow; its picture is the actor's to set. */
export function portraitMat(def: MatDef, card: SignatureCard, pool: Kit['poolTexture']): MatDef {
  const shadow = card.shadow === null ? null : pool?.(card.shadow) ?? null;
  const at: TexRef = { url: '', scale: [card.st[0], card.st[1]], offset: [card.st[2], card.st[3]], clamp: [true, true] };
  const slot = SHADOW_SLOT[card.shader] ?? '_ShadowTex';
  return {
    name: def.name, shader: card.shader, queue: def.queue, signature: true,
    tex: { _MainTex: at, ...(shadow && { [slot]: shadow }) },
    floats: { ...def.floats, ...(card.blend !== undefined && { _BlendIntensity: card.blend }) },
    colors: { ...def.colors, ...(card.tint && { _SecondTint: card.tint }) },
  };
}

/** The parts with the card's picture on their portraits. */
export const withPicture = (parts: readonly Part[], card: SignatureCard, pool: Kit['poolTexture']): Part[] => parts.map((p) => (p.portrait === null
  ? p : { ...p, mats: p.mats.map((m, i) => (i === p.portrait ? portraitMat(m, card, pool) : m)) }));

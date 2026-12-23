// The standard game's templates (P4t): the table and the actors `std.*` of P2l's pack (docs/assets.md "The standard
// game (P2l)"), cut out of the scene section as the Battlegrounds templates are (`render/section.ts`). Only a
// Constructed replay of a pack with `boards.standard` asks for them (`neededTemplates`); a pack without them (P2k)
// draws the stand-ins of P4r.
import * as THREE from 'three';
import type { Part, RuneSlot, StdTemplate, Template, UberLabel } from '../render/kit.ts';
import type { MatDef } from '../render/materials.ts';
import { GRYPHON } from './gryphon.ts';
import type { FsmDoc, Pose, SecBehaviour, SecInstance, SecScene } from '../render/section.ts';
import { sigilSpawn } from './sigil.ts';

/** Meshes and materials of the section as `sectionKit` loaded them. */
export interface Loaded {
  geometry(id: string): THREE.BufferGeometry | undefined;
  material(id: string): MatDef | undefined;
}

/** What `parts` of `render/section.ts` takes. */
export interface PlaceOptions {
  keepRoot?: boolean;
  poses?: Readonly<Record<string, Pose>>;
  under?: string;
  all?: boolean;
  show?: ReadonlySet<string>;
  skip?: readonly string[];
  only?: readonly string[];
  golden?: boolean;
  base?: THREE.Matrix4;
  portrait?: { node: string; index: number };
}

/** The section's helpers (passed in: `render/section.ts` imports this file). */
export interface Helpers {
  parts(inst: SecInstance, loaded: Loaded, o?: PlaceOptions): Part[];
  anchors(inst: SecInstance, names?: Readonly<Record<string, string>>): Record<string, THREE.Matrix4>;
  hierarchy(inst: SecInstance, keepRoot: boolean, poses?: Readonly<Record<string, Pose>>): THREE.Matrix4[];
  spellPose(spell: SecInstance, fsm: FsmDoc | null): { poses: Record<string, Pose>; show: Set<string> };
  uberLabel(inst: SecInstance, end?: string): UberLabel | null;
}

export type Recipe = (s: SecScene, l: Loaded, fsm: FsmDoc | null) => Template | null;

/** Stat and word nodes of the standard actors by the end of their path. */
export const TEXTS = {
  AttackUberText: '/AttackUberText', HealthUberText: '/HealthUberText', CostUberText: '/CostUberText',
  NameUberText: '/NameUberText', PowersUberText: '/PowersUberText', NameBanner: '/NameBanner_mesh',
  Description: '/Description_mesh', QuestText: '/Quest_Text',
  // A quest's "x/y" as its progress rises (`QuestController.m_ProgressText`, under `FX_Quest_Trigger`).
  QuestProgress: '/Quest_Progress_Text',
} as const;

/** A hand card's race plates' words (`RacePlate_mesh/RaceUberText`, `Multi_RacePlate_mesh/Multi_RaceUberText`). */
export const HAND_MARKS = { RaceUberText: '/RacePlate_mesh/RaceUberText', MultiRaceUberText: '/Multi_RaceUberText' } as const;
/**
 * A location's doors (`StdLocationActor`): the pivots its clips turn, by their path's end (some end in a space, the
 * plain prefab's right closed one does not), under `Location_InPlay`.
 */
export const LOCATION_PIVOTS = ['/SL_DoorOpen_Pivot ', '/SR_DoorOpen_Pivot ', '/SL_DoorClosed_Pivot ', '/SR_DoorClosed_Pivot ', '/SR_DoorClosed_Pivot'] as const;
export const LOCATION_FRAME = '/Card_InPlay_Ally/Location_InPlay';
/** What the prefab hides and those clips show: both pairs of doors and the shadow of the ajar ones. */
export const LOCATION_SHOWN: ReadonlySet<string> = new Set([
  'SL_DoorOpen_Location_InPlay_Mesh', 'SR_DoorOpen_Location_InPlay_Mesh', 'SL_DoorClosed_Location_InPlay_Mesh',
  'SR_DoorClosed_Location_InPlay_Mesh', 'Ajar_DropShadow_Mesh', 'Unique_Ally_Dragon',
]);
/** A new secret's flash and rune (`StdSecretActor`): the quads its FSM's Birth shows. */
const SECRET_BIRTH_QUADS = ['FX_Flash_Quad', 'FX_Rune_Quad'] as const;

/** What the hand prefab hides and the code shows by the card: the legendary dragon, the race plates. */
const HAND_SHOWN: ReadonlySet<string> = new Set([
  'Unique_Ally_Dragon', 'InHand_Ability_Unique_Dragon', 'InHand_Ability_Unique_Dragon_Premium', 'InHand_Ability_Unique_Dragon_shadow',
  'Unique_Weapon_Dragon', 'HeroCard_InHand_EliteDragon', 'RacePlate_mesh', 'Multi_RacePlate_mesh',
]);
const ELITE = /\/(Unique_Ally_Dragon|Unique_Weapon_Dragon|InHand_Ability_Unique_Dragon(_Premium)?|HeroCard_InHand_EliteDragon( \(1\))?)(\/|$)/;
/** A part of a card's legendary dragon (each prefab's `Actor.m_eliteObject`): the client shows it for a legendary alone. */
export const eliteNode = (path: string): boolean => ELITE.test(path);
/**
 * The legendary dragon of a hand card draws from the card's banner atlas: its UVs lie in the atlas's dragon cell, the
 * name banner's texture (silver on a plain card, gold on a golden one). The golden prefab lists the in-play dragon's
 * gold material for it, whose own 256² texture is blank there (a flat grey shape on the card), so it takes the name
 * banner's material.
 */
export function handDragon(parts: Part[]): Part[] {
  const banner = parts.find((p) => p.name.endsWith('/NameBanner_mesh'))?.mats[0];
  if (!banner) return parts;
  return parts.map((p) => (p.name.endsWith('/Unique_Ally_Dragon') ? { ...p, mats: p.mats.map(() => banner) } : p));
}
/**
 * The golden location's frame draws from the location's gold atlas (`Card_Location_InPlay_Premium_Mat`, its filigree's
 * and dragon's). The prefab lists the golden minion's frame for it (`GenFX_Card_InPlay_AllyFrameGold`), whose atlas has
 * an oval frame where this mesh's UVs lie: black and yellow blotches.
 */
export function locationFrame(parts: Part[]): Part[] {
  const gold = parts.find((p) => p.name.endsWith('/SL_Filagree_Location_InPlay_Mesh'))?.mats[0];
  if (!gold) return parts;
  return parts.map((p) => (p.name.endsWith(`${LOCATION_FRAME}/Mesh`) ? { ...p, mats: p.mats.map((m, k) => (k === 1 ? gold : m)) } : p));
}

/**
 * The rune banner's nodes the hand card never shows: the tutorial's glow (`CardRuneBanner.m_highlight`) and each rune's
 * hover highlight. The banner, its shadow and every slot's rune stay (`CardRuneBanner.m_runeSlotVisuals`).
 */
export const RUNE_SKIP = ['/HolderGlow_Tutorial', '/Hover_Highlight'] as const;

const isRec = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const nodeRef = (v: unknown): string | null => (isRec(v) && typeof v.node === 'string' ? v.node : null);
const materialRef = (v: unknown): string | null => (isRec(v) && typeof v.material === 'string' ? v.material : null);

/**
 * The rune a `Rune` entry of `m_runeAssetTable` shows by default: its own material (`m_runeMaterial`), not the
 * empty, highlighted, ghosted or tinted ones the game switches to by state.
 */
function runeMaterial(entry: Record<string, unknown>): string | null {
  const own = materialRef(entry.m_runeMaterial);
  if (own) return own;
  for (const [k, v] of Object.entries(entry)) {
    if (/material/i.test(k) && !/empty|highlight|ghost|desat|red|blue/i.test(k) && materialRef(v)) return materialRef(v);
  }
  return null;
}

/**
 * The rune banner's slots (`CardRuneBanner.m_runeSlotVisuals`: the slot sets of one, two and three runes, each a
 * `RuneSlotVisual` listing its runes in order) with each rune node's materials by rune type (`Rune.m_runeAssetTable`).
 * A rune's node is the mesh under its `Rune` (`Resource_Rune/Rune`). Empty for a pack exported before these fields.
 */
export function runeSlots(a: SecInstance, l: Pick<Loaded, 'material'>): Record<string, RuneSlot> {
  const out: Record<string, RuneSlot> = {};
  const by = (cls: string): SecBehaviour[] => (a.behaviours ?? []).filter((b) => b.class === cls && isRec(b.fields));
  const runes = new Map(by('Rune').map((b) => [b.path, b.fields as Record<string, unknown>]));
  for (const visual of by('RuneSlotVisual')) {
    const list = Object.values(visual.fields ?? {}).find((v): v is unknown[] => Array.isArray(v) && v.some((x) => nodeRef(x) !== null)) ?? [];
    const slots = list.map(nodeRef).filter((p): p is string => p !== null);
    slots.forEach((slot, index) => {
      const f = runes.get(slot);
      const table = Array.isArray(f?.m_runeAssetTable) ? f.m_runeAssetTable : [];
      const mats: Record<number, MatDef> = {};
      for (const entry of table) {
        if (!isRec(entry) || typeof entry.m_assetRuneType !== 'number') continue;
        const id = runeMaterial(entry);
        const def = id ? l.material(id) : undefined;
        if (def) mats[entry.m_assetRuneType] = def;
      }
      if (Object.keys(mats).length > 0) out[`${slot}/Rune`] = { count: slots.length, index, mats };
    });
  }
  return out;
}

/**
 * The board's parts left out: what the code shows by state (the decks by their count, the DK's corpse counters) and
 * `WeaponSocketMgr`; the gryphon too in a pack without its bones (`seated`): its prefab pose is in flight over the camera.
 * That one is a leftover of the first boards: `PlaySurface_WepNone` / `WepBoth` are whole play surfaces over the
 * board's own (`STW_PlaySurfaceProjected`, the same picture), every one of its renderers is off in the prefab, the
 * sockets have no material and `WepFriendly` / `WepOpposing` no mesh. Drawn, they cut dark slits round the end turn
 * button and left a broken arc by a hero without a weapon.
 */
const BOARD_CODE = ['/DeckStates/', '/WeaponSocketMgr/', '/CorpseCounter_', '/Fatigue_DeckGlow/'];
const GRYPHON_NAME = GRYPHON.slice(GRYPHON.lastIndexOf('/') + 1);

/** The gryphon's mesh, off in the prefab (its component's code shows it), when the pack has what seats it. */
const seated = (b: SecInstance): string | undefined => b.nodes.find((n) => n.path.startsWith(`${GRYPHON}/`) && n.bones)?.path;

/** The default card back's material (`cardBack.fields.m_CardBackMaterial`, P2l), null without it. */
export function backMaterial(s: SecScene): string | null {
  const m = s.cardBack?.fields?.m_CardBackMaterial;
  return m && typeof m === 'object' && typeof (m as { material?: unknown }).material === 'string' ? (m as { material: string }).material : null;
}

/** The node an actor shows its card face on (`Actor.m_cardMesh`). */
function cardMesh(inst: SecInstance): string | null {
  const f = inst.behaviours?.find((b) => b.class === 'Actor')?.fields;
  const node = (f?.m_cardMesh as { node?: string } | null | undefined)?.node;
  return typeof node === 'string' ? node : null;
}

/** Parts relative to the root's own position (its turn and scale kept): drawn at their object (as the screens' signs). */
function rootless(h: Helpers, inst: SecInstance, list: Part[]): Part[] {
  const root = h.hierarchy(inst, true)[0] ?? new THREE.Matrix4();
  const back = new THREE.Matrix4().makeTranslation(new THREE.Vector3().setFromMatrixPosition(root).negate());
  return list.map((p) => ({ ...p, matrix: back.clone().multiply(p.matrix) }));
}

/** Anchors moved the same way as `rootless` parts. */
function rootlessAnchors(h: Helpers, inst: SecInstance, names: Readonly<Record<string, string>>, poses?: Readonly<Record<string, Pose>>): Record<string, THREE.Matrix4> {
  const all = h.hierarchy(inst, true, poses);
  const root = all[0] ?? new THREE.Matrix4();
  const back = new THREE.Matrix4().makeTranslation(new THREE.Vector3().setFromMatrixPosition(root).negate());
  const out: Record<string, THREE.Matrix4> = {};
  inst.transforms.forEach((t, i) => {
    const m = all[i];
    if (!m) return;
    for (const [key, suffix] of Object.entries(names)) if (t.path.endsWith(suffix)) out[key] = back.clone().multiply(m);
  });
  return out;
}

/** Every material of the parts given by `id` (the card back on a deck and a hidden card). */
function wearing(l: Loaded, id: string | null): Loaded {
  return id ? { geometry: (g) => l.geometry(g), material: (m) => l.material(id) ?? l.material(m) } : l;
}

const SECRETS = ['mage', 'hunter', 'paladin', 'rogue', 'wanderer'] as const;
const HANDS = ['minion', 'spell', 'weapon', 'location', 'hero'] as const;

/**
 * `EndTurnButton`'s grey face (`ENDTURN_WAITING`, as `screens/kit.ts` turns it): the mesh over about X and down 0.33,
 * its word then on `WaitingText`.
 */
export const WAITING = { p: [0, -0.33, 0], r: [1, 0, 0, 0] } as const;
const WAITING_POSES: Record<string, Pose> = { 'EndTurnButton/ButtonContainer/ButtonMesh': { p: [...WAITING.p], r: [...WAITING.r] } };

/** The templates of the standard game, by name. */
export function stdRecipes(h: Helpers): Record<StdTemplate, Recipe> {
  const actor = (key: string, make: (a: SecInstance, s: SecScene, l: Loaded, fsm: FsmDoc | null) => Template | null): Recipe =>
    (s, l, fsm) => {
      const a = s.actors[key];
      return a ? make(a, s, l, fsm) : null;
    };
  const plain = (key: string, o: PlaceOptions = {}): Recipe => actor(key, (a, _s, l) => ({ parts: h.parts(a, l, o), anchors: h.anchors(a, TEXTS) }));
  const deck = (side: 'Friendly' | 'Opposing'): Recipe => (s, l) => {
    const b = s.boards.standard;
    if (!b) return null;
    const i = b.transforms.findIndex((t) => t.path.endsWith(`/Zone_${side}_Deck`));
    const zone = h.hierarchy(b, true)[i];
    if (!zone) return null;
    const at = new THREE.Vector3().setFromMatrixPosition(zone);
    const back = new THREE.Matrix4().makeTranslation(-at.x, -at.y, -at.z);
    // The decks wear the card back (`CardBackDeckDisplay`); the code shows one thickness by the count (`ZoneDeck`).
    const list = h.parts(b, wearing(l, backMaterial(s)), { keepRoot: true, all: true, under: `/Zone_${side}_Deck/DeckStates/` })
      .map((p) => ({ ...p, matrix: back.clone().multiply(p.matrix) }));
    // The glow of an empty deck's slot (`Fatigue_DeckGlow`, dark in the prefab: `StdDeckActor` lights it).
    const glow = h.parts(b, l, { keepRoot: true, all: true, under: `/Zone_${side}_Deck/Fatigue_DeckGlow/` })
      .map((p) => ({ ...p, matrix: back.clone().multiply(p.matrix) }));
    return list.length > 0 ? { parts: [...list, ...glow], anchors: {} } : null;
  };
  const corpses = (side: 'Friendly' | 'Opposing'): Recipe => (s, l) => {
    const b = s.boards.standard;
    const root = `/CorpseCounter_${side}`;
    const at = b?.transforms.find((t) => t.path.endsWith(root))?.p;
    if (!b || !at) return null;
    // Its label and the glows of its clips (all off in the prefab): `corpses.ts` shows them.
    const back = new THREE.Matrix4().makeTranslation(-(at[0] ?? 0), -(at[1] ?? 0), -(at[2] ?? 0));
    const list = h.parts(b, l, { keepRoot: true, all: true, under: `${root}/` }).map((p) => ({ ...p, matrix: back.clone().multiply(p.matrix) }));
    const label = h.uberLabel(b, `${root}/Text`);
    return list.length > 0 ? { parts: list, anchors: {}, ...(label && { label: { ...label, at: back.clone().multiply(label.at) } }) } : null;
  };
  const secret = (cls: (typeof SECRETS)[number]): Recipe => actor(`std.secret.${cls}`, (a, _s, l) => {
    // Its mesh is off in the prefab; its FSM's Birth shows it with the sheath (P2l smoke).
    const list = h.parts(a, l, { show: new Set(['Mesh', 'Card_InPlay_Secret_Sheath']), skip: ['_Shatter/', '/FX_'] });
    // `SecretNode`: the node its birth clip moves (`StdSecretActor`).
    if (list.length === 0) return null;
    const quads = h.parts(a, l, { show: new Set(SECRET_BIRTH_QUADS), only: SECRET_BIRTH_QUADS });
    const label = h.uberLabel(a, '/SecretText');
    return {
      ...(label && { label }),
      parts: [...list, ...quads],
      anchors: h.anchors(a, {
        ...TEXTS, SecretNode: '/RootObject/Card_InPlay_Secret', Root: '/RootObject', FX_Flash_Quad: '/FX_Flash_Quad', FX_Rune_Quad: '/FX_Rune_Quad',
      }),
    };
  });
  const location = (key: string, golden: boolean): Recipe => actor(key, (a, _s, l) => ({
    parts: locationFrame(h.parts(a, l, { show: LOCATION_SHOWN, golden })),
    anchors: h.anchors(a, { ...TEXTS, [LOCATION_FRAME]: LOCATION_FRAME, ...Object.fromEntries(LOCATION_PIVOTS.map((p) => [p, p])) }),
  }));
  const hand = (kind: (typeof HANDS)[number], premium: boolean): Recipe => actor(`std.hand.${kind}${premium ? '.premium' : ''}`, (a, _s, l) => {
    // The name's curved strip: a mesh without a material under the banner (`…_CurvedText`).
    const node = a.nodes.find((n) => n.path.includes('/NameBanner_mesh/') && /_CurvedText$/.test(n.path));
    const geometry = node ? l.geometry(node.mesh) : undefined;
    const matrix = node ? h.hierarchy(a, false)[node.t] : undefined;
    const plane = h.parts(a, l, { under: '/CardStateMgr/Highlight/' }).find((q) => q.name.endsWith('/Highlight_Card_Plane'));
    const own = h.parts(a, l, { skip: ['/CardStateMgr/', '/GhostCard/', 'VFX/', 'Shadow', '/RuneBanner/'], show: HAND_SHOWN, golden: premium });
    return {
      // The legendary dragon, the race plates and the Death Knight's rune banner are off until the code shows them:
      // they come in the template and `StdCardActor` keeps what the card has (`HAND_MARKS`).
      parts: [...handDragon(own), ...h.parts(a, l, { under: '/RuneBanner/', skip: RUNE_SKIP, golden: premium })],
      anchors: h.anchors(a, { ...TEXTS, ...HAND_MARKS }),
      runes: runeSlots(a, l),
      ...(geometry && matrix && { strip: { geometry, matrix } }),
      ...(plane && { outline: { plane, masks: new Map<string, THREE.Texture>() } }),
    };
  });
  const screen = (key: string, o: PlaceOptions, names: Readonly<Record<string, string>>, lay = false): Recipe => actor(key, (a, _s, l) => {
    // A prefab standing up to face the client's camera is laid on the table, as the words are (`screens/actors.ts`).
    const up = lay ? new THREE.Matrix4().makeRotationX(Math.PI / 2) : null;
    const parts = rootless(h, a, h.parts(a, l, { keepRoot: true, ...o }));
    const anchors = rootlessAnchors(h, a, names);
    return {
      parts: up ? parts.map((p) => ({ ...p, matrix: up.clone().multiply(p.matrix) })) : parts,
      anchors: up ? Object.fromEntries(Object.entries(anchors).map(([k, m]) => [k, up.clone().multiply(m)])) : anchors,
    };
  });
  const recipes: Partial<Record<StdTemplate, Recipe>> & Record<string, Recipe> = {
    'std:board': (s, l) => {
      const b = s.boards.standard;
      if (!b) return null;
      const gryphon = seated(b);
      return { parts: h.parts(b, l, {
        keepRoot: true, ...(gryphon ? { skip: BOARD_CODE, show: new Set([gryphon.slice(gryphon.lastIndexOf('/') + 1)]) } : { skip: [...BOARD_CODE, GRYPHON_NAME] }),
      }), anchors: {} };
    },
    'std:deck:L': deck('Friendly'),
    'std:deck:O': deck('Opposing'),
    'std:corpses:L': corpses('Friendly'),
    'std:corpses:O': corpses('Opposing'),
    // The attack gem shows only while the hero has attack (code), as the Battlegrounds hero's.
    'std:hero': plain('std.hero', { skip: ['AttackObject'] }),
    'std:heroAttack': plain('std.hero', { under: '/AttackObject/' }),
    // The hero power with its cost; a used one turns over (`Obj.roll`), its back face up.
    'std:heroPower': plain('hero.power'),
    // A golden hero power (PREMIUM): the premium prefab with its gold frame (P4t; a pack before it draws the plain one).
    'std:heroPower:premium': plain('std.hero.power.premium', { golden: true }),
    'std:weapon': plain('std.weapon'),
    'std:weapon:premium': plain('std.weapon.premium', { golden: true, show: new Set(['Unique_Weapon_Dragon']) }),
    'std:location': location('std.location', false),
    'std:location:premium': location('std.location.premium', true),
    'std:quest': plain('std.quest', { show: new Set(['Mesh']) }),
    'std:sigil': actor('std.sigil', (a, _s, l) => ({
      parts: h.parts(a, l, { show: new Set(['Card_InPlay_Sigil_Sheath', 'Sigil_DemonHunter_Mesh', 'Mesh']), skip: ['_Shatter/', '_Spawn/', '/FX_'] }),
      anchors: {},
    })),
    'std:sigilSpawn': actor('std.sigil', (a, _s, l) => sigilSpawn(a, (under) => h.parts(a, l, { under, all: true }))),
    // The history column's tiles: material 0 of the mesh is the frame, 1 the portrait (`history-actor.ts`).
    ...Object.fromEntries((['card', 'attack', 'trigger'] as const).map((k) => [`std:history:${k}`, actor(`std.history.${k}`, (a, _s, l) => {
      const node = a.nodes.find((n) => n.path.endsWith('/RootObject/Mesh'))?.path;
      return node ? { parts: h.parts(a, l, { portrait: { node, index: 1 } }), anchors: {} } : null;
    })])),
    // One crystal: the gem and its shadow, not the glow of a proposed payment.
    'std:mana': plain('std.mana', { skip: ['Proposed_Quad'] }),
    // The lock with its echo, on the crystal's own place (both prefabs were saved on the first crystal).
    'std:manaLock': actor('std.mana.lock', (a, _s, l) => ({
      parts: h.parts(a, l), anchors: {}, rig: { transforms: a.transforms, poses: { Resource_Lock: { p: [0, 0, 0] } } },
    })),
    'std:hidden': actor('std.card.hidden', (a, s, l) => {
      const node = cardMesh(a);
      const back = backMaterial(s);
      const list = h.parts(a, l).map((p) => {
        const def = back && p.name === node ? l.material(back) : undefined;
        return def ? { ...p, mats: p.mats.map(() => def) } : p;
      });
      return { parts: list, anchors: {} };
    }),
    'std:fatigue': plain('std.fatigue', { only: ['Mesh'] }),
    'std:turn': screen('std.turn', {}, { Top: 'TurnIndicator/Top', Middle: 'TurnIndicator/Middle', Bottom: 'TurnIndicator/Bottom' }, true),
    'std:mulliganX': screen('std.mulligan.x', {}, {}),
    // The end screens stand where their prefab puts them (the root at the origin, `TwoScoop` over the table's middle).
    'std:victory': actor('std.victory', (a, _s, l) => ({ parts: h.parts(a, l, { keepRoot: true }), anchors: worldAnchors(h, a, { HeroBone: '/HeroBone', Text: '/VictoryText' }) })),
    'std:defeat': actor('std.defeat', (a, _s, l) => ({ parts: h.parts(a, l, { keepRoot: true }), anchors: worldAnchors(h, a, { HeroBone: '/HeroBone', Text: '/DefeatText' }) })),
    // The end turn button as the prefab has it (END TURN up) with its green outline, and its words, each on its own face
    // (`EndTurnButton` of `button.ts` turns it over).
    'std:endTurn': actor('end.turn.button', (a, _s, l) => ({
      parts: rootless(h, a, h.parts(a, l, { keepRoot: true, show: new Set(['GreenHighlightPlane']) })),
      anchors: {
        ...rootlessAnchors(h, a, { Frame: '/ButtonContainer', Mine: '/MyTurnText' }),
        ...rootlessAnchors(h, a, { Theirs: '/WaitingText' }, WAITING_POSES),
      },
    })),
    // The mulligan's banner (`BannerMulligan` of `Mulligan_Banner_Choose`) with its two lines.
    'std:banner': screen('choice.banner', { under: '/BannerMulligan' }, { Title: '/BannerMulligan/HeadlineText', Caption: '/BannerMulligan/CaptionText' }),
  };
  for (const cls of SECRETS) recipes[`std:secret:${cls}`] = secret(cls);
  for (const kind of HANDS) {
    recipes[`std:hand:${kind}`] = hand(kind, false);
    recipes[`std:hand:${kind}:premium`] = hand(kind, true);
  }
  return recipes;
}

/** Anchors in the instance's world (its root applied), for a prefab drawn where it stands. */
function worldAnchors(h: Helpers, inst: SecInstance, names: Readonly<Record<string, string>>): Record<string, THREE.Matrix4> {
  const all = h.hierarchy(inst, true);
  const out: Record<string, THREE.Matrix4> = {};
  inst.transforms.forEach((t, i) => {
    const m = all[i];
    if (!m) return;
    for (const [key, suffix] of Object.entries(names)) if (t.path.endsWith(suffix)) out[key] = m;
  });
  return out;
}

/** The hand card template of a card type (`std.hand.<kind>`), null for a type without one. */
const HAND_KINDS: Readonly<Record<string, (typeof HANDS)[number] | undefined>> = { MINION: 'minion', SPELL: 'spell', WEAPON: 'weapon', LOCATION: 'location', HERO: 'hero' };

export function handTemplate(type: string, premium: boolean): StdTemplate | null {
  const kind = HAND_KINDS[type];
  return kind ? (`std:hand:${kind}${premium ? ':premium' : ''}` as const) : null;
}

/** The secret of a hero's class (`std.secret.<class>`; Wanderer for every other class, P2l). */
const SECRET_CLASSES: Readonly<Record<string, (typeof SECRETS)[number] | undefined>> = { MAGE: 'mage', HUNTER: 'hunter', PALADIN: 'paladin', ROGUE: 'rogue' };

export function secretTemplate(cardClass: string): StdTemplate {
  return `std:secret:${SECRET_CLASSES[cardClass] ?? 'wanderer'}`;
}

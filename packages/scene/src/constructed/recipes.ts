// The standard game's templates (P4t): the table and the actors `std.*` of P2l's pack (docs/assets.md "The standard
// game (P2l)"), cut out of the scene section as the Battlegrounds templates are (`render/section.ts`). Only a
// Constructed replay of a pack with `boards.standard` asks for them (`neededTemplates`); a pack without them (P2k)
// draws the stand-ins of P4r.
import * as THREE from 'three';
import type { Part, StdTemplate, Template } from '../render/kit.ts';
import type { MatDef } from '../render/materials.ts';
import type { FsmDoc, Pose, SecInstance, SecScene } from '../render/section.ts';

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
}

/** The section's helpers (passed in: `render/section.ts` imports this file). */
export interface Helpers {
  parts(inst: SecInstance, loaded: Loaded, o?: PlaceOptions): Part[];
  anchors(inst: SecInstance, names?: Readonly<Record<string, string>>): Record<string, THREE.Matrix4>;
  hierarchy(inst: SecInstance, keepRoot: boolean, poses?: Readonly<Record<string, Pose>>): THREE.Matrix4[];
  spellPose(spell: SecInstance, fsm: FsmDoc | null): { poses: Record<string, Pose>; show: Set<string> };
}

type Recipe = (s: SecScene, l: Loaded, fsm: FsmDoc | null) => Template | null;

/** Stat and word nodes of the standard actors by the end of their path. */
const TEXTS = {
  AttackUberText: '/AttackUberText', HealthUberText: '/HealthUberText', CostUberText: '/CostUberText',
  NameUberText: '/NameUberText', PowersUberText: '/PowersUberText', NameBanner: '/NameBanner_mesh',
  Description: '/Description_mesh', SecretText: '/SecretText', QuestText: '/Quest_Text',
  // A quest's "x/y" as its progress rises (`QuestController.m_ProgressText`, under `FX_Quest_Trigger`).
  QuestProgress: '/Quest_Progress_Text',
} as const;

/** The board's parts the code shows by state: the decks by their count, the weapon sockets, the DK's corpse counters. */
const BOARD_CODE = ['/DeckStates/', '/WeaponSocketMgr/', '/CorpseCounter_', '/Fatigue_DeckGlow/', 'STW_Gryphon_Animated'];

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
const WAITING: Record<string, Pose> = { 'EndTurnButton/ButtonContainer/ButtonMesh': { p: [0, -0.33, 0], r: [1, 0, 0, 0] } };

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
    return list.length > 0 ? { parts: list, anchors: {} } : null;
  };
  const secret = (cls: (typeof SECRETS)[number]): Recipe => actor(`std.secret.${cls}`, (a, _s, l) => {
    // Its mesh is off in the prefab; its FSM's Birth shows it with the sheath (P2l smoke).
    const list = h.parts(a, l, { show: new Set(['Mesh', 'Card_InPlay_Secret_Sheath']), skip: ['_Shatter/', '/FX_'] });
    // `SecretNode`: the node its birth clip moves (`StdSecretActor`).
    return list.length > 0 ? { parts: list, anchors: h.anchors(a, { ...TEXTS, SecretNode: '/RootObject/Card_InPlay_Secret' }) } : null;
  });
  const hand = (kind: (typeof HANDS)[number], premium: boolean): Recipe => actor(`std.hand.${kind}${premium ? '.premium' : ''}`, (a, _s, l) => {
    // The name's curved strip: a mesh without a material under the banner (`…_CurvedText`).
    const node = a.nodes.find((n) => n.path.includes('/NameBanner_mesh/') && /_CurvedText$/.test(n.path));
    const geometry = node ? l.geometry(node.mesh) : undefined;
    const matrix = node ? h.hierarchy(a, false)[node.t] : undefined;
    return {
      // The legendary dragon and the race plate are off until the code shows them: the dragon comes in the template.
      parts: h.parts(a, l, { skip: ['/CardStateMgr/', '/GhostCard/', 'VFX/', 'Shadow'], show: new Set(['Unique_Ally_Dragon']), golden: premium }),
      anchors: h.anchors(a, TEXTS),
      ...(geometry && matrix && { strip: { geometry, matrix } }),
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
    'std:board': (s, l) => (s.boards.standard ? { parts: h.parts(s.boards.standard, l, { keepRoot: true, skip: BOARD_CODE }), anchors: {} } : null),
    // `WeaponSocketMgr`'s decorations: one is on at a time (the code: no weapon, ours, theirs, both).
    'std:sockets': (s, l) => (s.boards.standard ? { parts: h.parts(s.boards.standard, l, { keepRoot: true, all: true, under: '/WeaponSocketMgr/PlaySurface_Wep' }), anchors: {} } : null),
    'std:deck:L': deck('Friendly'),
    'std:deck:O': deck('Opposing'),
    // The attack gem shows only while the hero has attack (code), as the Battlegrounds hero's.
    'std:hero': plain('std.hero', { skip: ['AttackObject'] }),
    'std:heroAttack': plain('std.hero', { under: '/AttackObject/' }),
    // The hero power with its cost; a used one turns over (`Obj.roll`), its back face up.
    'std:heroPower': plain('hero.power'),
    // A golden hero power (PREMIUM): the premium prefab with its gold frame (P4t; a pack before it draws the plain one).
    'std:heroPower:premium': plain('std.hero.power.premium', { golden: true }),
    'std:weapon': plain('std.weapon'),
    'std:weapon:premium': plain('std.weapon.premium', { golden: true }),
    'std:location': plain('std.location'),
    'std:location:premium': plain('std.location.premium', { golden: true }),
    'std:quest': plain('std.quest', { show: new Set(['Mesh']) }),
    'std:sigil': actor('std.sigil', (a, _s, l) => ({
      parts: h.parts(a, l, { show: new Set(['Card_InPlay_Sigil_Sheath', 'Sigil_DemonHunter_Mesh', 'Mesh']), skip: ['_Shatter/', '_Spawn/', '/FX_'] }),
      anchors: {},
    })),
    // One crystal: the gem and its shadow, not the glow of a proposed payment.
    'std:mana': plain('std.mana', { skip: ['Proposed_Quad'] }),
    'std:manaLock': plain('std.mana.lock', { skip: ['FX_ManaEchoQuad'] }),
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
    // Both faces of the end turn button: ours as the prefab has it (END TURN), the other turned over (`waiting|` parts).
    'std:endTurn': actor('end.turn.button', (a, _s, l) => {
      const mine = rootless(h, a, h.parts(a, l, { keepRoot: true }));
      const theirs = rootless(h, a, h.parts(a, l, { keepRoot: true, poses: WAITING })).map((p) => ({ ...p, name: `waiting|${p.name}` }));
      return {
        parts: [...mine, ...theirs],
        anchors: { ...rootlessAnchors(h, a, { Mine: '/MyTurnText' }), ...rootlessAnchors(h, a, { Theirs: '/WaitingText' }, WAITING) },
      };
    }),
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

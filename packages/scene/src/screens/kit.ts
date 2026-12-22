// What the screens and the phase change draw, cut out of the pack's `scene` section (P2d, P2f, docs/assets.md "Hero
// choice", "End screen", "Animators"): the hero choice's card with its frame, armor and Reroll, its banner and Confirm,
// the end screen's frame by place, the corners of both tables with their Animator clips, the Recruit sign, the end turn
// plate, and a Discover's banner and Hide.
import * as THREE from 'three';
import type { Part } from '../render/kit.ts';
import type { MatDef } from '../render/materials.ts';
import { hierarchy, type Pose, type SecInstance, type SecScene } from '../render/section.ts';
import { inPack } from '../pack.ts';
import type { Clip, ClipsDoc } from './clips.ts';
import type { HeroFrame } from '../render/portraits.ts';

/**
 * The section's actors and spells the screens are built from: a loader that fetches meshes by need has to fetch
 * theirs before `screenKit` runs (a missing mesh leaves its part out without a word).
 */
export const SCREEN_ACTORS = [
  'hero.choice', 'hero.choice.frame', 'hero.choice.frame.epic', 'hero.choice.frame.legendary', 'hero.choice.reroll',
  'hero.choice.reroll.token', 'hero.choice.confirm', 'hero.choice.banner', 'place.screen', 'hero', 'hero.frame',
  'hero.frame.epic', 'hero.frame.legendary', 'phase.banner', 'end.turn.button', 'choice.banner', 'choice.hide',
  'hero.deity',
] as const;

/** The hero frames of the choice's card and of the board's hero by the card's rarity (P2g); Default the fallback. */
const CHOICE_FRAMES: Readonly<Record<HeroFrame, string>> = {
  default: 'hero.choice.frame', epic: 'hero.choice.frame.epic', legendary: 'hero.choice.frame.legendary',
};
const HERO_FRAMES: Readonly<Record<HeroFrame, string>> = { default: 'hero.frame', epic: 'hero.frame.epic', legendary: 'hero.frame.legendary' };
export const SCREEN_SPELLS = ['hero.armor'] as const;

/** Meshes and materials of the section, as `sectionKit` loaded them. */
export interface Loaded {
  geometry(id: string): THREE.BufferGeometry | undefined;
  material(id: string): MatDef | undefined;
}

export type Placement = 'first' | 'win' | 'lost';

/** A corner of a table (`Corners/BL_Corner`...), the root its Animator turns. */
const CORNER = /\/Corners\/(BL|BR|TL|TR)_Corner$/;

/** A hero offered at the start: everything relative to the card root (`Bacon_Leaderboard_Hero`, root not applied). */
export interface HeroOptionKit {
  /** The card with its portrait slot and the purple name ribbon. */
  parts: Part[];
  /** The purple name ribbon (`mulligan hero banner`, among `parts`): a locked hero shows `locked` in its place. */
  ribbon: Part[];
  /**
   * A hero offered locked (`H ... lock` 1, P1b): the grey plate with the padlock at the ribbon's place (`Locked hero bg
   * new`, `Leaderboard_Hero_Partially_Locked`: the ribbon's mesh, place and material family). Which node the client
   * switches on is not read (не сверено: no recording of a locked choice).
   */
  locked: Part[];
  /** Its frame by the card's rarity (`portraits.json` `frame`, P2g): the frames the pack has (Default always). */
  frames: Partial<Record<HeroFrame, Part[]>>;
  /** Reroll's empty plate under the card: it stays after the pick (recording 0:06.4). */
  plate: Part[];
  /**
   * The health gem the choice hides and the card a leaderboard tile pops out shows (recording 9:54), with the place of
   * its number.
   */
  health: Part[];
  healthText: THREE.Matrix4 | null;
  /** Reroll's button on the plate and its token: gone once the hero is picked (recording 0:06.4). */
  reroll: Part[];
  /**
   * The token: drawn over the word on Reroll, as the client's depth does (the coin lies above the text, y 0.29 against
   * 0.146; the word fills its `UberText` box, which reaches under the coin; docs/assets.md "Text pictures").
   */
  token: Part[];
  /** The armor shield, its halves closed (end of `ArmorShield`). */
  armor: Part[];
  /** Where the armor's number, the hero's name and the word on Reroll go. */
  armorText: THREE.Matrix4 | null;
  nameText: THREE.Matrix4 | null;
  rerollText: THREE.Matrix4 | null;
  /** Reroll's price on its token (`Button/CostText`). */
  costText: THREE.Matrix4 | null;
  /** The portrait's center: the selection glow. */
  portrait: THREE.Matrix4;
}

export interface PlaceKit {
  /** Parts of the frame by its pieces (`frame` holds the frame, its tray and banner; the others come in after it). */
  groups: Record<string, Part[]>;
  /** Where the hero stands in the frame (`m_heroBone`) and the place's words (`m_bannerLabel`). */
  hero: THREE.Matrix4;
  teammate?: THREE.Matrix4;
  label: THREE.Matrix4 | null;
}

/** Which face of the corners is up: the tavern's (`*_ShopPhase`) or the combat's (`*_CombatPhase`). */
export type Face = 'shop' | 'combat';

/**
 * One corner of the tables (the tavern's and the combat's stand in the same place): the combat table's Animator turns
 * it over, `*_FlipToCombat` to the combat face, `*_FlipToShop` back; each face is its branch of meshes.
 */
export interface CornerRig {
  path: string;
  /** The clip turning the corner to each face, and the pose its state ends in. */
  clips: Record<Face, string | null>;
  ends: Record<Face, CornerPose>;
  /** The corner's parent in the world, its own prefab transform, its meshes relative to it with their branch. */
  parent: THREE.Matrix4;
  rest: { p: number[]; r: number[]; s: number[] };
  nodes: { part: Part; rel: THREE.Matrix4; branch: string | null }[];
}

/** A corner's root (position, quaternion) and whether each branch (`BL_CombatPhase`...) is on. */
export interface CornerPose { p: number[]; r: number[]; active: Record<string, boolean> }

/** A prefab drawn whole at its object: its parts with the root's own turn and scale (its place is the object's). */
export interface SignKit {
  parts: Part[];
  /** Its word's `UberText` node. */
  text: THREE.Matrix4 | null;
}

export interface ScreenKit {
  hero: HeroOptionKit | null;
  banner: { parts: Part[]; title: THREE.Matrix4 | null; caption: THREE.Matrix4 | null } | null;
  confirm: { active: Part[]; disabled: Part[]; text: THREE.Matrix4 | null } | null;
  place: Partial<Record<Placement, PlaceKit>>;
  duosPlace?: Partial<Record<Placement, PlaceKit>>;
  /** Our hero in the end screen's frame: card without gems, relative to the hero bone... */
  placeHero: Part[];
  /** ...and its frame by the card's rarity, as `HeroOptionKit.frames`. */
  placeHeroFrames: Partial<Record<HeroFrame, Part[]>>;
  corners: CornerRig[];
  /** Paths the corner rigs draw, left out of the still tables. */
  cornerPaths: { tavern: string[]; combat: string[] };
  /** Clips of `corners` once they have arrived (`loadCornerClips`; until then the corners stand in their end pose). */
  clips: Map<string, Clip>;
  /**
   * The Recruit sign (`phase.banner`, `BaconTurnIndicator/RootObject/Shop`) and the curved strip its name is drawn on
   * (`Recruit_bottom_mesh`: the client renders the name into a texture the strip carries).
   */
  turnSign: (SignKit & { strip: Part | null }) | null;
  /** The end turn plate right of the table (`end.turn.button`, `EndTurnButton`). */
  endTurn: SignKit | null;
  /** A Discover's banner (`choice.banner`: `Mulligan_Banner_Choose` with the Constructed `BannerMulligan`). */
  choiceBanner: SignKit | null;
  /** A Discover's Hide (`choice.hide`: `MulliganButton`, its blue `GameObjectContainer`). */
  choiceHide: SignKit | null;
  /**
   * The Deity's medallion over a hero (`hero.deity`, `Card_Play_Hero_Deity_Sigil`, P2i): the stone disc with the sigil
   * and its shadow (`Deity_Medallion`, which its FSM's Spawn switches on), at its prefab root's turn and scale; `text`
   * its `ProgressText` (the sigil's progress, P1c).
   */
  deity: SignKit | null;
}

function name(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

/** The node and material slot of a card's portrait (`m_portraitMesh` / `m_portraitMatIdx` of its actor class). */
function portraitOf(inst: SecInstance): { node: string; index: number } | null {
  for (const b of inst.behaviours ?? []) {
    const mesh = b.fields?.m_portraitMesh as { node?: string } | undefined;
    if (!mesh?.node) continue;
    const index = b.fields?.m_portraitMatIdx;
    return { node: mesh.node, index: typeof index === 'number' ? index : 0 };
  }
  return null;
}

interface Pick {
  poses?: Readonly<Record<string, Pose>>;
  keepRoot?: boolean;
  /** Placed under this matrix. */
  base?: THREE.Matrix4;
  /** A node is taken when this says so; by default when the prefab shows it. */
  take?: (path: string, visible: boolean) => boolean;
  /** Material ids replaced by other ones (Confirm's disabled look). */
  swap?: Readonly<Record<string, string>>;
}

/** Nodes of an instance as parts: hierarchy with poses, nodes under an inactive pose left out. */
function partsOf(inst: SecInstance, loaded: Loaded, o: Pick = {}): Part[] {
  const mats = hierarchy(inst, o.keepRoot ?? false, o.poses);
  const off = Object.entries(o.poses ?? {}).filter(([, p]) => p.active === false).map(([path]) => path);
  const portrait = portraitOf(inst);
  const take = o.take ?? ((_path: string, visible: boolean) => visible);
  const out: Part[] = [];
  inst.nodes.forEach((n, i) => {
    if (off.some((path) => n.path === path || n.path.startsWith(`${path}/`))) return;
    if (!take(n.path, n.visible)) return;
    const geometry = loaded.geometry(n.mesh);
    const at = mats[n.t];
    if (!geometry || !at) return;
    const defs = n.mats.map((id) => (id ? loaded.material(o.swap?.[id] ?? id) : undefined));
    if (defs.some((d) => d === undefined)) return;
    out.push({
      name: n.path, geometry, matrix: o.base ? o.base.clone().multiply(at) : at, mats: defs as MatDef[],
      portrait: portrait && portrait.node === n.path ? portrait.index : null, order: i,
    });
  });
  return out;
}

/** The matrix of the node at `path` (relative to the instance root, root not applied). */
function nodeAt(inst: SecInstance, end: string, poses?: Readonly<Record<string, Pose>>, keepRoot = false): THREE.Matrix4 | null {
  const i = inst.transforms.findIndex((t) => t.path.endsWith(end));
  return i < 0 ? null : hierarchy(inst, keepRoot, poses)[i] ?? null;
}

/** Where an attached instance (`attach`: a frame, a widget) goes under its actor, given the actor's own base. */
function attachBase(scene: SecScene, key: string, root: THREE.Matrix4): THREE.Matrix4 | null {
  const inst = scene.actors[key];
  const att = inst?.attach;
  if (!att) return root;
  const parent = scene.actors[att.actor];
  if (!parent) return null;
  const parentBase = attachBase(scene, att.actor, root);
  const pattern = new RegExp(`^${att.node.split('*').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`);
  const i = parent.transforms.findIndex((t) => pattern.test(t.path.split('/').slice(1).join('/')));
  const at = hierarchy(parent, false)[i];
  if (!parentBase || !at) return null;
  return parentBase.clone().multiply(at).multiply(new THREE.Matrix4().makeTranslation(att.offset[0] ?? 0, att.offset[1] ?? 0, att.offset[2] ?? 0));
}

/** Nodes the code switches on by their own name: {path: {active: true}}. */
function enable(inst: SecInstance, names: readonly string[], into: Record<string, Pose> = {}): Record<string, Pose> {
  for (const t of inst.transforms) if (names.includes(name(t.path))) into[t.path] = { ...into[t.path], active: true };
  return into;
}

/** `ArmorShield`'s end: both halves of the shield together (clips.json, keys at 1.133 s). */
export const ARMOR_CLOSED: Record<string, Pose> = {
  'Hero_Armor/Armor/Armor_L_mesh': { p: [0.177746, -0.047114, 0.062182], r: [0, 0, 0, 1] },
  'Hero_Armor/Armor/Armor_R_mesh': { p: [-0.165792, -0.047114, 0.062182], r: [0, 0, 0, 1] },
};

function heroOption(scene: SecScene, loaded: Loaded): HeroOptionKit | null {
  const card = scene.actors['hero.choice'];
  if (!card) return null;
  const root = new THREE.Matrix4();
  // The code shows the name ribbon and hides the gems; the leaderboard's player-name strip is not part of the choice.
  const hidden = ['/AttackObject/', '/HealthObject/', '/PlayerNameBackground', '/MulliganButton/'];
  const parts = partsOf(card, loaded, {
    poses: enable(card, ['mulligan hero banner']),
    take: (path, visible) => (visible || path.endsWith('/mulligan hero banner')) && !hidden.some((h) => path.includes(h)),
  });
  const locked = partsOf(card, loaded, { poses: enable(card, ['Locked hero bg new']), take: (path) => path.endsWith('/Locked hero bg new') });
  const attached = (key: string): Part[] => {
    const inst = scene.actors[key];
    const base = attachBase(scene, key, root);
    return inst && base ? partsOf(inst, loaded, { base }) : [];
  };
  const frames: Partial<Record<HeroFrame, Part[]>> = {};
  for (const [frame, key] of Object.entries(CHOICE_FRAMES) as [HeroFrame, string][]) {
    const list = attached(key);
    if (list.length > 0) frames[frame] = list;
  }
  // Reroll: the plate stays after the pick, the button on it and the token go.
  const widget = attached('hero.choice.reroll');
  const plate = widget.filter((p) => p.name.endsWith('/Bacon_ButtonFrame'));
  const button = widget.filter((p) => !plate.includes(p));
  const token = attached('hero.choice.reroll.token');
  const health = partsOf(card, loaded, { take: (path, visible) => visible && path.includes('/HealthObject/') });
  const spell = scene.spells['hero.armor'];
  const armor = spell
    ? partsOf(spell, loaded, { keepRoot: true, poses: ARMOR_CLOSED, take: (path) => /\/Armor_[LR]_mesh$/.test(path) })
    : [];
  const reroll = scene.actors['hero.choice.reroll'];
  const rerollBase = attachBase(scene, 'hero.choice.reroll', root);
  const rerollText = reroll && rerollBase ? nodeAt(reroll, '/ButtonFramed/Button/ButtonText') : null;
  const costText = reroll && rerollBase ? nodeAt(reroll, '/ButtonFramed/Button/CostText') : null;
  return {
    parts,
    ribbon: parts.filter((p) => p.name.endsWith('/mulligan hero banner')),
    locked,
    frames,
    plate,
    health,
    healthText: nodeAt(card, '/HealthObject/HealthUberText'),
    reroll: button,
    token,
    armor,
    armorText: spell ? nodeAt(spell, '/Armor/ArmorText', ARMOR_CLOSED, true) : null,
    nameText: nodeAt(card, '/RootObject/NameUberText'),
    rerollText: rerollText && rerollBase ? rerollBase.clone().multiply(rerollText) : null,
    costText: costText && rerollBase ? rerollBase.clone().multiply(costText) : null,
    portrait: nodeAt(card, '/RootObject/Mesh') ?? new THREE.Matrix4(),
  };
}

/**
 * The banner of the hero choice: the Battlegrounds ribbon (`BannerBacon`), with the medallions of the recording (0:02:
 * the Timewarp dragon with the clock on the left, the Deity medallion under the ribbon); the prefab's own Dark Gifts
 * medallion and the Constructed banner stay off.
 */
function banner(scene: SecScene, loaded: Loaded): ScreenKit['banner'] {
  const inst = scene.actors['hero.choice.banner'];
  if (!inst) return null;
  const shown = [
    '/BaconTimewarpMedalion/RootObject/Timewarp_UI_Models/Timewarp_Medallion/Timewarp_Medallion_Mesh',
    '/BaconTimewarpMedalion/RootObject/Timewarp_UI_Models/shadow',
    '/BaconDeityMedalion/RootObject/Deity_UI_Models/Deity_Medallion/Deity_Medallion/Deity_Medallion_Mesh',
    '/BaconDeityMedalion/RootObject/Deity_UI_Models/Deity_Medallion/Deity_Medallion/Deity_Medallion_Shadow_Mesh',
    '/BaconDeityMedalion/RootObject/Deity_UI_Models/shadow',
  ];
  const parts = partsOf(inst, loaded, {
    take: (path, visible) => (visible && !path.includes('/BannerMulligan') && !path.includes('/BaconDarkGiftsMedalion/'))
      || shown.some((s) => path.endsWith(s)),
  });
  return { parts, title: nodeAt(inst, '/BannerBacon/Banner/HeadlineText'), caption: nodeAt(inst, '/BannerBacon/Banner/CaptionText') };
}

/** MulliganManager's Confirm, relative to the button: blue and glowing, or grey (`ButtonFloaty_Desaturate`) before a pick. */
function confirm(scene: SecScene, loaded: Loaded): ScreenKit['confirm'] {
  const inst = scene.actors['hero.choice.confirm'];
  const at = inst ? nodeAt(inst, '/ConfirmButton') : null;
  if (!inst || !at) return null;
  const base = at.clone().invert();
  const grey = scene.materials.find((m) => m.name === 'ButtonFloaty_Desaturate')?.id;
  const blue = scene.materials.find((m) => m.name === 'Button_Floaty2')?.id;
  const under = (path: string, visible: boolean): boolean => visible && path.includes('/ConfirmButton/');
  const active = partsOf(inst, loaded, { base, take: under });
  const disabled = grey && blue
    ? partsOf(inst, loaded, { base, swap: { [blue]: grey }, take: (path, visible) => under(path, visible) && path.endsWith('/Button_mesh') })
    : active;
  const text = nodeAt(inst, '/ConfirmButton/BlueButtonContainer/Button_text');
  return { active, disabled, text: text ? base.clone().multiply(text) : null };
}

/** The root's place taken out of an instance's matrices: its parts stand at their object, turned and scaled as the root. */
function rootless(inst: SecInstance): THREE.Matrix4 {
  const root = hierarchy(inst, true)[0] ?? new THREE.Matrix4();
  return new THREE.Matrix4().makeTranslation(new THREE.Vector3().setFromMatrixPosition(root).negate());
}

/** A prefab as a sign at its object: the nodes `take` keeps (in `poses`) and the node of its word. */
function sign(
  scene: SecScene, key: string, loaded: Loaded, take: (path: string, visible: boolean) => boolean, text: string | null,
  poses?: Readonly<Record<string, Pose>>,
): SignKit | null {
  const inst = scene.actors[key];
  if (!inst) return null;
  const base = rootless(inst);
  const at = text ? nodeAt(inst, text, poses, true) : null;
  return { parts: partsOf(inst, loaded, { keepRoot: true, base, take, ...(poses ? { poses } : {}) }), text: at ? base.clone().multiply(at) : null };
}

/**
 * The end turn plate as the recording shows it in both phases (0:10, 0:14, 194.0): its grey face up, where
 * `ENDTURN_WAITING` (clips.json, on `ButtonMesh`) ends: turned over about X and down 0.33; its word then on `WaitingText`.
 * The yellow face is the Constructed turn's.
 */
const PLATE_WAITING: Record<string, Pose> = {
  'EndTurnButton/ButtonContainer/ButtonMesh': { p: [0, -0.33, 0], r: [1, 0, 0, 0] },
};

/** The Recruit sign: the Shop branch (the Combat one is for a combat, which the recording never shows) and its strip. */
function turnSign(scene: SecScene, loaded: Loaded): ScreenKit['turnSign'] {
  const inst = scene.actors['phase.banner'];
  const STRIP = '/RootObject/Shop/RecruitCurvedText/Recruit_bottom_mesh';
  const parts = sign(scene, 'phase.banner', loaded, (path, visible) => visible && path.includes('/RootObject/Shop/') && !path.endsWith(STRIP), null);
  if (!inst || !parts) return null;
  const n = inst.nodes.find((x) => x.path.endsWith(STRIP));
  const geometry = n ? loaded.geometry(n.mesh) : undefined;
  const at = n ? hierarchy(inst, true)[n.t] : undefined;
  const strip = n && geometry && at ? { name: n.path, geometry, matrix: rootless(inst).multiply(at), mats: [], portrait: null, order: 0 } : null;
  return { ...parts, strip };
}

/** The pieces of each frame as the recording brings them in (14:43.9-14:44.9): frame, then the rest one after another. */
const PIECES: Record<Placement, { root: string; groups: Record<string, readonly string[]> }> = {
  first: { root: 'Placement_1st', groups: { swords: ['swordL', 'swordR'], wings: ['wingL', 'wingR'], crown: ['crown'] } },
  win: { root: 'Placement_Win', groups: { posts: ['postL', 'postR'], banners: ['BannerLeft', 'BannerRight'], crown: ['leaf'] } },
  lost: { root: 'Placement_Lost', groups: { posts: ['postL', 'postR'], banners: ['bannerL', 'bannerR'], crown: ['goldenD'] } },
};

const DUO_CROWNS = {
  first: ['Crown_Gold_Mesh', 'Crown_Silver_Mesh'],
  win: ['LeafL', 'LeafR'],
  lost: ['SugarBagel_Gold_Bits_Mesh', 'SugarBagel_Gold_Mesh', 'SugarBagel_Purple_Mesh'],
};

interface PlaceParts { place: ScreenKit['place']; duosPlace: ScreenKit['place']; hero: Part[]; frames: Partial<Record<HeroFrame, Part[]>> }

function place(scene: SecScene, loaded: Loaded): PlaceParts {
  const inst = scene.actors['place.screen'];
  const out: Partial<Record<Placement, PlaceKit>> = {};
  const duosPlace: ScreenKit['place'] = {};
  if (!inst) return { place: out, duosPlace, hero: [], frames: {} };
  for (const [key, spec] of Object.entries(PIECES) as [Placement, (typeof PIECES)[Placement]][]) {
    const singles = `/${spec.root}/Singles`;
    // The code switches the place and its Singles on; the intro state ends in the pose of the frame. The words of the
    // place stand on the frame's stone (recording 14:46): the `VictoryBanner` plate stays off.
    const poses = enable(inst, [spec.root, 'Singles']);
    for (const a of inst.animators ?? []) {
      if (!a.path.endsWith(singles)) continue;
      const intro = a.layers?.[0]?.states?.find((s) => /_Intro$/.test(s.name));
      if (intro?.pose) Object.assign(poses, intro.pose);
    }
    const all = partsOf(inst, loaded, {
      poses,
      take: (path, visible) => (path.includes(`${singles}/`) || visible)
        && !path.includes('/Duos') && !path.includes('VictoryVisuals_Duos'),
    });
    const groups: Record<string, Part[]> = { frame: [] };
    for (const p of all) {
      const piece = Object.entries(spec.groups).find(([, names]) => names.includes(name(p.name)))?.[0] ?? 'frame';
      (groups[piece] ??= []).push(p);
    }
    out[key] = { groups, hero: nodeAt(inst, '/TwoScoop/Root/HeroBone', poses) ?? new THREE.Matrix4(), label: nodeAt(inst, '/VictoryBanner/VictoryText', poses) };
    // The lost branch has a trailing space. Keep the actual path for transform and mesh lookup.
    const duo = inst.animators?.find(a => a.path.trimEnd().endsWith(`/${spec.root}/Duos`));
    if (!duo) continue;
    const pose = duo.layers?.[0]?.states?.[0]?.pose ?? {};
    const hero = nodeAt(inst, '/TwoScoop/Root/DuoHeroBone', pose);
    const teammate = nodeAt(inst, '/TwoScoop/Root/DuoHeroTeammateBone', pose);
    if (!hero || !teammate) continue;
    const paired: Record<string, Part[]> = { frame: [] };
    const names = { ...spec.groups, crown: DUO_CROWNS[key] };
    for (const p of partsOf(inst, loaded, { poses: pose, take: path => path.startsWith(duo.path + '/') })) {
      const piece = Object.entries(names).find(([, list]) => list.includes(name(p.name)))?.[0] ?? 'frame';
      (paired[piece] ??= []).push(p);
    }
    if (paired.frame?.length) duosPlace[key] = { groups: paired, hero, teammate, label: out[key].label };
  }
  // Our hero in the frame: the board hero with its frame, without the attack and health gems (recording 14:46).
  const hero = scene.actors.hero;
  const heroParts = hero ? partsOf(hero, loaded, { take: (path, visible) => visible && !path.includes('/AttackObject/') && !path.includes('/HealthObject/') }) : [];
  const frames: Partial<Record<HeroFrame, Part[]>> = {};
  for (const [kind, key] of Object.entries(HERO_FRAMES) as [HeroFrame, string][]) {
    const frame = scene.actors[key];
    const frameBase = attachBase(scene, key, new THREE.Matrix4());
    if (frame && frameBase) frames[kind] = partsOf(frame, loaded, { base: frameBase });
  }
  return { place: out, duosPlace, hero: heroParts, frames };
}

function endPose(path: string, pose: Readonly<Record<string, Pose>>, t: { p: number[]; r: number[] }): CornerPose {
  const active: Record<string, boolean> = {};
  for (const [node, v] of Object.entries(pose)) {
    const rest = node.startsWith(`${path}/`) ? node.slice(path.length + 1) : null;
    if (rest && !rest.includes('/') && v.active !== undefined) active[rest] = v.active;
  }
  return { p: pose[path]?.p ?? t.p, r: pose[path]?.r ?? t.r, active };
}

/**
 * The four corners with the combat table's Animators (P2d, K1). Both faces are drawn: the combat one
 * (`*_CombatPhase`) and the tavern one (`*_ShopPhase/NCE_GroundCorners_*`), off in the combat prefab but the face the
 * corner turns up while it shows the tavern: the tavern table's corner FSM hides its own on COMBAT and shows it again
 * 1.483 s after SHOP, when the corner has turned back (fsm.json `board:tavern|…/Corners/*_Corner`).
 */
function corners(board: SecInstance, loaded: Loaded): CornerRig[] {
  const world = hierarchy(board, true);
  const out: CornerRig[] = [];
  for (const a of board.animators ?? []) {
    if (!CORNER.test(a.path)) continue;
    const states = (a.layers?.[0]?.states ?? []) as { name: string; clip?: string; pose?: Record<string, Pose> | null }[];
    const toCombat = states.find((s) => /_FlipToCombat$/.test(s.name));
    const toShop = states.find((s) => /_FlipToShop$/.test(s.name));
    const i = board.transforms.findIndex((t) => t.path === a.path);
    const t = board.transforms[i];
    const parent = t ? world[t.parent] : undefined;
    const self = world[i];
    if (!toCombat || !t || !parent || !self) continue;
    // What the states' poses say of nodes inside the branches holds whatever the face: `p`, `r` and `active`; a node
    // keeps its own scale (docs/assets.md "Animators": the TL root's y 0.1 on PC), as the still table takes poses.
    const inner: Record<string, Pose> = {};
    for (const st of [toCombat, toShop]) {
      for (const [path, { s: _scale, ...pose }] of Object.entries(st?.pose ?? {})) {
        if (path.startsWith(`${a.path}/`) && path.slice(a.path.length + 1).includes('/')) inner[path] = { ...inner[path], ...pose };
      }
    }
    const inv = self.clone().invert();
    const nodes = partsOf(board, loaded, { keepRoot: true, poses: inner, take: (path) => path.startsWith(`${a.path}/`) }).map((part) => ({
      part, rel: inv.clone().multiply(part.matrix), branch: part.name.slice(a.path.length + 1).split('/')[0] ?? null,
    }));
    const combat = endPose(a.path, toCombat.pose ?? {}, t);
    out.push({
      path: a.path,
      clips: { combat: toCombat.clip ?? null, shop: toShop?.clip ?? null },
      // Without a FlipToShop state: the corner at rest with the branches the other way round.
      ends: { combat, shop: toShop ? endPose(a.path, toShop.pose ?? {}, t) : { p: t.p, r: t.r, active: flipped(combat.active) } },
      parent, rest: { p: t.p, r: t.r, s: t.s }, nodes,
    });
  }
  return out;
}

function flipped(active: Readonly<Record<string, boolean>>): Record<string, boolean> {
  return Object.fromEntries(Object.entries(active).map(([k, v]) => [k, !v]));
}

/**
 * The corners of both tables the rigs draw (those whose combat table's Animator has a `*_FlipToCombat` state), as path
 * prefixes the still tables leave out.
 */
export function cornerPaths(scene: SecScene): ScreenKit['cornerPaths'] {
  const rigged = (scene.boards.combat.animators ?? []).filter((a) => CORNER.test(a.path)
    && (a.layers?.[0]?.states ?? []).some((s) => /_FlipToCombat$/.test(s.name))).map((a) => a.path);
  const names = new Set(rigged.map(name));
  return {
    combat: rigged.map((p) => `${p}/`),
    tavern: scene.boards.tavern.transforms.filter((t) => CORNER.test(t.path) && names.has(name(t.path))).map((t) => `${t.path}/`),
  };
}

/** Builds the screens' parts from the section (meshes of `SCREEN_ACTORS`, `SCREEN_SPELLS` and the boards loaded). */
export function screenKit(scene: SecScene, loaded: Loaded): ScreenKit {
  const { place: placeKit, duosPlace, hero, frames } = place(scene, loaded);
  const rigs = corners(scene.boards.combat, loaded);
  return {
    hero: heroOption(scene, loaded),
    banner: banner(scene, loaded),
    confirm: confirm(scene, loaded),
    place: placeKit,
    duosPlace,
    placeHero: hero,
    placeHeroFrames: frames,
    corners: rigs,
    cornerPaths: cornerPaths(scene),
    clips: new Map(),
    turnSign: turnSign(scene, loaded),
    endTurn: sign(scene, 'end.turn.button', loaded, (_path, visible) => visible, '/ButtonMesh/WaitingText', PLATE_WAITING),
    choiceBanner: sign(scene, 'choice.banner', loaded, (path, visible) => visible && path.includes('/BannerMulligan'), '/BannerMulligan/HeadlineText'),
    choiceHide: sign(scene, 'choice.hide', loaded, (path, visible) => visible && path.includes('/GameObjectContainer/'), '/Button_FloatyButton/UberText'),
    deity: scene.actors['hero.deity']
      ? sign(scene, 'hero.deity', loaded, (path) => path.includes('/Deity_Medallion/'), '/Card_InPlay_Trigger/ProgressText', enable(scene.actors['hero.deity'], ['Deity_Medallion']))
      : null,
  };
}

/**
 * Where the corners' clips are: the files of their Animators (`scene.clipFiles` → `scene/clips/index.json`,
 * `animators["boards.combat|<Animator path>"].file`; docs/assets.md "clips.json and fsm.json") when the index lists every
 * rig's, else the whole `clips.json` (`scene.clips.file`). `fetch` reads the index.
 */
export async function cornerClipFiles(
  manifest: unknown, base: string, kit: ScreenKit, fetch: (url: string) => Promise<unknown>,
): Promise<string[]> {
  const scene = isObject(manifest) && isObject(manifest.scene) ? manifest.scene : null;
  if (!scene || kit.corners.length === 0) return [];
  const whole = isObject(scene.clips) && typeof scene.clips.file === 'string' ? [inPack(scene.clips.file, base)] : [];
  const index = isObject(scene.clipFiles) && typeof scene.clipFiles.file === 'string' ? await fetch(inPack(scene.clipFiles.file, base)) : null;
  const animators = isObject(index) && isObject(index.animators) ? index.animators : null;
  if (!animators) return whole;
  const own = kit.corners.map((c) => {
    const entry = animators[`boards.combat|${c.path}`];
    return isObject(entry) && typeof entry.file === 'string' ? entry.file : null;
  });
  return own.every((f): f is string => f !== null) ? [...new Set(own)].map((f) => inPack(f, base)) : whole;
}

/**
 * Fetches the corners' clips into the kit (`cornerClipFiles`; a file is `{clips: {id: Clip}}`, `clips.json` or an
 * Animator's own); rejects when one cannot be read.
 */
export async function loadCornerClips(kit: ScreenKit, manifest: unknown, base: string, fetch: (url: string) => Promise<unknown>): Promise<void> {
  const wanted = new Set(kit.corners.flatMap((c) => [c.clips.combat, c.clips.shop]).filter((id): id is string => id !== null));
  const files = await cornerClipFiles(manifest, base, kit, fetch);
  for (const doc of await Promise.all(files.map(fetch))) {
    const clips = isObject(doc) && isObject(doc.clips) ? (doc.clips as ClipsDoc['clips']) : {};
    for (const id of wanted) {
      const clip = clips[id];
      if (clip) kit.clips.set(id, clip);
    }
  }
}

/**
 * The clips of prefab instances (`scene.clipFiles` → `scene/clips/index.json`, `instances["actors.std.weapon"].file`)
 * by clip name without its hash (`HeroWeapon_Sheathe`), into `into`, and by `<name>:<its first curve's node>`, which tells
 * two clips of one name apart (both `ArmorShield`). `instances` may name an Animator (`animators`). One the index does not
 * list is skipped; rejects when a file cannot be read.
 */
export async function loadInstanceClips(
  manifest: unknown, base: string, instances: readonly string[], into: Map<string, Clip>, fetch: (url: string) => Promise<unknown>,
): Promise<void> {
  const scene = isObject(manifest) && isObject(manifest.scene) ? manifest.scene : null;
  if (!scene || !isObject(scene.clipFiles) || typeof scene.clipFiles.file !== 'string') return;
  const index = await fetch(inPack(scene.clipFiles.file, base));
  const listed = isObject(index) ? { ...(isObject(index.instances) && index.instances), ...(isObject(index.animators) && index.animators) } : {};
  const files = new Set<string>();
  for (const name of instances) {
    const entry = listed[name];
    if (isObject(entry) && typeof entry.file === 'string') files.add(inPack(entry.file, base));
  }
  for (const doc of await Promise.all([...files].map(fetch))) {
    const clips = isObject(doc) && isObject(doc.clips) ? (doc.clips as ClipsDoc['clips']) : {};
    for (const clip of Object.values(clips)) if (clip) into.set(clip.name, clip).set(`${clip.name}:${clip.curves[0]?.path ?? ''}`, clip);
  }
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Every part of the kit (to free their geometry with the kit's). */
export function screenParts(kit: ScreenKit | null | undefined): Part[] {
  if (!kit) return [];
  return [
    ...(kit.hero ? [...kit.hero.parts, ...kit.hero.locked, ...Object.values(kit.hero.frames).flat(), ...kit.hero.plate, ...kit.hero.health, ...kit.hero.reroll, ...kit.hero.token, ...kit.hero.armor] : []),
    ...(kit.banner?.parts ?? []),
    ...(kit.confirm ? [...kit.confirm.active, ...kit.confirm.disabled] : []),
    ...Object.values(kit.place).flatMap((p) => Object.values(p.groups).flat()),
    ...Object.values(kit.duosPlace ?? {}).flatMap((p) => Object.values(p.groups).flat()),
    ...kit.placeHero,
    ...Object.values(kit.placeHeroFrames).flat(),
    ...kit.corners.flatMap((c) => c.nodes.map((n) => n.part)),
    ...(kit.turnSign ? [...kit.turnSign.parts, ...(kit.turnSign.strip ? [kit.turnSign.strip] : [])] : []),
    ...[kit.endTurn, kit.choiceBanner, kit.choiceHide, kit.deity].flatMap((k) => k?.parts ?? []),
  ];
}

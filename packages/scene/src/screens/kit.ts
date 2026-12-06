// What the screens and the phase change draw, cut out of the pack's `scene` section (P2d, docs/assets.md "Hero
// choice", "End screen", "Animators"): the hero choice's card with its frame, armor and Reroll, its banner and Confirm,
// the end screen's frame by place, and the combat table's corners with their Animator clips.
import * as THREE from 'three';
import type { Part } from '../render/kit.ts';
import type { MatDef } from '../render/materials.ts';
import { hierarchy, type Pose, type SecInstance, type SecScene } from '../render/section.ts';
import type { Clip, ClipsDoc } from './clips.ts';

/** Meshes and materials of the section, as `sectionKit` loaded them. */
export interface Loaded {
  geometry(id: string): THREE.BufferGeometry | undefined;
  material(id: string): MatDef | undefined;
}

export type Placement = 'first' | 'win' | 'lost';

/** A hero offered at the start: everything relative to the card root (`Bacon_Leaderboard_Hero`, root not applied). */
export interface HeroOptionKit {
  /** The card with its portrait slot, the purple name ribbon, the frame, Reroll and its token. */
  parts: Part[];
  /** The armor shield, its halves closed (end of `ArmorShield`). */
  armor: Part[];
  /** Where the armor's number, the hero's name and the word on Reroll go. */
  armorText: THREE.Matrix4 | null;
  nameText: THREE.Matrix4 | null;
  rerollText: THREE.Matrix4 | null;
  /** The portrait's center: the selection glow. */
  portrait: THREE.Matrix4;
}

export interface PlaceKit {
  /** Parts of the frame by its pieces (`frame` holds the frame, its tray and banner; the others come in after it). */
  groups: Record<string, Part[]>;
  /** Where the hero stands in the frame (`m_heroBone`) and the place's words (`m_bannerLabel`). */
  hero: THREE.Matrix4;
  label: THREE.Matrix4 | null;
}

/** One corner of the combat table: its Animator's `*_FlipToCombat` clip moves the corner root and switches its branches. */
export interface CornerRig {
  path: string;
  clip: string;
  /** The corner's parent in the world, its own prefab transform, its meshes relative to it with their branch. */
  parent: THREE.Matrix4;
  rest: { p: number[]; r: number[]; s: number[] };
  /** The pose its FlipToCombat state ends in (the still combat table): the corner's root and its branches' flags. */
  end: CornerPose;
  nodes: { part: Part; rel: THREE.Matrix4; branch: string | null }[];
}

/** A corner's root (position, quaternion) and whether each branch (`BL_CombatPhase`...) is on. */
export interface CornerPose { p: number[]; r: number[]; active: Record<string, boolean> }

export interface ScreenKit {
  hero: HeroOptionKit | null;
  banner: { parts: Part[]; title: THREE.Matrix4 | null } | null;
  confirm: { active: Part[]; disabled: Part[]; text: THREE.Matrix4 | null } | null;
  place: Partial<Record<Placement, PlaceKit>>;
  /** Our hero in the end screen's frame: card and frame without gems, relative to the hero bone. */
  placeHero: Part[];
  corners: CornerRig[];
  /** Clips of `corners` once `clips.json` has arrived (fetched after the scene starts; until then the end pose). */
  clips: Map<string, Clip>;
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
const ARMOR_CLOSED: Record<string, Pose> = {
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
  for (const key of ['hero.choice.frame', 'hero.choice.reroll', 'hero.choice.reroll.token']) {
    const inst = scene.actors[key];
    const base = attachBase(scene, key, root);
    if (inst && base) parts.push(...partsOf(inst, loaded, { base }));
  }
  const spell = scene.spells['hero.armor'];
  const armor = spell
    ? partsOf(spell, loaded, { keepRoot: true, poses: ARMOR_CLOSED, take: (path) => /\/Armor_[LR]_mesh$/.test(path) })
    : [];
  const reroll = scene.actors['hero.choice.reroll'];
  const rerollBase = attachBase(scene, 'hero.choice.reroll', root);
  const rerollText = reroll && rerollBase ? nodeAt(reroll, '/ButtonFramed/Button/ButtonText') : null;
  return {
    parts,
    armor,
    armorText: spell ? nodeAt(spell, '/Armor/ArmorText', ARMOR_CLOSED, true) : null,
    nameText: nodeAt(card, '/RootObject/NameUberText'),
    rerollText: rerollText && rerollBase ? rerollBase.clone().multiply(rerollText) : null,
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
  return { parts, title: nodeAt(inst, '/BannerBacon/Banner/HeadlineText') };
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

/** The pieces of each frame as the recording brings them in (14:43.9-14:44.9): frame, then the rest one after another. */
const PIECES: Record<Placement, { root: string; groups: Record<string, readonly string[]> }> = {
  first: { root: 'Placement_1st', groups: { swords: ['swordL', 'swordR'], wings: ['wingL', 'wingR'], crown: ['crown'] } },
  win: { root: 'Placement_Win', groups: { posts: ['postL', 'postR'], banners: ['BannerLeft', 'BannerRight'], crown: ['leaf'] } },
  lost: { root: 'Placement_Lost', groups: { posts: ['postL', 'postR'], banners: ['bannerL', 'bannerR'], crown: ['goldenD'] } },
};

interface PlaceParts { place: Partial<Record<Placement, PlaceKit>>; hero: Part[] }

function place(scene: SecScene, loaded: Loaded): PlaceParts {
  const inst = scene.actors['place.screen'];
  const out: Partial<Record<Placement, PlaceKit>> = {};
  if (!inst) return { place: out, hero: [] };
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
  }
  // Our hero in the frame: the board hero with its frame, without the attack and health gems (recording 14:46).
  const hero = scene.actors.hero;
  const heroParts = hero ? partsOf(hero, loaded, { take: (path, visible) => visible && !path.includes('/AttackObject/') && !path.includes('/HealthObject/') }) : [];
  const frame = scene.actors['hero.frame'];
  const frameBase = attachBase(scene, 'hero.frame', new THREE.Matrix4());
  if (frame && frameBase) heroParts.push(...partsOf(frame, loaded, { base: frameBase }));
  return { place: out, hero: heroParts };
}

function endPose(path: string, pose: Readonly<Record<string, Pose>>, t: { p: number[]; r: number[] }): CornerPose {
  const active: Record<string, boolean> = {};
  for (const [node, v] of Object.entries(pose)) {
    const rest = node.startsWith(`${path}/`) ? node.slice(path.length + 1) : null;
    if (rest && !rest.includes('/') && v.active !== undefined) active[rest] = v.active;
  }
  return { p: pose[path]?.p ?? t.p, r: pose[path]?.r ?? t.r, active };
}

/** The four corners of the combat table with their `*_FlipToCombat` clips (P2d, K1). */
function corners(board: SecInstance, loaded: Loaded): CornerRig[] {
  const world = hierarchy(board, true);
  const out: CornerRig[] = [];
  for (const a of board.animators ?? []) {
    if (!/\/Corners\/(BL|BR|TL|TR)_Corner$/.test(a.path)) continue;
    const state = a.layers?.[0]?.states?.find((s) => /_FlipToCombat$/.test(s.name)) as { clip?: string; pose?: Record<string, Pose> | null } | undefined;
    const i = board.transforms.findIndex((t) => t.path === a.path);
    const t = board.transforms[i];
    const parent = t ? world[t.parent] : undefined;
    const self = world[i];
    if (!state?.clip || !t || !parent || !self) continue;
    const inv = self.clone().invert();
    const nodes = partsOf(board, loaded, { keepRoot: true, take: (path) => path.startsWith(`${a.path}/`) }).map((part) => {
      const branch = part.name.slice(a.path.length + 1).split('/')[0] ?? null;
      const n = board.nodes.find((x) => x.path === part.name);
      return { part, rel: inv.clone().multiply(part.matrix), branch, visible: n?.visible ?? false };
    });
    out.push({
      path: a.path, clip: state.clip, parent, rest: { p: t.p, r: t.r, s: t.s }, end: endPose(a.path, state.pose ?? {}, t),
      // A mesh the prefab hides inside its branch stays hidden whatever the clip does with the branch.
      nodes: nodes.filter((n) => n.visible).map(({ part, rel, branch }) => ({ part, rel, branch })),
    });
  }
  return out;
}

/** Paths of the combat table the corner rigs draw: left out of the still table (`sectionKit`). */
export function cornerPaths(kit: ScreenKit | null | undefined): string[] {
  return (kit?.corners ?? []).map((c) => `${c.path}/`);
}

/**
 * Builds the screens' parts from the section; `clips` (the pack's clips.json) is fetched in the background for the
 * corners: a table drawn before it arrives stands in the clips' end pose.
 */
export function screenKit(scene: SecScene, loaded: Loaded, clips: (() => Promise<ClipsDoc>) | null): ScreenKit {
  const { place: placeKit, hero } = place(scene, loaded);
  const kit: ScreenKit = {
    hero: heroOption(scene, loaded),
    banner: banner(scene, loaded),
    confirm: confirm(scene, loaded),
    place: placeKit,
    placeHero: hero,
    corners: corners(scene.boards.combat, loaded),
    clips: new Map(),
  };
  if (clips && kit.corners.length > 0) {
    clips().then((doc) => {
      for (const c of kit.corners) {
        const clip = doc.clips[c.clip];
        if (clip) kit.clips.set(c.clip, clip);
      }
    }, () => undefined);
  }
  return kit;
}

/** Every part of the kit (to free their geometry with the kit's). */
export function screenParts(kit: ScreenKit | null | undefined): Part[] {
  if (!kit) return [];
  return [
    ...(kit.hero ? [...kit.hero.parts, ...kit.hero.armor] : []),
    ...(kit.banner?.parts ?? []),
    ...(kit.confirm ? [...kit.confirm.active, ...kit.confirm.disabled] : []),
    ...Object.values(kit.place).flatMap((p) => Object.values(p.groups).flat()),
    ...kit.placeHero,
    ...kit.corners.flatMap((c) => c.nodes.map((n) => n.part)),
  ];
}

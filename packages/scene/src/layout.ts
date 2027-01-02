// Where things stand on the Battlegrounds table, in Unity world units (left-handed: x right, y up, z away from the
// player). Data of client 37.2.0.258741 read in research R3D (`research-3d.md`, sections 1.3 and 2): the camera
// prefab `BoardCameras`, the zones of `BoardStandardGame/ZoneMgr` (PC overrides) and the slot formula of
// `ZonePlay.GetSlotWidth`/`GetCardPosition`. Values marked "калибровать" are not in the client data and are set by
// eye until the comparison with a recorded game (AC25).

export type Vec3 = readonly [number, number, number];

/** `BoardCameras/Main Camera`: position, rotation (Unity quaternion x, y, z, w), vertical FOV, clip planes. */
export const CAMERA = {
  pos: [-7.7953, 19.5975, -5.9654] as Vec3,
  quat: [0.68708, 0, 0, 0.72658] as const,
  fov: 34.87045,
  near: 1,
  far: 30,
} as const;

/** The game draws 16:9 with a fixed vertical FOV; the scene keeps that frame and letterboxes. */
export const ASPECT = 16 / 9;

export interface Zone { center: Vec3; scale: number }

/** `ZonePlay` of both rows: `m_MaxSlots` 7, `BoxCollider` 12 wide, `localScale` 0.92. */
const PLAY_SLOTS = 7;
export const FRIENDLY_PLAY: Zone = { center: [-7.83, -0.0476, -5.4588], scale: 0.92 };
/** Bob's offer in the tavern, the opponent's minions in combat. */
export const OPPOSING_PLAY: Zone = { center: [-7.83, -0.0476, -3.3372], scale: 0.92 };
/** World slot width: collider width 12 x scale 0.92 / 7 slots. */
export const SLOT_W = (12 * 0.92) / PLAY_SLOTS;

/** `Zone_Friendly_Deck`: the Duos portal stands in the place of the deck (docs/assets.md); its size there is its prefab's (допущение). */
export const DUO_PORTAL: Zone = { center: [-0.3915, -0.5539, -6.0364], scale: 1 };
export const FRIENDLY_HERO: Zone = { center: [-7.7726, 0.0056, -8.054], scale: 1.134 };
/** Bob in the tavern, the opponent's hero in combat. */
export const OPPOSING_HERO: Zone = { center: [-7.7513, 0.04, -0.9255], scale: 1.15 };
export const FRIENDLY_HERO_POWER: Zone = { center: [-5.787, 0.233, -8.090], scale: 1 };
/** `Zone_Opposing_HeroPower`, PC override (2.2189, 0.3518, 3.08) under ZoneMgr (`out/prefabs/BoardStandardGame`). */
export const OPPOSING_HERO_POWER: Zone = { center: [-5.781, 0.0042, -1.42], scale: 1 };
/** `Zone_Friendly_HeroPower_Additional` and `Zone_Opposing_HeroPower_Additional`: a second power, up by the first. */
const SECOND_POWER: Readonly<Record<'L' | 'O', Zone>> = {
  L: { center: [-5.172, 0.252, -7.688], scale: 0.7 }, O: { center: [-5.353, 0.412, -1.455], scale: 0.7 },
};

/** Where hero power `i` of a side stands. The pack has two zones; a third power would stand on past them (no game of ours has one). */
export function powerZone(side: 'L' | 'O', i: number): Zone {
  if (i === 0) return side === 'L' ? FRIENDLY_HERO_POWER : OPPOSING_HERO_POWER;
  const { center: [x, y, z], scale } = SECOND_POWER[side];
  return { center: [x + (i - 1) * 0.8, y, z], scale };
}

/** `ZoneGameModeButton` slots on PC; per-axis scale of the slot (the button prefab is drawn with its x scale). */
export const BUTTONS = {
  freeze: { center: [-4.65, 0.552, -0.87] as Vec3, scale: 0.67 },
  refresh: { center: [-5.859, 0.252, -1.1] as Vec3, scale: 0.8 },
  upgrade: { center: [-9.68, 0.252, -1.1] as Vec3, scale: 0.8 },
} as const;

/**
 * Our hand: card renders of the pack (P2c) in a fan, by the recording (9:00-9:23, four cards): centers x 710-1127 px
 * at y 1019 of 1920x1080, 120 px wide, the inner tops at 935 px and the outer ones about 17 px lower, the outer cards
 * tilted 12-14° and the inner 5-7°. More cards (not in the recording) keep that fan: the same width, so the last card
 * stays clear of the gold plaque (from x 1205), a shorter step, the same tilt and arc at the ends. Height of `ZoneHand`.
 */
export const HAND = {
  center: [-8.2055, 2.872, -9.622] as Vec3,
  /** Scale of a hand card: a pack render 512x776 (the card ~86 % of its width) 120 px wide. */
  cardScale: 0.67,
  /** Step between the cards' centers while they fit (139 px), and the width their centers spread over at most (four
   * cards' worth: 417 px). */
  step: 1.333,
  width: 4.0,
  /** Tilt of the outermost cards from four cards on, degrees (inner ones of four: a third of it); fewer cards tilt 8°
   * a place from the middle. */
  tilt: 12,
  /** The outermost cards sit this much lower than the middle (17 px), in world units along z. */
  arc: 0.18,
  /**
   * From eight cards on the recording's fan is wider and rounder (6:04 and 13:56 ten cards, 8:36 eight; QA P4e Q9):
   * centers over ≈ 455 px, the outer cards tilted 27° with their middles ≈ 44 px below the fan's (by the cards' tier
   * marks: 615-1147 px, the outer ones 71 and 35 px below the middle ones), up to the gold plaque.
   */
  wide: { from: 8, width: 4.37, tilt: 27, arc: 0.43 },
} as const;

/**
 * The hero's attack stops this far short of the other hero's center: at its deepest (recording frame 1153, QA P4c
 * by a 1:1 grid) the attacker's portrait center is at y ≈ 263 px of 1080, the arch at 190, the base at 337.
 */
export const HERO_STOP = 1.17;

/**
 * How high the hero hits, above the table: its arch over the other hero's portrait in frame 1153 (with the lean of
 * `VIDEO.heroLean`). Set by that frame; the clip's own height runs out at 0 by 0.167 s.
 */
export const HERO_HIT_LIFT = 1.0;

/** A minion's attack stops this far short of its target's center: in the frame of the impact (881) the two centers are
 * 143 px apart of 1080, the frames touching. */
export const MINION_STOP = 1.68;

/**
 * A tavern spell in Bob's row until its 3D token (P2d): the top of its render, 125 x 160 px at (1167, 390) of
 * 1920x1080 as the token of the recording (0:21); the share of the render cut off at the bottom; the rise over the slot.
 */
export const SPELL_TOKEN = { w: 1.82, h: 2.29, cut: 0.17, dz: 0.28 } as const;

/**
 * Bob's tier badge in his own space: the shield's center where the recording has it (9:23: 63 x 70 px at (882, 222));
 * `scale` of `BaconTechLevelRibbon`, `flagScale` of the tier flag standing in for it.
 */
export const BOB_TIER = { at: [-0.806, 0.287, -0.313] as Vec3, scale: 0.48, flagScale: 1.15 } as const;

/**
 * Trinkets and the quest reward beside a hero: `ZoneBattlegroundTrinket` and `ZoneBattlegroundQuestReward` of
 * `BoardStandardGame/ZoneMgr` (PC), with their scale: the first trinket, the second, a reward alone.
 */
const EXTRAS: Readonly<Record<'L' | 'O', { readonly trinkets: readonly [Zone, Zone]; readonly reward: Zone }>> = {
  L: {
    trinkets: [{ center: [-9.35, 0.15241, -8.62], scale: 0.7 }, { center: [-10.22, 0.15241, -7.83], scale: 0.7 }],
    reward: { center: [-9.8, 0.104195, -8.090192], scale: 1 },
  },
  O: {
    trinkets: [{ center: [-9.208, 0.26241, -0.663], scale: 0.7 }, { center: [-10.09, 0.41241, -1.455], scale: 0.7 }],
    reward: { center: [-9.79, 0.31241, -1.42], scale: 1 },
  },
};

/**
 * Where the `trinkets` trinkets of a side and then its `others` (a reward, a secret) stand. The third zone of the pack,
 * `Trinket4_QuestReward`, lies halfway between the first two, above them and at full size: a card there hides both, and
 * when the client uses it (and what it does with the others then) is its code, not the pack's. Until a recording shows
 * it, more than the two zones hold stands in a grid of two, so nothing hides another.
 */
export function extraZones(side: 'L' | 'O', trinkets: number, others: number): Zone[] {
  const n = trinkets + others;
  const { trinkets: zones, reward } = EXTRAS[side];
  if (trinkets === 0 && others === 1) return [reward];
  if (n <= 2 && others === 0) return zones.slice(0, n);
  const [x, y, z] = reward.center;
  return Array.from({ length: n }, (_, i) => ({ center: [x + 0.38 - (i % 2) * 0.98, y + 0.4, z - 0.48 + Math.floor(i / 2) * 0.98], scale: 0.68 }));
}

/**
 * Our gold coins (`Resource_Coin`, P2d): from the bone `ManaCrystalMgr` to the right, one per gold of the turn, the
 * spent ones dull (recording: 0/6 six dull coins, 16/19 bright ones from x 1330 px, 30 px apart at y 1000).
 */
export const COINS = { first: [-3.674102, 0.067664, -10.03144] as Vec3, step: 0.33, scale: 0.815 } as const;
/** The rack (`MyManaRack`: 4.71 wide from x -5.05) holds ten of them (1330-1630 px): with 16/19 the recording shows them all bright. */
export const MAX_COINS = 10;

/** `FriendlyChoice` bone: where offered cards (Discover, hero pick) stand. Card width and gap: калибровать. */
export const CHOICE = { center: [-7.8, 3.65, -4.95] as Vec3, scale: 1.3, step: 3.1 } as const;

/**
 * Leaderboard tiles (`PlayerLeaderboardTeamSolo`, P2d) where the recording has them (0:32.5, 9:23): centers y 205-858
 * px, step 93.3 px, 78 px wide with the frame; the opponent of the combat (or the next one in the tavern) 30 px further
 * right. P2d's smoke viewer guessed the step (1.07); the recording gives 1.024.
 */
export const LEADERBOARD = { top: [-15.03, 0.8, -1.2] as Vec3, step: 1.024, scale: 1.0, opponent: 0.33 } as const;

/**
 * A team's tile of a Duos leaderboard (`PlayerLeaderboardTeamDuo`): its root, where its two portraits are from it, how far
 * the tile of the next opponents stands out (`PoppedOutBone`). The step between tiles is the client's code: here a team
 * takes the place of its two heroes' tiles in the solo column, so that four fill the same frame (допущение).
 */
export const TEAM_TILE = { top: [-15.03, 0.8, -1.296] as Vec3, step: 2 * LEADERBOARD.step, scale: 1, opponent: 0.196, portrait: [-0.036, -0.844], size: [0.67, 0.78] } as const;

/** Where the portrait of the upper (1) or lower (2) hero of the team at `rank` (from 0) is. */
export function teamPlace(rank: number, member: 1 | 2): Vec3 {
  const [x, y, z] = TEAM_TILE.top;
  return [x, y, z - rank * TEAM_TILE.step + TEAM_TILE.portrait[member - 1 as 0 | 1]];
}

/** `ManaCounter_Friendly`: the gold counter. */
export const GOLD: Vec3 = [-4.46, 0.3256, -9.9729];

/** Center of card `i` of `n` in a play zone. */
export function slotPosition(zone: Zone, i: number, n: number): Vec3 {
  const [cx, cy, cz] = zone.center;
  return [cx - (n * SLOT_W) / 2 + SLOT_W / 2 + i * SLOT_W, cy, cz];
}

/** Card `i` of `n` in our hand: a flat fan centered on the zone, rotated around the vertical axis. */
export function handPlace(i: number, n: number): { pos: Vec3; rot: number } {
  const [cx, cy, cz] = HAND.center;
  const fan = n >= HAND.wide.from ? HAND.wide : HAND;
  const step = n > 1 ? Math.min(HAND.step, fan.width / (n - 1)) : 0;
  const mid = (n - 1) / 2;
  const off = i - mid;
  // Where the card is between the middle (0) and an end (±1) of the fan.
  const u = mid > 0 ? off / mid : 0;
  // The cards' tops lean away from the middle: the left ones' to the left (9:05, 6:04, 13:56).
  const rot = n >= 4 ? u * fan.tilt : (off * HAND.tilt * 2) / 3;
  const dz = -fan.arc * u * u * Math.min(1, (n - 1) / 3);
  return { pos: [cx + off * step, cy + i * 0.01, cz + dz], rot };
}

export function choicePlace(i: number, n: number): Vec3 {
  const [cx, cy, cz] = CHOICE.center;
  return [cx + (i - (n - 1) / 2) * CHOICE.step, cy, cz];
}

export function leaderPlace(rank: number): Vec3 {
  const [x, y, z] = LEADERBOARD.top;
  return [x, y, z - rank * LEADERBOARD.step];
}

/** Rotates `v` by the Unity quaternion `q`. */
export function rotate(q: readonly [number, number, number, number], v: Vec3): Vec3 {
  const [x, y, z, w] = q;
  const [vx, vy, vz] = v;
  const ix = w * vx + y * vz - z * vy;
  const iy = w * vy + z * vx - x * vz;
  const iz = w * vz + x * vy - y * vx;
  const iw = -x * vx - y * vy - z * vz;
  return [
    ix * w + iw * -x + iy * -z - iz * -y,
    iy * w + iw * -y + iz * -x - ix * -z,
    iz * w + iw * -z + ix * -y - iy * -x,
  ];
}

const RIGHT = rotate(CAMERA.quat, [1, 0, 0]);
const UP = rotate(CAMERA.quat, [0, 1, 0]);
const FORWARD = rotate(CAMERA.quat, [0, 0, 1]);
const TAN = Math.tan((CAMERA.fov * Math.PI) / 360);

/** Pixel position of a world point in a `width` x `height` 16:9 frame (as the game camera projects it). */
export function project(p: Vec3, width: number, height: number): [number, number] {
  const d: Vec3 = [p[0] - CAMERA.pos[0], p[1] - CAMERA.pos[1], p[2] - CAMERA.pos[2]];
  const cx = d[0] * RIGHT[0] + d[1] * RIGHT[1] + d[2] * RIGHT[2];
  const cy = d[0] * UP[0] + d[1] * UP[1] + d[2] * UP[2];
  const cz = d[0] * FORWARD[0] + d[1] * FORWARD[1] + d[2] * FORWARD[2];
  const nx = cx / (cz * TAN * (width / height));
  const ny = cy / (cz * TAN);
  return [((nx + 1) / 2) * width, ((1 - ny) / 2) * height];
}

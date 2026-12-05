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
export const PLAY_SLOTS = 7;
export const FRIENDLY_PLAY: Zone = { center: [-7.83, -0.0476, -5.4588], scale: 0.92 };
/** Bob's offer in the tavern, the opponent's minions in combat. */
export const OPPOSING_PLAY: Zone = { center: [-7.83, -0.0476, -3.3372], scale: 0.92 };
/** World slot width: collider width 12 x scale 0.92 / 7 slots. */
export const SLOT_W = (12 * 0.92) / PLAY_SLOTS;

export const FRIENDLY_HERO: Zone = { center: [-7.7726, 0.0056, -8.054], scale: 1.134 };
/** Bob in the tavern, the opponent's hero in combat. */
export const OPPOSING_HERO: Zone = { center: [-7.7513, 0.04, -0.9255], scale: 1.15 };
export const FRIENDLY_HERO_POWER: Zone = { center: [-5.787, 0.233, -8.090], scale: 1 };
/** Not in R3D (only the friendly power was read): mirrored from ours over the hero. Калибровать. */
export const OPPOSING_HERO_POWER: Zone = { center: [-5.787, 0.267, -0.95], scale: 1 };

/** `ZoneGameModeButton` slots on PC; per-axis scale of the slot (the button prefab is drawn with its x scale). */
export const BUTTONS = {
  freeze: { center: [-4.65, 0.552, -0.87] as Vec3, scale: 0.67 },
  refresh: { center: [-5.859, 0.252, -1.1] as Vec3, scale: 0.8 },
  upgrade: { center: [-9.68, 0.252, -1.1] as Vec3, scale: 0.8 },
} as const;

/** `ZoneHand` and its code constants (`HAND_SCALE` 0.62, `ANGLE_OF_CARDS` 40°). */
export const HAND = {
  center: [-8.149, 2.872, -9.714] as Vec3,
  scale: 0.62,
  angle: 40,
  /** World width of one card in hand at scale 1 and the spread limit. Калибровать. */
  cardWidth: 2.0,
  width: 8.4,
} as const;

/** `FriendlyChoice` bone: where offered cards (Discover, hero pick) stand. Card width and gap: калибровать. */
export const CHOICE = { center: [-7.8, 3.65, -4.95] as Vec3, scale: 1.3, step: 3.1 } as const;

/**
 * Leaderboard column: `PlayerLeaderboardManager` at (-15.15, 0.8, -1.3); the frame mesh `Bacon_Leaderboard_Frame`
 * spans z -9.23 .. -0.50. Tile step and size: калибровать (tiles are not exported yet).
 */
export const LEADERBOARD = { top: [-15.03, 0.8, -1.35] as Vec3, step: 1.05, scale: 0.92 } as const;

/** `ManaCounter_Friendly`: the gold counter. */
export const GOLD: Vec3 = [-4.46, 0.3256, -9.9729];
/** The tavern tier badge under Bob's portrait. Калибровать. */
export const TIER_BADGE: Vec3 = [-7.7513, 0.3, -2.05];

/** Center of card `i` of `n` in a play zone. */
export function slotPosition(zone: Zone, i: number, n: number): Vec3 {
  const [cx, cy, cz] = zone.center;
  return [cx - (n * SLOT_W) / 2 + SLOT_W / 2 + i * SLOT_W, cy, cz];
}

/** Card `i` of `n` in our hand: a flat fan centered on the zone, rotated around the vertical axis. */
export function handPlace(i: number, n: number): { pos: Vec3; rot: number } {
  const [cx, cy, cz] = HAND.center;
  const w = HAND.cardWidth * HAND.scale;
  const step = n > 1 ? Math.min(w * 0.92, (HAND.width - w) / (n - 1)) : 0;
  const mid = (n - 1) / 2;
  const off = i - mid;
  const rot = n > 1 ? (-off * HAND.angle) / Math.max(n, 4) / 2 : 0;
  // The arc: a card further from the middle sits lower (the client divides the squared offset by 6n).
  const dz = n > 0 ? -(off * off) / (6 * n) : 0;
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

/** World units per pixel at a point (for sizes measured on screen). */
export function pixelsPerUnit(p: Vec3, height: number): number {
  const d: Vec3 = [p[0] - CAMERA.pos[0], p[1] - CAMERA.pos[1], p[2] - CAMERA.pos[2]];
  const cz = d[0] * FORWARD[0] + d[1] * FORWARD[1] + d[2] * FORWARD[2];
  return height / (2 * cz * TAN);
}

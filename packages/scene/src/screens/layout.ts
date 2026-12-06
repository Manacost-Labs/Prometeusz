// Where the screens stand. The client's code places them (MulliganManager, ChoiceCardMgr, BaconTwoScoop's caller),
// so the places are the recording's (TASK-2026-12-05-web-replay-player `reference-video`, YouTube FaviTdnn5qE,
// 1920x1080): pixel centers of its frames turned into Unity world points under the game camera at a height.
import { CAMERA, rotate, type Vec3 } from '../layout.ts';

/** Frame size of the recording the pixel values below come from. */
export const VIDEO_W = 1920;
export const VIDEO_H = 1080;

const RIGHT = rotate(CAMERA.quat, [1, 0, 0]);
const UP = rotate(CAMERA.quat, [0, 1, 0]);
const FORWARD = rotate(CAMERA.quat, [0, 0, 1]);
const TAN = Math.tan((CAMERA.fov * Math.PI) / 360);

/** The world point at height `y` the game camera shows at pixel (px, py) of a 1920x1080 frame (inverse of `project`). */
export function unproject(px: number, py: number, y: number): Vec3 {
  const nx = (px / VIDEO_W) * 2 - 1;
  const ny = 1 - (py / VIDEO_H) * 2;
  const a = TAN * (VIDEO_W / VIDEO_H) * nx;
  const b = TAN * ny;
  const d: Vec3 = [
    FORWARD[0] + a * RIGHT[0] + b * UP[0],
    FORWARD[1] + a * RIGHT[1] + b * UP[1],
    FORWARD[2] + a * RIGHT[2] + b * UP[2],
  ];
  const t = (y - CAMERA.pos[1]) / d[1];
  return [CAMERA.pos[0] + d[0] * t, y, CAMERA.pos[2] + d[2] * t];
}

/**
 * The hero choice (recording 0:01-0:09, frame 0:02): the offered heroes in a straight row, centers 966 ± 344 px apart at
 * y 460 (the names on their ribbons at x 449 / 795 / 1139 / 1485), at the height of MulliganManager with the card
 * root scaled 1.4 (P2d smoke against the frame: ribbon edges within 5 px). Confirm under the middle at (963, 852).
 */
export const HERO_ROW = { centerX: 966, step: 344, y: 460, height: 3.1, scale: 1.4 } as const;
export const CONFIRM_AT = { x: 963, y: 852, height: 3.1 } as const;

/**
 * The "Choose a Hero" banner (`Mulligan_Banner_Choose`): its left medallion centered at (710, 160), the ribbon's spike
 * at x 1240 (QA P2d Q7). At the prefab's own root (scale 1.75) the smoke drew medallion-to-spike 465 px, so the
 * recording's 530 px is the prefab's scale x 530 / 465.
 */
export const BANNER = { medallion: [710, 160] as const, height: 2.38, scale: (1.75 * 530) / 465 } as const;

/** The banner's left medallion anchor in its root (`BannerBacon/LeftMedalionAnchor`, BannerBacon at the root). */
export const BANNER_MEDALLION: Vec3 = [-1.289, 0, 0.035];

/**
 * A Discover (recording 2:49.8-2:55.5, frame 170.6 s): three cards in a row, centers 565 / 955 / 1345 at y 512, each card
 * 285 px wide. Their height is the `FriendlyChoice` bone's (layout.json bones).
 */
export const DISCOVER = { centerX: 955, step: 390, y: 512, height: 3.65, cardPx: 285 } as const;

/** Where a hero option of `n` stands (Unity world, card root). */
export function heroOptionAt(i: number, n: number): Vec3 {
  return unproject(HERO_ROW.centerX + (i - (n - 1) / 2) * HERO_ROW.step, HERO_ROW.y, HERO_ROW.height);
}

/** Where an offered card of `n` stands (Unity world, card center). */
export function discoverAt(i: number, n: number): Vec3 {
  return unproject(DISCOVER.centerX + (i - (n - 1) / 2) * DISCOVER.step, DISCOVER.y, DISCOVER.height);
}

/** World width of `px` pixels of the recording at a world point (the camera looks down at the table). */
export function pxWidth(at: Vec3, px: number): number {
  const d: Vec3 = [at[0] - CAMERA.pos[0], at[1] - CAMERA.pos[1], at[2] - CAMERA.pos[2]];
  const depth = d[0] * FORWARD[0] + d[1] * FORWARD[1] + d[2] * FORWARD[2];
  return (px / VIDEO_W) * 2 * TAN * (VIDEO_W / VIDEO_H) * depth;
}

/** The banner's root: scaled so that its left medallion lands on the recording's. */
export function bannerAt(): Vec3 {
  const m = unproject(BANNER.medallion[0], BANNER.medallion[1], BANNER.height);
  return [m[0] - BANNER_MEDALLION[0] * BANNER.scale, m[1], m[2] - BANNER_MEDALLION[2] * BANNER.scale];
}

/** A card render's quad in world units at scale 1 (the scene's flat cards; renders are 512 x 776). */
export const CARD = { w: 2.0, h: (2.0 * 776) / 512 } as const;

/** Where the end screen stands: the TwoScoop root of `BaconTwoScoop` (world; the prefab's own root is at the origin). */
export const PLACE_ROOT: Vec3 = [-7.8, 8.2, -5.0];

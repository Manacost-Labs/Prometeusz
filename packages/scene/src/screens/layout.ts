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

/**
 * A trinket offer stands on its own bone (`BGTrinketFriendlyChoice`, scale 1.1) where a Discover stands on `FriendlyChoice`
 * (1.3): the row of a Discover moved by the bones' difference and as much smaller. Its cards' size on screen in the game
 * is not seen (нужна запись); the shares are the bones'.
 */
const TRINKET_CHOICE = { discover: [-7.8, 3.65, -4.950603], trinket: [-7.72, 4.1, -4.85], scale: 1.1 / 1.3 } as const;

/** A Discover's Hide: its centre (565, 812) at 2:49.9, at the cards' height (the client's code places it). */
export const HIDE_AT = { x: 565, y: 812, height: 3.65 } as const;

/**
 * Places the pack gives: the Recruit sign at its prefab's own root (`BaconTurnIndicator`: (969, 518) of the frame, the
 * recording's sign at (960, 490), 0:09), the end turn plate at the board's bone `EndTurnButton` ((1557, 494); the
 * recording's plate at (1551, 489), 0:14), a Discover's banner at the bone `ChoiceBanner` ((964, 171); the recording's at
 * (980, 150), 2:54). layout.json `bones`, scene.json `actors`.
 */
export const SIGN_AT: Vec3 = [-7.72, 4.58, -4.93];
/**
 * The secret zones (`Zone_Friendly_Secret`, `Zone_Opposing_Secret`; P2i, docs/assets.md "Deity sigil"), where the Deity's
 * medallion stands over each hero: (961, 725) and (964, 112) of the recording's frame, where it shows at (958, 720) and
 * (960, 118) (156 s, 858 s): the hero frame's own offset of the zone (`CustomHeroFrameBehaviour`) is not read.
 */
export const SECRET_ZONE: Readonly<Record<'L' | 'O', Vec3>> = { L: [-7.786, 0.528, -6.946], O: [-7.754, 0.528, -0.071] };
export const END_TURN_AT: Vec3 = [-1.053632, 0.240152, -4.359367];
export const CHOICE_BANNER_AT: Vec3 = [-7.755752, 4.371788, -1.8];

/** Where a hero option of `n` stands (Unity world, card root). */
export function heroOptionAt(i: number, n: number): Vec3 {
  return unproject(HERO_ROW.centerX + (i - (n - 1) / 2) * HERO_ROW.step, HERO_ROW.y, HERO_ROW.height);
}

/** An offered card with the gems over its edges, and the margin the row keeps to the sides of a cropped frame (px). */
const DISCOVER_FULL = 312;
const DISCOVER_MARGIN = 5;

/**
 * Where an offered card of `n` stands (Unity world, card center). Where only the middle `visible` of the frame's width
 * is on screen (a phone held upright), a row wider than that (five cards) closes up around the frame's middle.
 */
export function discoverAt(i: number, n: number, visible = 1): Vec3 {
  const room = (visible * VIDEO_W - DISCOVER_FULL - 2 * DISCOVER_MARGIN) / Math.max(1, n - 1);
  const tight = visible < 1 && room < DISCOVER.step;
  const [center, step] = tight ? [VIDEO_W / 2, room] : [DISCOVER.centerX, DISCOVER.step];
  return unproject(center + (i - (n - 1) / 2) * step, DISCOVER.y, DISCOVER.height);
}

/** Where an offered trinket of `n` stands, and its size against a Discover's card. */
export function trinketAt(i: number, n: number, visible = 1): { at: Vec3; share: number } {
  const { discover, trinket, scale } = TRINKET_CHOICE;
  const card = discoverAt(i, n, visible);
  const [x, y, z] = [0, 1, 2].map((k) => (trinket[k] as number) + ((card[k] as number) - (discover[k] as number)) * scale) as unknown as Vec3;
  return { at: [x, y, z], share: scale };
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

/**
 * The hero card under the cursor (recording 9:54: tile 4 at (315, 485), the arch's stone 230 px wide over x 437-667,
 * y 276-522; at the scale 1.299 it was 211 px, QA P4f): px from the object's right edge to the card's root (`heroGap`:
 * clear of the hero power at 1140 ± 65), from its middle, and from the root to the arch's top and the ribbon's bottom.
 */
export const PREVIEW = {
  height: 3.1, scale: (1.299 * 230) / 211, gap: 212, heroGap: 310, dy: -71, top: 135, bottom: 180, margin: 8,
  /** It comes and goes as the player's other previews (design.md §П5): 120 ms, from x0.9 (review P4f m8). */
  fade: 120, from: 0.9,
  /** How long it waits for the pictures of its words before it shows without them. */
  wait: 300,
} as const;

/** A card render's quad in world units at scale 1 (the scene's flat cards; renders are 512 x 776). */
export const CARD = { w: 2.0, h: (2.0 * 776) / 512 } as const;

/** Where the end screen stands: the TwoScoop root of `BaconTwoScoop` (world; the prefab's own root is at the origin). */
export const PLACE_ROOT: Vec3 = [-7.8, 8.2, -5.0];

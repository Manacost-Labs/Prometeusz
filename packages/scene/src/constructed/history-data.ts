// What the pack says of the history column (docs/assets.md "The history column"): its places, lengths and times
// (`layout.json` `code.history`, the colliders of the table and of the tiles), the pictures of a tile without a card's
// and each card's crop (`history.json`). A pack without any of these has no column.
import * as THREE from 'three';
import type { Ease } from '../easing.ts';
import type { SecInstance, SecScene } from '../render/section.ts';
import type { HistoryLayout } from './history.ts';
import { TILE_KINDS, type TileKind, type TilePicture } from './history-look.ts';

/** `uv' = uv0 * (a, b) + (c, d)` of a tile's portrait. */
export type Crop = readonly [number, number, number, number];

export interface HistoryBook {
  layout: HistoryLayout;
  /** Texture ids of the section's pool. */
  pictures: Readonly<Partial<Record<TilePicture, string>>>;
  /** The crop of a card's art, whole or half; `null`: a picture's. */
  crop(cardId: string | null, half: boolean): Crop;
  /** The card whose art the crop is cut for. */
  art(cardId: string): string;
}

type Rec = Record<string, unknown>;
const rec = (v: unknown): Rec | null => (typeof v === 'object' && v !== null && !Array.isArray(v) ? v as Rec : null);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const nums = (v: unknown, n: number): number[] | null => (Array.isArray(v) && v.length === n && v.every((x) => num(x) !== null) ? v as number[] : null);

/** The client's names of the ways a tween goes. */
const EASES: Readonly<Record<string, Ease | undefined>> = { linear: 'linear', easeOutExpo: 'outExpo', easeInQuad: 'inQuad', easeOutQuad: 'outQuad', easeInOutQuad: 'inOutQuad' };
/** The fields of `HistoryManager` with the pictures. */
const PICTURES: Readonly<Record<TilePicture, string>> = {
  fatigue: 'm_FatigueTexture', burned: 'm_BurnedCardsTexture', forge: 'm_forgeCardsTexture', 'secret:mage': 'm_mageSecretTexture',
  'secret:hunter': 'm_hunterSecretTexture', 'secret:paladin': 'm_paladinSecretTexture', 'secret:rogue': 'm_rogueSecretTexture',
};

interface Placed { hierarchy(inst: SecInstance, keepRoot: boolean): THREE.Matrix4[] }

/** The size of a tile's collider along x and z, its own transforms applied, at the scale 1 of its root. */
function tileSize(inst: SecInstance | undefined, h: Placed): [number, number] | null {
  const box = inst?.colliders?.[0];
  const m = inst && box ? h.hierarchy(inst, false)[box.t]?.elements : undefined;
  const size = nums(box?.size, 3);
  if (!m || !size) return null;
  const along = (row: 0 | 2): number => size.reduce((sum, s, k) => sum + Math.abs(m[k * 4 + row] ?? 0) * s, 0);
  return [along(0), along(2)];
}

function boardColour(board: SecInstance): readonly number[] {
  const c = rec(board.behaviours?.find((b) => rec(b.fields)?.m_HistoryTileColor)?.fields?.m_HistoryTileColor);
  return c ? [num(c.r) ?? 1, num(c.g) ?? 1, num(c.b) ?? 1, num(c.a) ?? 1] : [1, 1, 1, 1];
}

/** The column's numbers out of the pack, null when one is missing. The table has no anomaly's medallion: the first collider. */
export function readHistoryLayout(scene: Pick<SecScene, 'boards' | 'actors'>, layout: unknown, h: Placed): HistoryLayout | null {
  const code = rec(rec(rec(layout)?.code)?.history);
  const world = rec(rec(rec(rec(layout)?.bones)?.HistoryManager)?.world);
  const p = nums(world?.p, 3), s = nums(world?.s, 3);
  const board = scene.boards.standard;
  const box = board?.colliders?.find((c) => c.path.endsWith('/HistoryManager'));
  const centre = nums(box?.center, 3), size = nums(box?.size, 3);
  if (!code || !p || !s || !board || !centre || !size) return null;
  const [px = 0, py = 0, pz = 0] = p, [sx = 1, , sz = 1] = s, [cx = 0, cy = 0, cz = 0] = centre, long = size[2] ?? 0;
  const topY = num(code.topY), gap = num(code.gap), enterX = num(code.enterX), time = num(code.moveTime);
  const ease = EASES[String(code.moveEase)];
  const ours = nums(code.friendlyColor, 4), theirs = nums(code.opponentColor, 4);
  if (topY === null || gap === null || enterX === null || time === null || !ease || !ours || !theirs || sz <= 0) return null;
  const names = rec(code.tiles);
  const tiles: Partial<Record<TileKind, HistoryLayout['tiles'][TileKind]>> = {};
  let width = 0;
  for (const kind of TILE_KINDS) {
    const actor = names?.[kind];
    const own = typeof actor === 'string' ? tileSize(scene.actors[actor], h) : null;
    if (typeof actor !== 'string' || !own) return null;
    width = Math.max(width, own[0] * sx);
    tiles[kind] = { actor, length: own[1] * sz, half: kind === 'attack' || kind === 'trigger' };
  }
  const tint = boardColour(board);
  const painted = (c: readonly number[]): number[] => c.map((v, i) => v * (tint[i] ?? 1));
  return {
    top: [px + cx, py + cy + topY, pz + cz + long / 2 / sz], scale: sx, width, length: long * sz,
    tiles: tiles as HistoryLayout['tiles'], gap, enterX, move: time * 1000, ease, frame: { L: painted(ours), O: painted(theirs) }, tint,
  };
}

const WHOLE: Crop = [1, 1, 0, 0];

/** The column of the pack: `layout` is `layout.json`, `cards` is `history.json`. */
export function readHistory(scene: Pick<SecScene, 'boards' | 'actors'>, layout: unknown, cards: unknown, h: Placed): HistoryBook | null {
  const doc = rec(cards);
  const numbers = readHistoryLayout(scene, layout, h);
  if (!numbers || !doc || doc.version !== 1) return null;
  const crops = rec(doc.cards) ?? {}, arts = rec(doc.art) ?? {};
  const cut = (v: unknown, half: boolean): Crop | null => {
    const all = nums(v, 8);
    return all ? all.slice(half ? 4 : 0, half ? 8 : 4) as unknown as Crop : null;
  };
  const own = (cardId: string): unknown => (Object.hasOwn(crops, cardId) ? crops[cardId] : undefined);
  const manager = scene.boards.standard?.behaviours?.find((b) => b.class === 'HistoryManager')?.fields;
  const pictures: Partial<Record<TilePicture, string>> = {};
  for (const [picture, field] of Object.entries(PICTURES)) {
    const id = rec(manager?.[field])?.texture;
    if (typeof id === 'string') pictures[picture as TilePicture] = id;
  }
  return {
    layout: numbers,
    pictures,
    crop: (cardId, half) => (cardId === null ? null : cut(own(cardId), half)) ?? cut(doc.default, half) ?? WHOLE,
    art: (cardId) => {
      const other = Object.hasOwn(arts, cardId) ? arts[cardId] : undefined;
      return typeof other === 'string' && other !== '' ? other : cardId;
    },
  };
}

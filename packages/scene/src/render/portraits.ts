// How each hero's art sits in its leaderboard tile and which hero frame it wears: the pack's `scene/portraits.json`
// (P2g, docs/assets.md "Leaderboard"). The tile's portrait is not the prefab's material but the one the hero's CardDef
// names, shader `Custom/HistoryTilePortrait`: uv' = ((uv + offset) x scale) x st.xy + st.zw on the tile mesh's portrait
// UVs, colour = texture x vertex colour x `color`, unlit.

/** The hero frame a hero card wears (`hero.frame*`, `hero.choice.frame*`): by its rarity in the pack's cards.json. */
export type HeroFrame = 'default' | 'epic' | 'legendary';

/** One hero card's tile, resolved: the picture it shows and how. */
export interface TilePortrait {
  /** `leaderboard` | `historyTile` (the CardDef's material), `parent` (its hero's), `default` (its own art, no framing). */
  from: string;
  /** Draw `art/<art>` (by the pack's art alias), or the pool texture `tex` (a scene.json texture id). */
  art: string | null;
  tex: string | null;
  /** `_MainTex` scale and offset, `_Scale`, `_OffsetX`/`_OffsetY`, `_Color`. */
  st: readonly [number, number, number, number];
  scale: number;
  offset: readonly [number, number];
  color: readonly [number, number, number, number];
  frame: HeroFrame;
}

export interface PortraitBook {
  /** The tile of a hero card, null when the file has none (the tile draws the card's art at the mesh's UVs). */
  tile(cardId: string): TilePortrait | null;
  /** The frame of a hero card; `default` when the file does not say. */
  frame(cardId: string): HeroFrame;
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function nums(v: unknown, n: number): number[] | null {
  if (!Array.isArray(v) || v.length !== n || !v.every((x) => typeof x === 'number' && Number.isFinite(x))) return null;
  return v as number[];
}

const FRAMES: ReadonlySet<string> = new Set(['default', 'epic', 'legendary']);

/** One entry read; null when it is broken (no picture, numbers that are not finite). */
function entry(v: unknown): TilePortrait | null {
  if (!isObject(v)) return null;
  const art = typeof v.art === 'string' && v.art !== '' ? v.art : null;
  const tex = typeof v.tex === 'string' && v.tex !== '' ? v.tex : null;
  // Exactly one picture (verify of the pack holds the same).
  if ((art === null) === (tex === null)) return null;
  const st = nums(v.st, 4) ?? [1, 1, 0, 0];
  const offset = nums(v.offset, 2) ?? [0, 0];
  const color = nums(v.color, 4) ?? [1, 1, 1, 1];
  const scale = typeof v.scale === 'number' && Number.isFinite(v.scale) ? v.scale : 1;
  const frame = typeof v.frame === 'string' && FRAMES.has(v.frame) ? (v.frame as HeroFrame) : 'default';
  return {
    from: typeof v.from === 'string' ? v.from : 'leaderboard', art, tex,
    st: [st[0] ?? 1, st[1] ?? 1, st[2] ?? 0, st[3] ?? 0], scale, offset: [offset[0] ?? 0, offset[1] ?? 0],
    color: [color[0] ?? 1, color[1] ?? 1, color[2] ?? 1, color[3] ?? 1], frame,
  };
}

/**
 * Reads `portraits.json`; null when it is not a document of version 1. Entries that do not read are left out: their
 * tiles draw the card's art at the mesh's UVs, as before P2g.
 */
export function readPortraits(doc: unknown): PortraitBook | null {
  if (!isObject(doc) || doc.version !== 1 || !isObject(doc.cards)) return null;
  const raw = doc.cards;
  const cache = new Map<string, TilePortrait | null>();
  const tile = (cardId: string): TilePortrait | null => {
    let t = cache.get(cardId);
    if (t === undefined) {
      const v = Object.hasOwn(raw, cardId) ? raw[cardId] : undefined;
      t = entry(v);
      // A `parent` entry without its own numbers takes its hero's (the pack copies them; older files may not).
      if (!t && isObject(v) && v.from === 'parent' && typeof v.parent === 'string' && v.parent !== cardId) {
        const p = entry(raw[v.parent]);
        if (p) t = { ...p, from: 'parent', frame: typeof v.frame === 'string' && FRAMES.has(v.frame) ? (v.frame as HeroFrame) : p.frame };
      }
      cache.set(cardId, t);
    }
    return t;
  };
  return { tile, frame: (cardId) => tile(cardId)?.frame ?? frameOf(raw[cardId]) };
}

function frameOf(v: unknown): HeroFrame {
  return isObject(v) && typeof v.frame === 'string' && FRAMES.has(v.frame) ? (v.frame as HeroFrame) : 'default';
}

/**
 * The tile's UV transform as one scale and offset of the mesh's UVs (`vUv = uv x st0.xy + st0.zw`):
 * ((uv + offset) x scale) x st.xy + st.zw.
 */
export function tileST(t: TilePortrait, out: { set(x: number, y: number, z: number, w: number): unknown }): void {
  const [sx, sy, ox, oy] = t.st;
  const kx = t.scale * sx;
  const ky = t.scale * sy;
  out.set(kx, ky, t.offset[0] * kx + ox, t.offset[1] * ky + oy);
}

// What a tile of the history column is of and shows, as its object says it (`Obj.look`): read by its actor and its outline.

/** The keys of the pack's `layout.code.history.tiles`. */
export const TILE_KINDS = ['played', 'attack', 'trigger', 'fatigue', 'burned'] as const;
export type TileKind = (typeof TILE_KINDS)[number];

/** A picture of `HistoryManager` in place of a card's: a fatigue draw, burnt cards, what the opponent keeps hidden. */
export const TILE_PICTURES = ['fatigue', 'burned', 'forge', 'secret:mage', 'secret:hunter', 'secret:paladin', 'secret:rogue'] as const;
export type TilePicture = (typeof TILE_PICTURES)[number];

/** The templates of the tiles' actors (`std.history.*`). */
export const HISTORY_TEMPLATES = ['std:history:card', 'std:history:attack', 'std:history:trigger'] as const;

export const tileLook = (kind: TileKind, picture?: TilePicture): string => `${kind}|${picture ?? ''}`;

export function readTile(look: string | undefined): { kind: TileKind; picture: TilePicture | null } {
  const [kind, picture] = (look ?? '').split('|');
  return { kind: TILE_KINDS.find((k) => k === kind) ?? 'played', picture: TILE_PICTURES.find((p) => p === picture) ?? null };
}

/** An attack's and a trigger's tile are half as long as a card's. */
export function isHalf(o: { readonly look?: string }): boolean {
  const { kind } = readTile(o.look);
  return kind === 'attack' || kind === 'trigger';
}

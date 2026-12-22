import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// The pack's own data when it is at hand (HP_ASSETS_DIR or the owner's machine): the numbers of the scene are checked
// against it. Nothing of it is copied into the repository.
const PACK = process.env.HP_ASSETS_DIR ?? 'D:/Hearthpulse/hs-assets';

/** A file of the current build's `scene/`, null without a pack. */
export function packFile(name: string): unknown {
  try {
    const { build } = JSON.parse(readFileSync(join(PACK, 'current.json'), 'utf8')) as { build: string };
    return JSON.parse(readFileSync(join(PACK, build, 'scene', name), 'utf8')) as unknown;
  } catch {
    return null;
  }
}

export interface PackPlace {
  readonly world: { readonly p: readonly number[]; readonly s: readonly number[] };
}
export interface PackLayout {
  readonly zones: Readonly<Record<string, PackPlace>>;
  readonly bones: Readonly<Record<string, PackPlace>>;
  readonly code: {
    readonly playZone: Readonly<Record<string, unknown>>;
    readonly hand: Readonly<Record<string, unknown>>;
    readonly attack: Readonly<Record<string, unknown>>;
  };
}

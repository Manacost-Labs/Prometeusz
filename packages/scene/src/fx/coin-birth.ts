// A new gold coin's birth in Battlegrounds (docs/fidelity.md, row 97): `ManaSpawn1` of `Resource_Coin`, the comets and
// shards that fly together, the flash and the shadow they throw, by the clip `mana_spawn_edit`, as a crystal's
// (`constructed.ts`). The coin that falls out of the flash is the rack's own (`render/coins.ts`).
import { COINS } from '../layout.ts';
import type { NodeData, NodeEffectData, NodeOp } from './node-data.ts';
import type { Place } from './world.ts';

/** The effect's key: the pack has it as a part of `actors."gold.coin"`, not of particles.json. */
export const COIN_BIRTH_FX = 'coins.birth';
/** The file of its clips in `scene/clips/index.json`. */
export const COIN_CLIPS = 'actors.gold.coin';

const ROOT = 'Resource_Coin';
const SPAWN = `${ROOT}/ManaSpawnEffects/ManaSpawn1`;
/** The clip names its colours as a Constructed effect's (`cnClip`). */
export const COIN_CLIP = 'mana_spawn_edit.f2f8d21d';
/** The clip's length, s. */
export const COIN_BIRTH_S = 1.533334;

/** What the scene section has of the coin. */
export interface CoinActor {
  readonly transforms: readonly unknown[];
  readonly nodes: readonly { readonly path: string; readonly t: number; readonly mesh: string; readonly mats: readonly (string | null)[]; readonly visible: boolean }[];
}

/** The birth as an effect of particles.json; null for a pack whose coin has no such part. */
export function coinBirth(coin: CoinActor | undefined): NodeEffectData | null {
  const nodes: NodeData[] = coin?.nodes.filter((n) => n.path.startsWith(`${SPAWN}/`)).map((n) => ({ ...n })) ?? [];
  if (!coin || nodes.length === 0) return null;
  const ops: readonly NodeOp[] = [
    { t: 0, op: 'show', node: SPAWN, visible: true, children: true }, { t: 0, op: 'anim', node: SPAWN, clip: COIN_CLIP },
    { t: COIN_BIRTH_S, op: 'active', node: ROOT, value: false },
  ];
  return {
    prefab: ROOT, root: ROOT, length: COIN_BIRTH_S, runLength: COIN_BIRTH_S, span: COIN_BIRTH_S, systems: [], materials: [],
    transforms: coin.transforms as NodeEffectData['transforms'],
    nodes,
    ops,
  };
}

/** Where coin `i` of the row stands (the prefab has the rack's scale itself). */
export const coinPlace = (i: number): Place => ({ at: [COINS.first[0] + i * COINS.step, COINS.first[1], COINS.first[2]], yaw: 0, scale: 1 });

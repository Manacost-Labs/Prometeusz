// Which effects' meshes the scene draws, and where the recording shows their nodes and clips otherwise than their data.
import type { NodeOp } from './nodes.ts';

/**
 * Effects whose meshes the scene draws (the others' meshes are not drawn: their particles stand for them); the coin of
 * a purchase flies as the recording shows (34.85 -> 35.2), the same mesh as a sale's; a freeze's frost nova sweeps the
 * table in a great blue ring (60.97-61.4, P4i). The opponent's hero knocked out on P2l's table (`std.hero.win`) breaks
 * into the same debris as `hero.death`, on its own crater; its cracks and debris take `hero.death`'s calibrations.
 */
export const MESH_EFFECTS: ReadonlySet<string> = new Set(['hero.death', 'std.hero.win', 'coins.sell', 'coins.buy', 'freeze', 'triple.merge', 'triple.spawn',
  'hand.summon.tier', 'hand.summon.out.tier', 'windfury.burst', 'duo.hand.arrive']);
/**
 * Nodes the recording shows past their data's hiding (s): a knocked-out hero's cracks still lie over its portrait's
 * first two frames in pieces (880.233-880.25: the white lines over the breaking portrait, gone in 880.267; QA P4l
 * "4-cracks-fine": one frame of the whole portrait between the cracks and the debris without them; калибровка по видео,
 * P4m).
 */
export const HELD: Readonly<Record<string, Readonly<Record<string, number>>>> = { 'hero.death': { FX_CrackQuad: 0.034 }, 'std.hero.win': { FX_CrackQuad: 0.034 } };
/**
 * Clips the recording shows ahead of their op (s): the debris of a knocked-out hero have broken apart along the cracks
 * in their first frame (880.233: gaps of the plate between them; 880.283 as our 0.083 s of `HeroExplode`; калибровка
 * по видео, P4m).
 */
export const LEAD: Readonly<Record<string, Readonly<Record<string, number>>>> = { 'hero.death': { HeroBombDebris: 0.033 }, 'std.hero.win': { HeroBombDebris: 0.033 } };

/** `ops` with the anim ops of `LEAD[key]`'s nodes started that much earlier (their show ops stay). */
export function leadOps(ops: readonly NodeOp[], lead: Readonly<Record<string, number>> | undefined): readonly NodeOp[] {
  if (!lead) return ops;
  return ops.map((o) => {
    const name = o.node?.split('/').pop() ?? '';
    const s = o.op === 'anim' ? lead[name] : undefined;
    return s ? { ...o, t: o.t - s } : o;
  });
}

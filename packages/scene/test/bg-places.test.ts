import { describe, expect, it } from 'vitest';
import type { Obj } from '../src/model.ts';
import { StepScenes } from '../src/scene.ts';
import { extraZones, powerZone, type Zone } from '../src/layout.ts';
import { discoverAt, trinketAt } from '../src/screens/layout.ts';
import { synthetic } from './fixtures.ts';
import { packFile, type PackLayout } from './pack-data.ts';

// Rows 31, 98, 99 and 119 of docs/fidelity.md: what stands beside the heroes, by the zones of the client's table.
const layout = packFile('layout.json') as PackLayout | null;

const START = ['E 1 L PLAY 0 TB_BaconShop_HERO_01 HERO HEALTH=30', 'T 1 10'];
const FIGHT = [...START, 'F 1 11', 'E 2 O PLAY 0 BG20_HERO_102 HERO HEALTH=30'];

function last(lines: readonly string[]): Readonly<Record<string, Obj>> {
  const steps = new StepScenes(synthetic(lines));
  return steps.snapshot(steps.count - 1).objects;
}
const at = (o: Obj | undefined): number[] => [o?.x, o?.y, o?.z, o?.scale].map((v) => +(v ?? NaN).toFixed(3));

describe('beside the heroes', () => {
  it("the opponent's trinkets and reward in their own zones (31)", () => {
    const two = last([...FIGHT, 'E 3 O PLAY 0 BG30_MagicItem_888 BATTLEGROUND_TRINKET', 'E 4 O PLAY 0 BG36_MagicItem_302 BATTLEGROUND_TRINKET']);
    expect(at(two.c3)).toEqual([-9.208, 0.262, -0.663, 0.7]);
    expect(at(two.c4)).toEqual([-10.09, 0.412, -1.455, 0.7]);
    const reward = last([...FIGHT, 'E 3 O PLAY 0 BG24_Reward_313 BATTLEGROUND_QUEST_REWARD']);
    expect(at(reward.c3)).toEqual([-9.79, 0.312, -1.42, 1]);
  });

  it('a second hero power smaller, up by the first (98)', () => {
    const o = last([...FIGHT, 'E 3 O PLAY 0 TB_BaconShop_HP_050 HERO_POWER', 'E 4 O PLAY 0 TB_BaconShop_HP_085t HERO_POWER',
      'E 5 L PLAY 0 TB_BaconShop_HP_046 HERO_POWER', 'E 6 L PLAY 0 TB_BaconShop_HP_066 HERO_POWER']);
    expect(at(o.c3)).toEqual([-5.781, 0.004, -1.42, 1]);
    expect(at(o.c4)).toEqual([-5.353, 0.412, -1.455, 0.7]);
    expect(at(o.c5)).toEqual([-5.787, 0.233, -8.09, 1]);
    expect(at(o.c6)).toEqual([-5.172, 0.252, -7.688, 0.7]);
  });

  it('a third trinket, or a reward beside trinkets, takes `Trinket4_QuestReward` (119); more than the zones hold stand apart', () => {
    const trinkets = [...START, 'E 60 L PLAY 0 BG36_MagicItem_400 BATTLEGROUND_TRINKET', 'E 61 L PLAY 0 BG36_MagicItem_418 BATTLEGROUND_TRINKET'];
    for (const third of ['E 62 L PLAY 0 BG24_Reward_313 BATTLEGROUND_QUEST_REWARD', 'E 62 L PLAY 0 BG30_MagicItem_973 BATTLEGROUND_TRINKET']) {
      const o = last([...trinkets, third]);
      expect(at(o.c60)).toEqual([-9.35, 0.152, -8.62, 0.7]);
      expect(at(o.c61)).toEqual([-10.22, 0.152, -7.83, 0.7]);
      expect(at(o.c62)).toEqual([-9.695, 0.452, -8.225, 1]);
    }
    const four = extraZones('L', 3, 1);
    expect(new Set(four.map((z) => `${z.center[0].toFixed(2)} ${z.center[2].toFixed(2)}`)).size).toBe(4);
  });

  it('a trinket offer on its own bone, smaller than a Discover (99)', () => {
    const steps = new StepScenes(synthetic([...START, 'C TRINKET BG30_Trinket_1st A,B,C', 'c B', 'C DISCOVER BG23_HERO_306p A,B,C', 'c B']));
    const row = (kind: string): Obj[] => {
      const i = steps.replay.steps.findIndex((s) => s.frame.choice?.kind === kind);
      return Object.values(steps.snapshot(i).objects).filter((o) => o.kind === 'choice');
    };
    const [offer, discover] = [row('TRINKET'), row('DISCOVER')];
    expect(offer.map((o) => o.x)).toEqual([0, 1, 2].map((i) => trinketAt(i, 3).at[0]));
    expect(discover.map((o) => o.x)).toEqual([0, 1, 2].map((i) => discoverAt(i, 3)[0]));
    expect(offer[1]?.y).toBeCloseTo(4.1, 6);
    offer.forEach((o, i) => { expect(o.scale / (discover[i] as Obj).scale).toBeCloseTo(1.1 / 1.3, 6); });
  });

  it.skipIf(layout === null)("the zones and bones are the pack's", () => {
    const { zones, bones } = layout as PackLayout;
    const same = (z: Zone | undefined, name: string): void => {
      const w = zones[name]?.world;
      [...(z?.center ?? []), z?.scale].forEach((v, i) => { expect(v, `${name} ${String(i)}`).toBeCloseTo([...(w?.p ?? []), w?.s[0]][i] as number, 2); });
    };
    for (const [side, name] of [['L', 'Friendly'], ['O', 'Opposing']] as const) {
      same(powerZone(side, 0), `Zone_${name}_HeroPower`);
      same(powerZone(side, 1), `Zone_${name}_HeroPower_Additional`);
      same(extraZones(side, 0, 1)[0], `Zone_${name}_BG_QuestReward`);
      const three = extraZones(side, 3, 0);
      same(three[0], `Zone_${name}_BG_Trinket1`);
      same(three[1], `Zone_${name}_BG_Trinket2`);
      same(three[2], `Zone_${name}_BG_Trinket4_QuestReward`);
      same(extraZones(side, 2, 1)[2], `Zone_${name}_BG_Trinket4_QuestReward`);
    }
    const [a, b] = [bones.FriendlyChoice, bones.BGTrinketFriendlyChoice] as [PackLayout['bones'][string], PackLayout['bones'][string]];
    const share = (b.world.s[0] as number) / (a.world.s[0] as number);
    const [card, offer] = [discoverAt(2, 3), trinketAt(2, 3)];
    expect(offer.share).toBeCloseTo(share, 6);
    offer.at.forEach((v, k) => { expect(v).toBeCloseTo((b.world.p[k] as number) + ((card[k] as number) - (a.world.p[k] as number)) * share, 4); });
  });
});

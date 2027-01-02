// A new gold coin's birth in Battlegrounds (docs/fidelity.md, row 97): the comets, shards and flash of `ManaSpawn1`.
import { describe, expect, it } from 'vitest';
import { StepScenes } from '../src/scene.ts';
import { COIN_BIRTH_FX, COIN_BIRTH_S, COIN_CLIP, COIN_CLIPS, coinBirth } from '../src/fx/coin-birth.ts';
import { fxEvents, neededEffects } from '../src/fx/index.ts';
import { COINS, MAX_COINS } from '../src/layout.ts';
import { COIN_BIRTH } from '../src/render/coins.ts';
import type { SecScene } from '../src/render/section.ts';
import { fixtureReplay } from './fixtures.ts';
import { packFile } from './pack-data.ts';

describe('a new gold coin (row 97)', () => {
  it('has its birth in each place of the rack the turn adds, as the gold grows', () => {
    const replay = fixtureReplay('battlegrounds-steps');
    const steps = new StepScenes(replay);
    let born = 0;
    replay.steps.forEach((s, i) => {
      const tl = steps.timeline(i);
      const events = fxEvents(tl, s, i).filter((e) => e.effect === COIN_BIRTH_FX);
      const from = tl.prev.maxGold, to = Math.min(tl.next.maxGold, MAX_COINS);
      expect(events.map((e) => e.place.at[0])).toEqual(Array.from({ length: Math.max(0, to - from) }, (_, k) => COINS.first[0] + (from + k) * COINS.step));
      const at = tl.tracks.find((t) => t.key === '' && t.prop === 'maxGold')?.start;
      for (const e of events) expect([e.start, e.place.scale]).toEqual([at, 1]);
      born += events.length;
    });
    expect(born).toBeGreaterThan(0);
    expect(neededEffects(replay)).toContain(COIN_BIRTH_FX);
  });

  it('is nothing for a pack whose coin has no such part', () => {
    expect(coinBirth(undefined)).toBeNull();
    expect(coinBirth({ transforms: [], nodes: [] })).toBeNull();
  });

  const section = packFile('scene.json') as SecScene | null;
  it.runIf(section)("is the client's: six comets, four shards, the flash and its shadow, by a clip as long as the coin's own", () => {
    const data = coinBirth(section?.actors['gold.coin']);
    const names = data?.nodes?.map((n) => n.path.split('/').at(-1) ?? '') ?? [];
    expect(names.filter((n) => n.startsWith('manaComet_'))).toHaveLength(6);
    expect(names.filter((n) => n.startsWith('mana_shard_'))).toHaveLength(4);
    expect(names).toEqual(expect.arrayContaining(['FlashPlane', 'FakeShadow_Quad']));
    expect(data?.transforms[0]?.s[0]).toBeCloseTo(COINS.scale, 3);
    const index = packFile('clips/index.json') as { instances: Record<string, { file: string }> };
    const file = packFile((index.instances[COIN_CLIPS] as { file: string }).file.replace(/^scene\//, '')) as { clips: Record<string, { length: number }> };
    expect(file.clips[COIN_CLIP]?.length).toBeCloseTo(COIN_BIRTH_S, 4);
    // The coin lies still as its light goes out.
    expect(COIN_BIRTH.end / 1000).toBeCloseTo(COIN_BIRTH_S, 1);
  });
});

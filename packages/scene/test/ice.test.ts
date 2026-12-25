// The ice of a frozen character in a Constructed game (docs/fidelity.md, row 49): a mist that stands as long as it is
// frozen, the shards as the ice breaks, a hero's in the size of its frame.
import { describe, expect, it } from 'vitest';
import { standingFx } from '../src/constructed/standing.ts';
import { stdLook } from '../src/constructed/standard.ts';
import { cnEffect } from '../src/fx/constructed.ts';
import { EffectDef } from '../src/fx/def.ts';
import { StandingFx } from '../src/fx/standing.ts';
import type { EffectData } from '../src/fx/types.ts';
import type { Playing } from '../src/fx/world.ts';
import { MatchClock } from '../src/living.ts';
import { sizesOf, type FsmDoc, type SecScene } from '../src/render/section.ts';
import { cnNeededEffects } from '../src/constructed/fx.ts';
import { CARDS, game } from './cn-game.ts';
import { packFile } from './pack-data.ts';

const MINION = 'MINION_1 MINION ATK=2 HEALTH=5 COST=2';
const FREEZE = ['S MAIN_READY', `E 10 L PLAY 1 ${MINION}`, 'B', 'U 2 10', 'V 1 FROZEN 1', 'V 10 FROZEN 1'];
const THAW = ['T 2 O 10', 'S MAIN_READY', 'B', 'U 4 1', 'V 1 FROZEN 0', 'V 10 FROZEN 0', 'T 3 L 20', 'S MAIN_READY'];

describe('the ice of a frozen character (row 49)', () => {
  const g = game([...FREEZE, ...THAW]);
  const from = g.at('HeroPower'), to = g.at('HeroPower', 1);
  const frozen = (tl: typeof from.tl, key: string): number => tl.tracks.find((t) => t.key === key && t.prop === 'frozen')?.start as number;
  const mists = standingFx(g.replay, stdLook(CARDS), (i, key, prop) => g.s.timeline(i).tracks.find((t) => t.key === key && t.prop === prop)?.start ?? 0)
    .filter((s) => s.effect.endsWith('frozen'));

  it('has its mist from the moment it freezes to the moment the ice breaks, whatever steps are between', () => {
    expect(mists.map((s) => [s.effect, s.key, s.kind, s.from, s.to])).toEqual([
      ['frozen', 'c10', 'minion', from.i, to.i], ['std.hero.frozen', 'c1', 'hero', from.i, to.i],
    ]);
    for (const s of mists) {
      expect(frozen(from.tl, s.key as string)).toBeGreaterThan(0);
      expect([s.late?.(from.i), s.late?.(to.i)]).toEqual([frozen(from.tl, s.key as string), frozen(to.tl, s.key as string)]);
    }
    expect([...cnNeededEffects(g.replay)].filter((k) => k.endsWith('frozen')).sort()).toEqual(['frozen', 'std.hero.frozen']);
  });

  it('bursts into shards as it breaks, a hero\'s as well as a minion\'s', () => {
    const shards = (fx: typeof to.fx): unknown[] => fx.filter((e) => e.effect.endsWith('frozen')).map((e) => [e.effect, e.key, e.run, e.start]);
    expect(shards(from.fx)).toEqual([]);
    expect(shards(to.fx)).toEqual([
      ['frozen', 'c10', 'Death', frozen(to.tl, 'c10')], ['std.hero.frozen', 'c1', 'Death', frozen(to.tl, 'c1')],
    ]);
  });

  const effects = (packFile('particles.json') as { effects: Record<string, EffectData> } | null)?.effects;
  it.skipIf(!effects?.['std.hero.frozen'])('of the pack: ten puffs a second that live 2-3 s, there for a seek, gone after the ice', () => {
    const defs = new Map(['frozen', 'std.hero.frozen'].map((k) => [k, new EffectDef(k, cnEffect(k, (effects as Record<string, EffectData>)[k] as EffectData), () => null)]));
    const clock = new MatchClock({ count: g.replay.steps.length, length: (i) => g.s.timeline(i).duration });
    const alive = (step: number, ms: number): Record<string, number> => {
      const out: Playing[] = [];
      const n = new StandingFx(mists, defs).fill(out, 0, g.s.snapshot(step), { step, time: clock.at(step, ms), start: (i) => clock.start(i) });
      const count: Record<string, number> = { frozen: 0, 'std.hero.frozen': 0 };
      for (const p of out.slice(0, n)) {
        for (const part of p.inst.parts) for (let i = 0; part && i < part.b.n; i++) {
          const born = part.b.born[i] as number;
          if (born >= (p.from ?? -Infinity) && born < (p.to ?? Infinity) && born <= p.t && p.t < born + (part.b.life[i] as number)) count[p.inst.def.key] = (count[p.inst.def.key] ?? 0) + 1;
        }
      }
      return count;
    };
    expect(alive(from.i, frozen(from.tl, 'c1') - 1)['std.hero.frozen']).toBe(0);
    const middle = alive(to.i, 1);
    expect(middle['std.hero.frozen']).toBeGreaterThan(5);
    expect(middle.frozen).toBeGreaterThan(5);
    expect(alive(to.i, 1)).toEqual(middle);
    const last = g.replay.steps.length - 1;
    expect(clock.at(last, null) - clock.at(to.i, frozen(to.tl, 'c1'))).toBeGreaterThan(0);
    expect(alive(last, g.s.timeline(last).duration)['std.hero.frozen']).toBeLessThan(middle['std.hero.frozen'] as number);
  });

  it.skipIf(!effects?.['std.hero.frozen'])('a hero\'s in the size its birth gives it: the container at 1, not the prefab\'s 1.29', () => {
    const spell = (packFile('scene.json') as SecScene).spells['std.hero.frozen'];
    expect(spell && sizesOf(spell, packFile('fsm.json') as FsmDoc, 'Regular Frame')).toEqual({ 'Card_Play_Hero_Frozen/GameObjectContainer': { s: [1, 1, 1] } });
    const data = (effects as Record<string, EffectData>)['std.hero.frozen'] as EffectData;
    const at = (d: EffectData, name: string): { p: readonly number[]; s: readonly number[] } => {
      const { p, s } = (d.systems.find((x) => x.path.endsWith(`/${name}`)) as EffectData['systems'][number]).xf;
      return { p: p.map((v) => Math.round(v * 1e4) / 1e4), s };
    };
    const own = cnEffect('std.hero.frozen', data);
    // 0.0438 of the container and the systems' own places in it.
    expect(at(own, 'FX_Shatter')).toEqual({ p: [0.0396, 0.4054, 0.0211], s: [1, 1, 1] });
    expect(at(own, 'FX_Mist_burst')).toEqual({ p: [-0.0251, 0.4054, -0.0869], s: [0.820511, 0.8875, 1] });
    expect(at(own, 'FX_Mist_new')).toEqual(at(data, 'FX_Mist_new'));
  });
});

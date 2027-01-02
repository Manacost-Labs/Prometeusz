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
import { mmg } from '../src/fx/curves.ts';
import { MatchClock } from '../src/living.ts';
import { Playback } from '../src/playback.ts';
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
      const n = new StandingFx(mists, defs).fill(out, 0, g.s.snapshot(step), { step, time: clock.at(step, ms), start: (i) => clock.start(i) }, 0);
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

  it.skipIf(!effects?.['std.hero.frozen'])('of the pack: the puffs live out in 3 s of play, at any speed; a still step after the ice has none', () => {
    const keys = ['frozen', 'std.hero.frozen'] as const;
    const defs = new Map(keys.map((k) => [k, new EffectDef(k, cnEffect(k, (effects as Record<string, EffectData>)[k] as EffectData), () => null)]));
    const clock = new MatchClock({ count: g.replay.steps.length, length: (i) => g.s.timeline(i).duration });
    const standing = new StandingFx(mists, defs);
    let now = 0;
    /** The sum of the puffs' alpha on screen, as `FxScene.draw` asks for them. */
    const light = (p: Playback): number[] => {
      const out: Playing[] = [];
      const { step, t } = p.moment;
      const n = standing.fill(out, 0, p.state, { step, time: clock.at(step, t), start: (i) => clock.start(i) }, p.fxClock?.from ?? null);
      const sum = [0, 0];
      const rgba = new Float64Array(4);
      for (const { inst, t: at, from: a = -Infinity, to: z = Infinity } of out.slice(0, n)) {
        for (const part of inst.parts) for (let i = 0; part && i < part.b.n; i++) {
          const born = part.b.born[i] as number, age = (at - born) / (part.b.life[i] as number);
          if (born < a || born >= z || age < 0 || age >= 1 || !part.sys.colol) continue;
          mmg(part.sys.colol, age, part.b.r[i] as number, rgba, 0);
          const k = keys.indexOf(inst.def.key as (typeof keys)[number]);
          sum[k] = (sum[k] as number) + (rgba[3] as number);
        }
      }
      return sum;
    };
    const breaks = clock.start(to.i) + frozen(to.tl, 'c1');
    /** Played on from step `first`: the light at each of `at` ms after the ice broke. */
    const played = (first: number, speed: number, at: readonly number[]): number[][] => {
      const p = new Playback(g.s, false, () => now);
      void p.show(first, true, speed);
      return at.map((ms) => {
        const due = breaks + ms;
        for (;;) {
          const left = clock.start(p.step + 1) - due;
          if (left > 0) break;
          now += (clock.start(p.step + 1) - clock.start(p.step)) / speed;
          p.tick(now);
          void p.show(p.step + 1, true, speed);
        }
        const begun = (p as unknown as { anim: { start: number } }).anim.start;
        p.tick(begun + (due - clock.start(p.step)) / speed);
        return light(p);
      });
    };
    const AT = [-1, 0, 500, 1000, 1500, 2000, 2500, 3000];
    const x1 = played(from.i, 1, AT);
    for (const k of [0, 1]) {
      const l = x1.map((v) => v[k] as number);
      expect(l[0]).toBeGreaterThan(3);
      // Nothing is born any more; what there is comes to its brightest at half its life and goes.
      for (let i = 3; i < l.length; i++) expect(l[i], String(AT[i])).toBeLessThan(Math.max(l[i - 1] as number, 1e-9));
      expect(l.at(-1)).toBe(0);
    }
    const x2 = played(from.i, 2, AT);
    x1.forEach((v, i) => { v.forEach((l, k) => { expect(x2[i]?.[k]).toBeCloseTo(l, 6); }); });
    // Played from the step the ice breaks in: the same; from the step after it: none of it.
    expect(played(to.i, 1, [100, 1000])).toEqual(played(from.i, 1, [100, 1000]));
    expect(played(to.i + 1, 1, [1000, 2000])).toEqual([[0, 0], [0, 0]]);

    const p = new Playback(g.s, false, () => now);
    // A step key, a seek: the step the ice stands in has its mist, the one it breaks in and the next have none.
    for (const [step, some] of [[to.i - 1, true], [to.i, false], [to.i + 1, false]] as const) {
      void p.show(step, false, 1);
      expect(light(p).map((l) => l > 0), String(step)).toEqual([some, some]);
    }
    // The step played alone to its end.
    void p.show(to.i, true, 1);
    p.tick(now += to.tl.duration - 1);
    expect(Math.min(...light(p))).toBeGreaterThan(0);
    p.tick(now += 2);
    p.tick(now += 16);
    expect([p.animating, light(p)]).toEqual([false, [0, 0]]);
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

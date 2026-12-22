// The keywords on a hero and a weapon of the standard game, a locked secret (docs/scene.md "The living table").
import { parseReplay, type CnReplay, type CnStep } from '@hearthpulse/hpr';
import { describe, expect, it } from 'vitest';
import { sceneAt } from '../src/choreo.ts';
import { heroTauntAt, lockClass } from '../src/constructed/badges.ts';
import { cnFxEvents } from '../src/constructed/fx.ts';
import { ConstructedScenes } from '../src/constructed/steps.ts';
import { stdTemplatesOf } from '../src/constructed/standard.ts';
import type { Obj } from '../src/model.ts';
import { events, IDS } from './locks-game.ts';

const std = { card: (id: string) => (id === 'EX1_295' ? { type: 'SPELL', cardClass: 'MAGE', mechanics: ['SECRET'] } : undefined) };

function game(...more: string[]): { s: ConstructedScenes; r: CnReplay; last: number } {
  const lines = [...events, 'B', 'U 21 -', ...more];
  const head = { kind: 'constructed', summary: { playDetails: true, clientFields: true }, truncated: false, events: lines.length };
  const read = parseReplay(['HPR4', JSON.stringify(head), ...lines].join('\n'));
  if (!read.ok || read.replay.kind !== 'constructed') throw new Error('no replay');
  const s = new ConstructedScenes(read.replay, undefined, std);
  return { s, r: read.replay, last: s.count - 1 };
}

const of = (o: Record<string, Obj>, id: number): Obj => o[`c${String(id)}`] as Obj;

const stepOf = (r: CnReplay, i: number): CnStep => r.steps[i] as CnStep;

describe('badges', () => {
  it('a hero\'s taunt springs from the prefab\'s size to its own and shrinks away as it goes', () => {
    expect(heroTauntAt(true, 0).size).toEqual([5, 5]);
    expect(heroTauntAt(true, 0.7).size[0]).toBeCloseTo(4.5);
    expect(heroTauntAt(true, 0.7).size[1]).toBeCloseTo(1);
    expect(heroTauntAt(false, 0)).toEqual({ size: [4.5, 1], light: 0 });
    expect(heroTauntAt(false, 0.4)).toEqual({ size: [0, 0], light: 1 });
  });

  it('a hero gains and loses its keywords with a change of the look, the taunt with its sparks', () => {
    const { s, r, last } = game('V 1 TAUNT 1', 'V 1 WINDFURY 1', 'V 1 STEALTH 1');
    const tl = s.timeline(last);
    const hero = of(tl.next.objects, 1);
    expect(hero).toMatchObject({ taunt: true, windfury: true, stealth: true, tauntTurn: 1, windfuryTurn: 1 });
    expect(stdTemplatesOf(hero)).toEqual(expect.arrayContaining(['heroTaunt', 'heroStealth', 'heroWindfury']));
    expect(tl.tracks.filter((t) => t.key === 'c1' && /Turn$/.test(t.prop) && t.dur > 0).map((t) => [t.prop, t.dur]).sort()).toEqual([['tauntTurn', 700], ['windfuryTurn', 200]]);
    expect(cnFxEvents(tl, stepOf(r, last), last).some((e) => e.effect === 'std.hero.taunt')).toBe(false);

    const gone = game('V 1 TAUNT 1', 'B', 'U 21 -', 'V 1 TAUNT 0');
    const end = gone.s.timeline(gone.last);
    expect(cnFxEvents(end, stepOf(gone.r, gone.last), gone.last).find((e) => e.effect === 'std.hero.taunt')).toMatchObject({ key: 'c1', run: 'Death' });
    expect(sceneAt(end, end.duration).objects.c1).toEqual(gone.s.snapshot(gone.last).objects.c1);
  });

  it('a weapon has its own keywords', () => {
    const { s, last } = game('E 5 L PLAY 0 CS2_106 WEAPON ATK=3 HEALTH=2 COST=3 LIFESTEAL=1 IMMUNE=1');
    const weapon = of(s.snapshot(last).objects, 5);
    expect(weapon).toMatchObject({ kind: 'weapon', lifesteal: true, immune: true, poisonous: false });
    expect(stdTemplatesOf(weapon)).toEqual(expect.arrayContaining(['weaponLifesteal', 'weaponImmune']));
    expect(stdTemplatesOf({ ...weapon, poisonous: true })).not.toContain('weaponLifesteal');
  });

  it('a secret is locked by its tag, opens in half a second', () => {
    const { s, r, last } = game(`V ${String(IDS.secret)} SECRET_LOCKED 1`);
    expect(of(s.snapshot(last - 1).objects, IDS.secret).locked).toBe(false);
    const tl = s.timeline(last);
    expect(of(tl.next.objects, IDS.secret)).toMatchObject({ locked: true, look: 'std:secret:mage' });
    expect(cnFxEvents(tl, stepOf(r, last), last).find((e) => e.effect === 'std.secret.locked')?.key).toBe(`c${String(IDS.secret)}`);
    const open = game(`V ${String(IDS.secret)} SECRET_LOCKED 1`, 'B', 'U 21 -', `V ${String(IDS.secret)} SECRET_LOCKED 0`);
    expect(open.s.timeline(open.last).tracks.find((t) => t.prop === 'lockTurn' && t.dur > 0)?.dur).toBe(500);
  });

  it('the lock\'s glow knows four classes; the FSM stops before the doors for another', () => {
    expect(['mage', 'hunter', 'paladin', 'rogue'].map((c) => lockClass(`std:secret:${c}`))).toEqual(['mage', 'hunter', 'paladin', 'rogue']);
    expect(lockClass('std:secret:wanderer')).toBeNull();
    expect(lockClass('std:quest')).toBeNull();
  });
});

// In what order the things of a Constructed step happen: a secret after the card that sets it off, a crystal's lock once,
// the end turn button together with the hand.
import { describe, expect, it } from 'vitest';
import { sceneAt, type Timeline } from '../src/choreo.ts';
import { rackAt } from '../src/constructed/objects.ts';
import { STD_KEYS } from '../src/constructed/standard.ts';
import { CN_KEYS } from '../src/constructed/snapshot.ts';
import { CN_MS } from '../src/constructed/times.ts';
import { stepCues } from '../src/sound/cues.ts';
import type { FxEvent } from '../src/fx/track.ts';
import { CLIENT } from '../src/timings.ts';
import type { Obj } from '../src/model.ts';
import { game } from './cn-game.ts';

const SECRET = 'SECRET_1 SPELL COST=3';
const MINION = 'MINION_1 MINION ATK=2 COST=1 HEALTH=3';
const banner = (fx: readonly FxEvent[]): FxEvent => fx.find((e) => e.effect.startsWith('std.secret.banner')) as FxEvent;
const at = (tl: Timeline, key: string, t: number): Obj | undefined => sceneAt(tl, t).objects[key];
/** When the large card of the play is wholly there. */
const shown = (tl: Timeline): number => {
  const tr = tl.tracks.find((t) => t.key === CN_KEYS.played && t.prop === 'alpha');
  return tr ? tr.start + tr.dur : NaN;
};

describe('a secret goes off after the card that sets it off is seen', () => {
  const ours = ['E 14 L HAND 1 ' + SECRET, 'E 35 O HAND 1 - -', 'S MAIN_READY', 'B', `E 14 L SECRET 1 ${SECRET}`, 'P 14 -', 'T 2 O 30', 'S MAIN_READY'];
  const gone = `E 14 L GRAVEYARD 0 ${SECRET}`;

  it("the opponent's spell: shown, then the arrow, the banner with its sound, the effect", () => {
    const { tl, fx } = game([...ours, 'B', 'X 35', 'E 44 O PLAY 0 SPELL_1 SPELL COST=4', 'P 44 1', 'V 1 DAMAGE 4', gone, 'E 44 O GRAVEYARD 0 SPELL_1 SPELL COST=4']).at('Play', 1);
    const seen = shown(tl);
    expect(seen).toBe(CN_MS.bigCard + CN_MS.shownIn);
    expect(tl.aim?.start).toBe(seen);
    expect((tl.impact ?? 0) - seen).toBeGreaterThanOrEqual(CN_MS.aim);
    const e = banner(fx);
    expect(e.start).toBe(seen);
    // The secret waits by its hero until then; what it does comes once its banner is on the way.
    expect(at(tl, 'c14', seen - 1)?.alpha).toBe(1);
    expect(at(tl, 'c14', seen + 250)?.alpha ?? 0).toBe(0);
    expect((tl.impact ?? 0) - e.start).toBeGreaterThanOrEqual(CN_MS.secretShake);
    expect(stepCues({ mode: 'cn', kind: 'Play', side: 'O', fx: [e] })).toEqual(expect.arrayContaining([{ at: seen, event: e.effect }, { at: seen, event: 'std.secret.trigger' }]));
  });

  it("the opponent's minion: once it stands on the table", () => {
    const { tl, fx } = game([...ours, 'B', 'X 35', `E 44 O PLAY 1 ${MINION}`, 'P 44 -', gone]).at('Play', 1);
    const drop = (tl.tracks.find((t) => t.key === 'c44' && t.lane === 'summon')?.start ?? NaN) + CLIENT.spawn;
    expect(banner(fx).start).toBeGreaterThan(shown(tl));
    expect(banner(fx).start).toBe(drop);
    expect(banner(fx).start).toBeLessThan(tl.duration);
  });

  it("theirs at our spell: once it lies large; an attack's goes off as it starts", () => {
    const theirs = ['E 13 L HAND 1 SPELL_1 SPELL COST=1', `E 10 L PLAY 1 ${MINION}`, 'E 43 O SECRET 1 - -', 'S MAIN_READY'];
    const revealed = [`E 43 O SECRET 1 ${SECRET}`, `E 43 O GRAVEYARD 0 ${SECRET}`];
    const spell = game([...theirs, 'B', 'E 13 L PLAY 0 SPELL_1 SPELL COST=1', 'P 13 -', ...revealed, 'E 13 L GRAVEYARD 0 SPELL_1 SPELL COST=1']).at('Play');
    expect(banner(spell.fx).start).toBe(CN_MS.shownIn);
    const attack = game([...theirs, 'A 10 3', ...revealed, 'V 3 DAMAGE 2']).at('Attack');
    expect(banner(attack.fx).start).toBe(0);
  });
});

describe('a secret goes off after the power or the location that sets it off is seen', () => {
  const theirs = ['E 43 O SECRET 1 - -', 'E 20 L PLAY 1 LOCATION_1 LOCATION COST=3 HEALTH=3', `E 30 O PLAY 1 ${MINION}`, 'S MAIN_READY'];
  const revealed = [`E 43 O SECRET 1 ${SECRET}`, `E 43 O GRAVEYARD 0 ${SECRET}`];

  it.each([['HeroPower', 'U 2 30', 'c2'], ['HeroPower', 'U 2 -', 'c2'], ['Use', 'U 20 30', 'c20'], ['Use', 'U 20 -', 'c20']] as const)('%s, %s', (kind, use, key) => {
    const plain = game([...theirs, 'B', use, 'V 30 DAMAGE 1']).at(kind).tl;
    const { tl, fx } = game([...theirs, 'B', use, ...revealed, 'V 30 DAMAGE 1']).at(kind);
    // It lights up as it is used: once it has, the banner opens, and what it does waits for the shake.
    const lit = tl.tracks.find((t) => t.key === key && t.prop === 'flash');
    const seen = CN_MS.power;
    expect(lit).toMatchObject({ start: 0 });
    expect(banner(fx).start).toBe(seen);
    expect(at(tl, 'c43', seen - 1)?.alpha).toBe(1);
    expect(tl.impact).toBe(Math.max(plain.impact ?? 0, seen + CN_MS.secretShake));
    expect(tl.aim?.start).toBe(plain.aim?.start);
    expect(stepCues({ mode: 'cn', kind, side: 'L', fx: [banner(fx)] })).toEqual(expect.arrayContaining([{ at: seen, event: 'std.secret.trigger' }]));
  });
});

describe('a lock shuts once, on the crystal that stays locked', () => {
  /** What the locks do over the third turn's start and the step played on from it. */
  const locks = (g: ReturnType<typeof game>): string[] => {
    const out: string[] = [];
    const { i } = g.at('TurnStart', 2);
    for (const tl of [g.s.chained(i), g.s.chained(i + 1)]) for (let t = 0; t < tl.duration; t += 5) {
      const o = at(tl, STD_KEYS.mana('L'), t);
      for (let i = 0; o && i < 10; i++) {
        const { lock, owed } = rackAt(o, i);
        const now = [lock && `lock ${lock}`, owed && `owed ${owed}`].filter(Boolean).map((s) => `${String(i)} ${String(s)}`);
        for (const s of now) if (!out.includes(s)) out.push(s);
      }
    }
    return out;
  };
  const turn = (total: number, before: string, after: readonly string[]): ReturnType<typeof game> => game([
    'S MAIN_READY', `V L RESOURCES ${String(total)}`, before, 'T 2 O 30', 'S MAIN_READY',
    'T 3 L 60', 'S MAIN_READY', `V L RESOURCES ${String(total + 1)}`, ...after, 'B', 'U 2 -', 'V L RESOURCES_USED 3',
  ]);

  it('a new crystal comes with the turn: the lock waits by the last of the old ones, then shuts on the new one', () => {
    expect(locks(turn(7, 'V L OVERLOAD_OWED 1', ['V L RESOURCES_USED 1', 'V L OVERLOAD_OWED 0', 'V L OVERLOAD_LOCKED 1'])))
      .toEqual(['6 owed waiting', '7 lock shutting', '7 lock shut']);
  });

  it('and the lock of the turn before opens once', () => {
    expect(locks(turn(7, 'V L OVERLOAD_LOCKED 1', ['V L OVERLOAD_LOCKED 0']))).toEqual(['6 lock opening']);
  });
});

describe('the end turn button turns green with the hand', () => {
  it('as the mana runs out: the cards lose their outline at the same moment', () => {
    const { tl } = game([
      'E 11 L HAND 1 SPELL_1 SPELL COST=2', `E 12 L HAND 2 ${MINION}`, 'V 2 EXHAUSTED 1', 'S MAIN_READY', 'V L RESOURCES 2',
      'B', 'V L RESOURCES_USED 2', 'E 11 L PLAY 0 SPELL_1 SPELL COST=2', 'P 11 -', 'E 11 L GRAVEYARD 0 SPELL_1 SPELL COST=2',
    ]).at('Play');
    const card = tl.tracks.find((t) => t.key === 'c12' && t.prop === 'used');
    const button = tl.tracks.find((t) => t.key === STD_KEYS.endTurn && t.prop === 'rank');
    expect(card).toMatchObject({ from: true, to: false });
    expect(button).toMatchObject({ from: 0, to: 1, start: card?.start });
    expect(at(tl, STD_KEYS.endTurn, (card?.start ?? 0) + 100)?.hurt).toBeCloseTo(0.9);
  });
});

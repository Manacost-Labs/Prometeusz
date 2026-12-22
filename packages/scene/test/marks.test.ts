// The step marks (marks.ts) of a pause: the damage plate of every hit card, in both kinds of games, one plate a card.
import { readFileSync } from 'node:fs';
import { parseReplay } from '@hearthpulse/hpr';
import { describe, expect, it } from 'vitest';
import type { Timeline, Track } from '../src/choreo.ts';
import type { StandardCards } from '../src/constructed/looks.ts';
import { stdLook } from '../src/constructed/standard.ts';
import { ConstructedScenes } from '../src/constructed/steps.ts';
import { marks, type Mark } from '../src/marks.ts';
import type { SceneState } from '../src/model.ts';
import { StepScenes } from '../src/scene.ts';
import { fixtureReplay } from './fixtures.ts';

const BASE = readFileSync(new URL('../../hpr/test/fixtures/synthetic-constructed.hpr', import.meta.url), 'utf8');
const CARDS: StandardCards = { HERO_08: { type: 'HERO', cardClass: 'MAGE' }, HERO_01: { type: 'HERO', cardClass: 'WARRIOR' } };

function constructed(...changes: readonly (readonly [string, string])[]): ConstructedScenes {
  const text = changes.reduce((t, [from, to]) => t.replace(from, to), BASE);
  const events = text.split('\n').slice(2).filter(l => l !== '' && !/^[NK] /.test(l)).length;
  const r = parseReplay(text.replace(/"events":\d+/, `"events":${String(events)}`));
  if (!r.ok || r.replay.kind !== 'constructed') throw new Error('not a Constructed replay');
  return new ConstructedScenes(r.replay, undefined, stdLook(CARDS));
}

const damage = (of: readonly Mark[]): [string, number][] =>
  of.flatMap((m): [string, number][] => (m.kind === 'damage' ? [[m.key, m.value]] : [])).sort(([a], [b]) => a.localeCompare(b));

/** What the heroes and minions seen before and after a step lost in it. */
function lost(prev: SceneState, next: SceneState): [string, number][] {
  return Object.entries(prev.objects).flatMap(([key, a]): [string, number][] => {
    const c = next.objects[key];
    if (!c || (a.kind !== 'minion' && a.kind !== 'hero')) return [];
    const n = a.health - c.health + Math.max(a.armor - c.armor, 0);
    return n > 0 ? [[key, n]] : [];
  }).sort(([a], [b]) => a.localeCompare(b));
}

describe('the damage plates of a Constructed step', () => {
  const s = constructed();
  const at = (kind: string, id: number): number => s.replay.steps.findIndex(x => x.frame.kind === kind && x.frame.actor?.id === id);

  it('a spell and an attack have the number of each card they hit', () => {
    expect(damage(s.marks(at('Play', 3)))).toEqual([['c9', 3]]);
    expect(damage(s.marks(at('Attack', 9)))).toEqual([['c1', 3], ['c9', 1]]);
  });

  it('a play that hits nothing has none', () => {
    expect(damage(s.marks(at('Play', 1)))).toEqual([]);
  });

  it('three draws of fatigue are one plate with their sum', () => {
    const f = constructed(['"format":"FT_STANDARD"', '"format":"FT_STANDARD","playDetails":true'],
      ['T 4 L 90\nS MAIN_READY', 'T 4 L 90\nS MAIN_READY\nV L FATIGUE 1\nV 7 DAMAGE 1\nV L FATIGUE 2\nV 7 DAMAGE 3\nV L FATIGUE 3\nV 7 DAMAGE 6']);
    const i = f.replay.steps.findIndex(x => x.frame.kind === 'TurnStart' && x.frame.turn === 4);
    expect(f.timeline(i).tracks.filter(t => t.prop === 'splatValue' && Number(t.to) > 0).length).toBe(3);
    expect(damage(f.marks(i))).toEqual([['c7', 6]]);
  });
});

describe('the damage plates of a Battlegrounds step', () => {
  it('an attack has the number of each card it hit, once', () => {
    const s = new StepScenes(fixtureReplay('battlegrounds-5th'));
    const attacks = s.replay.steps.flatMap((x, i) => (x.frame.kind === 'Attack' ? [i] : []));
    expect(attacks.length).toBeGreaterThan(0);
    let hit = 0;
    for (const i of attacks) {
      const got = damage(s.marks(i));
      const tl = s.timeline(i);
      expect(got, `step ${String(i)}`).toEqual(lost(tl.prev, tl.next));
      hit += got.length;
    }
    expect(hit).toBeGreaterThan(0);
  });

  it('what the step before left fading or carried is no hit of this one', () => {
    const tl = new StepScenes(fixtureReplay('battlegrounds-5th')).timeline(1);
    const track = (x: Partial<Track>): Track => ({ key: 'c1', prop: 'splatValue', start: 0, dur: 0, from: 0, to: 4, ease: 'step', lane: 'damage', ...x });
    const of = (...tracks: Track[]): [string, number][] => damage(marks({ frame: { kind: 'Attack' } }, { ...tl, tracks } as Timeline));
    expect(of(track({ from: 4 }), track({ from: 4, to: 0 }), track({ lane: 'carry' }))).toEqual([]);
    expect(of(track({}))).toEqual([['c1', 4]]);
  });
});

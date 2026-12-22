// The column of played cards (docs/assets.md "The history column"): its tiles by the events of the file, the column at
// any step, the way of a new tile. No pack: the numbers are the client's, as the pack writes them.
import { describe, expect, it } from 'vitest';
import { sceneAt, type Timeline } from '../src/choreo.ts';
import type { StandardCards } from '../src/constructed/looks.ts';
import type { HistoryLayout } from '../src/constructed/history.ts';
import { readTile } from '../src/constructed/history-look.ts';
import type { ConstructedScenes } from '../src/constructed/steps.ts';
import type { SceneState } from '../src/model.ts';
import { objectAt } from '../src/hit.ts';
import { project } from '../src/layout.ts';
import { CARDS, game } from './cn-game.ts';

const WHOLE = 0.5422, HALF = 0.275;
const COLUMN: HistoryLayout = {
  top: [-15.05, 0.1719, -2.5809], scale: 1.1, width: 0.551, length: 4.62, gap: 0.15, enterX: -20, move: 1000, ease: 'outExpo',
  tiles: {
    played: { actor: 'std.history.card', length: WHOLE, half: false }, fatigue: { actor: 'std.history.card', length: WHOLE, half: false },
    burned: { actor: 'std.history.card', length: WHOLE, half: false }, attack: { actor: 'std.history.attack', length: HALF, half: true },
    trigger: { actor: 'std.history.trigger', length: HALF, half: true },
  },
  frame: { L: [0.6509, 0.6705, 0.9843, 1], O: [0.7137, 0.2, 0.1333, 1] }, tint: [1, 1, 1, 1],
};
const BOOK: StandardCards = {
  ...CARDS, MINION_2: { type: 'MINION' },
  TRADE_1: { type: 'SPELL', mechanics: ['TRADEABLE'] }, FORGE_1: { type: 'MINION', mechanics: ['FORGE'] }, FORGE_1t: { type: 'MINION' },
  CORRUPT_1: { type: 'MINION', mechanics: ['CORRUPT'] }, CORRUPT_1t: { type: 'MINION' }, QUEST_1: { type: 'SPELL', mechanics: ['QUEST'], rarity: 'LEGENDARY' },
};
const play = (lines: readonly string[], summary: Record<string, unknown> = {}): ReturnType<typeof game> => game(lines, BOOK, { history: COLUMN, summary });
const MINION = 'MINION_1 MINION ATK=2 HEALTH=5 COST=2';
const READY = 'S MAIN_READY';

/** The column of a scene, newest first: side, kind and what it shows. */
function column(state: SceneState): string[] {
  return Object.values(state.objects).filter((o) => o.kind === 'history').sort((a, b) => b.z - a.z)
    .map((o) => { const { kind, picture } = readTile(o.look); return `${o.side ?? ''} ${kind} ${picture ?? o.cardId}`; });
}
const last = (s: ConstructedScenes): string[] => column(s.snapshot(s.count - 1));
const tiles = (state: SceneState): Record<string, [number, number]> =>
  Object.fromEntries(Object.values(state.objects).filter((o) => o.kind === 'history').map((o) => [o.key, [o.x, o.z]]));

describe('the tiles of the events', () => {
  it('a card played, a hero power and a location used are whole, of the card and its side', () => {
    const { s } = play([READY, `E 10 L HAND 1 ${MINION}`, 'E 12 L PLAY 1 LOCATION_1 LOCATION HEALTH=3', 'B', `E 10 L PLAY 2 ${MINION}`, 'P 10 -', 'B', 'U 2 -', 'B', 'U 12 -',
      'T 2 O 10', READY, 'E 30 O HAND 1 - -', 'B', 'X 30', 'E 31 O PLAY 1 MINION_2 MINION ATK=1 HEALTH=1', 'P 31 -']);
    expect(last(s)).toEqual(['O played MINION_2', 'L played LOCATION_1', 'L played HERO_08bp', 'L played MINION_1']);
  });

  it('a card its own effect turned into another shows as it was played', () => {
    const { s } = play([READY, `E 10 L HAND 1 ${MINION}`, 'E 30 O HAND 1 - -', 'B', 'E 10 L PLAY 1 MINION_1 MINION ATK=2 HEALTH=5', 'P 10 -', 'E 10 L PLAY 1 MINION_2 MINION ATK=1 HEALTH=1',
      'T 2 O 10', READY, 'B', 'X 30', 'E 31 O PLAY 1 MINION_1 MINION', 'P 31 -', 'E 31 O PLAY 1 MINION_2 MINION']);
    expect(last(s)).toEqual(['O played MINION_1', 'L played MINION_1']);
  });

  it('a corrupted card shows what it was, then what it is', () => {
    const { s } = play([READY, 'E 10 L HAND 1 CORRUPT_1 MINION', 'T 2 O 10', 'E 10 L HAND 1 CORRUPT_1t MINION', 'T 3 L 20', 'B', 'E 10 L PLAY 1 CORRUPT_1t MINION', 'P 10 -']);
    expect(last(s)).toEqual(['L played CORRUPT_1t', 'L played CORRUPT_1']);
  });

  it('a card traded and a card forged are whole; one that only left the hand is not', () => {
    const { s } = play([READY, 'E 10 L HAND 1 TRADE_1 SPELL COST=2', 'E 11 L HAND 2 FORGE_1 MINION COST=2', 'E 12 L HAND 3 TRADE_1 SPELL COST=2',
      'T 2 O 10', 'X 12', 'T 3 L 20', 'V L RESOURCES 5', 'V L RESOURCES_USED 0', 'V L RESOURCES_USED 1', 'X 10', 'T 4 O 30', 'T 5 L 40', 'V L RESOURCES_USED 0', 'V L RESOURCES_USED 2', 'E 11 L HAND 1 FORGE_1t MINION COST=2']);
    expect(last(s)).toEqual(['L played FORGE_1', 'L played TRADE_1']);
  });

  it('an attack is a half tile of the attacker, a hero\'s too', () => {
    const { s } = play([READY, `E 10 L PLAY 1 ${MINION}`, 'A 10 3', 'V 3 DAMAGE 2', 'T 2 O 10', READY, 'A 3 10', 'V 10 DAMAGE 1']);
    expect(last(s)).toEqual(['O attack HERO_05', 'L attack MINION_1']);
  });

  it('a trigger with a keyword of its own is a half tile after the play that set it off; others are left out', () => {
    const { s } = play([READY, `E 10 L PLAY 1 ${MINION}`, 'E 20 O PLAY 1 MINION_2 MINION ATK=1 HEALTH=1', 'A 10 20', 'V 20 DAMAGE 1', 't 10 LIFESTEAL', 't 10 TRIGGER_VISUAL', 't 10 WHO_KNOWS',
      't 20 DEATHRATTLE', 'E 20 O GRAVEYARD 0 MINION_2 MINION'], { clientFields: true });
    expect(last(s)).toEqual(['O trigger MINION_2', 'L trigger MINION_1', 'L attack MINION_1']);
  });

  it('each failed draw is a tile of its side with the fatigue picture', () => {
    const { s } = play([READY, 'D L 0', 'T 2 O 10', 'T 3 L 20', 'V L FATIGUE 1', 'V 1 DAMAGE 1', 'V L FATIGUE 2', 'V 1 DAMAGE 3', READY]);
    expect(last(s)).toEqual(['L fatigue fatigue', 'L fatigue fatigue']);
  });

  it('cards burnt by a full hand are one tile; a draw into it is none, nor a deck losing cards beside a hand with room', () => {
    const hand = (n: number): string[] => Array.from({ length: n }, (_, i) => `E ${String(40 + i)} L HAND ${String(i + 1)} ${MINION}`);
    const burnt = play([READY, ...hand(9), 'T 2 O 10', 'T 3 L 20', 'D L 7', `E 60 L HAND 10 ${MINION}`, 'E 61 L GRAVEYARD 0 MINION_2 MINION', 'E 62 L GRAVEYARD 0 MINION_2 MINION']);
    expect(last(burnt.s)).toEqual(['L burned burned']);
    expect(last(play([READY, ...hand(9), 'T 2 O 10', 'T 3 L 20', 'D L 9', `E 60 L HAND 10 ${MINION}`]).s)).toEqual([]);
    expect(last(play([READY, ...hand(5), 'T 2 O 10', 'T 3 L 20', 'D L 8']).s)).toEqual([]);
  });

  it('the mulligan and the start have none', () => {
    const { s } = play(['S BEGIN_MULLIGAN', `E 10 L HAND 1 ${MINION}`, 'C MULLIGAN - MINION_1', 'V L MULLIGAN_STATE DEALING', 'X 10', 'E 11 L HAND 1 MINION_2 MINION', READY]);
    for (let i = 0; i < s.count; i++) expect(column(s.snapshot(i))).toEqual([]);
  });

  it('a play that opens a choice comes when the choice is made', () => {
    const { s, replay } = play([READY, 'E 10 L HAND 1 SPELL_1 SPELL', 'B', 'E 10 L GRAVEYARD 0 SPELL_1 SPELL', 'P 10 -', 'C GENERAL SPELL_1 MINION_1,MINION_2', 'c MINION_1', `E 11 L HAND 1 ${MINION}`, 'T 2 O 10']);
    const at = (kind: string): string[] => column(s.snapshot(replay.steps.findIndex((x) => x.frame.kind === kind)));
    expect([at('Play'), at('Choice')]).toEqual([[], ['L played SPELL_1']]);
  });
});

describe('what the opponent hides', () => {
  const laid = [READY, 'E 30 O HAND 1 - -', 'T 2 O 10', READY, 'B', 'X 30'];
  const set = [...laid, 'E 34 O SECRET 1 - -', 'P 34 -'];

  it('a secret is the picture of its class as it is played, with no card to point at, and its card as it goes off', () => {
    const { s } = play([...set, 'T 3 L 20', READY, 'A 1 3', 'X 34', 'E 35 O GRAVEYARD 0 SECRET_1 SPELL', 't 35 SECRET'], { clientFields: true });
    expect(last(s)).toEqual(['O trigger SECRET_1', 'L attack HERO_08', 'O played secret:hunter']);
    const all = Array.from({ length: s.count }, (_, i) => s.snapshot(i)).flatMap((x) => Object.values(x.objects)).filter((o) => o.kind === 'history' && readTile(o.look).kind === 'played');
    expect(all.length).toBeGreaterThan(0);
    expect(all.every((o) => o.cardId === '' && o.id === 0)).toBe(true);
  });

  it('stays the picture when the file tells the card in the same step', () => {
    expect(last(play([...laid, 'E 34 O SECRET 1 SECRET_1 SPELL', 'P 34 -']).s)).toEqual(['O played secret:hunter']);
    expect(last(play([...set, 'E 34 O SECRET 1 SECRET_1 SPELL', 'E 34 O GRAVEYARD 0 SECRET_1 SPELL']).s)).toEqual(['O played secret:hunter']);
  });

  it('a class without secrets of its own has the Mage\'s; a quest is no secret', () => {
    const { s } = play(['E 3 O PLAY 0 HERO_X HERO HEALTH=30', ...set]);
    expect(last(s)).toEqual(['O played secret:mage']);
    expect(last(play([...laid, 'E 34 O SECRET 1 QUEST_1 SPELL QUEST_PROGRESS=0 QUEST_PROGRESS_TOTAL=5', 'P 34 -']).s)).toEqual(['O played QUEST_1']);
  });

  it('an older file has the secret as it goes, when it was turned up; another hidden card has no tile', () => {
    const { s } = play([...set, 'T 3 L 20', READY, 'A 1 3', 'E 34 O SECRET 1 SECRET_1 SPELL', 'E 34 O GRAVEYARD 0 SECRET_1 SPELL']);
    expect(last(s)).toEqual(['O trigger SECRET_1', 'L attack HERO_08', 'O played secret:hunter']);
    expect(last(play([...laid, 'P - -']).s)).toEqual([]);
  });

  it('ours is its own card, played and gone off', () => {
    const { s } = play([READY, 'E 10 L HAND 1 SECRET_1 SPELL', 'B', 'E 10 L SECRET 1 SECRET_1 SPELL', 'P 10 -', 'T 2 O 10', READY, 'A 3 1', 'E 10 L GRAVEYARD 0 SECRET_1 SPELL']);
    expect(last(s)).toEqual(['L trigger SECRET_1', 'O attack HERO_05', 'L played SECRET_1']);
  });
});

/** `n` hero powers of ours, a turn each. */
const powers = (n: number): string[] => [READY, ...Array.from({ length: n }, (_, i) => ['B', 'U 2 -', `T ${String(2 * i + 2)} O 10`, `T ${String(2 * i + 3)} L 20`]).flat()];

describe('the column', () => {
  it('has the newest on top, a half tile up by half its length, 0.15 between', () => {
    const { s } = play([READY, 'B', 'U 2 -', 'A 1 3', 'B', 'U 2 -']);
    const z = Object.values(tiles(s.snapshot(s.count - 1))).map((p) => p[1]);
    const [, , top] = COLUMN.top;
    expect(z[0]).toBeCloseTo(top, 6);
    expect(z[1]).toBeCloseTo(top - WHOLE - 0.15 + HALF / 2, 6);
    expect(z[2]).toBeCloseTo(top - WHOLE - HALF - 0.3, 6);
  });

  it('holds six whole tiles or eleven half ones: the oldest go', () => {
    const { s } = play(powers(9));
    const kept = Object.keys(tiles(s.snapshot(s.count - 1)));
    expect(kept.sort()).toEqual([3, 4, 5, 6, 7, 8].map((n) => `cn:history:${String(n)}`));
    const half = play([READY, ...Array.from({ length: 14 }, () => 'A 1 3')]).s;
    expect(Object.keys(tiles(half.snapshot(half.count - 1)))).toHaveLength(11);
  });

  it('is the same at a step whether it was reached forward, back or at once', () => {
    const lines = powers(9);
    const { s } = play(lines);
    const forward = Array.from({ length: s.count }, (_, i) => s.snapshot(i));
    const { s: again } = play(lines);
    for (let i = again.count - 1; i >= 0; i--) expect(again.snapshot(i)).toEqual(forward[i]);
    const { s: jump } = play(lines);
    expect(jump.snapshot(11)).toEqual(forward[11]);
  });

  it('leaves the table, its length and its tracks as they are without the pack\'s numbers', () => {
    const lines = powers(3);
    const { s } = play(lines), { s: old } = game(lines, BOOK);
    for (let i = 0; i < s.count; i++) {
      expect(column(old.snapshot(i))).toEqual([]);
      const rest = Object.fromEntries(Object.entries(s.snapshot(i).objects).filter(([, o]) => o.kind !== 'history'));
      expect(rest).toEqual(old.snapshot(i).objects);
      expect(s.timeline(i).duration).toBe(old.timeline(i).duration);
      expect(s.timeline(i).tracks.filter((t) => !t.key.startsWith('cn:history'))).toEqual(old.timeline(i).tracks);
    }
  });

  it('is left out of a frame too narrow for the whole of it', () => {
    const { s } = play(powers(2));
    const at = s.count - 1;
    expect(s.setVisible(0.75)).toBe(true);
    expect(column(s.snapshot(at))).toHaveLength(2);
    s.setVisible(0.6);
    expect(column(s.snapshot(at))).toEqual([]);
  });

  it('has the card of a tile under the cursor, each tile its own', () => {
    const { s } = play([READY, 'A 1 3', 'T 2 O 10', READY, 'A 3 1']);
    const objects = Object.values(s.snapshot(s.count - 1).objects);
    for (const o of objects.filter((x) => x.kind === 'history')) {
      const [x, y] = project([o.x, o.y, o.z], 1920, 1080);
      expect(objectAt(objects, x, y, 1920, 1080)).toBe(o);
    }
  });
});

describe('the way of a new tile', () => {
  /** Where the tiles are as the steps play right on from the first one. */
  const chain = (s: ConstructedScenes): Timeline[] => Array.from({ length: s.count }, (_, i) => s.chained(i));

  it('starts 20 units to the left as the block ends and takes a second by easeOutExpo, the others with it', () => {
    const g = play([READY, 'B', 'U 2 -', 'T 2 O 10', 'T 3 L 20', READY, 'B', 'U 2 3', 'V 3 DAMAGE 2', 'T 4 O 30']);
    const { s } = g, { tl } = g.at('HeroPower', 1);
    const move = tl.tracks.find((t) => t.key === 'cn:history:1' && t.prop === 'x' && t.dur > 0);
    expect(move).toMatchObject({ from: -35.05, to: -15.05, dur: 1000, ease: 'outExpo' });
    expect(move?.start).toBeGreaterThanOrEqual(tl.impact ?? Infinity);
    expect(tl.tracks.find((t) => t.key === 'cn:history:0' && t.prop === 'z' && t.dur > 0)).toMatchObject({ start: move?.start, dur: 1000, ease: 'outExpo' });
    expect(tiles(sceneAt(tl, (move?.start ?? 0) - 1))['cn:history:1']?.[0]).toBe(-35.05);
    expect(sceneAt(tl, tl.duration)).toEqual(s.snapshot(s.replay.steps.indexOf(s.replay.steps.filter((x) => x.frame.kind === 'HeroPower')[1] as never)));
  });

  it('waits for the deaths of its attack', () => {
    const g = play([READY, `E 10 L PLAY 1 ${MINION}`, 'E 20 O PLAY 1 MINION_2 MINION ATK=1 HEALTH=1', 'A 10 20', 'V 20 DAMAGE 1', 'E 20 O GRAVEYARD 0 MINION_2 MINION', 'T 2 O 10']);
    const { tl } = g.at('Attack');
    const dead = Math.max(...tl.tracks.filter((t) => t.key === 'c20' && t.lane === 'death').map((t) => t.start + t.dur));
    const start = tl.tracks.find((t) => t.key === 'cn:history:0' && t.prop === 'x' && t.dur > 0)?.start ?? tl.duration;
    expect(start).toBeGreaterThanOrEqual(Math.min(dead, tl.duration));
  });

  it('runs on into the next step without a jump and ends on its snapshot', () => {
    const { s } = play(powers(8));
    const list = chain(s);
    list.forEach((tl, i) => {
      expect(tiles(sceneAt(tl, tl.duration))).toEqual(tiles(s.snapshot(i)));
      const next = list[i + 1];
      if (!next) return;
      const before = tiles(sceneAt(tl, tl.duration - 0.001)), after = tiles(sceneAt(next, 0));
      for (const [key, [x, z]] of Object.entries(after)) {
        expect(Math.abs(x - (before[key]?.[0] ?? x))).toBeLessThan(0.01);
        expect(Math.abs(z - (before[key]?.[1] ?? z))).toBeLessThan(0.01);
      }
    });
  });

  it('goes on from where it is when the next tile comes', () => {
    const { s } = play([READY, 'A 1 3', 'A 1 3', 'A 1 3', 'A 1 3']);
    const list = chain(s);
    for (const tl of list) for (let t = 5; t < tl.duration; t += 5) {
      const a = tiles(sceneAt(tl, t - 5)), z = tiles(sceneAt(tl, t));
      // No tile leaps down the column (the first instants of the ease are fast along x, off the screen).
      for (const [key, at] of Object.entries(z)) if (a[key]) expect(Math.abs(at[1] - a[key][1])).toBeLessThan(0.08);
    }
  });

  it('the oldest go at once, without motion, as the new one starts', () => {
    const { s } = play(powers(7));
    const i = s.replay.steps.map((x) => x.frame.kind).lastIndexOf('HeroPower');
    const tl = s.timeline(i);
    const start = tl.tracks.find((t) => t.key === 'cn:history:6' && t.prop === 'x' && t.dur > 0)?.start ?? tl.duration;
    expect(sceneAt(tl, start - 1).objects['cn:history:0']?.alpha).toBe(1);
    expect(sceneAt(tl, start).objects['cn:history:0']).toBeUndefined();
    expect(tl.tracks.filter((t) => t.key === 'cn:history:0').map((t) => t.prop)).toEqual(['alpha']);
  });
});

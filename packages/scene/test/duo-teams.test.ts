// Row 36 of docs/fidelity.md: the leaderboard of a Duos game by teams, from the file's places alone.
import type { BgLeader, BgReplay } from '@hearthpulse/hpr';
import { describe, expect, it } from 'vitest';
import { events, summary } from '../../player/goldens/replays/duos.ts';
import { teamsOf } from '../src/duo-teams.ts';
import { objectAt, outline } from '../src/hit.ts';
import { LEADERBOARD, TEAM_TILE } from '../src/layout.ts';
import type { Obj } from '../src/model.ts';
import type { Standing } from '../src/fx/standing.ts';
import { tileStanding } from '../src/tile-standing.ts';
import { neededTemplates, StepScenes } from '../src/scene.ts';
import { DETAIL_MS } from '../src/render/details.ts';
import { templatesOf } from '../src/render/needs.ts';
import { replayOf } from './fixtures.ts';

const hpr = (lines: readonly string[], head: object = summary, version = 'HPR5'): BgReplay =>
  replayOf([version, JSON.stringify({ kind: 'battlegrounds', summary: head, truncated: false, events: lines.length }), ...lines, ''].join('\n'));
const replay = hpr(events);
const scenes = (r = replay): StepScenes => {
  const s = new StepScenes(r);
  s.showDuos({ teams: true, portal: false });
  return s;
};
const tiles = (s: StepScenes, i: number): Obj[] => Object.values(s.snapshot(i).objects).filter((o) => o.kind === 'leader');
const rows = (...places: number[]): { frame: { leaderboard: BgLeader[] } } => ({
  frame: { leaderboard: places.map((place, i) => ({ slot: i + 1, heroCardId: `H${String(i + 1)}`, place, health: 30, armor: 0, tier: 1, local: i === 0, dead: false })) },
});
const teams = (list: ReturnType<typeof rows>[], partner?: string): ReturnType<typeof teamsOf> => teamsOf(list as never, partner);

describe('who plays with whom', () => {
  it('two heroes on one place, most of the time', () => {
    expect(teams([rows(1, 1, 2, 2)])).toEqual([[1, 2], [3, 4]]);
    expect(teams([rows(1, 2, 1, 2), rows(2, 1, 2, 1), rows(1, 1, 1, 1)])).toEqual([[1, 3], [2, 4]]);
    // The header names ours: the two others are left to each other.
    expect(teams([rows(1, 1, 1, 1), rows(1, 1, 2, 2)], 'H2')).toEqual([[1, 2], [3, 4]]);
  });

  it('is not told by a file whose heroes have a place each, or all the same one', () => {
    expect(teams([rows(1, 2, 3, 4)])).toBeNull();
    expect(teams([rows(1, 1, 1, 1)])).toBeNull();
    expect(teams([rows(1, 1, 2)])).toBeNull();
    expect(teams([])).toBeNull();
  });
});

describe('the tile of a team', () => {
  it('holds both heroes, four of them in the column of eight', () => {
    const s = scenes();
    const all = tiles(s, 1);
    expect(all.map((o) => [o.key, o.team, o.rank, o.ours])).toEqual([
      ['team:1', 1, 1, true], ['team:2', 2, 1, true], ['team:3', 1, 2, false], ['team:4', 2, 2, false],
      ['team:5', 1, 3, false], ['team:6', 2, 3, false], ['team:7', 1, 4, false], ['team:8', 2, 4, false],
    ]);
    const z = all.filter((o) => o.team === 1).map((o) => o.z);
    expect((z[0] as number) - (z[1] as number)).toBeCloseTo(2 * LEADERBOARD.step);
    expect(new Set(all.map((o) => o.cardId)).size).toBe(8);
    // Each hero is under the cursor in their own half.
    for (const o of all) {
      const [l, t, r, b] = outline(o, 1600, 900);
      expect(objectAt(all, (l + r) / 2, (t + b) / 2, 1600, 900)?.cardId).toBe(o.cardId);
      expect(templatesOf(o)).toEqual(['leaderTeam', 'teamGlow']);
    }
    expect(neededTemplates(replay)).toContain('leaderTeam');
  });

  it('of the next opponents stands out as one, the swords only on those who fight', () => {
    const s = scenes();
    const tavern = tiles(s, 1).filter((o) => o.x > TEAM_TILE.top[0]);
    expect(tavern.map((o) => o.key)).toEqual(['team:3', 'team:4']);
    expect(tavern[0]?.x).toBeCloseTo(TEAM_TILE.top[0] + 0.196);
    const fight = tiles(s, 4);
    expect(fight.filter((o) => o.fighting).map((o) => o.key)).toEqual(['team:1', 'team:3']);
    expect(fight.filter((o) => o.opponent).map((o) => o.key)).toEqual(['team:3', 'team:4']);
  });

  it('is dead when both are, and waits for a hero not yet known behind the locked portrait', () => {
    const lost = scenes(hpr(events.map((l) => (l.startsWith('L 7 ') || l.startsWith('L 8 ') ? l.replace(' 4 6 0 ', ' 4 0 0 ') : l))));
    expect(tiles(lost, 1).filter((o) => o.used).map((o) => o.key)).toEqual(['team:7', 'team:8']);
    const late = scenes(hpr([...events.slice(0, 11), ...events.slice(12, 21), events[11] as string, ...events.slice(21)]));
    expect(tiles(late, 1).map((o) => [o.key, o.cardId]).slice(6)).toEqual([['team:7', 'BG20_HERO_103'], ['team:8', '']]);
    expect(tiles(late, 2)[7]?.cardId).toBe('TB_BaconShop_HERO_01');
  });

  it('is lit once as it comes, by its upper hero, and not when a replay opens on a later step', () => {
    const s = scenes();
    const lit = s.timeline(1).tracks.filter((t) => t.prop === 'revealTurn' && t.dur > 0);
    expect(lit.map((t) => [t.key, t.dur, t.lane])).toEqual([1, 3, 5, 7].map((k) => [`team:${String(k)}`, DETAIL_MS.reveal.on, 'look']));
    expect(s.timeline(2).tracks.some((t) => t.prop === 'revealTurn')).toBe(false);
    expect(tiles(s, 1).every((o) => o.revealTurn === 1)).toBe(true);
  });

  it('of the next opponents has its glow while it stands out, and a hero’s own tile in the solo game', () => {
    const s = scenes();
    const of = (x: StepScenes): Standing[] => tileStanding(x.replay.steps, x.contexts);
    // From the first tavern through the combat to the next one, whose next opponent the file does not tell.
    expect(of(s)).toEqual([{ effect: 'leaderboard.team.next', seed: 125, hero: null, key: 'team:3', off: [0, 0, -TEAM_TILE.portrait[0]], from: 1, to: 9 }]);
    expect(of(new StepScenes(replay)).map((x) => [x.effect, x.key, x.from, x.to])).toEqual([['leaderboard.tile.next', 'lead:3', 1, 9]]);
    for (let i = 0; i < s.count; i++) {
      const out = tiles(s, i).find((o) => o.team === 1 && o.x > TEAM_TILE.top[0]);
      expect([i, out?.key]).toEqual([i, i >= 1 && i < 9 ? 'team:3' : undefined]);
    }
  });

  it('is not there without the pack’s tile, nor in a game that is no Duos', () => {
    expect(tiles(new StepScenes(replay), 1).every((o) => o.team === 0 && o.key.startsWith('lead:'))).toBe(true);
    const solo = scenes(hpr(events.filter((l) => !/^E \d+ P |^M (PASS|RECEIVE|ATTACK 2[34])/.test(l)), { mode: 'Battlegrounds', gameType: 'GT_BATTLEGROUNDS', heroCardId: 'TB_BaconShop_HERO_50' }, 'HPR4'));
    expect(tiles(solo, 1).every((o) => o.team === 0)).toBe(true);
  });
});

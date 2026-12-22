// The leaderboard of a Duos game by teams (`PlayerLeaderboardTeamDuo`, row 36 of docs/fidelity.md): who plays with whom,
// and the two heroes of each team in one tile. The file gives a row for every hero and no word of the teams.
import type { BgLeader, BgStep } from '@hearthpulse/hpr';
import { TEAM_TILE, teamPlace } from './layout.ts';
import type { ObjKind, Obj } from './model.ts';
import type { Vec3 } from './layout.ts';

/** A team by the leaderboard's slots: the upper hero, the lower one (by their slots; which one the client puts first is its code). */
export type Team = readonly [number, number];

/** A slot's place in its team: 1 the upper hero, 2 the lower one, 0 a tile of its own. */
export type Member = 0 | 1 | 2;

/**
 * The teams of the replay: two heroes who stand on the same place in more steps than either does with anyone else, and in
 * most of those that show both. Our own partner is named by the header. Null when any hero is left without a partner: then
 * the file does not tell the teams, and every hero keeps a tile of their own.
 */
export function teamsOf(steps: readonly Pick<BgStep, 'frame'>[], partnerHero?: string): readonly Team[] | null {
  const both = new Map<string, { same: number; all: number }>();
  const slots = new Set<number>();
  let ours: number | undefined;
  let partner: number | undefined;
  let seen: readonly BgLeader[] | null = null;
  for (const { frame } of steps) {
    const rows = frame.leaderboard;
    if (rows === seen) continue;
    seen = rows;
    for (const a of rows) {
      slots.add(a.slot);
      if (a.local) ours = a.slot;
      else if (partnerHero !== undefined && a.heroCardId === partnerHero) partner ??= a.slot;
      for (const b of rows) {
        if (b.slot <= a.slot || a.place < 1 || b.place < 1) continue;
        const key = `${String(a.slot)}|${String(b.slot)}`;
        const n = both.get(key) ?? { same: 0, all: 0 };
        n.all++;
        if (a.place === b.place) n.same++;
        both.set(key, n);
      }
    }
  }
  if (slots.size < 2 || slots.size % 2 !== 0) return null;
  const count = (a: number, b: number): { same: number; all: number } => both.get(a < b ? `${String(a)}|${String(b)}` : `${String(b)}|${String(a)}`) ?? { same: 0, all: 0 };
  const mateOf = (slot: number): number | null => {
    if (ours !== undefined && partner !== undefined) {
      if (slot === ours) return partner;
      if (slot === partner) return ours;
    }
    let best: number | null = null;
    let top = 0;
    let tied = false;
    for (const other of slots) {
      if (other === slot || (partner !== undefined && (other === ours || other === partner))) continue;
      const { same, all } = count(slot, other);
      if (same * 2 <= all || same < top) continue;
      tied = same === top;
      top = same;
      best = other;
    }
    return tied ? null : best;
  };
  const teams: Team[] = [];
  for (const slot of [...slots].sort((a, b) => a - b)) {
    const mate = mateOf(slot);
    if (mate === null || mateOf(mate) !== slot) return null;
    if (slot < mate) teams.push([slot, mate]);
  }
  return teams;
}

/** What the snapshot knows of the fights: the hero whose tile stands out and the one whose tile is outlined. */
interface Fight { next: string | undefined; outlined: string | undefined; combat: boolean }

/**
 * The tiles of `teams`: two objects to a tile, each on its own portrait, so that a hero is pointed at and named as before.
 * The upper one draws what the team shares: the frame, the health and armor (the team's own, the same in both rows), the
 * place. A hero whose row has not come yet has the prefab's locked portrait.
 */
export function teamTiles(
  rows: readonly BgLeader[], teams: readonly Team[], { next, outlined, combat }: Fight,
  healthOf: (heroCardId: string) => number, blank: (key: string, kind: ObjKind, at: Vec3, scale: number) => Obj,
): Obj[] {
  const bySlot = new Map(rows.map((l) => [l.slot, l]));
  const known = teams.map((team) => ({ team, rows: team.map((slot) => bySlot.get(slot)) }))
    .map((t) => ({ ...t, live: t.rows.filter((l): l is BgLeader => l !== undefined) }))
    .filter((t) => t.live.length > 0)
    .map((t) => ({ ...t, place: Math.min(...t.live.map((l) => (l.place > 0 ? l.place : 99))) }))
    .sort((a, b) => a.place - b.place || a.team[0] - b.team[0]);
  return known.flatMap(({ team, rows: pair, live, place }, i) => {
    const ours = live.some((l) => l.local);
    const is = (hero: string | undefined): boolean => hero !== undefined && !ours && live.some((l) => l.heroCardId === hero);
    const out = is(next);
    const health = Math.max(...live.map((l) => l.health));
    const maxHealth = Math.max(...live.map((l) => healthOf(l.heroCardId)), health, 1);
    return pair.map((l, k): Obj => {
      const member = k === 0 ? 1 : 2;
      const [x, y, z] = teamPlace(i, member);
      return {
        ...blank(`team:${String(team[k])}`, 'leader', [out ? x + TEAM_TILE.opponent : x, y, z], TEAM_TILE.scale),
        team: member,
        cardId: l?.heroCardId ?? '',
        health, maxHealth,
        armor: Math.max(...live.map((r) => r.armor)),
        tier: l?.tier ?? 0,
        used: live.every((r) => r.dead),
        opponent: is(outlined),
        rank: place <= 4 ? place : 0,
        ours,
        fighting: combat && l !== undefined && (l.local || l.heroCardId === next),
      };
    });
  });
}

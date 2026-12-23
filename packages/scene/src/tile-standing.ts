// The glow round the next opponent's tile (`NextOpponenetFX`): the tile's FSM plays it as the tile pops out and stops it as the
// tile goes back in. It loops all that time, on the game's time (`fx/standing.ts`).
import type { BgReplay } from '@hearthpulse/hpr';
import type { Team } from './duo-teams.ts';
import type { Standing } from './fx/standing.ts';
import { TEAM_TILE } from './layout.ts';
import { nextOpponent, type FrameContext } from './snapshot.ts';

const TILE = 'leaderboard.tile.next';
const TEAM = 'leaderboard.team.next';

/** From a team's upper portrait, where its object stands, to the root of the prefab. */
const TEAM_ROOT = [0, 0, -TEAM_TILE.portrait[0]] as const;

/** The glow of every tile that stands out, from the step it pops out in to the one it goes back in. */
export function tileStanding(steps: BgReplay['steps'], contexts: readonly FrameContext[]): Standing[] {
  const out: Standing[] = [];
  let on: { key: string; from: number; team: boolean } | null = null;
  const end = (to: number | null): void => {
    if (on) out.push({ effect: on.team ? TEAM : TILE, seed: 124 + on.from, hero: null, key: on.key, ...(on.team && { off: TEAM_ROOT }), from: on.from, to });
    on = null;
  };
  steps.forEach(({ frame }, i) => {
    const ctx = contexts[i];
    const next = ctx && frame.choice?.kind !== 'HERO' ? nextOpponent(frame, ctx) : undefined;
    const slot = next === undefined ? undefined : frame.leaderboard.find((l) => !l.local && l.heroCardId === next)?.slot;
    const team = ctx?.teams?.find((t: Team) => slot !== undefined && t.includes(slot));
    const key = slot === undefined ? null : team ? `team:${String(team[0])}` : `lead:${String(slot)}`;
    if (key === on?.key) return;
    end(i);
    if (key !== null) on = { key, from: i, team: team !== undefined };
  });
  end(null);
  return out;
}

/** The blue motes of the Duos portal: they stop while a card goes in (`DisableGreen`) and come again after it. */
export function portalStanding(steps: BgReplay['steps'], contexts: readonly FrameContext[]): Standing[] {
  const out: Standing[] = [];
  let from: number | null = null;
  const end = (to: number | null): void => {
    if (from !== null) out.push({ effect: 'duo.portal', seed: 34 + from, hero: null, key: 'portal', from, to });
    from = null;
  };
  steps.forEach(({ frame }, i) => {
    if (contexts[i]?.portal && frame.phase === 'Shop' && frame.choice?.kind !== 'HERO' && frame.kind !== 'Pass') from ??= i;
    else end(i);
  });
  end(null);
  return out;
}

/** The effects of particles.json they can need: a pack without the team's tile draws a Duos game with the other. */
export const tileEffects = (teams: boolean): string[] => (teams ? [TILE, TEAM] : [TILE]);

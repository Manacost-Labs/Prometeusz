// What goes on in a Battlegrounds tavern past the event that starts it (docs/scene.md "The changes of a look"): the tier
// badge rung by an upgrade, a leaderboard tile there at once, a used hero power turned back as the next tavern opens.
// Each runs an `Obj` field 0 -> 1 in a straight line over its `DETAIL_MS`; `choreo.ts` says when.
import type { Builder } from './choreo.ts';
import { playTurn } from './looks.ts';
import { DETAIL_MS } from './render/details.ts';

/** Bob's badge rings from the moment its tier changes, whatever changed it (`actor:tier.badge`, Action). */
export function ringBadge(b: Builder): void {
  const a = b.before('bob');
  const z = b.after('bob');
  if (!a || !z || a.tier === z.tier) return;
  const at = b.tracks.find((tr) => tr.key === 'bob' && tr.prop === 'tier')?.start ?? 0;
  playTurn(b, 'bob', 'tierTurn', at, DETAIL_MS.badge.on);
}

/**
 * A leaderboard tile is there at once and whole. The client lights only a tile it hid and showed while the hero choice lasts
 * (`PlayerLeaderboardTeam.SetRevealed`, `Bacon_TilePlayer_Spawn_glow`): the choice stands over our leaderboard, and the file does
 * not say that a tile was hidden. So no light there. A team's tile of a Duos game has its Animator on in the prefab: it is lit
 * once, as it is made (docs/assets.md "The flash of a new tile").
 */
export function showTile(b: Builder, key: string, at: number): void {
  b.add(key, 'alpha', at, 0, 0, 1, 'step', 'appear');
  if (b.after(key)?.team === 1) playTurn(b, key, 'revealTurn', at, DETAIL_MS.reveal.on);
}

/**
 * Our used hero powers turn back (`HeroPower_Restore`) as the tavern opens at `at`: the client plays the clip when the
 * power's EXHAUSTED goes to 0, at the start of our turn. The file has no line of that tag, so the moment is the one the table
 * has turned at (допущение).
 */
export function restorePowers(b: Builder, at: number): void {
  for (const [key, z] of Object.entries(b.next.objects)) {
    const a = b.before(key);
    if (z.kind !== 'heroPower' || a?.kind !== 'heroPower' || !a.used || z.used) continue;
    b.add(key, 'used', at, 0, true, false, 'step', 'main');
    playTurn(b, key, 'usedTurn', at, DETAIL_MS.used.off);
  }
}

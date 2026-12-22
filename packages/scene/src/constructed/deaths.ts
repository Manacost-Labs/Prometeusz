// What leaves the table of a Constructed game by a spell of its own (docs/fidelity.md, session 4): a minion, a location,
// a weapon, a hero power another one takes the place of.
import type { Builder } from '../choreo.ts';
import { hashOf } from '../fx/emit.ts';
import type { Obj } from '../model.ts';
import { keyed, SUPER_FLIP } from '../moves.ts';
import { CN_MS } from './times.ts';

/** `iTweenShakePosition`'s frame. */
const FRAME = 1000 / 60;

/**
 * iTween's ShakePosition: every frame a place of its own within `by` of where it stands, less and less to the end. The
 * client draws them at random, here the object and the frame give them.
 */
function shake(b: Builder, key: string, a: Obj, start: number, dur: number, by: readonly [number, number, number]): void {
  const frames = Math.round(dur / FRAME);
  (['x', 'lift', 'z'] as const).forEach((p, axis) => {
    const most = (by[axis] ?? 0) * a.scale;
    if (most === 0) return;
    let was = a[p];
    for (let i = 0; i < frames; i++) {
      const to = a[p] + most * (1 - i / frames) * (((hashOf(key, p, i) >>> 0) / 0xffffffff) * 2 - 1);
      b.add(key, p, start + i * FRAME, 0, was, to, 'step', 'death');
      was = to;
    }
    b.add(key, p, start + dur, 0, was, a[p], 'step', 'death');
  });
}

/** How long after its death's start a card is gone: its actor hidden as the debris fly (`fx.ts` starts them by it). */
export const goneAfter = (o: Pick<Obj, 'kind'>): number => (o.kind === 'weapon' ? CN_MS.weaponDeath.gone : CN_MS.death.gone);

/**
 * A minion's or a location's death (`Card_Play_Ally_Death`, `Card_Play_Location_Death`) from `start`: it goes dark
 * (`AllyInPlay_Death`) and trembles, then is gone at once; a weapon's (`Card_Play_Weapon_Death`): it waits, trembles
 * and is gone. Returns when.
 */
export function dies(b: Builder, key: string, a: Obj, start: number): number {
  const gone = start + goneAfter(a);
  if (a.kind === 'weapon') {
    const { wait, shake: dur } = CN_MS.weaponDeath;
    shake(b, key, a, start + wait, dur, [0.05, 0.05, 0.05]);
  } else {
    b.add(key, 'dissolve', start, CN_MS.death.dark, 0, 1, 'linear', 'death');
    shake(b, key, a, start, CN_MS.death.shake, [0.1, 0, 0.1]);
  }
  b.add(key, 'alpha', gone, 0, a.alpha, 0, 'step', 'death');
  return gone;
}

/** A hero power replaced at `at`: the old one hidden at once (`button.death`), the new one flips in (`button.summon`). */
export function swapPower(b: Builder, old: string, key: string, at: number): void {
  const z = b.after(key) as Obj;
  b.add(old, 'alpha', at, 0, (b.before(old) as Obj).alpha, 0, 'step', 'leave');
  b.add(key, 'alpha', at, 0, 0, z.alpha, 'step', 'appear');
  const [, rest, , turned] = SUPER_FLIP[SUPER_FLIP.length - 1] as (typeof SUPER_FLIP)[number];
  // From its place, not from the clip's 0.105 and 0.146 over it; the three turns end upright.
  keyed(b, key, 'lift', at, SUPER_FLIP.map(([ms, y]) => [ms, z.lift + (ms === 0 ? 0 : (y - rest) * z.scale)]), 1, 'tail');
  keyed(b, key, 'tilt', at, SUPER_FLIP, 2, 'tail');
  keyed(b, key, 'roll', at, SUPER_FLIP.map(([ms, , , r]) => [ms, z.roll + 1080 * (1 - r / turned)]), 1, 'tail');
}

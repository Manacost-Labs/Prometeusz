// Tracks of the screens in a step's timeline (`choreograph` calls `choreoScreens` after the step's own action): the
// hero choice coming in and going after the pick, a Discover's cards, the end screen piece by piece, and the corners of
// the combat table turning over when a combat starts. Every track ends on the value of the step's snapshot.
import type { BgStep } from '@hearthpulse/hpr';
import type { Lane, Val } from '../choreo.ts';
import type { Ease } from '../easing.ts';
import { FRIENDLY_HERO } from '../layout.ts';
import type { GlobalProp, NumProp, Obj, SceneState, StepProp } from '../model.ts';
import { VIDEO } from '../timings.ts';
import { KEYS, PLACE_PIECES, groupOf, placementOf, roleOf } from './objects.ts';
import { SCREEN_MS } from './timings.ts';

/** The part of `choreo.ts`'s step builder the screens use. */
export interface TrackSink {
  readonly prev: SceneState;
  readonly next: SceneState;
  add(key: string, prop: NumProp | StepProp | GlobalProp, start: number, dur: number, from: Val, to: Val, how: Ease, lane: Lane): void;
  has(key: string, prop: string): boolean;
}

const isScreen = (o: Obj): boolean => o.kind === 'screen' || o.kind === 'choice';

/** The hero choice comes in; the pick lights the hero and turns Confirm blue. */
function heroIn(b: TrackSink, keys: readonly string[]): void {
  for (const key of keys) {
    const z = b.next.objects[key] as Obj;
    b.add(key, 'alpha', 0, SCREEN_MS.heroIn, 0, 1, 'outQuad', 'choice');
    if (z.used) b.add(key, 'used', SCREEN_MS.heroPick, 0, false, true, 'step', 'choice');
  }
}

/** Confirmed: everything but the picked hero goes, it comes down to our hero's place, the table lights up. */
function heroOut(b: TrackSink, keys: readonly string[]): void {
  const hero = Object.values(b.next.objects).find((o) => o.kind === 'hero' && o.side === 'L');
  const [hx, hy, hz] = hero ? [hero.x, hero.y, hero.z] : FRIENDLY_HERO.center;
  for (const key of keys) {
    const a = b.prev.objects[key] as Obj;
    if (roleOf(key) === 'hero' && a.used) {
      const at = SCREEN_MS.heroHold;
      const fly = SCREEN_MS.heroFly;
      b.add(key, 'x', at, fly, a.x, hx, 'inOutQuad', 'choice');
      b.add(key, 'y', at, fly, a.y, hy, 'inOutQuad', 'choice');
      b.add(key, 'z', at, fly, a.z, hz, 'inOutQuad', 'choice');
      b.add(key, 'scale', at, fly, a.scale, FRIENDLY_HERO.scale * 0.9, 'inOutQuad', 'choice');
      b.add(key, 'alpha', at + fly - 60, 60, 1, 0, 'linear', 'choice');
    } else if (roleOf(key) === 'dim') {
      b.add(key, 'alpha', SCREEN_MS.heroOut, SCREEN_MS.heroHold + SCREEN_MS.heroFly - SCREEN_MS.heroOut, 1, 0, 'linear', 'choice');
    } else {
      b.add(key, 'alpha', 0, SCREEN_MS.heroOut, 1, 0, 'linear', 'choice');
    }
  }
}

/** A Discover: the cards show and grow; at the pick the others stop glowing; the picked card's hand card waits for it. */
function discoverIn(b: TrackSink, keys: readonly string[], picked: readonly string[]): void {
  for (const key of keys) {
    const z = b.next.objects[key] as Obj;
    b.add(key, 'alpha', 0, SCREEN_MS.discoverIn, 0, 1, 'linear', 'choice');
    b.add(key, 'scale', 0, SCREEN_MS.discoverGrow, z.scale * 0.85, z.scale, 'outBack', 'choice');
    if (!z.used) b.add(key, 'used', SCREEN_MS.discoverPick, 0, true, false, 'step', 'choice');
  }
  // The picked card's hand card arrives with the pick (in the game after it: the next step's flight ends on it).
  for (const o of Object.values(b.next.objects)) {
    if (o.kind !== 'hand' || o.key in b.prev.objects || !picked.includes(o.cardId) || b.has(o.key, 'alpha')) continue;
    b.add(o.key, 'alpha', SCREEN_MS.discoverPick, 100, 0, 1, 'linear', 'choice');
  }
}

/** The pick made: the other cards vanish within a frame, the picked one goes into its hand card. */
function discoverOut(b: TrackSink, keys: readonly string[]): void {
  for (const key of keys) {
    const a = b.prev.objects[key] as Obj;
    if (!a.used) {
      b.add(key, 'alpha', 0, SCREEN_MS.discoverVanish, 1, 0, 'linear', 'choice');
      continue;
    }
    const target = Object.values(b.next.objects).find((o) => o.kind === 'hand' && o.cardId === a.cardId);
    const at = SCREEN_MS.discoverHold;
    const fly = SCREEN_MS.discoverFly;
    if (target) {
      b.add(key, 'x', at, fly, a.x, target.x, 'inOutQuad', 'choice');
      b.add(key, 'y', at, fly, a.y, target.y, 'inOutQuad', 'choice');
      b.add(key, 'z', at, fly, a.z, target.z, 'inOutQuad', 'choice');
      b.add(key, 'scale', at, fly, a.scale, target.scale, 'inOutQuad', 'choice');
      b.add(key, 'rot', at, fly, a.rot, target.rot, 'inOutQuad', 'choice');
    }
    b.add(key, 'used', at, 0, true, false, 'step', 'choice');
    b.add(key, 'alpha', at + fly - 50, 50, 1, 0, 'linear', 'choice');
  }
}

/** The end: the table greys, the frame grows in, then its pieces one after another. */
function endIn(b: TrackSink, keys: readonly string[]): void {
  for (const key of keys) {
    const z = b.next.objects[key] as Obj;
    if (roleOf(key) === 'grey') {
      b.add(key, 'alpha', 0, SCREEN_MS.greyIn, 0, 1, 'linear', 'choice');
      continue;
    }
    const order = PLACE_PIECES[placementOf(z.tier)].indexOf(groupOf(key));
    const at = SCREEN_MS.pieces[Math.max(order, 0)] ?? 0;
    const grow = order <= 0 ? SCREEN_MS.frameGrow : SCREEN_MS.pieceGrow;
    b.add(key, 'alpha', at, Math.min(grow, 100), 0, 1, 'linear', 'choice');
    b.add(key, 'scale', at, grow, z.scale * (order <= 0 ? 0.55 : 0.85), z.scale, 'outBack', 'choice');
  }
}

/** When the table turns over in this step: at the middle of the turn (`TurnStart`, `CombatStart`), else at once. */
function turnAt(step: BgStep): number {
  const k = step.frame.kind;
  return k === 'TurnStart' || k === 'CombatStart' ? VIDEO.boardTurn / 2 : 0;
}

/**
 * Tracks of the screens' objects new or gone in the step. The corners' clip (`pop`: the share of it still to play, 0 in
 * every snapshot) runs on past a short `CombatStart` (lane `tail`): the next step of the combat takes it over, as
 * splats do.
 */
export function choreoScreens(b: TrackSink, step: BgStep): void {
  const fresh = Object.values(b.next.objects).filter((o) => isScreen(o) && !(o.key in b.prev.objects)).map((o) => o.key);
  const gone = Object.values(b.prev.objects).filter((o) => isScreen(o) && !(o.key in b.next.objects)).map((o) => o.key);
  const choice = step.frame.choice;
  const heroScreen = (key: string): boolean => ['dim', 'hero', 'banner', 'confirm'].includes(roleOf(key) ?? '');
  heroIn(b, fresh.filter(heroScreen));
  heroOut(b, gone.filter(heroScreen));
  const cards = (keys: string[]): string[] => keys.filter((k) => b.next.objects[k]?.kind === 'choice' || b.prev.objects[k]?.kind === 'choice');
  discoverIn(b, cards(fresh), choice?.picked ?? []);
  discoverOut(b, cards(gone));
  endIn(b, fresh.filter((k) => roleOf(k) === 'grey' || roleOf(k) === 'place'));
  if (fresh.includes(KEYS.corners)) {
    const at = turnAt(step);
    b.add(KEYS.corners, 'alpha', at, 0, 0, 1, 'step', 'main');
    b.add(KEYS.corners, 'pop', at, SCREEN_MS.cornerFlip, 1, 0, 'linear', 'tail');
  }
  if (gone.includes(KEYS.corners)) b.add(KEYS.corners, 'alpha', turnAt(step), 0, 1, 0, 'step', 'main');
}

// Tracks of the screens in a step's timeline (`choreograph` calls `choreoScreens` after the step's own action): the
// hero choice coming in and going after the pick, a Discover's cards with its banner and Hide, the end screen piece by
// piece, the tables' corners turning over and the end turn plate changing its word when the table does, the Recruit
// sign at the first tavern turn. Every track ends on the value of the step's snapshot.
import type { BgStep } from '@hearthpulse/hpr';
import type { Lane, Val } from '../choreo.ts';
import type { Ease } from '../easing.ts';
import { FRIENDLY_HERO } from '../layout.ts';
import type { GlobalProp, HeroLook, NumProp, Obj, SceneState, StepProp } from '../model.ts';
import { CLIENT, VIDEO } from '../timings.ts';
import { unproject } from './layout.ts';
import { KEYS, PLACE_PIECES, placeOf, roleOf } from './objects.ts';
import { DEITY_FLIP, SCREEN_MS } from './timings.ts';

/** The part of `choreo.ts`'s step builder the screens use. */
export interface TrackSink {
  readonly prev: SceneState;
  readonly next: SceneState;
  add(key: string, prop: NumProp | StepProp | GlobalProp, start: number, dur: number, from: Val, to: Val, how: Ease, lane: Lane): void;
  has(key: string, prop: string): boolean;
}

const isScreen = (o: Obj): boolean => o.kind === 'screen' || o.kind === 'choice';

/** When the k-th reroll of the hero choice is pressed (ms into its step). */
export function rerollAt(k: number): number {
  return SCREEN_MS.reroll.first + k * SCREEN_MS.reroll.each;
}

/** When the hero is picked: after the rerolls of the file's `H` lines, if any. */
export function heroPickAt(rerolls: number): number {
  return rerolls === 0 ? SCREEN_MS.heroPick : Math.max(SCREEN_MS.heroPick, rerollAt(rerolls - 1) + SCREEN_MS.reroll.swap + SCREEN_MS.reroll.pick);
}

/** An offered hero's look by the fields of its object (`screenObjects`). */
function lookOf(o: Obj): HeroLook {
  return { cardId: o.cardId, armor: o.armor, price: o.attack, left: o.health, locked: o.rank === 1 };
}

/**
 * The rerolls of an offered hero (its `history`): its slot as offered from the start, then at each reroll's swap every
 * slot's token shows the new number and the rerolled slot its new hero, armor and plate (empty once its rerolls are
 * used: a moment before the swap, 3.600 against 3.750).
 */
function rerolls(b: TrackSink, key: string, z: Obj): void {
  const looks = [...(z.history ?? []), lookOf(z)];
  const { swap, plate } = SCREEN_MS.reroll;
  const props = [['cardId', 'cardId'], ['armor', 'armor'], ['attack', 'price'], ['rank', 'locked']] as const;
  for (let k = 1; k < looks.length; k++) {
    const a = looks[k - 1] as HeroLook;
    const c = looks[k] as HeroLook;
    const at = rerollAt(k - 1) + swap;
    if (a.cardId !== c.cardId) {
      // Reuse the choice outline: a cool pulse as the old plate clears, disappearing before the green pick.
      b.add(key, 'flash', at - swap + plate, swap - plate, 0, 1, 'outQuad', 'choice');
      b.add(key, 'flash', at, Math.min(290, SCREEN_MS.reroll.pick), 1, 0, 'outQuad', 'choice');
    }
    for (const [prop, field] of props) {
      const from = prop === 'rank' ? (a.locked ? 1 : 0) : a[field];
      const to = prop === 'rank' ? (c.locked ? 1 : 0) : c[field];
      if (from !== to) b.add(key, prop, at, 0, from, to, 'step', 'choice');
    }
    if (a.left !== c.left) b.add(key, 'health', c.left === 0 && a.cardId !== c.cardId ? at - swap + plate : at, 0, a.left, c.left, 'step', 'choice');
  }
}

/**
 * The hero choice comes in, every hero with its armor; its rerolls (the file's `H` lines) turn slots into other heroes
 * one after another; the pick lights the hero, empties the Reroll plates and turns Confirm blue: nothing of the pick
 * shows before it.
 */
function heroIn(b: TrackSink, keys: readonly string[]): void {
  const count = Math.max(0, ...keys.map((k) => b.next.objects[k]?.history?.length ?? 0));
  const at = heroPickAt(count);
  for (const key of keys) {
    const z = b.next.objects[key] as Obj;
    b.add(key, 'alpha', 0, SCREEN_MS.heroIn, 0, 1, 'outQuad', 'choice');
    if (z.history) rerolls(b, key, z);
    if (z.used) b.add(key, 'used', at, 0, false, true, 'step', 'choice');
    if (z.tier !== 0) b.add(key, 'tier', at, 0, 0, z.tier, 'step', 'choice');
  }
}

/**
 * Confirmed: everything but the picked hero goes; the picked card turns into our hero, shown in the middle of the dark
 * table until it lights up, then falling into its socket by `GameStart_HeroSocketIn_player` (P4h, recording 7.6-8.9;
 * QA P4h Q2: the recording is cut after 8.9).
 */
function heroOut(b: TrackSink, keys: readonly string[]): void {
  const hero = Object.values(b.next.objects).find((o) => o.kind === 'hero' && o.side === 'L' && !(o.key in b.prev.objects));
  const { swap, light, fade } = SCREEN_MS.intro;
  for (const key of keys) {
    const a = b.prev.objects[key] as Obj;
    if (roleOf(key) === 'hero' && a.used) {
      // The card of the choice is our hero from 7.8 on (the hero itself comes in below).
      if (hero) b.add(key, 'alpha', swap, 0, 1, 0, 'step', 'choice');
      else {
        const [hx, hy, hz] = FRIENDLY_HERO.center;
        b.add(key, 'x', SCREEN_MS.heroHold, SCREEN_MS.heroFly, a.x, hx, 'inOutQuad', 'choice');
        b.add(key, 'y', SCREEN_MS.heroHold, SCREEN_MS.heroFly, a.y, hy, 'inOutQuad', 'choice');
        b.add(key, 'z', SCREEN_MS.heroHold, SCREEN_MS.heroFly, a.z, hz, 'inOutQuad', 'choice');
        b.add(key, 'alpha', SCREEN_MS.heroHold + SCREEN_MS.heroFly - 60, 60, 1, 0, 'linear', 'choice');
      }
    } else if (roleOf(key) === 'dim') {
      b.add(key, 'alpha', light, fade, 1, 0, 'linear', 'choice');
    } else {
      b.add(key, 'alpha', 0, SCREEN_MS.heroOut, 1, 0, 'linear', 'choice');
    }
  }
  if (!hero) return;
  b.add(hero.key, 'alpha', 0, 0, 0, 0, 'step', 'choice');
  b.add(hero.key, 'alpha', swap, 0, 0, 1, 'step', 'choice');
  // By the recording: from the picked card's place (7.8) to the middle of the screen (8.27), a little further (8.6),
  // held there to 8.9; then, as the table lights up (the recording is cut there), down into its socket as
  // `GameStart_HeroSocketIn_player` falls and turns (0.467 s).
  const picked = keys.map((k) => b.prev.objects[k] as Obj).find((o) => roleOf(o.key) === 'hero' && o.used);
  const y = picked?.y ?? hero.y;
  const lift = y - hero.y;
  const { show, drift } = SCREEN_MS.intro;
  const [mx, , mz] = unproject(INTRO_MIDDLE[0], INTRO_MIDDLE[1], y);
  const [dx, , dz] = unproject(INTRO_DRIFT[0], INTRO_DRIFT[1], y);
  const from = picked ? [picked.x, picked.z] : [mx, mz];
  for (const [prop, a, m, d] of [['x', from[0], mx, dx], ['z', from[1], mz, dz]] as const) {
    b.add(hero.key, prop, swap, show, a ?? m, m, 'outQuad', 'choice');
    b.add(hero.key, prop, swap + show, drift, m, d, 'linear', 'choice');
  }
  b.add(hero.key, 'lift', swap, 0, lift, lift, 'step', 'choice');
  const top = CLIENT.socketIn[0][2];
  // Down by 0.467 s; the clip's settle of the last 0.09 after it is left out (it would hold the turn 1 s longer).
  const along = CLIENT.socketIn.filter((row) => row[0] <= SOCKET_DOWN).map((row) => [row[0], row[0] === SOCKET_DOWN ? 1 : 1 - row[2] / top] as const);
  const down = Math.max(swap + show + drift, light);
  keyed(b, hero.key, 'x', down, along, (u) => dx + (hero.x - dx) * u);
  keyed(b, hero.key, 'z', down, along, (u) => dz + (hero.z - dz) * u);
  keyed(b, hero.key, 'lift', down, along, (u) => lift * (1 - u));
  keyed(b, hero.key, 'tilt', down, CLIENT.socketInTurn.map((row) => [row[0], row[1]] as const), (v) => v);
  keyed(b, hero.key, 'roll', down, CLIENT.socketInTurn.map((row) => [row[0], row[2]] as const), (v) => v);
  // The dark leaves our hero bright once it is down under the dark's height (not before: the empty socket stays dark
  // while the hero is shown in the middle); now it falls as the table lights up, the dark is gone by then.
  const under = down + SOCKET_UNDER;
  if (b.prev.objects[KEYS.dim] && under < light + fade) b.add(KEYS.dim, 'used', under, 0, false, true, 'step', 'choice');
}

/** `GameStart_HeroSocketIn_player`: the hero is down in its socket at 0.467 s, under the dark's height from 0.3 s. */
const SOCKET_DOWN = 467;
const SOCKET_UNDER = 300;

/** Where our hero is shown in the dark after the pick, px of 1920 x 1080 (recording 8.27 and 8.6). */
const INTRO_MIDDLE = [860, 503] as const;
const INTRO_DRIFT = [943, 507] as const;

/** Keys [ms, value] as linear tracks of `prop` from `start`, each value through `map`. */
function keyed(
  b: TrackSink, key: string, prop: NumProp, start: number, keys: readonly (readonly [number, number])[], map: (v: number) => number,
  lane: Lane = 'choice',
): void {
  keys.forEach((row, i) => {
    const prev = keys[i - 1];
    if (!prev) return;
    if (row[0] > prev[0]) b.add(key, prop, start + prev[0], row[0] - prev[0], map(prev[1]), map(row[1]), 'linear', lane);
  });
}

/**
 * The Deity's medallions of the file's sigils (P1c), from the step's start: the sigil's own block is no step, what it
 * changes comes with the next one. The medallion turns over to its dark face as the Deity awakes and back as the
 * sigil resets (`DEITY_FLIP`, the client's clips); its progress pops up as it rises. Both run on into the next step
 * (lane `tail`): they never hold a combat up.
 */
function deityTracks(b: TrackSink): void {
  for (const side of ['L', 'O'] as const) {
    const key = KEYS.deity(side);
    const a = b.prev.objects[key];
    const z = b.next.objects[key];
    if (!a || !z) continue;
    if (a.used !== z.used) {
      const rows = z.used ? DEITY_FLIP.used : DEITY_FLIP.restore;
      const base = z.used ? z.y - DEITY_FLIP.lift : z.y;
      b.add(key, 'used', 0, 0, a.used, z.used, 'step', 'tail');
      const axis = (k: 1 | 2 | 3 | 4): (readonly [number, number])[] => rows.map((r) => [r[0], r[k]] as const);
      const lead = -DEITY_FLIP.lead;
      keyed(b, key, 'tilt', lead, axis(1), (v) => v, 'tail');
      keyed(b, key, 'rot', lead, axis(2), (v) => v, 'tail');
      keyed(b, key, 'roll', lead, axis(3), (v) => v, 'tail');
      keyed(b, key, 'y', lead, axis(4), (v) => base + v, 'tail');
    }
    if (z.attack > a.attack) {
      const { grow, hideAt, hide, off, lead } = SCREEN_MS.deityProgress;
      b.add(key, 'attack', 0, 0, a.attack, z.attack, 'step', 'tail');
      if (a.health !== z.health) b.add(key, 'health', 0, 0, a.health, z.health, 'step', 'tail');
      b.add(key, 'splat', 0, 0, 0, 1, 'step', 'tail');
      b.add(key, 'splat', off - lead, 0, 1, 0, 'step', 'tail');
      // `hurt`: the number's size less 1 (`ProgressText`): grown by `ShowText`, shrunk by `HideText`, at rest once off.
      b.add(key, 'hurt', -lead, grow, -1, 0, 'outElastic', 'tail');
      b.add(key, 'hurt', hideAt - lead, hide, 0, -1, 'outQuad', 'tail');
      b.add(key, 'hurt', off - lead, 0, -1, 0, 'step', 'tail');
    }
  }
}

/**
 * A Discover: the cards show and grow; at the pick the others stop glowing; what the pick gives (the hand card, the
 * trinket in its socket) waits for it.
 */
function discoverIn(b: TrackSink, keys: readonly string[], picked: readonly string[]): void {
  for (const key of keys) {
    const z = b.next.objects[key] as Obj;
    b.add(key, 'alpha', 0, SCREEN_MS.discoverIn, 0, 1, 'linear', 'choice');
    b.add(key, 'scale', 0, SCREEN_MS.discoverGrow, z.scale * 0.85, z.scale, 'outBack', 'choice');
    if (!z.used) b.add(key, 'used', SCREEN_MS.discoverPick, 0, true, false, 'step', 'choice');
  }
  for (const o of Object.values(b.next.objects)) {
    if ((o.kind !== 'hand' && o.kind !== 'trinket') || o.key in b.prev.objects || !picked.includes(o.cardId) || b.has(o.key, 'alpha')) continue;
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

/** A Discover's banner shows with its cards, Hide a moment after them; both go at once with the pick. */
function choiceSigns(b: TrackSink, fresh: readonly string[], gone: readonly string[]): void {
  for (const key of fresh) {
    const role = roleOf(key);
    if (role === 'cbanner') b.add(key, 'alpha', 0, SCREEN_MS.discoverIn, 0, 1, 'linear', 'choice');
    else if (role === 'chide') b.add(key, 'alpha', SCREEN_MS.hideIn, SCREEN_MS.hideFade, 0, 1, 'linear', 'choice');
  }
  for (const key of gone) {
    const role = roleOf(key);
    if (role === 'cbanner' || role === 'chide') b.add(key, 'alpha', 0, SCREEN_MS.discoverVanish, 1, 0, 'linear', 'choice');
  }
}

/**
 * The Recruit sign at the first tavern turn, the one the hero choice leaves into (the recording shows it there, 0:09,
 * and once more after the last combat, 14:41.3, which no step of the file stands for): popping up as the table lights up,
 * then gone. Hidden (alpha 0) in every snapshot, from its first step on.
 */
function turnSign(b: TrackSink, step: BgStep, afterChoice: boolean): void {
  const z = b.next.objects[KEYS.turnSign];
  if (!z) return;
  if (!(KEYS.turnSign in b.prev.objects)) b.add(KEYS.turnSign, 'alpha', 0, 0, 0, z.alpha, 'step', 'choice');
  if (step.frame.kind !== 'TurnStart' || step.frame.turn !== 1 || !afterChoice) return;
  const { in: grow, hold, out, endScale, dropPx } = SCREEN_MS.sign;
  // It pops up as the table lights up, never over the dark (QA P4h Q2: 8.9-9.033 is an edit of the recording).
  const start = SCREEN_MS.intro.light;
  const leave = start + grow + hold;
  const gone = leave + out;
  // Lower on the screen by `dropPx` at the sign's height: towards the camera's bottom edge, our row.
  const lower = unproject(VIDEO_CENTER_X, SIGN_PY + dropPx, z.y);
  const dz = lower[2] - unproject(VIDEO_CENTER_X, SIGN_PY, z.y)[2];
  b.add(KEYS.turnSign, 'alpha', start, 0, 0, 1, 'step', 'choice');
  b.add(KEYS.turnSign, 'scale', start, grow, 0, z.scale, 'linear', 'choice');
  b.add(KEYS.turnSign, 'scale', leave, out, z.scale, z.scale * endScale, 'linear', 'choice');
  b.add(KEYS.turnSign, 'z', leave, out, z.z, z.z + dz, 'linear', 'choice');
  b.add(KEYS.turnSign, 'alpha', gone, 0, 1, 0, 'step', 'choice');
  b.add(KEYS.turnSign, 'scale', gone, 0, z.scale * endScale, z.scale, 'step', 'choice');
  b.add(KEYS.turnSign, 'z', gone, 0, z.z + dz, z.z, 'step', 'choice');
}

/** Where the sign stands in the recording's frame (its prefab root, 969 x 518; `SIGN_AT`). */
const VIDEO_CENTER_X = 969;
const SIGN_PY = 518;

/** The end: the table greys, the frame grows in, then its pieces one after another. */
function endIn(b: TrackSink, keys: readonly string[]): void {
  for (const key of keys) {
    const z = b.next.objects[key] as Obj;
    if (roleOf(key) === 'grey') {
      b.add(key, 'alpha', 0, SCREEN_MS.greyIn, 0, 1, 'linear', 'choice');
      continue;
    }
    const { piece, placement } = placeOf(key);
    const order = PLACE_PIECES[placement].indexOf(piece);
    const at = SCREEN_MS.pieces[Math.max(order, 0)] ?? 0;
    const grow = order <= 0 ? SCREEN_MS.frameGrow : SCREEN_MS.pieceGrow;
    b.add(key, 'alpha', at, Math.min(grow, 100), 0, 1, 'linear', 'choice');
    b.add(key, 'scale', at, grow, z.scale * (order <= 0 ? 0.55 : 0.85), z.scale, 'outBack', 'choice');
  }
}

/** When the table turns over in this step: at the swap of the turn (`TurnStart`, `CombatStart`), else at once. */
function turnAt(step: BgStep): number {
  const k = step.frame.kind;
  return k === 'TurnStart' || k === 'CombatStart' ? VIDEO.boardSwap : 0;
}

/**
 * The corners turn the other face up with the table: `*_FlipToCombat` into a combat, `*_FlipToShop` back. `pop` is the
 * share of the clip still to play (0 in every snapshot). The clip into a combat runs on into its next step (lane
 * `tail`, as splats do); the one back lengthens its step: no step of the tavern takes over what one leaves. The end
 * turn plate changes its word with the table (the tavern's timer, 194.0, to Combat, 195.2).
 */
function corners(b: TrackSink, step: BgStep): void {
  const at = turnAt(step);
  for (const key of [KEYS.corners, KEYS.endTurn]) {
    const a = b.prev.objects[key];
    const z = b.next.objects[key];
    if (!a || !z || a.used === z.used) continue;
    b.add(key, 'used', at, 0, a.used, z.used, 'step', 'main');
    if (key !== KEYS.corners) continue;
    const lane = step.frame.kind === 'CombatStart' ? 'tail' : 'main';
    // Until the table turns the corners stay as the step before left them: the end of their clip (QA Q7, review M2).
    b.add(key, 'pop', 0, 0, 0, 0, 'step', lane);
    b.add(key, 'pop', at, z.used ? SCREEN_MS.cornerFlip.combat : SCREEN_MS.cornerFlip.shop, 1, 0, 'linear', lane);
  }
}

/** Tracks of the screens' objects new or gone in the step, and of the corners. */
export function choreoScreens(b: TrackSink, step: BgStep): void {
  const fresh = Object.values(b.next.objects).filter((o) => isScreen(o) && !(o.key in b.prev.objects)).map((o) => o.key);
  const gone = Object.values(b.prev.objects).filter((o) => isScreen(o) && !(o.key in b.next.objects)).map((o) => o.key);
  const choice = step.frame.choice;
  const heroScreen = (key: string): boolean => ['dim', 'hero', 'banner', 'confirm'].includes(roleOf(key) ?? '');
  heroIn(b, fresh.filter(heroScreen));
  const left = gone.filter(heroScreen);
  heroOut(b, left);
  turnSign(b, step, left.length > 0);
  // The Deity's medallion comes over our hero as the table lights up after the hero choice.
  const deity = KEYS.deity('L');
  if (left.length > 0 && b.next.objects[deity] && !(deity in b.prev.objects)) {
    b.add(deity, 'alpha', SCREEN_MS.intro.light + SCREEN_MS.deityIn.after, SCREEN_MS.deityIn.fade, 0, 1, 'linear', 'choice');
  }
  deityTracks(b);
  choiceSigns(b, fresh, gone);
  const cards = (keys: string[]): string[] => keys.filter((k) => b.next.objects[k]?.kind === 'choice' || b.prev.objects[k]?.kind === 'choice');
  discoverIn(b, cards(fresh), choice?.picked ?? []);
  discoverOut(b, cards(gone));
  endIn(b, fresh.filter((k) => roleOf(k) === 'grey' || roleOf(k) === 'place'));
  corners(b, step);
}

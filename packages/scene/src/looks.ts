// The changes of an object's look (docs/scene.md "The changes of a look"): wherever a step switches a taunt, a bubble,
// a veil..., the matching `*Turn` runs 0 -> 1 over the client's time for it, and `render/changes.ts` draws it. One
// mechanism for both games: a choreography calls `lookTurns` once its own tracks are there.
import type { Builder, Lane, Track } from './choreo.ts';
import type { NumProp, Obj, ObjKind, StepProp } from './model.ts';
import { DETAIL_MS } from './render/details.ts';

export type Turn = Extract<NumProp, `${string}Turn`>;

interface Look {
  turn: Turn;
  kinds: readonly ObjKind[];
  /** The fields whose switch starts it. */
  fields: readonly (StepProp | 'shield')[];
  on: (o: Obj) => boolean;
  ms: { readonly on: number; readonly off: number };
}

const MINION: readonly ObjKind[] = ['minion'];

/** Every look that comes and goes with an animation of its own. */
const LOOKS: readonly Look[] = [
  { turn: 'usedTurn', kinds: ['heroPower'], fields: ['used'], on: (o) => o.used, ms: DETAIL_MS.used },
  { turn: 'tauntTurn', kinds: MINION, fields: ['taunt'], on: (o) => o.taunt, ms: DETAIL_MS.taunt },
  { turn: 'shieldTurn', kinds: MINION, fields: ['shield'], on: (o) => o.shield > 0, ms: DETAIL_MS.shield },
  { turn: 'stealthTurn', kinds: MINION, fields: ['stealth'], on: (o) => o.stealth, ms: DETAIL_MS.stealth },
  { turn: 'rebornTurn', kinds: MINION, fields: ['reborn'], on: (o) => o.reborn, ms: DETAIL_MS.reborn },
  { turn: 'silenceTurn', kinds: MINION, fields: ['silenced'], on: (o) => o.silenced, ms: DETAIL_MS.silence },
  { turn: 'dormantTurn', kinds: MINION, fields: ['dormant'], on: (o) => o.dormant, ms: DETAIL_MS.dormant },
  { turn: 'burstTurn', kinds: MINION, fields: ['spellburst', 'frenzy'], on: (o) => o.spellburst || o.frenzy, ms: DETAIL_MS.burst },
  // Only the first armor folds the shield together and only the last of it splits it.
  { turn: 'armorTurn', kinds: ['hero'], fields: ['armor'], on: (o) => o.armor > 0, ms: DETAIL_MS.armor },
  // A hero of the standard game and a locked secret (`constructed/badges.ts`).
  { turn: 'tauntTurn', kinds: ['hero'], fields: ['taunt'], on: (o) => o.taunt, ms: DETAIL_MS.heroTaunt },
  { turn: 'windfuryTurn', kinds: ['hero'], fields: ['windfury'], on: (o) => o.windfury, ms: DETAIL_MS.heroWindfury },
  { turn: 'lockTurn', kinds: ['secret'], fields: ['locked'], on: (o) => o.locked, ms: DETAIL_MS.lock },
];

/** The turns `tavern-tails.ts` starts by itself. */
const TAILS: readonly Turn[] = ['tierTurn', 'revealTurn', 'passTurn'];
const TURNS: ReadonlySet<string> = new Set([...LOOKS.map((l) => l.turn), ...TAILS]);

/** What goes on in the next step wherever it is played on, a tavern's too: a look's change or a battlecry's glow. */
export const isLook = (tr: Track): boolean => TURNS.has(tr.prop) || tr.prop === 'battlecry';

/** The longest a change plays, ms: how far back a step can have one to go on with. */
export const LOOK_MAX = Math.max(...LOOKS.flatMap((l) => [l.ms.on, l.ms.off]), DETAIL_MS.battlecry.off, DETAIL_MS.badge.on, DETAIL_MS.reveal.on, DETAIL_MS.pass.on);

/** They do not lengthen their step (`settle`). */
const LANE: Lane = 'look';

/** `turn` of the object `key` runs 0 -> 1 over `dur` from `at`; at rest until then, or going on with the change before. */
export function playTurn(b: Builder, key: string, turn: Turn, at: number, dur: number): void {
  const carried = [...b.carried].some((tr) => tr.key === key && tr.prop === turn);
  if (at > 0 && !carried) b.add(key, turn, 0, 0, 1, 1, 'step', LANE);
  b.add(key, turn, at, dur, 0, 1, 'linear', LANE);
}

/**
 * The changes of look of the step: for every object that stood there before and still does, each look that comes or goes
 * plays from the moment its own field switches in the tracks already made (call it after them). Not played: an object
 * new, leaving or of another kind (a card becoming a minion), one that dies of the step, and a bubble a hit broke (its
 * `shield` runs 1 -> 0 by itself). A look without a time of its own (0 ms) just switches.
 */
export function lookTurns(b: Builder): void {
  const first = new Map<string, Track>();
  for (const tr of b.tracks) {
    if (b.carried.has(tr)) continue;
    const id = `${tr.key}|${tr.prop}`;
    const was = first.get(id);
    if (!was || tr.start < was.start) first.set(id, tr);
  }
  const running = new Set([...b.carried].map((tr) => `${tr.key}|${tr.prop}`));
  for (const [key, z] of Object.entries(b.next.objects)) {
    const a = b.before(key);
    if (a?.kind !== z.kind || ((z.kind === 'minion' || z.kind === 'hero') && z.health <= 0)) continue;
    for (const { turn, kinds, fields, on, ms } of LOOKS) {
      const comes = on(z);
      if (!kinds.includes(z.kind) || on(a) === comes || b.has(key, turn)) continue;
      const switches = fields.map((f) => first.get(`${key}|${f}`)).filter((tr) => tr !== undefined);
      if (turn === 'shieldTurn') {
        const bubble = switches[0];
        if (bubble && bubble.lane !== 'stat') continue;
        // It grows or bursts by its own curve: the field only says when.
        if (bubble) Object.assign(bubble, { dur: 0, ease: 'step' });
      }
      const at = Math.max(0, ...switches.map((tr) => tr.start));
      const dur = comes ? ms.on : ms.off;
      if (dur === 0) {
        if (running.has(`${key}|${turn}`)) b.add(key, turn, at, 0, 1, 1, 'step', LANE);
        continue;
      }
      playTurn(b, key, turn, at, dur);
    }
  }
}

/**
 * The glow under a minion with a battlecry (`spell:std.battlecry`): Birth as it lands at `land`, 0.08 to 1; Action as it
 * cries at `cry`, back to 0. The caller knows whether it has one.
 */
export function battlecry(b: Builder, key: string, land: number, cry: number): void {
  const { on, off } = DETAIL_MS.battlecry;
  const out = Math.max(cry, land + on);
  b.add(key, 'battlecry', 0, 0, 0, 0, 'step', LANE);
  b.add(key, 'battlecry', land, on, 0.08, 1, 'inQuad', LANE);
  b.add(key, 'battlecry', out, off, 1, 0, 'outQuad', LANE);
}

// The gryphon in its nest on the tavern's tower (`STW_Gryphon_Animated` of `boards.standard`): `STW_Gryphon_Idle`, its
// FSM, plays one of three states of its Animator to the end, then another at random, for as long as the table stands.
// Clicks make it screech and snap: nobody clicks in a replay.

/** The node its Animator is on. */
export const GRYPHON = 'STW/Board_STW/STW_Gryphon_Animated';
/** Its clips in the pack's index; an older pack has none. */
export const GRYPHON_ANIMATOR = `boards.standard|${GRYPHON}`;

/** What it does, in the order of the FSM's transitions: the state's clip and the FSM's `Wait` after it is played (s). */
export const GRYPHON_ACTS = [
  { clip: 'Look 1', s: 9.633 },
  { clip: 'Clean 1', s: 2.667 },
  { clip: 'Tail 1', s: 3.3 },
] as const;

export interface GryphonMoment { clip: string; t: number }

/**
 * What it does at a time of the game (s). The client draws lots (`SendRandomEvent`); here the number of the act draws
 * them, so a moment of the game always has the same one. Every act is as likely (допущение: of the FSM's three weights
 * the pack keeps the last).
 */
export class GryphonActs {
  /** When each act starts (s), as far as it was asked; the last one is still to be drawn. */
  private readonly starts = [0];
  private readonly out: GryphonMoment = { clip: '', t: 0 };

  at(time: number): GryphonMoment {
    const s = this.starts;
    while ((s.at(-1) as number) <= time) s.push((s.at(-1) as number) + act(s.length - 1).s);
    let k = s.length - 2;
    while (k > 0 && (s[k] as number) > time) k--;
    this.out.clip = act(k).clip;
    this.out.t = Math.max(0, time - (s[k] as number));
    return this.out;
  }
}

/** The act number `k`. */
function act(k: number): (typeof GRYPHON_ACTS)[number] {
  let h = Math.imul(k + 1, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h ^= h >>> 13;
  return GRYPHON_ACTS[(h >>> 0) % GRYPHON_ACTS.length] as (typeof GRYPHON_ACTS)[number];
}

// The Deity's sigil (Hearthpulse P1c, docs/match-replay.md "The Deity's sigil"): the entity the game draws as the
// Deity's medallion by a hero, ours all game from turn 1 and the combat opponent's during a fight. The fold carries it
// as a card of the frames (side, `SECRET`, `BG_OldGod`, `SPELL`) without its tags; this reads its state per step from
// the changes.
import type { BgChange, BgStep, Phase } from './types.ts';

/** A sigil shown after a step. */
export interface BgSigil {
  /** The card's replay id. */
  id: number;
  /** Ours (`L`) or the combat opponent's (`O`). */
  side: 'L' | 'O';
  /** `BACON_EVOLUTION_CARD_ID`: the Deity it shows (dbf id), 0 when not written. */
  deityDbfId: number;
  /** `QUEST_PROGRESS`: the Aberrations dead in this combat. */
  progress: number;
  /** `QUEST_PROGRESS_TOTAL`: the count that awakens the Deity (4, 3 with some Deities). */
  total: number;
  /**
   * Dark: `EXHAUSTED` became 1 in a combat step (the Deity awoke) and has not gone back to 0. A 1 the file shows in a
   * step of the tavern is the game's flip at every tavern's `MAIN_READY`, undone at `MAIN_START_TRIGGERS`, and is left out.
   */
  exhausted: boolean;
  /** `TAG_SCRIPT_DATA_NUM_2` / `_3`: the Deity's Attack and Health as its text says. */
  attack: number;
  health: number;
}

/** The tag that makes a `SECRET` card of `L` or `O` the Deity's sigil (written first on its `E` line). */
export const SIGIL_TAG = 'BACON_DEITY_SIGIL';

interface State {
  side: 'L' | 'O';
  tags: Map<string, number>;
  exhausted: boolean;
}

function isSigil(c: Extract<BgChange, { kind: 'show' }>): c is typeof c & { side: 'L' | 'O' } {
  return (c.side === 'L' || c.side === 'O') && c.zone === 'SECRET' && c.tags[SIGIL_TAG] === 1;
}

function sigilOf(id: number, s: State): BgSigil {
  const tag = (name: string): number => s.tags.get(name) ?? 0;
  return {
    id, side: s.side, deityDbfId: tag('BACON_EVOLUTION_CARD_ID'), progress: tag('QUEST_PROGRESS'),
    total: tag('QUEST_PROGRESS_TOTAL'), exhausted: s.exhausted, attack: tag('TAG_SCRIPT_DATA_NUM_2'),
    health: tag('TAG_SCRIPT_DATA_NUM_3'),
  };
}

/**
 * Per step, the sigils shown after it (ours first, then by id): a `SECRET` card of `L` or `O` shown with
 * `BACON_DEITY_SIGIL=1`, its tags from its `E` and `V` lines, gone with its `X` (or `Y`; the opponent's at the latest
 * with the next `TurnStart`). A step that changes no sigil
 * shares the list of the step before it. A file without sigil lines (before Hearthpulse P1c, or a lobby whose Deity
 * has none) gives an empty list for every step.
 */
export function sigilsOf(steps: readonly BgStep[]): BgSigil[][] {
  const states = new Map<number, State>();
  const out: BgSigil[][] = [];
  let list: BgSigil[] = [];
  for (const step of steps) {
    const phase: Phase = step.frame.phase;
    let changed = false;
    // The opponent's sigil leaves with their table, at the next turn (the format's `O` cards; review P4l m2): one the
    // file never removes (`X`) does not stay on into the next combat as the next opponent's.
    if (step.frame.kind === 'TurnStart') {
      for (const [id, s] of states) if (s.side === 'O' && states.delete(id)) changed = true;
    }
    for (const c of step.changes) {
      switch (c.kind) {
        case 'show': {
          if (isSigil(c)) {
            const tags = new Map(Object.entries(c.tags));
            states.set(c.id, { side: c.side, tags, exhausted: phase === 'Combat' && (tags.get('EXHAUSTED') ?? 0) > 0 });
            changed = true;
          } else if (states.delete(c.id)) {
            changed = true;
          }
          break;
        }
        case 'tag': {
          const s = states.get(c.id);
          if (!s) break;
          s.tags.set(c.tag, c.value);
          if (c.tag === 'EXHAUSTED') {
            if (c.value === 0) s.exhausted = false;
            else if (phase === 'Combat') s.exhausted = true;
          }
          changed = true;
          break;
        }
        case 'leave':
        case 'die':
          if (states.delete(c.id)) changed = true;
          break;
        default:
          break;
      }
    }
    if (changed) {
      list = [...states].map(([id, s]) => sigilOf(id, s)).sort((a, b) => (a.side === b.side ? a.id - b.id : a.side === 'L' ? -1 : 1));
    }
    out.push(list);
  }
  return out;
}

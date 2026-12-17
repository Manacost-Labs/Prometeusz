// Which sounds a step plays and when (docs/scene.md "Sound"): its particle effects' own sounds at their start, the
// card's voice (play, attack, death), and the board's events no effect stands for (the turn's start, the refresh).
// Pure: the scene hands in the step's facts, the mixer plays the cues.

/** A card's sounds by what it does (its CardDef's Play, Attack and Death effects). */
export type CardSoundKind = 'play' | 'attack' | 'death';

/** A sound to play `at` ms (x1) into its step: an event of sounds.json, or a card's sound. */
export type Cue =
  | { readonly at: number; readonly event: string }
  | { readonly at: number; readonly card: string; readonly kind: CardSoundKind };

/** An effect of the step as the particles have it (`FxEvent`): its key, its object and that object's card. */
export interface FxCue {
  readonly effect: string;
  readonly start: number;
  readonly key: string;
  readonly cardId?: string | undefined;
}

/** What a step's sounds are made of. */
export interface StepFacts {
  readonly mode: 'bg' | 'cn';
  /** The step's kind (`StepKind`, `CnStepKind`). */
  readonly kind: string;
  /** Who acts: ours `L`, the opponent's `O` (Battlegrounds `B`: Bob's); null when not known. */
  readonly side: string | null;
  /** The card the step is about, its object's key on the table, and whether it is a hero. */
  readonly actor?: { readonly cardId: string; readonly key: string; readonly hero: boolean };
  readonly fx: readonly FxCue[];
}

/** Two cues of one sound closer than this (ms) play once (the frost on a row of minions). */
export const CUE_MERGE_MS = 40;

/** Effects whose object dies: the card's death sound plays with them. */
function isDeath(effect: string): boolean {
  return effect === 'death' || effect === 'std.weapon.death' || effect === 'std.location.death';
}

/** Events of a step's kind alone, at its start. */
const BG_KIND_EVENTS: Readonly<Record<string, readonly string[]>> = {
  TurnStart: ['turn.start'],
  CombatStart: ['combat.start'],
  Refresh: ['refresh'],
  HeroPower: ['hero.power'],
  Upgrade: ['upgrade'],
};
const CN_KIND_EVENTS: Readonly<Record<string, readonly string[]>> = {
  HeroPower: ['hero.power'],
  End: ['std.turn.end'],
};

/** The cues of a step, in time order. */
export function stepCues(s: StepFacts): Cue[] {
  const out: Cue[] = [];
  for (const e of s.fx) {
    out.push({ at: e.start, event: e.effect });
    if (isDeath(e.effect) && e.cardId) out.push({ at: e.start, card: e.cardId, kind: 'death' });
  }
  for (const event of (s.mode === 'bg' ? BG_KIND_EVENTS : CN_KIND_EVENTS)[s.kind] ?? []) out.push({ at: 0, event });
  // Our turn begins: the alert and the mana crystals (the opponent's turn is silent, as in the game).
  if (s.mode === 'cn' && s.kind === 'TurnStart' && s.side === 'L') out.push({ at: 0, event: 'std.turn.start' }, { at: 0, event: 'std.mana' });
  const actor = s.actor;
  if (actor?.cardId) {
    if (s.kind === 'Play') {
      // The voice as the card lands (its summon), else as it is played.
      const lands = s.fx.filter((e) => e.key === actor.key && e.effect.includes('summon')).map((e) => e.start);
      out.push({ at: lands.length > 0 ? Math.max(0, Math.min(...lands)) : 0, card: actor.cardId, kind: 'play' });
    }
    if (s.kind === 'Attack') {
      const lunge = actor.hero ? 'hero.attack' : s.side === 'O' || s.side === 'B' ? 'attack.opponent' : 'attack';
      out.push({ at: 0, event: lunge }, { at: 0, card: actor.cardId, kind: 'attack' });
    }
  }
  return merged(out.sort((a, b) => a.at - b.at));
}

function cueKey(c: Cue): string {
  return 'event' in c ? `e:${c.event}` : `c:${c.card}:${c.kind}`;
}

/** The same sound twice within `CUE_MERGE_MS` plays once. */
function merged(cues: Cue[]): Cue[] {
  const last = new Map<string, number>();
  return cues.filter((c) => {
    const key = cueKey(c);
    const before = last.get(key);
    if (before !== undefined && c.at - before < CUE_MERGE_MS) return false;
    last.set(key, c.at);
    return true;
  });
}

/**
 * Whether a shown step plays its sounds: only a step played right on from the one shown before it (Play, the next
 * step's key). A seek, a jump, a drag along the timeline or a step back is silent, so no burst of sounds comes.
 */
export class SoundGate {
  private last = -1;

  /** Called on every shown step; true when its sounds play. */
  next(step: number, played: boolean): boolean {
    const on = played && step === this.last + 1;
    this.last = step;
    return on;
  }
}

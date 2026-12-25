// Which sounds a step plays and when (docs/scene.md "Sound"): its particle effects' own sounds at their start, the
// card's voice (play, attack, death), the board's events no effect stands for (the turn's start, the refresh) and what
// the table itself does (`table.ts`).
// Pure: the scene hands in the step's facts, the mixer plays the cues. What the client plays against what plays here,
// event by event: docs/sound-fidelity.md.
import { FINISHER } from '../fx/finishers.ts';
import { CLIENT, PART, STARS_FSM, VIDEO } from '../timings.ts';

/** A card's sounds by what it does (its CardDef's Play, Attack and Death effects). */
export type CardSoundKind = 'play' | 'attack' | 'death';

/** Real time since an effect's start -> the effect's own time (s), as `FxEvent.warp`; never behind the real time. */
export type Warp = (t: number) => number;

/**
 * The sound of a state, not of a moment (the rope): it goes on while each next step played right on names it too, and
 * stops with the first that does not. `loop`: round and round, begun wherever the state is met; `start`: played once,
 * from here; `on`: one begun before plays on, none begins.
 */
export type Hold = 'loop' | 'start' | 'on';

/**
 * A sound to play `at` ms (x1) into its step: an event of sounds.json, or a card's sound. `warp`: the event is drawn
 * faster than the client's effect runs, and its sounds' delays (times of that effect) pass as fast.
 */
export type Cue =
  | { readonly at: number; readonly event: string; readonly warp?: Warp; readonly hold?: Hold }
  | { readonly at: number; readonly card: string; readonly kind: CardSoundKind };

/** An effect of the step as the particles have it (`FxEvent`): its key, its object and that object's card. */
export interface FxCue {
  readonly effect: string;
  /** The variant of its FSM that plays (`FxEvent.run`). */
  readonly run?: string | undefined;
  readonly start: number;
  readonly key: string;
  readonly cardId?: string | undefined;
  /** The clock the effect is drawn on (`FxEvent.warp`); absent: the sound's own knowledge of it (`drawnWarp`). */
  readonly warp?: Warp | undefined;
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
  /** What the table does in the step (`tableCues`). */
  readonly table?: readonly Cue[];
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
};
const CN_KIND_EVENTS: Readonly<Record<string, readonly string[]>> = {
  HeroPower: ['hero.power'],
};

/** Effects whose sounds have another name in the pack, or a run of theirs that has (none: it is silent). */
const EFFECT_EVENTS: Readonly<Record<string, readonly string[]>> = {
  'frozen:Death': ['frozen.break'],
  // The motes that fly off as a reborn is lost: the client's Death state has no sound, its Birth has.
  'reborn:Death': [],
  // Drawn along with `duo.portal.green`, which has the same two sounds of the portal's prefab.
  'duo.portal.vacuum': [],
  // A part of the coin's prefab, which the pack has no sound for.
  'coins.birth': [],
  'poison.bottle': ['venomous'],
  'std.mana.spawn': ['std.mana.add'],
  'std.mana.spawn:temp': ['std.mana.temp.add'],
  'std.secret.banner.wanderer': ['std.secret.banner.wanderer', 'std.secret.trigger.wanderer'],
};
const SECRET_BANNER = 'std.secret.banner.';

/** The events of sounds.json an effect plays. */
function effectEvents(e: FxCue): readonly string[] {
  const named = (e.run === undefined ? undefined : EFFECT_EVENTS[`${e.effect}:${e.run}`]) ?? EFFECT_EVENTS[e.effect];
  if (named) return named;
  // The secret itself bursts as its banner comes.
  return e.effect.startsWith(SECRET_BANNER) ? [e.effect, 'std.secret.trigger'] : [e.effect];
}

/** The client's times (s) of its effects' landings: a summon's dust and its drop sound, the refreshed row's. */
const SUMMON_LANDS = 0.983;
const ROW_FROM = 0.3;
const ROW_LANDS = 0.8;

/** An effect that lands at `lands` s of its own time is drawn landing after `ms`; from there both run alike. */
function landing(ms: number, lands: number, from = 0): Warp {
  const drawn = ms / 1000;
  return (t) => from + (t < drawn ? (t * lands) / drawn : t + lands - drawn);
}

const DROP = landing(CLIENT.spawn, SUMMON_LANDS);
const BG_PLAYED = landing(PART.playLand, SUMMON_LANDS);
const CN_PLAYED = landing(500, SUMMON_LANDS);
/** Bob's row comes in `VIDEO.rowIn`; `refresh` is the whole step (its row starts at 0.3 s), `refresh.in` the row alone. */
const ROW = landing(VIDEO.rowIn, ROW_LANDS);
const REFRESH = landing(VIDEO.rowIn, ROW_LANDS, ROW_FROM);

/** The end of round's stars: grown as the client's, then their hover until 1.9 s passes in `VIDEO.starsHover`. */
function stars(t: number): number {
  const grown = VIDEO.starsGrown / 1000, hover = VIDEO.starsHover / 1000, leave = STARS_FSM.leave / 1000;
  if (t < grown) return t;
  return t < grown + hover ? grown + ((t - grown) * (leave - grown)) / hover : t + leave - grown - hover;
}

/** The clock an effect is drawn on where the scene does not hand it in (`fx/track.ts`, `constructed/fx.ts`). */
function drawnWarp(s: StepFacts, e: FxCue): Warp | undefined {
  if (e.warp) return e.warp;
  if (e.effect === 'end.round.hero') return stars;
  if (e.effect === 'refresh.in') return ROW;
  if (e.effect !== 'summon' && e.effect !== 'summon.opponent' && e.effect !== 'summon.premium') return undefined;
  if (s.kind !== 'Play' || e.key !== s.actor?.key) return DROP;
  return s.mode === 'bg' ? BG_PLAYED : CN_PLAYED;
}

/** The cues of a step, in time order. */
export function stepCues(s: StepFacts): Cue[] {
  const out: Cue[] = [...(s.table ?? [])];
  for (const e of s.fx) {
    const warp = drawnWarp(s, e);
    for (const event of effectEvents(e)) out.push({ at: e.start, event, ...(warp ? { warp } : {}) });
    if (isDeath(e.effect) && e.cardId) out.push({ at: e.start, card: e.cardId, kind: 'death' });
  }
  for (const event of (s.mode === 'bg' ? BG_KIND_EVENTS : CN_KIND_EVENTS)[s.kind] ?? []) {
    // The refresh is heard once: as its new row comes in when that is drawn as an effect, else by the step's kind.
    if (event === 'refresh' && s.fx.some((e) => e.effect === 'refresh.in')) continue;
    out.push({ at: 0, event, ...(event === 'refresh' ? { warp: REFRESH } : {}) });
  }
  // The hero's throw that ends a combat is its attack (a finisher has its own sounds).
  if (s.kind === 'CombatEnd' && !s.fx.some((e) => e.effect.startsWith(FINISHER))) {
    const hit = s.fx.find((e) => e.effect.startsWith('hero.impact'));
    if (hit) out.push({ at: Math.max(0, hit.start - PART.heroImpact), event: 'hero.attack' });
  }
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

// The cards that trigger in a Constructed step (`trigger` of its changes, a file with `clientFields`): each shows its star
// (`FX_StarBurst` of `Card_Play_Ally_Trigger_Quick`), then does what the changes after it say. The client waits 0.2 s
// between the two. A step without such changes keeps every time it had.
import type { CnChange, CnReplay, CnStep } from '@hearthpulse/hpr';
import type { Place } from '../fx/world.ts';
import type { Obj, SceneState } from '../model.ts';
import { CN_MS } from './times.ts';

export const TRIGGER_MS = {
  /** `Wait` of the spell's Action state: the star's lead over what the card does. */
  lead: 200,
  /** From a blow to the star of a card that answers it (калибровка: the blow's number is up). */
  answer: 250,
} as const;
/** A chain of answers longer than this goes on in its last wave: the step is not drawn out (калибровка). */
const WAVES = 3;

/**
 * The effect a keyword has on a minion (`spellTable`). The others here have spells of their own, not this star: a
 * deathrattle's skull and a secret's banner are drawn by `fx.ts`, a Spellburst's and a Frenzy's crack by the minion; a
 * lifesteal's, an Inspire's, an Avenge's and a Rally's particles are not in the pack.
 */
const OWN: Readonly<Record<string, string | null>> = {
  DEATHRATTLE: null, SECRET: null, SPELLBURST: null, FRENZY: null, LIFESTEAL: null, INSPIRE: null, AVENGE: null, RALLY: null,
  POISONOUS: 'poisonous', VENOMOUS: null,
};

/** The effect of a trigger, null for one that has none here. */
export function triggerEffect(keyword: string): string | null {
  const own = OWN[keyword];
  return own === undefined ? 'trigger' : own;
}

/** The effects the triggers of the replay play. */
export function triggerEffects(replay: Pick<CnReplay, 'steps'>): Set<string> {
  const out = new Set<string>();
  for (const { changes } of replay.steps) for (const c of changes) {
    const effect = c.kind === 'trigger' ? triggerEffect(c.keyword) : null;
    if (effect) out.add(effect);
  }
  return out;
}

/**
 * Where the spells' roots stand on their minion (`transforms` of particles.json, which gives the particles from the root):
 * both stars burst at the badge under the portrait, over the frame.
 */
export const STAR_ROOT: Readonly<Record<string, readonly [number, number, number]>> = {
  trigger: [0.041224, 0.25263, -0.935213], poisonous: [-0.483978, 0.095947, 0],
};

/** The place of a star on its minion. */
export function starPlace(effect: string, o: Pick<Obj, 'x' | 'y' | 'z' | 'lift' | 'scale'>): Place {
  const [x, y, z] = STAR_ROOT[effect] ?? [0, 0, 0];
  return { at: [o.x + x * o.scale, o.y + o.lift + y * o.scale, o.z + z * o.scale], yaw: 0, scale: o.scale };
}

export interface Star { key: string; effect: string; at: number }

export interface Triggers {
  /** The step's own blow: later than it was only for a card just landed whose star goes first. */
  at: number;
  stars: Star[];
  /** When a card's health or shield changes, if not with the step's own blow. */
  when: ReadonlyMap<string, number>;
  /** The earliest the summoned and drawn cards and the buffs may come: after the star of what gave them. */
  summon: number;
  draw: number;
  rest: number;
}

/**
 * The step's triggers in the order of its changes: `at` its own blow, `landed` when the card played is on the table,
 * `felt` the cards that lose health or a shield. A star before the first blow leads it by `TRIGGER_MS.lead` (an attack's
 * shows as the attacker rises); one after a blow answers it, and its own blows come after it. Cards that
 * trigger with no blow between them shine together (допущение: the client plays them one by one).
 */
export function triggerPlan(step: CnStep, prev: SceneState, next: SceneState, at: number, landed: number | null, felt: ReadonlySet<string>): Triggers {
  const plan: Triggers = { at, stars: [], when: new Map(), summon: 0, draw: 0, rest: 0 };
  if (next.board !== 'standard' || step.frame.kind === 'Start' || step.frame.kind === 'Mulligan') return plan;
  const starOf = (c: CnChange): Omit<Star, 'at'> | null => {
    const effect = c.kind === 'trigger' ? triggerEffect(c.keyword) : null;
    if (c.kind !== 'trigger' || !effect) return null;
    const key = `c${String(c.id)}`;
    const o: Obj | undefined = prev.objects[key] ?? next.objects[key];
    return o?.kind === 'minion' || next.objects[key]?.kind === 'minion' ? { key, effect } : null;
  };
  const blow = (c: CnChange): string | null => {
    const key = c.kind === 'tag' && (c.tag === 'DAMAGE' || c.tag === 'ARMOR' || c.tag === 'DIVINE_SHIELD') ? `c${String(c.id)}` : null;
    return key && felt.has(key) ? key : null;
  };
  const { changes } = step;
  const first = changes.findIndex((c) => starOf(c) !== null);
  if (first < 0) return plan;
  const struck = changes.findIndex((c) => blow(c) !== null);
  let star = step.frame.kind === 'Attack' ? 0 : struck < 0 ? at : Math.max(landed ?? 0, at - TRIGGER_MS.lead);
  if (struck > first) plan.at = Math.max(at, star + TRIGGER_MS.lead);
  const when = new Map<string, number>();
  /** The last blow, whether something died of it, whether a star has shown since. */
  let last: number | null = null;
  let died = false, answered = false;
  let waves = 0;
  const after = (): number => (plan.stars.length > 0 ? star + TRIGGER_MS.lead : 0);
  let summoned = false, drawn = false;
  for (const c of changes) {
    const s = starOf(c);
    const key = blow(c);
    if (s) {
      if (last !== null && !answered && waves < WAVES) {
        star = last + (died ? CN_MS.deathAfter : TRIGGER_MS.answer);
        waves++;
      }
      answered = true;
      if (!plan.stars.some((x) => x.key === s.key && x.at === star)) plan.stars.push({ ...s, at: star });
    } else if (key) {
      const t: number = last === null ? plan.at : answered ? Math.max(last, after()) : last;
      if (!when.has(key)) when.set(key, t);
      last = t;
      if (answered) died = false;
      answered = false;
    } else if (c.kind === 'tag' && c.tag === 'DAMAGE') {
      const id = `c${String(c.id)}`;
      if (!when.has(id)) when.set(id, Math.max(plan.at, after()));
    } else if (c.kind === 'die') {
      died ||= last !== null;
    } else if (c.kind === 'show' && !(`c${String(c.id)}` in prev.objects)) {
      if (c.zone === 'PLAY' && !summoned) {
        summoned = true;
        plan.summon = after();
      } else if (c.zone === 'HAND' && !drawn) {
        drawn = true;
        plan.draw = after();
      }
    }
  }
  plan.when = when;
  plan.rest = after();
  return plan;
}

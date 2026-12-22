// Events of what a card is or stops being in a Battlegrounds step (docs/fidelity.md session 5): the lights of a card in and
// out of the hand, the ice and the reborn's motes as they break, the windfury reminder, the arrow over the last card of a
// triple. `track.ts` adds them to the step's lane.
import type { BgStep } from '@hearthpulse/hpr';
import type { Timeline } from '../choreo.ts';
import type { Obj, SceneState } from '../model.ts';
import { PLAY_OUT } from '../moves.ts';
import { secondAttack } from '../snapshot.ts';
import { PART, SPAWN_IN } from '../timings.ts';
import type { Motion } from './emit.ts';
import type { FxEvent } from './track.ts';
import type { Place } from './world.ts';

/** What `track.ts` hands over: how an event is added, where an object's effect plays and the path of an object. */
export interface Lane {
  add(effect: string, key: string, start: number, place: Place, extra?: Partial<Pick<FxEvent, 'run' | 'motion' | 'meshMotion'>>): void;
  place(o: Obj, yaw?: number): Place;
  path(key: string, start: number): Motion;
}

/** The run of an effect's stop event (`def.ts` `stopRun`). */
const DEATH = { run: 'Death' } as const;

/**
 * The offers of Bob's that would complete a triple: we hold two plain copies, on the table or in the hand. The effect
 * (`Card_Play_Ally_Bacon_LastofaTriple`, type 158) is in the pack, when it shows is the client's code: this rule reads its name.
 */
export function lastOfTriple(state: SceneState): Set<string> {
  const held = new Map<string, number>();
  for (const o of Object.values(state.objects)) {
    if (o.side === 'L' && !o.golden && (o.kind === 'minion' || o.kind === 'hand')) held.set(o.cardId, (held.get(o.cardId) ?? 0) + 1);
  }
  return new Set(Object.values(state.objects)
    .filter((o) => o.side === 'B' && o.kind === 'minion' && !o.golden && (held.get(o.cardId) ?? 0) >= 2).map((o) => o.key));
}

export function stateEvents(tl: Timeline, step: BgStep, lane: Lane): void {
  const { prev, next } = tl;
  const kind = step.frame.kind;
  const actor = step.frame.actor ? `c${String(step.frame.actor.id)}` : null;
  const start = (key: string, prop: string): number => tl.tracks.find((tr) => tr.key === key && tr.prop === prop)?.start ?? 0;

  // The hand's lights (`ScryLines`, `FX_BlueRays`): a minion played as the card shoots up over its slot; a card that comes
  // into the hand as it shows. A bought one flies in without them (what the client plays there needs a recording), a golden
  // one has its triple's.
  for (const z of Object.values(next.objects)) {
    const a = prev.objects[z.key];
    if (kind === 'Play' && z.key === actor && a?.kind === 'hand' && z.kind === 'minion') lane.add('hand.summon.out.tier', z.key, PLAY_OUT.at, lane.place(z));
    if (z.kind !== 'hand' || a || z.golden || (z.key === actor && (kind === 'Buy' || kind === 'Receive' || kind === 'Play'))) continue;
    const shows = tl.tracks.filter((tr) => tr.key === z.key && tr.prop === 'alpha' && tr.to === 1);
    if (shows.length > 0) lane.add('hand.summon.tier', z.key, Math.min(...shows.map((tr) => tr.start)), lane.place(z, z.rot));
  }

  // The ice breaks and the reborn's motes fly off as the card loses them where it stands; not as the table turns.
  if (kind !== 'TurnStart' && kind !== 'CombatStart') {
    for (const [key, a] of Object.entries(prev.objects)) {
      const z = next.objects[key];
      if (!z || a.kind !== 'minion') continue;
      if (a.frozen && !z.frozen) lane.add('frozen', key, start(key, 'frozen'), lane.place(a), DEATH);
      if (a.reborn && !z.reborn && z.kind === 'minion') lane.add('reborn', key, start(key, 'reborn'), lane.place(z), DEATH);
    }
  }

  // A windfury minion attacks again: its curls as it rises, riding on it. The pack times the client's reminder 1.2 s after
  // an attack (`attack.windfuryReminderWait`), longer than a combat step leaves: the moment needs a recording.
  const a = actor ? prev.objects[actor] : undefined;
  if (kind === 'Attack' && actor && a?.kind === 'minion' && secondAttack(step)) {
    const path = lane.path(actor, 0);
    lane.add('windfury.burst', actor, 0, lane.place(a), { motion: () => path, meshMotion: path });
  }

  // The arrow over the last card of a triple: once it stands in Bob's row, again wherever the row moved it.
  const were = lastOfTriple(prev);
  for (const key of lastOfTriple(next)) {
    const z = next.objects[key] as Obj;
    const o = prev.objects[key];
    if (o && were.has(key) && Math.abs(o.x - z.x) < 0.01) continue;
    lane.add('triple.last', key, o ? PART.shift : start(key, 'alpha') + SPAWN_IN.land, lane.place(z));
  }
}

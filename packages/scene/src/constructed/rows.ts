// A row while a card just played stands in it beside the ones that die of it (`choreo.ts`): the client takes the dead out
// of the row only once they are gone, so until then each has a place of its own.
import { FRIENDLY_PLAY, OPPOSING_PLAY, slotPosition } from '../layout.ts';
import type { Obj, SceneState } from '../model.ts';

const inRow = (o: Obj): boolean => o.kind === 'minion' || o.kind === 'location';

/**
 * The x of every card of the row `actor` comes to, those dying in the step (`dying`) among them; empty when none of that
 * row dies. The card stands right of the neighbour it keeps (допущение: the file has the row without the dead alone).
 */
export function crowdedRow(prev: SceneState, next: SceneState, actor: string, dying: ReadonlySet<string>): Map<string, number> {
  const out = new Map<string, number>();
  const card = next.objects[actor];
  if (!card || !inRow(card) || (prev.objects[actor] && inRow(prev.objects[actor]))) return out;
  const row = (s: SceneState): Obj[] => Object.values(s.objects).filter((o) => inRow(o) && o.side === card.side).sort((a, b) => a.x - b.x);
  const stood = row(prev).filter((o) => o.key in next.objects || dying.has(o.key)).map((o) => o.key);
  if (stood.every((key) => key in next.objects)) return out;
  const left = row(next).filter((o) => o.x < card.x && stood.includes(o.key)).at(-1);
  stood.splice(left ? stood.indexOf(left.key) + 1 : 0, 0, actor);
  stood.forEach((key, i) => out.set(key, slotPosition(card.side === 'O' ? OPPOSING_PLAY : FRIENDLY_PLAY, i, stood.length)[0]));
  return out;
}

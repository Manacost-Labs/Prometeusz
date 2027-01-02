// What a minion of either game shows at rest because its card has a keyword, not a tag of the file: the badge under it and
// the glow of an aura. The client's FSMs say that these stand (docs/scene.md "The marks of a minion"); a keyword whose mark
// waits for something the file does not tell is not drawn.
import type { BgReplay } from '@hearthpulse/hpr';
import type { Standing } from './fx/standing.ts';
import { FRIENDLY_PLAY } from './layout.ts';
import type { Obj } from './model.ts';
import type { FrameContext } from './snapshot.ts';

/** The badges besides the poison, the bolt and the lifesteal: templates of the same names (`render/section.ts`). */
export type Badge = 'avenge' | 'rally' | 'inspire';

const BADGES: readonly (readonly [string, Badge])[] = [['AVENGE', 'avenge'], ['BACON_RALLY', 'rally'], ['INSPIRE', 'inspire']];

/** The badge of a card by its mechanics; of two the first here (допущение: which wins is the client's code). */
export const badgeOf = (mechanics: readonly string[] | undefined): Badge | '' => BADGES.find(([m]) => mechanics?.includes(m))?.[1] ?? '';

/** All that can stand in the badge's place, the first wins (допущение as above); one at a time. */
export const AT_BADGE = ['poison', 'venom', 'avenge', 'rally', 'inspire', 'trigger', 'lifesteal'] as const;

/** Which of them a minion shows, of those that `has`: a pack without a keyword's own badge shows what stands there otherwise. */
export function shownBadge(o: Pick<Obj, 'poisonous' | 'venomous' | 'badge' | 'trigger' | 'lifesteal'>, has: (t: (typeof AT_BADGE)[number]) => boolean): (typeof AT_BADGE)[number] | '' {
  if (o.poisonous) return 'poison';
  if (o.venomous) return 'venom';
  if (o.badge && has(o.badge)) return o.badge;
  return o.trigger ? 'trigger' : o.lifesteal ? 'lifesteal' : '';
}

/** The glow under a minion with an aura: a flash of its emitter every 4 s. */
export const AURA = 'aura';
/** A whole number of the flashes, so that none comes early. */
const AURA_PERIOD = 28;

/** A card of either game's frame. */
interface OnTable { readonly id: number; readonly type: string; readonly zone: string; readonly dying: boolean }

/** The minions (or the cards of `type`) on the table of which `has` is true, each from the step it comes in with it to the step it is without. */
export function stints<C extends OnTable>(
  steps: readonly { readonly frame: { readonly cards: readonly C[] } }[], has: (c: C, step: number) => boolean, type = 'MINION',
): { id: number; from: number; to: number | null }[] {
  const out: { id: number; from: number; to: number | null }[] = [];
  const on = new Map<number, number>();
  steps.forEach(({ frame }, i) => {
    const now = new Set(frame.cards.filter((c) => c.type === type && c.zone === 'PLAY' && !c.dying && has(c, i)).map((c) => c.id));
    for (const [id, from] of on) if (!now.has(id)) {
      out.push({ id, from, to: i });
      on.delete(id);
    }
    for (const id of now) if (!on.has(id)) on.set(id, i);
  });
  for (const [id, from] of on) out.push({ id, from, to: null });
  return out;
}

/** An effect round a minion for its stint, at the size of the table's rows: the minion's own moves as it lands. */
export const onMinion = (effect: string, seed: number, { id, from, to }: { id: number; from: number; to: number | null }): Standing =>
  ({ effect, seed: seed + id * 101 + from, hero: null, key: `c${String(id)}`, kind: 'minion', scale: FRIENDLY_PLAY.scale, from, to });

/** The glow of every minion with an aura. */
export const auraStanding = <C extends OnTable>(steps: Parameters<typeof stints<C>>[0], has: (c: C, step: number) => boolean): Standing[] =>
  stints(steps, has).map((s) => ({ ...onMinion(AURA, 75, s), period: AURA_PERIOD }));

/** A Battlegrounds game's, by the card data: Bob's offers have it as ours do. */
export const bgAuras = (steps: BgReplay['steps'], contexts: readonly FrameContext[]): Standing[] =>
  auraStanding(steps, (c, i) => contexts[i]?.cards?.[c.cardId]?.mechanics.includes('AURA') ?? false);

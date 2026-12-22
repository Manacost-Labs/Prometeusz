// The bolt under a minion that triggers (`spells.trigger`, `Card_Play_Ally_Trigger_Quick`: its FSM shows `TriggerModel` at
// its birth and leaves it on; row 25).
import { describe, expect, it } from 'vitest';
import type { Obj } from '../src/model.ts';
import { templatesOf } from '../src/render/needs.ts';
import { blank } from '../src/snapshot.ts';
import { CARDS, game } from './cn-game.ts';

const minion = (o: Partial<Obj>): Obj => ({ ...blank('m', 'minion', [0, 0, 0], 1), cardId: 'X', ...o });

describe('the bolt of a minion that triggers', () => {
  const cards = { ...CARDS, TRIGGERS: { type: 'MINION', mechanics: ['TRIGGER_VISUAL', 'DEATHRATTLE'] } };
  const at = (tags: string): Obj | undefined => {
    const { s, replay } = game(['S MAIN_READY', `E 10 L PLAY 1 TRIGGERS MINION ATK=1 COST=1 HEALTH=1${tags}`, 'E 11 L PLAY 2 MINION_1 MINION ATK=1 COST=1 HEALTH=1', 'T 2 O 30', 'S MAIN_READY'], cards);
    const last = s.snapshot(replay.steps.length - 1).objects;
    expect(last.c11?.trigger).toBe(false);
    return last.c10;
  };

  it("is there by the card's `TRIGGER_VISUAL`, and goes with a silence, as its skull does", () => {
    expect(at('')).toMatchObject({ trigger: true, deathrattle: true });
    expect(at(' SILENCED=1')).toMatchObject({ trigger: false, deathrattle: false });
  });

  it('gives way to poison and venom, and lifesteal to it: one badge at the place', () => {
    const badges = (o: Partial<Obj>): string[] => templatesOf(minion(o)).filter((t) => ['trigger', 'poison', 'venom', 'lifesteal'].includes(t));
    expect(badges({ trigger: true })).toEqual(['trigger']);
    expect(badges({ trigger: true, lifesteal: true })).toEqual(['trigger']);
    expect(badges({ trigger: true, poisonous: true })).toEqual(['poison']);
    expect(badges({ trigger: true, venomous: true })).toEqual(['venom']);
    expect(badges({ trigger: false, lifesteal: true })).toEqual(['lifesteal']);
  });
});

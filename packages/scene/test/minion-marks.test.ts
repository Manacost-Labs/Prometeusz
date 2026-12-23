// The marks a minion has at rest by its card's keyword (row 60): the badges of Avenge, Rally and Inspire, the glow of an aura.
import type { BgReplay } from '@hearthpulse/hpr';
import { describe, expect, it } from 'vitest';
import { standingEffects, standingFx } from '../src/constructed/standing.ts';
import { stdLook } from '../src/constructed/standard.ts';
import { badgeOf, bgAuras, shownBadge } from '../src/minion-marks.ts';
import type { Obj } from '../src/model.ts';
import { templatesOf } from '../src/render/needs.ts';
import { blank, cardObj, type FrameContext } from '../src/snapshot.ts';
import { CARDS, game } from './cn-game.ts';

const minion = (o: Partial<Obj>): Obj => ({ ...blank('m', 'minion', [0, 0, 0], 1), cardId: 'X', ...o });
const TURN = ['S MAIN_READY', 'T 2 O 1', 'S MAIN_READY'];

describe('the badge of a keyword', () => {
  it('is of the three whose FSM leaves it on; what only flashes or waits has none', () => {
    expect(['AVENGE', 'BACON_RALLY', 'INSPIRE'].map((m) => badgeOf(['TAUNT', m]))).toEqual(['avenge', 'rally', 'inspire']);
    for (const m of ['CHARGE', 'RUSH', 'MAGNETIC', 'TITAN', 'AURA']) expect(badgeOf([m])).toBe('');
    expect(badgeOf(undefined)).toBe('');
  });

  it('comes from the card in both games and goes with a silence', () => {
    const info = { attack: 1, health: 1, golden: null, mechanics: ['BACON_RALLY'] };
    const card = { id: 1, cardId: 'R', side: 'L', type: 'MINION', attack: 1, health: 1, armor: 0 } as Parameters<typeof cardObj>[0];
    expect(cardObj(card, 'minion', [0, 0, 0], 1, { R: info }).badge).toBe('rally');
    const at = (tags: string): Obj | undefined => {
      const { s, replay } = game([`E 10 L PLAY 1 INSPIRES MINION ATK=1 HEALTH=1${tags}`, ...TURN], { ...CARDS, INSPIRES: { type: 'MINION', mechanics: ['INSPIRE'] } });
      return s.snapshot(replay.steps.length - 1).objects.c10;
    };
    expect(at('')?.badge).toBe('inspire');
    expect(at(' SILENCED=1')?.badge).toBe('');
  });

  it("gives way to poison and venom, and asks for the bolt behind it: an older pack has nothing else", () => {
    const badges = (o: Partial<Obj>): string[] => templatesOf(minion(o)).filter((t) => ['avenge', 'rally', 'trigger', 'poison', 'venom', 'lifesteal'].includes(t));
    expect(badges({ badge: 'avenge' })).toEqual(['avenge']);
    expect(badges({ badge: 'rally', trigger: true })).toEqual(['rally', 'trigger']);
    expect(badges({ badge: 'rally', venomous: true })).toEqual(['venom']);
    expect(badges({ badge: 'avenge', poisonous: true })).toEqual(['poison']);
  });
});

describe('one badge at the place, one order', () => {
  const all = (): boolean => true;
  const none = { poisonous: false, venomous: false, badge: '', trigger: false, lifesteal: false } as const;

  it("poison, venom, the keyword's own, the bolt, the heart", () => {
    const rows = [{ poisonous: true }, { venomous: true }, { badge: 'inspire' }, { trigger: true }, { lifesteal: true }] as const;
    const want = ['poison', 'venom', 'inspire', 'trigger', 'lifesteal'];
    rows.forEach((_, i) => { expect(shownBadge(Object.assign({ ...none }, ...rows.slice(i)) as typeof none, all)).toBe(want[i]); });
    expect(shownBadge(none, all)).toBe('');
    expect(shownBadge({ ...none, badge: 'avenge', trigger: true }, all)).toBe('avenge');
    expect(shownBadge({ ...none, badge: 'rally', lifesteal: true }, all)).toBe('rally');
  });

  it("a pack without the keyword's badge shows the one behind it, and the scene asks for both", () => {
    const old = (t: string): boolean => !['avenge', 'rally', 'inspire'].includes(t);
    expect(shownBadge({ ...none, badge: 'avenge', trigger: true }, old)).toBe('trigger');
    expect(shownBadge({ ...none, badge: 'inspire', lifesteal: true }, old)).toBe('lifesteal');
    expect(shownBadge({ ...none, badge: 'inspire' }, old)).toBe('');
    expect(templatesOf(minion({ badge: 'inspire', lifesteal: true }))).toEqual(expect.arrayContaining(['inspire', 'lifesteal']));
  });
});

describe('the glow of an aura', () => {
  const std = stdLook({ ...CARDS, MINION_1: { type: 'MINION', mechanics: ['AURA'] } });
  const glows = (lines: string[]): unknown[] => standingFx(game([...lines, ...TURN]).replay, std).filter((s) => s.effect === 'aura').map((s) => [s.key, s.from, s.to]);

  it('stands while its minion is on the table with a voice, by whole flashes', () => {
    expect(glows(['E 10 L PLAY 1 MINION_1 MINION ATK=1 HEALTH=2'])).toEqual([['c10', 0, null]]);
    for (const no of ['E 10 L HAND 1 MINION_1 MINION HEALTH=2', 'E 10 L PLAY 1 MINION_1 MINION HEALTH=2 SILENCED=1', 'E 10 L PLAY 1 MINION_1 MINION HEALTH=2 DORMANT=1']) {
      expect(glows([no])).toEqual([]);
    }
    const { replay } = game(['E 10 L PLAY 1 MINION_1 MINION ATK=1 HEALTH=2', ...TURN]);
    expect((standingFx(replay, std).find((s) => s.effect === 'aura')?.period ?? 0) % 4).toBe(0);
    expect(standingEffects(replay, std)).toContain('aura');
    expect(standingEffects(replay, stdLook(CARDS))).not.toContain('aura');
  });

  it('is of a Battlegrounds minion by its card too, from its step to its death', () => {
    const card = (id: number, over: object = {}): object => ({ id, cardId: 'A', type: 'MINION', zone: 'PLAY', dying: false, ...over });
    const steps = [[card(1), card(2, { cardId: 'B' })], [card(1), card(3)], [card(1, { dying: true }), card(3)]].map((cards) => ({ frame: { cards } })) as unknown as BgReplay['steps'];
    const info = { attack: 1, health: 1, golden: null, mechanics: ['AURA'] };
    const contexts = steps.map((): FrameContext => ({ heroPowerUsed: false, cards: { A: info } }));
    expect(bgAuras(steps, contexts).map((s) => [s.key, s.from, s.to])).toEqual([['c1', 0, 2], ['c3', 1, null]]);
    expect(bgAuras(steps, steps.map((): FrameContext => ({ heroPowerUsed: false })))).toEqual([]);
  });
});

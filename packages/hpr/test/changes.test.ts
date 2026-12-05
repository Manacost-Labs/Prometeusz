// AC4: a step's changes are the lines applied after the frame before it and up to its own, in file order.
import { describe, expect, it } from 'vitest';
import { parseHpr } from '../src/index.ts';
import type { BgCard, BgChange, BgLeader, BgStep } from '../src/index.ts';
import { fixture, games, replayOf } from './fixtures.ts';
import { longReplay } from './gen-long.ts';

const tag = (id: number, name: string, value: number): BgChange => ({ kind: 'tag', id, tag: name, value });

describe('battlegrounds-5th', () => {
  const steps = replayOf(parseHpr(fixture('battlegrounds-5th.web.hpr'))).steps;

  it('the attack holds the damage of both cards in file order', () => {
    const attack = steps.find(s => s.frame.kind === 'Attack' && s.frame.actor?.id === 6 && s.frame.target?.id === 8);

    expect(attack?.changes).toStrictEqual([tag(8, 'DAMAGE', 2), tag(6, 'DAMAGE', 1)]);
  });

  it('the first deaths step holds the death', () => {
    expect(steps.find(s => s.frame.kind === 'Deaths')?.changes).toStrictEqual([{ kind: 'die', id: 8 }]);
  });

  it('the end of a combat holds nothing: its boards are those the fight left', () => {
    const ends = steps.filter(s => s.frame.kind === 'CombatEnd');

    expect(ends).toHaveLength(2);
    expect(ends.map(s => s.changes)).toStrictEqual([[], []]);
  });

  it('the clean-up after a combat opens the next tavern', () => {
    const tavern = steps.find(s => s.frame.kind === 'TurnStart' && s.frame.turn === 2);

    expect(tavern?.changes).toStrictEqual([
      tag(7, 'DAMAGE', 5),
      { kind: 'leave', id: 7 },
      { kind: 'player', tag: 'RESOURCES', value: 4 },
      { kind: 'player', tag: 'RESOURCES_USED', value: 0 },
      { kind: 'show', id: 10, side: 'B', zone: 'PLAY', position: 1, cardId: 'BG21_001', type: 'MINION',
        tags: { ATK: 3, HEALTH: 3, TECH_LEVEL: 2 } },
    ]);
  });

  it('the first step holds what was shown before the first tavern', () => {
    expect(steps[0]?.changes).toStrictEqual([
      { kind: 'show', id: 1, side: 'L', zone: 'PLAY', position: 0, cardId: 'TB_BaconShop_HERO_50', type: 'HERO',
        tags: { HEALTH: 30 } },
      { kind: 'show', id: 2, side: 'L', zone: 'PLAY', position: 0, cardId: 'TB_BaconShop_HP_050', type: 'HERO_POWER',
        tags: {} },
      { kind: 'leader', slot: 1, heroCardId: 'TB_BaconShop_HERO_50', place: 1, health: 30, armor: 0, tier: 0,
        local: true },
      { kind: 'leader', slot: 4, heroCardId: 'BG20_HERO_102', place: 2, health: 30, armor: 0, tier: 2, local: false },
    ]);
  });
});

describe('choices are steps, not changes', () => {
  const steps = replayOf(parseHpr(fixture('battlegrounds-steps.web.hpr'))).steps;

  it('the hero choice is the first step, with its pick', () => {
    expect(steps[0]?.frame).toMatchObject({ index: 0, phase: 'Start', kind: 'Choice' });
    expect(steps[0]?.frame.choice).toStrictEqual({
      kind: 'HERO', options: ['BG22_HERO_305', 'TB_BaconShop_HERO_01'], picked: ['TB_BaconShop_HERO_01'],
    });
    expect(steps[0]?.changes.map(c => c.kind)).toEqual(['show', 'show', 'leader', 'leader', 'leader']);
  });

  it('a Discover names its source and holds no change of its own', () => {
    const discover = steps.find(s => s.frame.choice?.kind === 'DISCOVER');

    expect(discover?.frame.choice).toStrictEqual({
      kind: 'DISCOVER', sourceCardId: 'BG33_101', options: ['BG25_001', 'BG29_611', 'BG32_330'], picked: ['BG29_611'],
    });
    expect(discover?.changes).toStrictEqual([]);
  });

  it('a pick after the choice\'s step closed goes to that step', () => {
    const text = ['HPR4', '{"kind":"battlegrounds","events":6}', 'E 1 L PLAY 0 TB_BaconShop_HERO_01 HERO HEALTH=30',
      'T 1 0', 'C TRINKET - BG30_MagicItem_1,BG30_MagicItem_2', 'M BUY -', 'c BG30_MagicItem_2', 'F 1 0', ''].join('\n');
    const late = replayOf(parseHpr(text)).steps;

    expect(late.map(s => s.frame.kind)).toEqual(['Start', 'TurnStart', 'Choice', 'Buy', 'CombatStart']);
    expect(late[2]?.frame.choice).toStrictEqual({
      kind: 'TRINKET', options: ['BG30_MagicItem_1', 'BG30_MagicItem_2'], picked: ['BG30_MagicItem_2'],
    });
    expect(late.flatMap(s => s.changes).map(c => c.kind)).toEqual(['show']);
  });
});

/** What a player that only applies the changes holds: each frame must follow from the one before and its changes. */
describe('the changes rebuild every frame', () => {
  it.each(games)('%s', game => {
    expectRebuilt(replayOf(parseHpr(fixture(`${game}.web.hpr`))).steps);
  });

  it('a long generated game', () => {
    const steps = replayOf(parseHpr(longReplay(fixture('battlegrounds-5th.web.hpr'), 300))).steps;

    expect(steps.length).toBeGreaterThanOrEqual(300);
    expectRebuilt(steps);
  });
});

interface Shown { id: number; side: string; zone: string; position: number; cardId: string; type: string;
  tags: Map<string, number>; dying: boolean }

function expectRebuilt(steps: BgStep[]): void {
  const cards = new Map<number, Shown>();
  const player = new Map<string, number>();
  const leaders = new Map<number, Omit<BgLeader, 'dead'>>();
  for (const { frame, changes } of steps) {
    for (const change of changes) {
      switch (change.kind) {
        case 'show': {
          const { kind, tags, ...card } = change;
          cards.set(card.id, { ...card, tags: new Map(Object.entries(tags)), dying: cards.get(card.id)?.dying ?? false });
          break;
        }
        case 'leave': cards.delete(change.id); break;
        case 'die': cardOf(cards, change.id).dying = true; break;
        case 'move': cardOf(cards, change.id).position = change.position; break;
        case 'tag': cardOf(cards, change.id).tags.set(change.tag, change.value); break;
        case 'player': player.set(change.tag, change.value); break;
        case 'leader': {
          const { kind, ...row } = change;
          leaders.set(row.slot, row);
          break;
        }
        case 'beat': break;
      }
    }

    const value = (name: string): number => player.get(name) ?? 0;
    expect({
      index: frame.index,
      cards: [...cards.values()].map(view).sort((a, b) => ordinal(a.side, b.side) || ordinal(a.zone, b.zone)
        || a.position - b.position || a.id - b.id),
      gold: Math.max(0, value('RESOURCES') + value('TEMP_RESOURCES') - value('RESOURCES_USED')),
      maxGold: value('RESOURCES'),
      tier: value('PLAYER_TECH_LEVEL'),
      leaderboard: [...leaders.values()].sort((a, b) => a.slot - b.slot),
    }).toStrictEqual({
      index: frame.index,
      cards: frame.cards.map(project),
      gold: frame.gold,
      maxGold: frame.maxGold,
      tier: frame.tier,
      leaderboard: frame.leaderboard.map(({ dead, ...row }) => row),
    });

    for (const card of [...cards.values()].filter(c => c.dying)) cards.delete(card.id);
  }
}

function ordinal(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function cardOf(cards: Map<number, Shown>, id: number): Shown {
  const card = cards.get(id);
  if (card === undefined) throw new Error(`a change about card ${String(id)}, never shown`);
  return card;
}

type Projected = Pick<BgCard, 'id' | 'side' | 'zone' | 'position' | 'cardId' | 'type' | 'attack' | 'health' | 'armor'
  | 'golden' | 'taunt' | 'divineShield' | 'tier' | 'dying'>;

function view(card: Shown): Projected {
  const tag = (name: string): number => card.tags.get(name) ?? 0;
  return project({
    id: card.id, side: card.side as BgCard['side'], zone: card.zone, position: card.position, cardId: card.cardId,
    type: card.type, attack: tag('ATK'), health: tag('HEALTH') - tag('DAMAGE'), armor: tag('ARMOR'),
    golden: tag('PREMIUM') > 0, taunt: tag('TAUNT') > 0, divineShield: tag('DIVINE_SHIELD') > 0,
    tier: tag('TECH_LEVEL'), dying: card.dying,
  });
}

function project(card: Projected): Projected {
  const { id, side, zone, position, cardId, type, attack, health, armor, golden, taunt, divineShield, tier, dying } = card;
  return { id, side, zone, position, cardId, type, attack, health, armor, golden, taunt, divineShield, tier, dying };
}

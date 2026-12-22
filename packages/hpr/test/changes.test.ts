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
        tags: { COST: 0 } },
      { kind: 'player', tag: 'REFRESH_COST', value: 0 },
      { kind: 'player', tag: 'FREEZE_COST', value: 0 },
      { kind: 'player', tag: 'UPGRADE_COST', value: 0 },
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
    expect(steps[0]?.changes.map(c => c.kind)).toEqual([
      'show', 'show', 'player', 'player', 'player', 'leader', 'leader', 'leader',
    ]);
  });

  it('a Discover names its source and holds no change of its own', () => {
    const discover = steps.find(s => s.frame.choice?.kind === 'DISCOVER');

    expect(discover?.frame.choice).toStrictEqual({
      kind: 'DISCOVER', sourceCardId: 'BG33_101', options: ['BG25_001', 'BG29_611', 'BG32_330'], picked: ['BG25_001'],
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

  // The hero's attack after the fight: no step is open after `f`, so the next step line closes no frame and the
  // killed hero never shows dying (seven of seven real games of the owner, QA P3 Q1).
  const killedAfterTheFight = (...end: string[]): BgStep[] => replayOf(parseHpr(file([
    'E 1 L PLAY 0 TB_BaconShop_HERO_01 HERO HEALTH=30', 'L 1 L TB_BaconShop_HERO_01 1 30 0 1', 'T 1 0', 'F 1 30',
    'E 7 O PLAY 0 BG20_HERO_102 HERO HEALTH=5', 'M ATTACK 1 7', ...end,
  ]))).steps;

  it('a hero killed after the fight leaves before the next tavern', () => {
    const steps = killedAfterTheFight('f WIN 0 5', 'V 7 DAMAGE 5', 'Y 7', 'T 2 60', 'M REFRESH -');
    const tavern = steps.find(s => s.frame.kind === 'TurnStart' && s.frame.turn === 2);

    expect(tavern?.changes).toStrictEqual([tag(7, 'DAMAGE', 5), { kind: 'die', id: 7 }, { kind: 'leave', id: 7 }]);
    expect(tavern?.frame.cards.map(c => c.id)).toEqual([1]);
    expectRebuilt(steps);
  });

  it('our hero killed after the fight leaves before the end', () => {
    const steps = killedAfterTheFight('f LOSS 30 0', 'V 1 DAMAGE 30', 'Y 1', 'X 7', 'L 1 L TB_BaconShop_HERO_01 6 0 0 1',
      'R 6');
    const end = steps.at(-1);

    expect(end?.frame).toMatchObject({ kind: 'End', place: 6, cards: [] });
    expect(end?.changes).toStrictEqual([
      tag(1, 'DAMAGE', 30), { kind: 'die', id: 1 }, { kind: 'leave', id: 7 },
      { kind: 'leader', slot: 1, heroCardId: 'TB_BaconShop_HERO_01', place: 6, health: 0, armor: 0, tier: 1, local: true },
      { kind: 'leave', id: 1 },
    ]);
    expectRebuilt(steps);
  });

  it('a card that dies in a step with a frame shows dying and needs no leave', () => {
    const steps = killedAfterTheFight('M DEATHS -', 'Y 7', 'f WIN 0 0', 'T 2 60');
    const deaths = steps.find(s => s.frame.kind === 'Deaths');

    expect(deaths?.changes).toStrictEqual([{ kind: 'die', id: 7 }]);
    expect(deaths?.frame.cards.find(c => c.id === 7)?.dying).toBe(true);
    expect(steps.flatMap(s => s.changes).filter(c => c.kind === 'leave')).toEqual([]);
    expectRebuilt(steps);
  });
});

function file(events: string[]): string {
  return ['HPR4', JSON.stringify({ kind: 'battlegrounds', events: events.length }), ...events, ''].join('\n');
}

interface Shown { id: number; side: BgCard['side']; zone: string; position: number; cardId: string; type: string;
  tags: Map<string, number>; dying: boolean }

/** Applies each step's changes, compares with its frame (every field), then drops the dying cards. */
function expectRebuilt(steps: BgStep[]): void {
  const cards = new Map<number, Shown>();
  const player = new Map<string, number>();
  const leaders = new Map<number, BgLeader>();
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
          leaders.set(row.slot, { ...row, dead: row.health <= 0 });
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
      cards: frame.cards,
      gold: frame.gold,
      maxGold: frame.maxGold,
      tier: frame.tier,
      leaderboard: frame.leaderboard,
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

/** The card a player draws from what the changes said, every field of `BgCard`. */
function view(card: Shown): BgCard {
  const tag = (name: string): number => card.tags.get(name) ?? 0;
  const damage = tag('DAMAGE');
  return {
    id: card.id, side: card.side, zone: card.zone, position: card.position, cardId: card.cardId, type: card.type,
    attack: tag('ATK'), health: tag('HEALTH') - damage, damaged: damage > 0, armor: tag('ARMOR'),
    golden: tag('PREMIUM') > 0, taunt: tag('TAUNT') > 0, divineShield: tag('DIVINE_SHIELD') > 0,
    reborn: tag('REBORN') > 0, venomous: tag('POISONOUS') > 0 || tag('VENOMOUS') > 0, poisonous: tag('POISONOUS') > 0,
    windfury: tag('WINDFURY') > 0 || tag('MEGA_WINDFURY') > 0, megaWindfury: tag('MEGA_WINDFURY') > 0,
    stealth: tag('STEALTH') > 0, frozen: tag('FROZEN') > 0, tier: tag('TECH_LEVEL'), dying: card.dying,
  };
}

// What a step says and the timeline's spans, built as the app's match page builds them, on the three fixtures.
import type { BgFrame } from '@hearthpulse/hpr';
import { describe, expect, it } from 'vitest';
import en from '../src/i18n/en.json';
import ru from '../src/i18n/ru.json';
import { texts } from '../src/i18n/index.ts';
import { faster, slower, cycle } from '../src/player/speed.ts';
import { captionOf, nameResolver } from '../src/ui/caption.ts';
import {
  eliminationsOf, readyTurnsOf, segmentsOf, segmentTarget, timelineValueText, turnsOf, turnTarget, whereOf, whereTinyOf, type Segment,
} from '../src/ui/segments.ts';
import { replayOf } from './fixtures.ts';

const steps = replayOf('battlegrounds-steps.web.hpr').steps.map(s => s.frame);
const fifth = replayOf('battlegrounds-5th.web.hpr').steps.map(s => s.frame);
const ruT = texts('ru');
const enT = texts('en');
const nameRu = nameResolver(ruT, {}, {});

function first(frames: BgFrame[], kind: BgFrame['kind']): BgFrame {
  const frame = frames.find(f => f.kind === kind);
  if (!frame) throw new Error(kind);
  return frame;
}

describe('texts', () => {
  it('ru and en have the same keys and the same placeholders', () => {
    expect(Object.keys(en).sort()).toEqual(Object.keys(ru).sort());
    const holes = (s: string): string[] => (s.match(/\{\d+\}/g) ?? []).sort();
    for (const key of Object.keys(ru) as (keyof typeof ru)[]) {
      expect(holes(en[key]), key).toEqual(holes(ru[key]));
    }
  });

  it('places as the app writes them', () => {
    expect([1, 2, 3, 4, 0].map(n => ruT.place(n))).toEqual(['1-е', '2-е', '3-е', '4-е', '—']);
    expect([1, 2, 3, 8].map(n => enT.place(n))).toEqual(['1st', '2nd', '3rd', '8th']);
  });
});

describe('the caption of a step', () => {
  it('phase · action, the position with the turn, and the spoken sentence', () => {
    const buy = first(steps, 'Buy');
    const caption = captionOf(buy, steps.length, ruT, nameResolver(ruT, { [buy.actor?.cardId ?? '']: 'Котик' }, {}));

    expect(caption.line).toMatch(new RegExp(`^Ход ${buy.turn} · таверна · Вы купили: Котик\\. Вы: здоровье \\d+(, броня \\d+)?$`));
    expect(caption.place).toBe(`Ход ${buy.turn}, таверна, шаг ${buy.index + 1} из ${steps.length}`);
    expect(caption.position).toBe(`Шаг ${buy.index + 1} / ${steps.length} · ход ${buy.turn}`);
    expect(caption.positionShort).toBe(`${buy.index + 1} / ${steps.length}`);
    expect(caption.spoken).toBe(`Шаг ${buy.index + 1} из ${steps.length}, ход ${buy.turn}. Таверна · Вы купили: Котик`);
    // Beside the turn navigator: the action alone and the step without the turn.
    expect(caption.action).toBe('Вы купили: Котик');
    expect(caption.stepPosition).toBe(`Шаг ${buy.index + 1} / ${steps.length}`);
  });

  it('a combat\'s start does not name the opponent beside the line that names it; narrow, it does (P4q)', () => {
    const start = first(fifth, 'CombatStart');
    const ru = captionOf(start, fifth.length, ruT, nameRu);
    const en = captionOf(start, fifth.length, enT, nameResolver(enT, {}, {}));

    expect(ru.action).toBe('Начало боя');
    expect(en.action).toBe('Combat begins');
    expect(ru.actionNarrow.startsWith('Бой против: ')).toBe(true);
    expect(en.actionNarrow.startsWith('Combat against ')).toBe(true);
    // The board's description and the spoken sentence keep the opponent; the description tells both heroes' health.
    expect(ru.spoken).toContain(`Бой · ${ru.actionNarrow}`);
    expect(ru.line).toContain(ru.actionNarrow);
    expect(ru.line).toMatch(/\. Вы: здоровье \d+.*\. Соперник: здоровье \d+/);
    expect(en.line).toMatch(/\. You: \d+ health.*\. Opponent: \d+ health/);
  });

  it('the hero choice has no turn', () => {
    const choice = steps[0];
    if (!choice) throw new Error('no steps');
    const caption = captionOf(choice, steps.length, enT, nameResolver(enT, {}, {}));

    expect(choice.turn).toBe(0);
    expect(caption.position).toBe(`Step 1 / ${steps.length}`);
    expect(caption.line.startsWith('Hero choice · You picked ')).toBe(true);
  });

  it('a combat\'s end says the result and the damage', () => {
    const end = fifth.filter(f => f.kind === 'CombatEnd');
    expect(end.length).toBeGreaterThan(0);

    for (const f of end) {
      const action = f.result === 'WIN' ? 'Победа' : f.result === 'LOSS' ? 'Поражение' : 'Ничья';
      const detail = f.result === 'WIN' && f.dealt > 0 ? ` · урон ${f.dealt}`
        : f.result === 'LOSS' && f.taken > 0 ? ` · урон по вам ${f.taken}` : '';
      expect(captionOf(f, fifth.length, ruT, nameRu).spoken).toMatch(new RegExp(`\\. Бой · ${action}${detail}$`));
    }
  });

  it('the end of the game says the place', () => {
    expect(captionOf(first(fifth, 'End'), fifth.length, ruT, nameRu).spoken).toContain('. Конец игры · Игра окончена: 5-е');
    expect(captionOf(first(fifth, 'End'), fifth.length, enT, nameRu).spoken).toContain('. Game over · Game over: 5th');
  });

  it('names only from the tables\' own strings: not Object\'s members, not values of other types', () => {
    const odd = nameResolver(ruT, {}, JSON.parse('{"A": {"x": 1}, "B": 5}') as Record<string, string>);

    for (const id of ['toString', 'constructor', '__proto__', 'A', 'B']) expect(odd(id), id).toBe('Неизвестная карта');
  });

  it('a card without a name is an unknown card; the site\'s names come after the pack\'s', () => {
    const unknown = nameResolver(ruT, {}, {});
    const site = nameResolver(ruT, {}, { A: 'С сайта' });
    const both = nameResolver(ruT, { A: 'Из пакета' }, { A: 'С сайта' });

    expect(unknown('A')).toBe('Неизвестная карта');
    expect(site('A')).toBe('С сайта');
    expect(both('A')).toBe('Из пакета');
  });

  it('every step of the three fixtures has a caption in both languages', () => {
    for (const name of ['battlegrounds-5th.web.hpr', 'duos-partner.web.hpr', 'battlegrounds-steps.web.hpr']) {
      const frames = replayOf(name).steps.map(s => s.frame);
      for (const f of frames) {
        for (const t of [ruT, enT]) {
          const caption = captionOf(f, frames.length, t, nameResolver(t, {}, {}));
          expect(caption.line + caption.place, `${name} ${f.index} ${f.kind}`).not.toMatch(/\{\d\}|undefined|NaN/);
          expect(caption.line.split(' · ').length, `${name} ${f.index}`).toBeGreaterThanOrEqual(f.kind === 'Start' ? 1 : 2);
        }
      }
    }
  });
});

describe('the timeline\'s spans', () => {
  it('hero choice, a tavern and a combat per turn, the end; spans cover every step once', () => {
    const segments = segmentsOf(fifth, ruT, nameRu);

    expect(segments.map(s => s.phase)).toEqual(['Start', 'Shop', 'Combat', 'Shop', 'Combat', 'End']);
    expect(segments[0]?.first).toBe(0);
    expect(segments.at(-1)?.last).toBe(fifth.length - 1);
    for (let i = 1; i < segments.length; i++) expect(segments[i]?.first).toBe((segments[i - 1]?.last ?? 0) + 1);
    expect(segments.filter(s => s.phase === 'Shop').map(s => s.label)).toEqual(['1', '2']);
  });

  it('a combat carries its result and the app\'s tooltip', () => {
    const combats = segmentsOf(fifth, ruT, nameRu).filter(s => s.phase === 'Combat');

    for (const c of combats) {
      const last = fifth[c.last];
      expect(c.result).toBe(last?.result);
      const word = c.result === 'WIN' ? 'победа' : c.result === 'LOSS' ? 'поражение' : 'ничья';
      expect(c.tooltip).toContain(`Ход ${c.turn} · бой против: `);
      expect(c.tooltip).toContain(word);
    }
  });

  it('a combat cut off before its end has no result', () => {
    const cut = fifth.slice(0, fifth.findIndex(f => f.kind === 'CombatEnd'));
    const combat = segmentsOf(cut, ruT, nameRu).at(-1);

    expect(combat?.phase).toBe('Combat');
    expect(combat?.result).toBeUndefined();
    expect(combat?.tooltip).not.toMatch(/победа|поражение|ничья/);
  });

  it('on every step of a combat the timeline\'s value names its result; elsewhere only the step', () => {
    const segments = segmentsOf(fifth, ruT, nameRu);
    for (const combat of segments.filter(s => s.phase === 'Combat')) {
      const word = combat.result === 'WIN' ? 'победа' : combat.result === 'LOSS' ? 'поражение' : 'ничья';
      for (let step = combat.first; step <= combat.last; step++) {
        expect(timelineValueText('Шаг', segments, step), `step ${step}`).toContain(word);
      }
    }

    const shop = segments.find(s => s.phase === 'Shop');
    expect(timelineValueText('Шаг', segments, shop?.first ?? 0)).toBe('Шаг');
  });

  it('Ctrl+←/→ go to the start of the segment before or after; past the ends, the first or last step', () => {
    const segments = segmentsOf(fifth, ruT, nameRu);
    const last = fifth.length - 1;
    const inside = (segments[2]?.first ?? 0) + 1;

    expect(segmentTarget(segments, inside, 1, last)).toBe(segments[3]?.first);
    expect(segmentTarget(segments, inside, -1, last)).toBe(segments[1]?.first);
    expect(segmentTarget(segments, 0, -1, last)).toBe(0);
    expect(segmentTarget(segments, last, 1, last)).toBe(last);
  });
});

describe('turns (P4p)', () => {
  const segments = segmentsOf(fifth, ruT, nameRu);
  const turns = turnsOf(segments);
  const last = fifth.length - 1;

  it('the hero choice, each turn with its tavern and combat, the end; turns cover every step once', () => {
    expect(turns.map(t => t.kind)).toEqual(['start', 'turn', 'turn', 'end']);
    expect(turns.map(t => t.segments.map(s => s.phase))).toEqual([['Start'], ['Shop', 'Combat'], ['Shop', 'Combat'], ['End']]);
    expect(turns[0]?.first).toBe(0);
    expect(turns.at(-1)?.last).toBe(last);
    for (let i = 1; i < turns.length; i++) expect(turns[i]?.first).toBe((turns[i - 1]?.last ?? 0) + 1);
  });

  it('Shift+←: the start of the turn, from there the turn before; Shift+→: the next turn, past the last the last step', () => {
    const second = turns[2];
    if (!second) throw new Error('no second turn');
    const inside = second.last;

    expect(turnTarget(turns, inside, -1, last)).toBe(second.first);
    expect(turnTarget(turns, second.first, -1, last)).toBe(turns[1]?.first);
    expect(turnTarget(turns, 0, -1, last)).toBe(0);
    expect(turnTarget(turns, inside, 1, last)).toBe(turns[3]?.first);
    expect(turnTarget(turns, last, 1, last)).toBe(last);
  });

  it('a tavern names the opponent of its turn\'s combat; a combat its result and our health after it', () => {
    for (const turn of turns.filter(t => t.kind === 'turn')) {
      const [shop, combat] = turn.segments;
      expect(combat?.opponent, `turn ${turn.turn}`).toBeTruthy();
      expect(shop?.opponent).toBe(combat?.opponent);
      const me = fifth[combat?.last ?? 0]?.leaderboard.find(l => l.local);
      expect(combat?.health).toEqual({ health: me?.health, armor: me?.armor });
      expect(shop?.tier).toBe(fifth[shop?.last ?? 0]?.tier);
    }
  });

  it('the line of where the step is: turn, phase and opponent; short without the opponent', () => {
    const [, shop, combat] = segments;
    if (!shop || !combat) throw new Error('no turn');
    expect(whereOf(shop, ruT, false)).toBe(`Ход ${shop.turn} · Таверна · соперник: ${shop.opponent ?? ''}`);
    expect(whereOf(combat, enT, false)).toBe(`Turn ${combat.turn} · Combat · vs ${combat.opponent ?? ''}`);
    expect(whereOf(combat, ruT, true)).toBe(`Ход ${combat.turn} · Бой`);
    expect(whereTinyOf(combat, ruT)).toBe(`Ход ${combat.turn}`);
    expect(whereTinyOf(segments[0], ruT)).toBe('Выбор героя');
    expect(whereOf(segments[0], ruT, false)).toBe('Выбор героя');
    expect(whereOf(segments.at(-1), ruT, false)).toBe(`Конец игры · ${ruT.place(fifth[last]?.place ?? 0)} место`);
  });

  it('an elimination is the step where the leaderboard first shows a hero dead, once', () => {
    const real = eliminationsOf(fifth, nameRu, ruT);
    expect(real.length).toBeGreaterThan(0);
    const frames = fifth.map(f => ({ ...f, leaderboard: f.leaderboard.map(l => ({ ...l })) }));
    const at = frames.findIndex(f => f.phase === 'Combat');
    const neverOut = (hero: string): boolean => fifth.every(f => f.leaderboard.every(l => l.heroCardId !== hero || !l.dead));
    const victim = frames[at]?.leaderboard.find(l => !l.local && neverOut(l.heroCardId));
    if (!victim) throw new Error('no opponent on the leaderboard');
    for (const f of frames.slice(at)) {
      const row = f.leaderboard.find(l => l.heroCardId === victim.heroCardId);
      if (row) row.dead = true;
    }

    // A step without a leaderboard says nothing.
    const gap = frames[at + 1];
    if (gap) gap.leaderboard = [];
    expect(eliminationsOf(frames, nameRu, ruT))
      .toEqual([{ step: at, heroes: [nameRu(victim.heroCardId)] }, ...real].sort((x, y) => x.step - y.step));
    expect(eliminationsOf(fifth.filter(f => f.leaderboard.every(l => !l.dead)), nameRu, ruT)).toEqual([]);
    // Our own hero out (this game ended 5th) is named as ours.
    const me = fifth.at(-1)?.leaderboard.find(l => l.local);
    expect(me?.dead).toBe(true);
    expect(real.flatMap(e => e.heroes)).toContain(`${nameRu(me?.heroCardId ?? '')} (вы)`);
  });
});

describe('speed', () => {
  it('+ and − stop at ×4 and ×1; the narrow button goes round', () => {
    expect([faster(1), faster(2), faster(4)]).toEqual([2, 4, 4]);
    expect([slower(4), slower(2), slower(1)]).toEqual([2, 1, 1]);
    expect([cycle(1), cycle(2), cycle(4)]).toEqual([2, 4, 1]);
  });
});

describe('readyTurnsOf: the turns the host hears in hp-replay-ready', () => {
  const seg = (first: number, last: number, phase: Segment['phase'], turn: number, extra: Partial<Segment> = {}): Segment =>
    ({ first, last, phase, turn, label: '', tooltip: '', ...extra });

  it('Battlegrounds: a tavern and its combat are one turn, with the result of the combat; no side', () => {
    const turns = turnsOf([seg(0, 2, 'Start', 0), seg(3, 9, 'Shop', 1), seg(10, 14, 'Combat', 1, { result: 'WIN' }), seg(15, 20, 'Shop', 2),
      seg(21, 25, 'Combat', 2), seg(26, 26, 'End', 2)]);
    expect(readyTurnsOf(turns, false)).toEqual([
      { turn: 0, firstStep: 0, lastStep: 2, kind: 'start', side: null },
      { turn: 1, firstStep: 3, lastStep: 14, kind: 'turn', side: null, combatStep: 10, result: 'WIN' },
      { turn: 2, firstStep: 15, lastStep: 25, kind: 'turn', side: null, combatStep: 21 },
      { turn: 2, firstStep: 26, lastStep: 26, kind: 'end', side: null },
    ]);
  });

  it('Constructed: the turn of each side on its own, whose it is', () => {
    const turns = turnsOf([seg(0, 3, 'Mulligan', 0), seg(4, 8, 'Turn', 1, { side: 'O' }), seg(9, 12, 'Turn', 1, { side: 'L' }),
      seg(13, 15, 'Turn', 2, { side: 'O' }), seg(16, 16, 'End', 2, { result: 'WIN' })]);
    expect(readyTurnsOf(turns, true)).toEqual([
      { turn: 0, firstStep: 0, lastStep: 3, kind: 'start', side: null },
      { turn: 1, firstStep: 4, lastStep: 8, kind: 'turn', side: 'opposing' },
      { turn: 1, firstStep: 9, lastStep: 12, kind: 'turn', side: 'friendly' },
      { turn: 2, firstStep: 13, lastStep: 15, kind: 'turn', side: 'opposing' },
      { turn: 2, firstStep: 16, lastStep: 16, kind: 'end', side: null },
    ]);
  });
});

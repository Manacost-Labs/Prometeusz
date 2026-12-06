// What a step says and the timeline's spans, built as the app's match page builds them, on the three fixtures.
import type { BgFrame } from '@hearthpulse/hpr';
import { describe, expect, it } from 'vitest';
import en from '../src/i18n/en.json';
import ru from '../src/i18n/ru.json';
import { texts } from '../src/i18n/index.ts';
import { faster, slower, cycle } from '../src/player/speed.ts';
import { captionOf, nameResolver } from '../src/ui/caption.ts';
import { segmentsOf, segmentTarget, timelineValueText } from '../src/ui/segments.ts';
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

    expect(caption.line).toBe('Таверна · Вы купили: Котик');
    expect(caption.narrowLine).toBe(`Ход ${buy.turn} · таверна · Вы купили: Котик`);
    expect(caption.position).toBe(`Шаг ${buy.index + 1} / ${steps.length} · ход ${buy.turn}`);
    expect(caption.positionShort).toBe(`${buy.index + 1} / ${steps.length}`);
    expect(caption.spoken).toBe(`Шаг ${buy.index + 1} из ${steps.length}, ход ${buy.turn}. Таверна · Вы купили: Котик`);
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
      expect(captionOf(f, fifth.length, ruT, nameRu).line).toBe(`Бой · ${action}${detail}`);
    }
  });

  it('the end of the game says the place', () => {
    expect(captionOf(first(fifth, 'End'), fifth.length, ruT, nameRu).line).toBe('Конец игры · Игра окончена: 5-е');
    expect(captionOf(first(fifth, 'End'), fifth.length, enT, nameRu).line).toBe('Game over · Game over: 5th');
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
          expect(caption.line, `${name} ${f.index} ${f.kind}`).not.toMatch(/\{\d\}|undefined/);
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

describe('speed', () => {
  it('+ and − stop at ×4 and ×1; the narrow button goes round', () => {
    expect([faster(1), faster(2), faster(4)]).toEqual([2, 4, 4]);
    expect([slower(4), slower(2), slower(1)]).toEqual([2, 1, 1]);
    expect([cycle(1), cycle(2), cycle(4)]).toEqual([2, 4, 1]);
  });
});

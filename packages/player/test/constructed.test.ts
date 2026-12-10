// P4r: a Constructed game in the player — its spans, turns, captions and match line, in both languages.
import { parseReplay, type CnReplay } from '@hearthpulse/hpr';
import { describe, expect, it } from 'vitest';
import { texts } from '../src/i18n/index.ts';
import { replayView } from '../src/player/view.ts';
import { matchLine, segmentsOfConstructed } from '../src/ui/constructed.ts';
import { turnsOf, turnTarget, whereOf } from '../src/ui/segments.ts';
import { fixture } from './fixtures.ts';

function constructed(text: string): CnReplay {
  const r = parseReplay(text);
  if (!r.ok || r.replay.kind !== 'constructed') throw new Error('not Constructed');
  return r.replay;
}

const game = constructed(fixture('synthetic-constructed.hpr'));
const frames = game.steps.map(s => s.frame);
const ru = texts('ru');
const en = texts('en');
const names: Record<string, string> = { CS2_189: 'Эльф-лучник', CS2_024: 'Ледяная стрела', CS2_120: 'Речной кроколиск', CS2_106: 'Огненный топор' };
const name = (id: string): string => names[id] ?? 'Неизвестная карта';

describe('a Constructed game in the player', () => {
  const segments = segmentsOfConstructed(frames, ru, name);

  it('spans: the mulligan, each side\'s turn by number, the end', () => {
    expect(segments.map(s => [s.phase, s.turn, s.side ?? ''])).toEqual([
      ['Mulligan', 0, ''], ['Turn', 1, 'O'], ['Turn', 1, 'L'], ['Turn', 2, 'O'], ['Turn', 2, 'L'], ['End', 2, ''],
    ]);
    expect(segments[0]).toMatchObject({ first: 0, last: 2 });
    expect(segments.at(-1)).toMatchObject({ result: 'WIN', first: frames.length - 1 });
    // Spans cover every step once.
    expect(segments.reduce((n, s) => n + s.last - s.first + 1, 0)).toBe(frames.length);
  });

  it('what each side played, card backs as "a card"', () => {
    expect(segments[1]?.played).toEqual(['карта']);
    expect(segments[2]?.played).toEqual(['Эльф-лучник', 'Неизвестная карта', 'Ледяная стрела']);
    expect(segments[3]?.played).toEqual(['Огненный топор']);
    expect(segments[2]?.tooltip).toBe('Ход 1 · Ваш ход · сыграно: Эльф-лучник, Неизвестная карта, Ледяная стрела');
  });

  it('turns group both sides\' turns of a number; Shift+arrows go by them', () => {
    const turns = turnsOf(segments);
    expect(turns.map(t => [t.kind, t.turn, t.segments.length])).toEqual([['start', 0, 1], ['turn', 1, 2], ['turn', 2, 2], ['end', 2, 1]]);
    const second = turns[2]?.first ?? -1;
    expect(turnTarget(turns, 4, 1, frames.length - 1)).toBe(second);
  });

  it('the turn line: "Ход N · Ваш ход / Ход соперника", the mulligan, the end', () => {
    expect(segments.map(s => whereOf(s, ru, false))).toEqual([
      'Муллиган', 'Ход 1 · Ход соперника', 'Ход 1 · Ваш ход', 'Ход 2 · Ход соперника', 'Ход 2 · Ваш ход', 'Конец игры · Победа',
    ]);
    expect(whereOf(segmentsOfConstructed(frames, en, name)[2], en, false)).toBe('Turn 1 · Your turn');
  });

  it('captions: the mulligan, plays of both sides, an attack, the end', () => {
    const view = replayView(game, ru, name);
    expect(view.caption(1)?.action).toBe('Оставлены: Эльф-лучник, Ледяная стрела · заменены: Неизвестная карта');
    expect(view.caption(2)?.action).toBe('Новые карты: Неизвестная карта');
    expect(view.caption(4)?.action).toBe('Соперник сыграл секрет');
    expect(view.caption(6)?.action).toBe('Вы сыграли: Эльф-лучник');
    expect(view.caption(8)?.action).toBe('Вы сыграли: Ледяная стрела → Неизвестная карта');
    expect(view.caption(12)?.action).toBe('Соперник сыграл: Огненный топор');
    expect(view.caption(13)?.action).toBe('Неизвестная карта атакует: Эльф-лучник');
    expect(view.caption(frames.length - 1)?.line).toBe('Конец игры · Победа');
    expect(view.end(frames.length - 1)).toEqual({ won: true, text: 'Победа' });
    expect(view.end(3)).toBeNull();
    expect(view.eliminations).toEqual([]);
  });

  it('the match line: mode and the format where the player picked one', () => {
    expect(matchLine(game, ru)).toBe('Рейтинговая · Стандарт');
    expect(matchLine(game, en)).toBe('Ranked · Standard');
    const arena = { ...game, header: { ...game.header, summary: { mode: 'Arena', gameType: 'GT_UNDERGROUND_ARENA', format: 'FT_WILD' } } };
    expect(matchLine(arena, ru)).toBe('Подземная арена');
    const wild = { ...game, header: { ...game.header, summary: { mode: 'Ranked', gameType: 'GT_RANKED', format: 'FT_WILD' } } };
    expect(matchLine(wild, ru)).toBe('Рейтинговая · Вольный');
  });
});

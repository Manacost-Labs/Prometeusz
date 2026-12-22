// P4r: a Constructed game in the player — its spans, turns, captions and match line, in both languages.
import { parseReplay, type CnReplay } from '@hearthpulse/hpr';
import { describe, expect, it } from 'vitest';
import { texts } from '../src/i18n/index.ts';
import { loadStandardCards, namesOf } from '../src/load/pack.ts';
import type { Fetch } from '../src/load/source.ts';
import { replayView } from '../src/player/view.ts';
import { matchLine, segmentsOfConstructed } from '../src/ui/constructed.ts';
import { turnsOf, turnTarget, whereOf, whereTinyOf } from '../src/ui/segments.ts';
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
    // The app's narrow bar: the turn's number alone, or the phase's word.
    expect(segments.map(s => whereTinyOf(s, ru))).toEqual(['Муллиган', 'Ход 1', 'Ход 1', 'Ход 2', 'Ход 2', 'Конец игры']);
    expect(whereTinyOf(undefined, ru)).toBe('');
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
    expect(view.caption(frames.length - 1)?.actionNarrow).toBe('Победа');
    expect(view.end(frames.length - 1)).toEqual({ won: true, text: 'Победа' });
    expect(view.end(3)).toBeNull();
    expect(view.eliminations).toEqual([]);
  });

  it('a play\'s caption names its target in both languages; no target, no arrow (playDetails)', () => {
    const text = fixture('synthetic-constructed.hpr').replace('"format":"FT_STANDARD"', '"format":"FT_STANDARD","playDetails":true')
      .replace('P 1 -', 'P 1 9').replace('P 17 -', 'P 17 1');
    const cards: Record<string, string> = { ...names, HERO_01: 'Гаррош', HERO_08bp: 'Вспышка огня' };
    const view = (t: typeof ru): ReturnType<typeof replayView> => replayView(constructed(text), t, id => cards[id] ?? id);
    expect(view(ru).caption(6)?.action).toBe('Вы сыграли: Эльф-лучник → Гаррош');
    expect(view(ru).caption(12)?.action).toBe('Соперник сыграл: Огненный топор → Эльф-лучник');
    expect(view(ru).caption(15)?.action).toBe('Вы использовали: Вспышка огня → Гаррош');
    expect(view(en).caption(6)?.action).toBe('You played Эльф-лучник → Гаррош');
    expect(view(en).caption(15)?.action).toBe('You used Вспышка огня → Гаррош');
    // The opponent's secret and hero power had no target: neither says one.
    expect(view(ru).caption(4)?.action).toBe('Соперник сыграл секрет');
    expect(view(ru).caption(11)?.action).not.toContain('→');
  });

  it('the match line: mode and the format where the player picked one', () => {
    expect(matchLine(game, ru)).toBe('Рейтинговая · Стандарт');
    expect(matchLine(game, en)).toBe('Ranked · Standard');
    const arena = { ...game, header: { ...game.header, summary: { mode: 'Arena', gameType: 'GT_UNDERGROUND_ARENA', format: 'FT_WILD' } } };
    expect(matchLine(arena, ru)).toBe('Подпольная арена');
    const wild = { ...game, header: { ...game.header, summary: { mode: 'Ranked', gameType: 'GT_RANKED', format: 'FT_WILD' } } };
    expect(matchLine(wild, ru)).toBe('Рейтинговая · Вольный');
    // A Tavern Brawl game is the Brawl, with no format (its rules pick the cards), not a plain "Constructed" one.
    const brawl = { ...game, header: { ...game.header, summary: { mode: 'Brawl', gameType: 'GT_TAVERNBRAWL', format: 'FT_WILD' } } };
    expect(matchLine(brawl, ru)).toBe('Потасовка');
    expect(matchLine(brawl, en)).toBe('Tavern Brawl');
    const fireside = { ...game, header: { ...game.header, summary: { gameType: 'GT_FSG_BRAWL_VS_FRIEND' } } };
    expect(matchLine(fireside, ru)).toBe('Потасовка');
  });

  it("an Arena game's end says the run's score before and after; an older file and other steps as before", () => {
    const last = frames.length - 1;
    const arena = { winsBefore: 5, lossesBefore: 1, winsAfter: 6, lossesAfter: 1 };
    const run = { ...game, header: { ...game.header, summary: { mode: 'Arena', gameType: 'GT_ARENA', arena } } };
    const plain = replayView(game, ru, name);
    const view = replayView(run, ru, name);
    expect(view.run).toEqual(arena);
    expect(view.caption(last)?.spoken).toBe(`${plain.caption(last)?.spoken ?? ''} · Счёт серии: было 5–1, стало 6–1`);
    expect(view.caption(last)?.line).toBe(plain.caption(last)?.line);
    expect(view.caption(last - 1)).toEqual(plain.caption(last - 1));
    expect(replayView(run, en, name).caption(last)?.spoken).toContain('Run score: 5–1 before, 6–1 after');
    expect(plain.run).toBeNull();
  });
});

describe('P2l\'s standard/cards.json', () => {
  const body = '{"CS2_189":{"name":{"ru":"Эльфийская лучница","en":"Elven Archer"},"art":"CS2_189"}}';
  const fetchFn: Fetch = url => Promise.resolve(url.endsWith('/b/standard/cards.json')
    ? new Response(body, { headers: { 'content-type': 'application/json' } })
    : new Response('{}', { status: 404 }));
  const pack = { baseUrl: '/replay-assets/b/', manifest: { schema: 1, images: {}, standard: { cards: { file: 'standard/cards.json' } } } };

  it('is read from the file the manifest names; its names name the cards', async () => {
    const cards = await loadStandardCards(pack, fetchFn);
    expect(cards?.['CS2_189']?.art).toBe('CS2_189');
    expect(namesOf(cards, 'en')).toEqual({ CS2_189: 'Elven Archer' });
  });

  it('a pack without it (P2k), or a file outside the pack: none', async () => {
    expect(await loadStandardCards({ ...pack, manifest: { schema: 1, images: {} } }, fetchFn)).toBeUndefined();
    expect(await loadStandardCards({ ...pack, manifest: { standard: { cards: { file: '../x.json' } } } }, fetchFn)).toBeUndefined();
    expect(await loadStandardCards({ ...pack, manifest: { standard: { cards: { file: 'https://evil/x.json' } } } }, fetchFn)).toBeUndefined();
  });
});

describe('a Constructed step told in words', () => {
  const view = (t: typeof ru): ReturnType<typeof replayView> => replayView(game, t, name);

  it('the timeline\'s value: the turn, whose it is, the step', () => {
    const at = frames.findIndex(f => f.playerTurn > 0 && f.active === 'L' && f.kind !== 'TurnStart');
    const theirs = frames.findIndex(f => f.playerTurn > 0 && f.active === 'O');
    expect(view(ru).caption(at)?.place).toBe(`Ход ${frames[at]?.playerTurn}, ваш ход, шаг ${at + 1} из ${frames.length}`);
    expect(view(ru).caption(theirs)?.place).toBe(`Ход ${frames[theirs]?.playerTurn}, ход соперника, шаг ${theirs + 1} из ${frames.length}`);
    expect(view(en).caption(at)?.place).toBe(`Turn ${frames[at]?.playerTurn}, your turn, step ${at + 1} of ${frames.length}`);
    expect(view(ru).caption(1)?.place).toBe(`Муллиган, шаг 2 из ${frames.length}`);
  });

  it('the board: whose turn, the heroes\' health, the last action; the sentence says the turn once', () => {
    const caption = view(ru).caption(6);
    expect(caption?.line).toMatch(/Вы сыграли: Эльф-лучник\. Вы: здоровье \d+.*\. Соперник: здоровье \d+/);
    expect(view(en).caption(6)?.line).toMatch(/You played .*\. You: \d+ health.*\. Opponent: \d+ health/);
    for (let i = 0; i < frames.length; i++) {
      expect(view(ru).caption(i)?.spoken.match(/ход \d+/gi)?.length ?? 0, String(i)).toBeLessThanOrEqual(1);
    }
  });
});

import { describe, expect, it } from 'vitest';
import { texts } from '../src/i18n/index.ts';
import { Playback, type Stage } from '../src/player/playback.ts';
import { replayView } from '../src/player/view.ts';
import { readyTurnsOf } from '../src/ui/segments.ts';
import { replayOf } from './fixtures.ts';

const replay = replayOf('synthetic-duos.hpr');

describe('Duos captions and position', () => {
  for (const [lang, sent, got, hiddenSent, hiddenGot] of [
    ['ru', 'Вы передали напарнику «Заклинатель гнева»', 'Напарник передал вам «Шалопайка»',
      'Вы передали карту напарнику', 'Вы получили карту от напарника'],
    ['en', 'You passed Wrath Weaver to your partner', 'Your partner passed you Scallywag',
      'You passed a card to your partner', 'You received a card from your partner'],
  ] as const) {
    it(`${lang}: directions and cards on the compact, narrow and spoken lines; no hidden card names`, () => {
      const names = (id: string) => id === 'BGS_004' ? (lang === 'ru' ? 'Заклинатель гнева' : 'Wrath Weaver')
        : id === 'BGS_061' ? (lang === 'ru' ? 'Шалопайка' : 'Scallywag') : 'unknown';
      const view = replayView(replay, texts(lang), names);
      for (const [index, value] of [[3, sent], [4, got], [15, hiddenSent], [16, hiddenGot]] as const) {
        const caption = view.caption(index);
        expect(caption?.action).toBe(value);
        expect(caption?.actionNarrow).toBe(value);
        expect(caption?.line).toContain(value);
        expect(caption?.narrowLine).toContain(value);
        expect(caption?.spoken).toContain(value);
      }
      expect(view.segments.map(s => [s.first, s.last])).toEqual([[0, 0], [1, 5], [6, 13], [14, 16], [17, 17]]);
      expect(readyTurnsOf(view.turns, false).map(t => [t.kind, t.turn, t.firstStep, t.lastStep]))
        .toEqual([['start', 0, 0, 0], ['turn', 3, 1, 13], ['turn', 4, 14, 16], ['end', 4, 17, 17]]);
    });
  }
});

describe('Duos inspection', () => {
  it('pauses even during a step and leaves no override on seek, back, forward or play', async () => {
    const calls: [number, Parameters<Stage['show']>[1]][] = [];
    let release = (): void => undefined;
    const stage: Stage = {
      stepCount: replay.steps.length,
      show: (i, o) => {
        calls.push([i, o]);
        release();
        return o.played ? new Promise<void>(resolve => { release = resolve; }) : Promise.resolve();
      },
      durationOf: () => 600,
    };
    const errors: unknown[] = [];
    const playback = new Playback(stage, { now: () => 0, delay: () => Promise.resolve() }, 2, false,
      () => undefined, error => { errors.push(error); });
    playback.seek(8);
    playback.play();
    expect(playback.state).toMatchObject({ step: 9, playing: true, animating: true });
    playback.inspect('P');
    await Promise.resolve();
    expect(playback.state).toMatchObject({ step: 9, playing: false, animating: false, focus: 'P' });
    expect(calls.at(-1)).toEqual([9, { animate: false, speed: 2, played: false, focus: 'P' }]);
    for (const resume of [() => { playback.seek(9); }, () => { playback.back(); },
      () => { playback.forward(false); }, () => { playback.play(); }]) {
      playback.seek(9);
      playback.inspect('P');
      resume();
      expect(playback.state.focus).toBeUndefined();
      expect(calls.at(-1)?.[1].focus).toBeUndefined();
    }
    playback.inspect();
    expect(playback.state).toMatchObject({ step: 10, playing: false, animating: false });
    expect(calls.at(-1)?.[1].played).toBe(false);
    expect(errors).toEqual([]);
    playback.dispose();
  });
});

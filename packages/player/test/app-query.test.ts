import { describe, expect, it } from 'vitest';
import { readAppQuery, tellFrame, type FramedWindow } from '../src/app-query.ts';

const page = 'http://127.0.0.1:5000/tok/app.html';

describe('readAppQuery', () => {
  it('takes defaults beside the page', () => {
    const q = readAppQuery(page);
    expect(q).toEqual({
      source: null,
      assetsBase: '/tok/replay-assets/',
      cardImageBase: null,
      lang: 'ru',
      autoplay: false,
      startStep: 0,
    });
  });

  it('reads every parameter', () => {
    const q = readAppQuery(`${page}?src=replays/a.hpr&assets=/tok/pack&lang=en&step=12&autoplay=1&cdn=cards`);
    expect(q.source).toEqual({ kind: 'url', url: '/tok/replays/a.hpr' });
    expect(q.assetsBase).toBe('/tok/pack/');
    expect(q.cardImageBase).toBe('/tok/cards/');
    expect(q.lang).toBe('en');
    expect(q.startStep).toBe(12);
    expect(q.autoplay).toBe(true);
  });

  it('ignores addresses of another origin', () => {
    const q = readAppQuery(`${page}?src=https://evil.example/a.hpr&assets=//evil.example/x/&cdn=https://evil.example/`);
    expect(q.source).toBeNull();
    expect(q.assetsBase).toBe('/tok/replay-assets/');
    expect(q.cardImageBase).toBeNull();
  });

  it('ignores folders that climb out', () => {
    expect(readAppQuery(`${page}?assets=../other/`).assetsBase).toBe('/tok/replay-assets/');
  });

  it('reads a site replay by its id; src wins', () => {
    expect(readAppQuery(`${page}?id=Ab3dE6gH9k`).source).toEqual({ kind: 'site', id: 'Ab3dE6gH9k' });
    expect(readAppQuery(`${page}?id=Ab3dE6gH9k&src=a.hpr`).source).toEqual({ kind: 'url', url: '/tok/a.hpr' });
    for (const bad of ['short', 'Ab3dE6gH9k1', '../x/yyyyy', 'Ab3dE6gH9%2F']) {
      expect(readAppQuery(`${page}?id=${bad}`).source).toBeNull();
    }
  });

  it('falls back on a bad language and step', () => {
    const q = readAppQuery(`${page}?lang=de&step=-3`);
    expect(q.lang).toBe('ru');
    expect(q.startStep).toBe(0);
    expect(readAppQuery(`${page}?step=1.5`).startStep).toBe(0);
  });
});

describe('tellFrame', () => {
  function framed(origin = 'https://hearthpulse.net') {
    const sent: { message: unknown; target: string }[] = [];
    const win: FramedWindow = {
      parent: { postMessage: (message, target) => { sent.push({ message, target }); } },
      location: { origin },
    };
    return { win, sent };
  }

  it('tells a frame of the same origin the state and the error', () => {
    const { win, sent } = framed();
    tellFrame(win, 'error', 'assets');
    tellFrame(win, 'ready');
    expect(sent).toEqual([
      { message: { type: 'hearthpulse-replay:state', state: 'error', error: 'assets' }, target: 'https://hearthpulse.net' },
      { message: { type: 'hearthpulse-replay:state', state: 'ready', error: null }, target: 'https://hearthpulse.net' },
    ]);
  });

  it('sends nothing from a top-level window', () => {
    // As in a browser: a top-level window is its own parent.
    const sent: unknown[] = [];
    const top = {
      location: { origin: 'http://127.0.0.1:5000' },
      postMessage: () => { sent.push(1); },
      get parent() { return top; },
    };
    tellFrame(top, 'ready');
    expect(sent).toEqual([]);
  });

  it('survives a parent that throws', () => {
    const win: FramedWindow = { parent: { postMessage: () => { throw new Error('detached'); } }, location: { origin: 'x' } };
    expect(() => { tellFrame(win, 'ready'); }).not.toThrow();
  });
});

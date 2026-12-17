import { describe, expect, it } from 'vitest';
import { readAppQuery, readHostMessage, tellFrame, themeVariables, tellHost, type FramedWindow, type HostWindow } from '../src/app-query.ts';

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
      embed: false,
      theme: {},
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

describe('tellHost (the app\'s Replay tab follows the board)', () => {
  const origin = 'http://127.0.0.1:5000';

  it('Avalonia\'s web view: a JSON string through its bridge, before WebView2\'s', () => {
    const avalonia: string[] = [];
    const webview: unknown[] = [];
    const win: HostWindow = {
      parent: null, location: { origin },
      external: { invokeCSharpAction: (m) => { avalonia.push(m); } },
      chrome: { webview: { postMessage: (m) => { webview.push(m); } } },
    };
    tellHost(win, 12, 3);
    expect(avalonia.map(m => JSON.parse(m) as unknown)).toEqual([{ type: 'hp-replay-step', step: 12, turn: 3 }]);
    expect(webview).toEqual([]);
  });

  it('WebView2 (the WPF app): the object itself', () => {
    const sent: unknown[] = [];
    const win: HostWindow = { parent: null, location: { origin }, external: {}, chrome: { webview: { postMessage: (m) => { sent.push(m); } } } };
    tellHost(win, 0, 0);
    expect(sent).toEqual([{ type: 'hp-replay-step', step: 0, turn: 0 }]);
  });

  it('a frame of the same origin (the site), and nothing from a browser tab', () => {
    const sent: { message: unknown; target: string }[] = [];
    tellHost({ parent: { postMessage: (message, target) => { sent.push({ message, target }); } }, location: { origin } }, 5, 2);
    expect(sent).toEqual([{ message: { type: 'hp-replay-step', step: 5, turn: 2 }, target: origin }]);
    const top = { location: { origin }, postMessage: () => { sent.push({ message: 'top', target: '' }); }, get parent() { return top; } };
    tellHost(top, 6, 2);
    expect(sent).toHaveLength(1);
  });

  it('survives a host that throws', () => {
    const win: HostWindow = { parent: null, location: { origin }, chrome: { webview: { postMessage: () => { throw new Error('gone'); } } } };
    expect(() => { tellHost(win, 1, 1); }).not.toThrow();
  });
});

describe('embed and theme', () => {
  it('reads ?embed=app and the host theme', () => {
    const q = readAppQuery(`${page}?embed=app&bg=%230d0f12&surface=15181d&border=%232b313b&text=%23e7e9ec`
      + '&muted=%239aa2ad&accent=%234c8dff&accentText=%230b1730&radius=0');
    expect(q.embed).toBe(true);
    expect(q.theme).toEqual({
      bg: '#0d0f12', surface: '#15181d', border: '#2b313b', text: '#e7e9ec', muted: '#9aa2ad', accent: '#4c8dff',
      accentText: '#0b1730', radius: 0,
    });
    expect(themeVariables(q.theme)).toMatchObject({ '--hpt-bg': '#0d0f12', '--hpt-accent-text': '#0b1730', '--hpt-radius': '0px' });
  });

  it('drops anything that is not a colour or a sane radius', () => {
    const q = readAppQuery(`${page}?embed=1&bg=red;background:url(x)&accent=rgb(76,141,255)&text=url(x)&radius=99`);
    expect(q.embed).toBe(false);
    expect(q.theme).toEqual({ accent: 'rgb(76,141,255)' });
  });

  it('reads the host messages, as objects or JSON', () => {
    expect(readHostMessage({ type: 'hp-replay-goto', step: 41 })).toEqual({ type: 'hp-replay-goto', step: 41 });
    expect(readHostMessage('{"type":"hp-replay-goto","step":3}')).toEqual({ type: 'hp-replay-goto', step: 3 });
    expect(readHostMessage({ type: 'hp-replay-goto', step: -1 })).toBeNull();
    expect(readHostMessage({ type: 'hp-replay-theme', tokens: { accent: '#ff8800', bg: 'javascript:1', radius: 4 } }))
      .toEqual({ type: 'hp-replay-theme', tokens: { accent: '#ff8800', radius: 4 } });
    expect(readHostMessage('nope')).toBeNull();
    expect(readHostMessage({ type: 'other' })).toBeNull();
  });
});

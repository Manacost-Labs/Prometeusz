import { describe, expect, it } from 'vitest';
import {
  browserLang, hostErrorOf, isLoopback, isStandalone, linkSource, momentUrl, readAppQuery, readHostMessage, sendHost, sideOf, tellFrame, tellFrameLayout,
  themeVariables, tellHost, turnStep, zoneOf, type FramedWindow, type HostWindow, type ReadyTurn,
} from '../src/app-query.ts';

const page = 'http://127.0.0.1:5000/tok/app.html';

describe('readAppQuery', () => {
  it('takes defaults beside the page', () => {
    const q = readAppQuery(page);
    expect(q).toEqual({
      source: null,
      assetsBase: '/tok/replay-assets/',
      cardImageBase: null,
      lang: 'ru',
      langAsked: false,
      autoplay: false,
      startStep: 0,
      turn: null,
      share: null,
      embed: false,
      turnList: true,
      theme: {},
    });
  });

  it('turnlist=0 hides the panel\'s list of turns; any other value keeps it', () => {
    expect(readAppQuery(`${page}?embed=app&turnlist=0`).turnList).toBe(false);
    expect(readAppQuery(`${page}?turnlist=1`).turnList).toBe(true);
    expect(readAppQuery(`${page}?turnlist=no`).turnList).toBe(true);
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

  it('tells the site how much height to leave below the board', () => {
    const { win, sent } = framed();
    tellFrameLayout(win, 306);
    expect(sent).toEqual([
      { message: { type: 'hearthpulse-replay:layout', panelHeight: 306 }, target: 'https://hearthpulse.net' },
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
    tellFrameLayout(top, 306);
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

describe('what the player tells its host beside the step', () => {
  it('every message goes the way of the step: a JSON string to Avalonia, else an object to WebView2', () => {
    const avalonia: string[] = [];
    const win: HostWindow = { parent: null, location: { origin: 'x' }, external: { invokeCSharpAction: (m) => { avalonia.push(m); } } };
    sendHost(win, { type: 'hp-replay-progress', loaded: 2, total: 5 });
    sendHost(win, { type: 'hp-replay-error', code: 'pack-broken', detail: 'assets:manifest.json' });
    sendHost(win, { type: 'hp-replay-card', cardId: null });
    expect(avalonia.map(m => JSON.parse(m) as unknown)).toEqual([
      { type: 'hp-replay-progress', loaded: 2, total: 5 },
      { type: 'hp-replay-error', code: 'pack-broken', detail: 'assets:manifest.json' },
      { type: 'hp-replay-card', cardId: null },
    ]);
  });

  it('the error code the host hears for each stop', () => {
    expect(hostErrorOf('assets', 'missing')).toBe('pack-missing');
    expect(hostErrorOf('assets', 'broken')).toBe('pack-broken');
    expect(hostErrorOf('assets', 'version')).toBe('pack-version');
    // A scene file that fails, without an issue: the pack is broken.
    expect(hostErrorOf('assets')).toBe('pack-broken');
    for (const kind of ['not-replay', 'unsupported', 'constructed', 'no-steps', 'too-large', 'no-gzip'] as const) {
      expect(hostErrorOf(kind), kind).toBe('replay-unsupported');
    }
    expect(hostErrorOf('webgl')).toBe('webgl');
    expect(hostErrorOf('webgl-lost')).toBe('webgl');
    for (const kind of ['not-found', 'network', 'unknown'] as const) expect(hostErrorOf(kind), kind).toBe('other');
  });

  it('the zone and side of a card by the object in the scene', () => {
    expect([zoneOf('hand', 'L'), sideOf('L')]).toEqual(['hand', 'friendly']);
    expect([zoneOf('minion', 'O'), sideOf('O')]).toEqual(['play', 'opposing']);
    expect([zoneOf('minion', 'B'), sideOf('B')]).toEqual(['tavern', 'bob']);
    expect([zoneOf('minion', 'P'), sideOf('P')]).toEqual(['play', 'partner']);
    expect(zoneOf('location', 'L')).toBe('play');
    expect(zoneOf('heroPower', 'L')).toBe('hero-power');
    expect(zoneOf('secret', 'O')).toBe('secret');
    expect(zoneOf('weapon', 'L')).toBe('weapon');
    expect(zoneOf('leader', null)).toBe('leaderboard');
    expect(zoneOf('choice', null)).toBe('choice');
    expect(zoneOf('screen', null)).toBe('choice');
    expect(zoneOf('trinket', 'L')).toBe('trinket');
    expect(zoneOf(undefined, null)).toBe('other');
    expect(sideOf(null)).toBeNull();
  });
});

describe('a page of its own: the moment\'s link, a pasted link, the language', () => {
  it('?turn opens a turn when no ?step is given; ?share and ?lang are told apart from their absence', () => {
    expect(readAppQuery(`${page}?turn=5`).turn).toBe(5);
    expect(readAppQuery(`${page}?turn=0`).turn).toBe(0);
    expect(readAppQuery(`${page}?turn=5&step=3`).turn).toBeNull();
    for (const bad of ['', '-1', '1.5', 'x', '1000']) expect(readAppQuery(`${page}?turn=${bad}`).turn).toBeNull();
    expect(readAppQuery(`${page}?share=1`).share).toBe(true);
    expect(readAppQuery(`${page}?share=0`).share).toBe(false);
    expect(readAppQuery(`${page}?share=yes`).share).toBeNull();
    expect(readAppQuery(`${page}?lang=en`).langAsked).toBe(true);
    expect(readAppQuery(`${page}?lang=de`).langAsked).toBe(false);
  });

  it('the first step of a turn; turn 0 is the start (mulligan, hero choice)', () => {
    const turns: ReadyTurn[] = [
      { turn: 0, firstStep: 0, lastStep: 3, kind: 'start', side: null },
      { turn: 1, firstStep: 4, lastStep: 9, kind: 'turn', side: 'friendly' },
      { turn: 2, firstStep: 10, lastStep: 14, kind: 'turn', side: 'opposing' },
      { turn: 2, firstStep: 15, lastStep: 15, kind: 'end', side: null },
    ];
    expect(turnStep(turns, 0)).toBe(0);
    expect(turnStep(turns, 2)).toBe(10);
    expect(turnStep(turns, 7)).toBeNull();
    expect(turnStep([], 0)).toBeNull();
  });

  it('the link to the moment: this page at the step, without what the app or the start asked', () => {
    const at = 'https://hearthpulse.example/replay-player/app.html?id=Ab3dE6gH9k&assets=%2Freplay-assets%2F&lang=ru&turn=4&autoplay=1&share=1#x';
    const link = new URL(momentUrl(at, 37));
    expect(link.origin + link.pathname).toBe('https://hearthpulse.example/replay-player/app.html');
    expect(Object.fromEntries(link.searchParams)).toEqual({ id: 'Ab3dE6gH9k', assets: '/replay-assets/', lang: 'ru', step: '37' });
    expect(link.hash).toBe('');
    expect(new URL(momentUrl(`${page}?src=a.hpr&step=9&embed=app&turnlist=0`, 0)).search).toBe('?src=a.hpr');
  });

  it('a loopback host: no link worth sharing', () => {
    for (const host of ['localhost', 'LOCALHOST', 'app.localhost', '127.0.0.1', '127.10.0.3', '[::1]', '::1']) expect(isLoopback(host)).toBe(true);
    for (const host of ['hearthpulse.example', '10.0.0.2', '192.168.1.5', '127.example.com']) expect(isLoopback(host)).toBe(false);
  });

  it('a pasted link: a site code or page, ?id, or an .hpr of this host; nothing else', () => {
    const at = 'https://hearthpulse.example/replay-player/app.html';
    expect(linkSource('  Ab3dE6gH9k ', at)).toEqual({ kind: 'site', id: 'Ab3dE6gH9k' });
    expect(linkSource('https://hearthpulse.example/replay/Ab3dE6gH9k', at)).toEqual({ kind: 'site', id: 'Ab3dE6gH9k' });
    expect(linkSource('https://hearthpulse.example/ru/replays/Ab3dE6gH9k/', at)).toEqual({ kind: 'site', id: 'Ab3dE6gH9k' });
    expect(linkSource('https://other.example/replay-player/app.html?id=Ab3dE6gH9k&step=4', at)).toEqual({ kind: 'site', id: 'Ab3dE6gH9k' });
    expect(linkSource('/files/game.hpr', at)).toEqual({ kind: 'url', url: '/files/game.hpr' });
    expect(linkSource('https://hearthpulse.example/files/game.HPR?v=2', at)).toEqual({ kind: 'url', url: '/files/game.HPR?v=2' });
    expect(linkSource('https://hearthpulse.example/replay-player/app.html?src=replays%2Fa.hpr&step=9', at))
      .toEqual({ kind: 'url', url: '/replay-player/replays/a.hpr' });
    expect(linkSource('https://other.example/replay-player/app.html?src=replays%2Fa.hpr', at)).toBeNull();
    expect(linkSource('https://hearthpulse.example/app.html?src=https%3A%2F%2Fother.example%2Fa.hpr', at)).toBeNull();
    for (const bad of ['', 'hello', 'https://other.example/game.hpr', 'javascript:alert(1)', 'https://hearthpulse.example/replay/short',
      'https://hearthpulse.example/x?id=../../etc', 'ftp://hearthpulse.example/a.hpr']) {
      expect(linkSource(bad, at)).toBeNull();
    }
  });

  it('the browser\'s language: Russian for ru and its neighbours, English for the rest, Russian for none', () => {
    expect(browserLang(['ru-RU', 'en'])).toBe('ru');
    expect(browserLang(['uk'])).toBe('ru');
    expect(browserLang(['en-US', 'ru'])).toBe('en');
    expect(browserLang(['de-DE'])).toBe('en');
    expect(browserLang([])).toBe('ru');
  });
});

describe('a page of its own', () => {
  const origin = { origin: 'http://127.0.0.1:5000' };
  it('a browser tab: top-level, no bridge of the app, not the embed', () => {
    const tab: HostWindow = { parent: null, location: origin };
    const top = { location: origin } as { location: typeof origin; parent?: unknown };
    top.parent = top;
    expect(isStandalone(tab, false)).toBe(true);
    expect(isStandalone(top as HostWindow, false)).toBe(true);
    expect(isStandalone(tab, true)).toBe(false);
  });

  it('a frame of the site, the app\'s WebView2 or its Avalonia bridge: the host keeps the page', () => {
    const framed: HostWindow = { parent: { postMessage: () => undefined }, location: origin };
    expect(isStandalone(framed, false)).toBe(false);
    const webview: HostWindow = { parent: null, location: origin, chrome: { webview: { postMessage: () => undefined } } };
    expect(isStandalone(webview, false)).toBe(false);
    const avalonia: HostWindow = { parent: null, location: origin, external: { invokeCSharpAction: () => undefined } };
    expect(isStandalone(avalonia, false)).toBe(false);
    // A browser's own `window.external` has no bridge.
    expect(isStandalone({ parent: null, location: origin, external: {} }, false)).toBe(true);
  });
});

// AC13: every way loading can go, and the card each one gets (design.md, «Состояния»).
import { describe, expect, it } from 'vitest';
import { texts } from '../src/i18n/index.ts';
import { loadCards, loadPack, namesOf, prefetchScene, type PackIssue } from '../src/load/pack.ts';
import {
  loadReplay, MAX_GZIP_BYTES, MAX_TEXT_BYTES, type ErrorKind, type Fetch, type Loaded, type LoadedReplay,
} from '../src/load/source.ts';
import { errorView } from '../src/ui/states.ts';
import { fixture, truncated } from './fixtures.ts';

/** A fake server: answers by exact URL, 404 for the rest; records what was asked. */
function server(routes: Record<string, () => Response | Promise<Response>>): Fetch & { asked: string[] } {
  const asked: string[] = [];
  const fetchFn = (url: string): Promise<Response> => {
    asked.push(url);
    const route = routes[url];
    return Promise.resolve(route ? route() : new Response('', { status: 404 }));
  };
  return Object.assign(fetchFn, { asked });
}

const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status });
/** Headers of a 200, then a body that never sends a byte. */
const stalled = (): Response => new Response(new ReadableStream<Uint8Array>({ pull: () => new Promise<void>(() => undefined) }));
const offline: Fetch = () => Promise.reject(new TypeError('Failed to fetch'));

function errorOf(result: { ok: true } | { ok: false; error: ErrorKind }): ErrorKind | 'ok' {
  return result.ok ? 'ok' : result.error;
}

function replayOf(result: Loaded<LoadedReplay>): LoadedReplay {
  if (!result.ok) throw new Error(result.error);
  return result.value;
}

const bg = '{"kind":"battlegrounds","truncated":false,"events":1}';

describe('the replay', () => {
  it.each<[string, string, ErrorKind | 'ok']>([
    ['a Battlegrounds replay', fixture('battlegrounds-steps.web.hpr'), 'ok'],
    ['a Duos replay (format 5)', fixture('duos-partner.web.hpr'), 'ok'],
    ['not an .hpr', 'Just some text\nthat is not a replay\n', 'not-replay'],
    ['an empty file', '', 'not-replay'],
    // P4r: a Constructed game plays; one without a card is a file without steps.
    ['a Constructed replay', fixture('synthetic-constructed.hpr'), 'ok'],
    ['Constructed without a step', 'HPR4\n{"kind":"constructed","events":1}\nT 1 0\n', 'no-steps'],
    ['HPR3 Battlegrounds (no steps)', `HPR3\n${bg}\nT 1 0\n`, 'no-steps'],
    ['HPR1', `HPR1\n${bg}\n`, 'unsupported'],
    ['HPR7', `HPR7\n${bg}\n`, 'unsupported'],
    ['over 8 MiB of text', `HPR4\n${bg}\n${'x'.repeat(8 * 1024 * 1024)}`, 'too-large'],
  ])('%s → %s', async (_, text, expected) => {
    expect(errorOf(await loadReplay({ kind: 'text', text }, offline))).toBe(expected);
  });

  it('a cut-off recording plays, with the banner flag', async () => {
    const loaded = replayOf(await loadReplay({ kind: 'text', text: truncated('battlegrounds-5th.web.hpr') }, offline));

    expect(loaded.replay.truncated).toBe(true);
    expect(loaded.replay.steps.length).toBeGreaterThan(0);
  });

  it('?src: the file at a URL, gzip or text', async () => {
    const text = fixture('battlegrounds-5th.web.hpr');
    const gzip = new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip')));
    const site = server({ '/a.hpr': () => new Response(text), '/b.hpr': () => gzip });

    expect(errorOf(await loadReplay({ kind: 'url', url: '/a.hpr' }, site))).toBe('ok');
    expect(errorOf(await loadReplay({ kind: 'url', url: '/b.hpr' }, site))).toBe('ok');
    expect(errorOf(await loadReplay({ kind: 'url', url: '/missing.hpr' }, site))).toBe('not-found');
  });
});

describe('size, checked before the file or the answer is read', () => {
  const gzipMagic = new Uint8Array([0x1f, 0x8b]);
  /** A body that never ends, chunk after chunk starting with `head`: only a reader that stops gets an answer. */
  function endless(head: Uint8Array, counter: { chunks: number }): Response {
    return new Response(new ReadableStream<Uint8Array>({
      pull(controller) {
        const chunk = new Uint8Array(64 * 1024);
        if (counter.chunks === 0) chunk.set(head);
        counter.chunks++;
        controller.enqueue(chunk);
      },
    }));
  }

  it('a picked gzip file over 512 KiB, a text file over 8 MiB: too large', async () => {
    const gzip = new Blob([gzipMagic, new Uint8Array(MAX_GZIP_BYTES - 1)]);
    const text = new Blob(['HPR4\n', 'x'.repeat(MAX_TEXT_BYTES)]);

    expect(errorOf(await loadReplay({ kind: 'file', file: gzip }, offline))).toBe('too-large');
    expect(errorOf(await loadReplay({ kind: 'file', file: text }, offline))).toBe('too-large');
  });

  it('a picked file within the limits reads, gzip or text', async () => {
    const text = fixture('battlegrounds-5th.web.hpr');
    const gzip = await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).blob();

    expect(errorOf(await loadReplay({ kind: 'file', file: new Blob([text]) }, offline))).toBe('ok');
    expect(errorOf(await loadReplay({ kind: 'file', file: gzip }, offline))).toBe('ok');
  });

  it('?src: a gzip answer is read up to 512 KiB, a text answer up to 8 MiB, then dropped', async () => {
    const gzip = { chunks: 0 };
    const text = { chunks: 0 };
    const site = server({ '/gzip.hpr': () => endless(gzipMagic, gzip), '/text.hpr': () => endless(new Uint8Array([72, 80]), text) });

    expect(errorOf(await loadReplay({ kind: 'url', url: '/gzip.hpr' }, site))).toBe('too-large');
    expect(errorOf(await loadReplay({ kind: 'url', url: '/text.hpr' }, site))).toBe('too-large');
    expect(gzip.chunks * 64 * 1024).toBeLessThanOrEqual(MAX_GZIP_BYTES + 2 * 64 * 1024);
    expect(text.chunks * 64 * 1024).toBeLessThanOrEqual(MAX_TEXT_BYTES + 2 * 64 * 1024);
  });

  it('a declared Content-Length over the limit is not read', async () => {
    const counter = { chunks: 0 };
    const answer = endless(gzipMagic, counter);
    const declared = new Response(answer.body, { headers: { 'content-length': String(MAX_GZIP_BYTES + 1) } });

    expect(errorOf(await loadReplay({ kind: 'url', url: '/big.hpr' }, server({ '/big.hpr': () => declared })))).toBe('too-large');
    expect(counter.chunks).toBeLessThanOrEqual(2);
  });

  it('?id: an answer over 16 MiB is too large', async () => {
    const counter = { chunks: 0 };
    const site = server({ '/api/v1/replays/Ab3dE6gH9k': () => endless(new Uint8Array([123, 32]), counter) });

    expect(errorOf(await loadReplay({ kind: 'site', id: 'Ab3dE6gH9k' }, site))).toBe('too-large');
  });

  it('exactly 512 KiB of gzip and exactly 8 MiB of text are within the limits', async () => {
    const gzip = new Blob([gzipMagic, new Uint8Array(MAX_GZIP_BYTES - 2)]);
    const text = new Blob(['x'.repeat(MAX_TEXT_BYTES)]);
    const answer = new Uint8Array(MAX_GZIP_BYTES);
    answer.set(gzipMagic);

    expect(gzip.size).toBe(MAX_GZIP_BYTES);
    expect(errorOf(await loadReplay({ kind: 'file', file: gzip }, offline))).not.toBe('too-large');
    expect(errorOf(await loadReplay({ kind: 'file', file: text }, offline))).not.toBe('too-large');
    const site = server({ '/at-limit.hpr': () => new Response(answer) });
    expect(errorOf(await loadReplay({ kind: 'url', url: '/at-limit.hpr' }, site))).not.toBe('too-large');
  });
});

describe('failures while reading', () => {
  it('a picked file that can no longer be read → unknown', async () => {
    const file = new Blob(['HPR4\n']);
    Object.defineProperty(file, 'arrayBuffer', { value: () => Promise.reject(new DOMException('gone', 'NotReadableError')) });

    expect(errorOf(await loadReplay({ kind: 'file', file }, offline))).toBe('unknown');
  });

  it('a gzip file where the browser has no DecompressionStream → no-gzip, a text file still reads', async () => {
    const text = fixture('battlegrounds-5th.web.hpr');
    const gzip = await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).blob();
    const original = globalThis.DecompressionStream;
    Reflect.deleteProperty(globalThis, 'DecompressionStream');
    try {
      expect(errorOf(await loadReplay({ kind: 'file', file: gzip }, offline))).toBe('no-gzip');
      expect(errorOf(await loadReplay({ kind: 'file', file: new Blob([text]) }, offline))).toBe('ok');
    } finally {
      globalThis.DecompressionStream = original;
    }
  });

  it('?src and ?id: headers come, the body stalls → network within the timeout', async () => {
    const site = server({ '/a.hpr': stalled, '/api/v1/replays/Ab3dE6gH9k': stalled });

    expect(errorOf(await loadReplay({ kind: 'url', url: '/a.hpr' }, site, 20))).toBe('network');
    expect(errorOf(await loadReplay({ kind: 'site', id: 'Ab3dE6gH9k' }, site, 20))).toBe('network');
  });

  it('a slow body that keeps coming is not cut: the deadline counts from the last byte', async () => {
    const text = new TextEncoder().encode(fixture('battlegrounds-5th.web.hpr'));
    const slow = (): Response => {
      let at = 0;
      return new Response(new ReadableStream<Uint8Array>({
        async pull(controller) {
          await new Promise(done => setTimeout(done, 10));
          const next = Math.min(text.length, at + Math.ceil(text.length / 8));
          controller.enqueue(text.slice(at, next));
          at = next;
          if (at >= text.length) controller.close();
        },
      }));
    };

    // 8 pieces 10 ms apart: 80 ms in all, twice the 40 ms deadline, never 40 ms without a byte.
    expect(errorOf(await loadReplay({ kind: 'url', url: '/slow.hpr' }, server({ '/slow.hpr': slow }), 40))).toBe('ok');
  });

  it('a body that breaks off → network', async () => {
    const broken = (): Response => new Response(new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array([72, 80]));
        controller.error(new TypeError('connection reset'));
      },
    }));

    expect(errorOf(await loadReplay({ kind: 'url', url: '/b.hpr' }, server({ '/b.hpr': broken })))).toBe('network');
  });
});

describe('a replay of the site (?id=)', () => {
  const id = 'Ab3dE6gH9k';
  const url = `/api/v1/replays/${id}`;
  const answer = { id, kind: 'battlegrounds', createdAt: '2026-12-05T10:00:00Z', header: {},
    text: fixture('battlegrounds-5th.web.hpr'), cardNames: { BG21_001: 'Тест' } };

  it('reads the text and keeps the site\'s card names', async () => {
    const site = server({ [url]: () => json(answer) });
    const loaded = replayOf(await loadReplay({ kind: 'site', id }, site));

    expect(site.asked).toEqual([url]);
    expect(loaded.siteNames).toEqual({ BG21_001: 'Тест' });
    expect(loaded.replay.steps.length).toBe(19);
  });

  it.each<[string, () => Response, ErrorKind]>([
    ['404: deleted or a typo', () => json({ error: 'NOT_FOUND' }, 404), 'not-found'],
    ['500', () => json({}, 500), 'network'],
    ['503 from the proxy', () => new Response('<html>busy</html>', { status: 503 }), 'network'],
    ['200 that is not JSON', () => new Response('<html></html>'), 'network'],
    ['200 without the text', () => json({ id }), 'network'],
    ['Constructed without a step', () => json({ ...answer, kind: 'constructed', text: 'HPR4\n{"kind":"constructed","events":1}\n' }), 'no-steps'],
  ])('%s → %s', async (_, respond, expected) => {
    expect(errorOf(await loadReplay({ kind: 'site', id }, server({ [url]: respond })))).toBe(expected);
  });

  it('offline → network', async () => {
    expect(errorOf(await loadReplay({ kind: 'site', id }, offline))).toBe('network');
  });

  it('no answer within the timeout → network', async () => {
    const hanging: Fetch = (_, init) => new Promise((_, reject) => {
      init?.signal?.addEventListener('abort', () => { reject(new DOMException('aborted', 'AbortError')); });
    });

    expect(errorOf(await loadReplay({ kind: 'site', id }, hanging, 20))).toBe('network');
  });

  it('an id that is not one is not asked for', async () => {
    for (const bad of ['', 'short', 'Ab3dE6gH9k1', '../../etc/x', 'Ab3dE6gH9%']) {
      const site = server({});
      expect(errorOf(await loadReplay({ kind: 'site', id: bad }, site)), bad).toBe('not-found');
      expect(site.asked, bad).toEqual([]);
    }
  });
});

describe('the asset pack', () => {
  const manifest = { schema: 1, images: { 'minion.frame': {} }, art: { pattern: 'art/{cardId}.webp' }, cards: 'cards.json' };

  it('current.json, then the build\'s manifest', async () => {
    const site = server({
      '/replay-assets/current.json': () => json({ build: '37.2.0.258741' }),
      '/replay-assets/37.2.0.258741/manifest.json': () => json(manifest),
    });
    const pack = await loadPack('/replay-assets/', site);

    expect(pack).toEqual({ ok: true, value: { baseUrl: '/replay-assets/37.2.0.258741/', manifest } });
    expect(site.asked).toEqual(['/replay-assets/current.json', '/replay-assets/37.2.0.258741/manifest.json']);
  });

  it.each<[string, Record<string, () => Response>, PackIssue]>([
    ['no current.json', {}, 'missing'],
    ['current.json 500', { '/replay-assets/current.json': () => json({}, 500) }, 'missing'],
    ['current.json not JSON', { '/replay-assets/current.json': () => new Response('<html>') }, 'broken'],
    ['no build in it', { '/replay-assets/current.json': () => json({}) }, 'broken'],
    ['a build that leaves the folder', { '/replay-assets/current.json': () => json({ build: '../secret' }) }, 'broken'],
    ['no manifest', { '/replay-assets/current.json': () => json({ build: '1.0' }) }, 'missing'],
    ['a manifest not JSON', {
      '/replay-assets/current.json': () => json({ build: '1.0' }),
      '/replay-assets/1.0/manifest.json': () => new Response('{"schema":1,'),
    }, 'broken'],
    ['a manifest without its images', {
      '/replay-assets/current.json': () => json({ build: '1.0' }),
      '/replay-assets/1.0/manifest.json': () => json({ schema: 1 }),
    }, 'broken'],
    ['a manifest of another schema', {
      '/replay-assets/current.json': () => json({ build: '1.0' }),
      '/replay-assets/1.0/manifest.json': () => json({ ...manifest, schema: 2 }),
    }, 'version'],
  ])('%s → assets, %s', async (_, routes, issue) => {
    const site = server(routes);
    const pack = await loadPack('/replay-assets/', site);

    expect(errorOf(pack)).toBe('assets');
    expect(pack.ok ? null : pack.issue).toBe(issue);
    expect(site.asked.every(u => u.startsWith('/replay-assets/') && !u.includes('..'))).toBe(true);
  });

  it('offline → assets, missing (the host not reached), with the error', async () => {
    const pack = await loadPack('/replay-assets/', offline);
    expect(errorOf(pack)).toBe('assets');
    expect(pack.ok ? null : [pack.issue, pack.detail]).toEqual(['missing', 'current.json: network']);
  });

  it('cards.json: names in the interface language; nothing when it fails or stalls', async () => {
    const pack = { baseUrl: '/p/', manifest };
    const site = server({ '/p/cards.json': () => json({ BG21_001: { name: { ru: 'Мурлок', en: 'Murloc' } }, X: {} }) });
    const cards = await loadCards(pack, site);

    expect(namesOf(cards, 'en')).toEqual({ BG21_001: 'Murloc' });
    expect(namesOf(cards, 'ru')).toEqual({ BG21_001: 'Мурлок' });
    expect(await loadCards(pack, offline)).toBeUndefined();
    expect(await loadCards(pack, server({ '/p/cards.json': stalled }), 20)).toBeUndefined();
  });

  it('the scene\'s first files are fetched beside cards.json (P4g), portraits.json too (review P4g К2), only inside the pack (review P4g m1)', async () => {
    const scene = { file: 'scene/scene.json', fsm: { file: 'scene/fsm.json' }, portraits: { file: 'scene/portraits.json' } };
    const pack = { baseUrl: '/replay-assets/b/', manifest: { ...manifest, scene } };
    const site = server({
      'http://site.test/replay-assets/b/scene/scene.json': () => json({}),
      'http://site.test/replay-assets/b/scene/fsm.json': () => json({}),
      'http://site.test/replay-assets/b/scene/portraits.json': () => json({}),
    });
    const page = 'http://site.test/replay/x';
    prefetchScene(pack, site, page);
    await Promise.resolve();
    expect(site.asked).toEqual(['scene.json', 'fsm.json', 'portraits.json'].map((f) => `http://site.test/replay-assets/b/scene/${f}`));
    site.asked.length = 0;
    for (const file of ['https://evil.test/x.json', '//evil.test/x.json', '/root.json', '%2e%2e/secret.json', '../secret.json']) {
      prefetchScene({ ...pack, manifest: { ...manifest, scene: { file } } }, site, page);
      prefetchScene({ ...pack, manifest: { ...manifest, scene: { portraits: { file } } } }, site, page);
    }
    prefetchScene({ ...pack, manifest }, site, page);
    expect(site.asked).toEqual([]);
  });

  it('a duplicate scene path shares one bounded read, a failed read allows fallback', async () => {
    const file = 'scene/scene.json';
    const url = 'http://site.test/replay-assets/b/' + file;
    const pack = { baseUrl: '/replay-assets/b/', manifest: { ...manifest, scene: { file, portraits: { file } } } };
    const site = server({ [url]: () => new Response('body') });
    const files = prefetchScene(pack, site, 'http://site.test/replay/x');
    expect(files.size).toBe(1);
    expect(await files.get(url)).toEqual(new TextEncoder().encode('body'));
    expect(site.asked).toEqual([url]);
    const big = server({ [url]: () => new Response('no', { headers: { 'Content-Length': String(33 * 1024 * 1024) } }) });
    expect(await prefetchScene(pack, big, 'http://site.test/replay/x').get(url)).toBeNull();
    expect(await prefetchScene(pack, offline, 'http://site.test/replay/x').get(url)).toBeNull();
  });

  it('ceilings of the pack\'s JSON: current.json 4 KiB, manifest.json 4 MiB, cards.json 16 MiB', async () => {
    const padded = (body: Record<string, unknown>, size: number): Response => {
      const json = JSON.stringify(body);
      return new Response(`${json.slice(0, -1)},"pad":"${'x'.repeat(size - json.length - 9)}"}`);
    };
    const kib = 1024;
    const pack = (current: number, manifestSize: number): Fetch => server({
      '/replay-assets/current.json': () => padded({ build: '1.0' }, current),
      '/replay-assets/1.0/manifest.json': () => padded(manifest, manifestSize),
    });

    expect(errorOf(await loadPack('/replay-assets/', pack(4 * kib, 4 * kib * kib)))).toBe('ok');
    expect(errorOf(await loadPack('/replay-assets/', pack(4 * kib + 1, 1000)))).toBe('assets');
    expect(errorOf(await loadPack('/replay-assets/', pack(100, 4 * kib * kib + 1)))).toBe('assets');
    const cards = (size: number): Fetch => server({ '/p/cards.json': () => padded({ A: { name: { en: 'A' } } }, size) });
    expect(await loadCards({ baseUrl: '/p/', manifest }, cards(16 * kib * kib))).toBeDefined();
    expect(await loadCards({ baseUrl: '/p/', manifest }, cards(16 * kib * kib + 1))).toBeUndefined();
  });

  it('a pack file whose body stalls after the headers → assets, within the timeout', async () => {
    const site = server({ '/replay-assets/current.json': stalled });

    expect(errorOf(await loadPack('/replay-assets/', site, 20))).toBe('assets');
  });
});

describe('the card of each stop', () => {
  const kinds: ErrorKind[] = ['not-replay', 'unsupported', 'constructed', 'no-steps', 'too-large', 'no-gzip', 'not-found',
    'network', 'assets', 'webgl', 'webgl-lost', 'unknown'];

  it('every card has its title and text in both languages', () => {
    for (const lang of ['ru', 'en'] as const) {
      const t = texts(lang);
      for (const kind of kinds) {
        const view = errorView(kind, false);
        expect(t.t(view.title).length, `${lang} ${kind}`).toBeGreaterThan(0);
        expect(t.t(view.body).length, `${lang} ${kind}`).toBeGreaterThan(0);
      }
    }
  });

  it('Try again where a load or a lost board can come back; Reload for the unforeseen; nothing for a missing replay or WebGL', () => {
    const actions = Object.fromEntries(kinds.map(k => [k, errorView(k, false).actions]));

    expect(actions).toEqual({
      'not-replay': [], 'unsupported': [], 'constructed': [], 'no-steps': [], 'too-large': [], 'no-gzip': [], 'not-found': [],
      'network': ['retry'], 'assets': ['retry'], 'webgl': [], 'webgl-lost': ['retry'], 'unknown': ['reload'],
    });
  });

  it('with a file picker a wrong or missing replay offers another; the dev server\'s asset error names HP_ASSETS_DIR', () => {
    for (const kind of ['not-replay', 'unsupported', 'constructed', 'no-steps', 'too-large', 'no-gzip', 'not-found'] as const) {
      expect(errorView(kind, true).actions, kind).toEqual(['pick-other']);
    }

    expect(errorView('assets', true).devLine).toBe('Player.Error.AssetsDev');
    expect(errorView('assets', false).devLine).toBeUndefined();
    expect(texts('ru').t('Player.Error.AssetsDev')).toContain('HP_ASSETS_DIR');
  });

  it(`the pack's stop by its issue: a broken or other-version pack never says "check the connection"`, () => {
    expect(errorView('assets', false, 'broken').title).toBe('Player.Error.PackBroken.Title');
    expect(errorView('assets', false, 'version').title).toBe('Player.Error.PackVersion.Title');
    // A missing pack: the app's own (on the computer) is no link; the site's may be.
    expect(errorView('assets', false, 'missing', true).title).toBe('Player.Error.PackMissing.Title');
    expect(errorView('assets', false, 'missing', false).title).toBe('Player.Error.Assets.Title');
    for (const lang of ['ru', 'en'] as const) {
      const t = texts(lang);
      for (const issue of ['broken', 'version', 'missing'] as const) {
        const body = t.t(errorView('assets', false, issue, true).body);
        expect(body, `${lang} ${issue}`).not.toMatch(/подключени|соединени|connection/i);
      }
    }
  });
});

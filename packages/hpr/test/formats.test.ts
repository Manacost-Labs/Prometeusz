// AC3: which files read, which give which error, and that a damaged line is skipped.
import { describe, expect, it, vi } from 'vitest';
import { inflateInputSize, maxTextLength } from '../src/decode.ts';
import { int, limits } from '../src/fold.ts';
import { decodeHpr, parseHpr } from '../src/index.ts';
import type { ParseResult } from '../src/index.ts';
import { maxHeaderLength, maxLineLength, maxLines } from '../src/parse.ts';
import { fixture, replayOf } from './fixtures.ts';

const battlegrounds = fixture('battlegrounds-5th.web.hpr');
const duos = fixture('duos-partner.web.hpr');

const utf8 = (text: string): Uint8Array => new TextEncoder().encode(text);

async function gzip(text: string): Promise<Uint8Array> {
  const zipped = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Uint8Array(await new Response(zipped).arrayBuffer());
}

async function read(bytes: Uint8Array): Promise<ParseResult> {
  return parseHpr(await decodeHpr(bytes));
}

/** The file with `line` put after its event line `after` (0-based) and the header's event count raised by one. */
function withLine(text: string, after: number, line: string): string {
  const lines = text.split('\n');
  const header = JSON.parse(lines[1] ?? '') as { events: number };
  lines[1] = JSON.stringify({ ...header, events: header.events + 1 });
  lines.splice(2 + after + 1, 0, line);
  return lines.join('\n');
}

const bgHeader = '{"kind":"battlegrounds","truncated":false,"events":1}';

describe('files that read', () => {
  it('a format 4 Battlegrounds file gives its steps', async () => {
    const replay = replayOf(await read(utf8(battlegrounds)));

    expect(replay.version).toBe(4);
    expect(replay.truncated).toBe(false);
    expect(replay.header).toMatchObject({ kind: 'battlegrounds', events: 67, summary: { placement: 5 } });
    expect(replay.steps).toHaveLength(19);
    expect(replay.steps.at(-1)?.frame).toMatchObject({ kind: 'End', phase: 'End', place: 5 });
  });

  it('a Duos file of format 5 shows our partner\'s minions in combat', async () => {
    const replay = replayOf(await read(utf8(duos)));
    const partner = replay.steps.filter(s => s.frame.cards.some(c => c.side === 'P'));

    expect(replay.version).toBe(5);
    expect(partner.length).toBeGreaterThan(0);
    expect(partner.every(s => s.frame.phase === 'Combat')).toBe(true);
    expect(partner[0]?.frame.cards.find(c => c.side === 'P')).toMatchObject({ id: 10, cardId: 'BG25_011', zone: 'PLAY' });
  });

  it('the same file gzipped reads the same', async () => {
    const bytes = await gzip(battlegrounds);

    expect([bytes[0], bytes[1]]).toEqual([0x1f, 0x8b]);
    expect(await read(bytes)).toStrictEqual(parseHpr(battlegrounds));
  });

  it('Windows line ends read the same', () => {
    expect(parseHpr(battlegrounds.replaceAll('\n', '\r\n'))).toStrictEqual(parseHpr(battlegrounds));
  });

  it('a file cut at the event cap says so', () => {
    const replay = replayOf(parseHpr(battlegrounds.replace('"truncated":false', '"truncated":true')));

    expect(replay.truncated).toBe(true);
  });

  it('only the header\'s number of event lines is read', () => {
    // The first 21 event lines end just after the first combat starts.
    const lines = battlegrounds.split('\n');
    lines[1] = (lines[1] ?? '').replace('"events":67', '"events":21');
    const replay = replayOf(parseHpr(lines.join('\n')));

    expect(replay.steps.map(s => s.frame.kind)).toEqual(['Start', 'TurnStart', 'Buy', 'CombatStart']);
  });
});

describe('files that do not', () => {
  it('a format 3 Battlegrounds file has no steps', () => {
    const text = 'HPR3\n{"kind":"battlegrounds","truncated":false,"events":0}\n{"rounds":[],"lobby":[]}\n';

    expect(parseHpr(text)).toStrictEqual({ ok: false, error: 'NO_STEPS' });
  });

  it('a Constructed file is not Battlegrounds', () => {
    const text = 'HPR4\n{"kind":"constructed","summary":{"mode":"Ranked"},"truncated":false,"events":2}\n'
      + 'E 1 L PLAY 0 HERO_09 HERO HEALTH=30\nT 1 L 0\n';

    expect(parseHpr(text)).toStrictEqual({ ok: false, error: 'NOT_BATTLEGROUNDS' });
  });

  it('a header without a kind is Constructed, as Hearthpulse reads it', () => {
    expect(parseHpr('HPR4\n{"events":1}\nT 1 0\n')).toStrictEqual({ ok: false, error: 'NOT_BATTLEGROUNDS' });
  });

  it.each(['HPR1', 'HPR6', 'HPR7', 'HPR12'])('%s is a format this version does not read', magic => {
    expect(parseHpr(`${magic}\n${bgHeader}\nT 1 0\n`)).toStrictEqual({ ok: false, error: 'UNSUPPORTED_FORMAT' });
  });

  it.each([
    ['an empty file', ''],
    ['a format line only', 'HPR4'],
    ['another magic', `HPRX\n${bgHeader}\nT 1 0\n`],
    ['a header that is not JSON', 'HPR4\n{"kind":"battlegrounds",\nT 1 0\n'],
    ['a header that is not an object', 'HPR4\n[1]\nT 1 0\n'],
    ['a header of null', 'HPR4\nnull\nT 1 0\n'],
    ['an event count that is not a number', 'HPR4\n{"kind":"battlegrounds","events":"1"}\nT 1 0\n'],
    ['a summary of another shape', 'HPR4\n{"kind":"battlegrounds","events":1,"summary":{"placement":"5"}}\nT 1 0\n'],
    ['minion types of another shape', 'HPR4\n{"kind":"battlegrounds","events":1,"summary":{"tribes":"BEAST"}}\nT 1 0\n'],
    ['a minion type that is no string', 'HPR4\n{"kind":"battlegrounds","events":1,"summary":{"tribes":["BEAST",1]}}\nT 1 0\n'],
    ['plain text', 'hello\nworld\n'],
  ])('%s is not a replay', (_, text) => {
    expect(parseHpr(text)).toStrictEqual({ ok: false, error: 'NOT_A_REPLAY' });
  });

  it('bytes that are no text are not a replay', async () => {
    let seed = 7;
    const noise = Uint8Array.from({ length: 4096 }, () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) & 0xff);

    expect(await read(noise)).toStrictEqual({ ok: false, error: 'NOT_A_REPLAY' });
  });

  it('a gzip stream that does not inflate is not a replay', async () => {
    const broken = (await gzip(battlegrounds)).slice(0, 40);

    expect(await decodeHpr(broken)).toBe('');
    expect(await read(broken)).toStrictEqual({ ok: false, error: 'NOT_A_REPLAY' });
    expect(await read(Uint8Array.of(0x1f, 0x8b, 1, 2, 3))).toStrictEqual({ ok: false, error: 'NOT_A_REPLAY' });
  });

  it.each([
    ['no events', '{"kind":"battlegrounds","events":0}', 'T 1 0'],
    ['events that make no step', '{"kind":"battlegrounds","events":1}', 'V L RESOURCES 3'],
  ])('a Battlegrounds file with %s has no steps', (_, header, line) => {
    expect(parseHpr(`HPR4\n${header}\n${line}\n`)).toStrictEqual({ ok: false, error: 'NO_STEPS' });
  });
});

describe('a damaged line', () => {
  const frames = replayOf(parseHpr(battlegrounds)).steps;

  // Put inside the first combat's step `M ATTACK 9 6`, after its `V 6 DAMAGE 2` (event line 28).
  it.each([
    'V x ATK y',
    'V 6 ATK',
    'V L RESOURCES',
    'V',
    'E 6 L PLAY x BG26_801 MINION ATK=99',
    'E 6 L PLAY 1',
    'E 6 Q PLAY 1 BG26_801 MINION ATK=99',
    'E x L PLAY 1 BG26_801 MINION',
    'T x 0',
    'F 3',
    'f WIN x 0',
    'f DRAW 0 0',
    'M ATTACK 6 x',
    'M',
    'C HERO -',
    'C FOO - A,B',
    'R x',
    'L 1 L TB_BaconShop_HERO_50 1 x 0 2',
    'L 2147483648 L TB_BaconShop_HERO_50 1 30 0 2',
    'X 99999999999',
    'Z 6',
    'Z 6 1.5',
  ])('"%s" is skipped and the steps stay as without it', line => {
    expect(replayOf(parseHpr(withLine(battlegrounds, 31, line))).steps).toStrictEqual(frames);
  });

  it.each(['Y 777', 'X 777', 'Z 777 1', 'V 777 ATK 1', 'G {}', 'S MAIN_READY', ''])(
    '"%s" about a card never shown, or a line of no kind read, changes nothing',
    line => {
      expect(replayOf(parseHpr(withLine(battlegrounds, 31, line))).steps).toStrictEqual(frames);
    },
  );

  it('a tag value that does not read is 0, as int.TryParse gives', () => {
    const steps = replayOf(parseHpr(withLine(battlegrounds, 31, 'V 6 ATK 9x'))).steps;
    const attack = steps.find(s => s.frame.kind === 'Attack' && s.frame.actor?.id === 9);

    expect(attack?.changes).toContainEqual({ kind: 'tag', id: 6, tag: 'ATK', value: 0 });
    expect(attack?.frame.cards.find(c => c.id === 6)?.attack).toBe(0);
  });
});

describe('numbers as .NET reads them', () => {
  it.each([
    ['0', 0], ['7', 7], ['007', 7], ['+7', 7], ['-7', -7], [' 7\t', 7], ['2147483647', 2147483647],
    ['-2147483648', -2147483648],
  ])('"%s" is %d', (text, value) => {
    expect(int(text)).toBe(value);
  });

  it.each(['', ' ', '-', '+-1', '7a', '1.5', '1e3', '0x10', '2147483648', '-2147483649', '99999999999999999999', '٣'])(
    '"%s" does not read',
    text => {
      expect(int(text)).toBeUndefined();
    },
  );

  it('minus zero is zero', () => {
    expect(Object.is(int('-0'), 0)).toBe(true);
  });
});

describe('format 2', () => {
  it.each([
    ['constructed', 'NOT_BATTLEGROUNDS'],
    ['battlegrounds', 'NO_STEPS'],
  ])('a %s file of format 2 gives %s', (kind, error) => {
    expect(parseHpr(`HPR2\n{"kind":"${kind}","events":1}\nT 1 L 0\n`)).toStrictEqual({ ok: false, error });
  });
});

describe('the header', () => {
  it('keeps only the fields of its type; the summary keeps all of its own', () => {
    const text = battlegrounds.replace('{"kind":"battlegrounds",', '{"kind":"battlegrounds","localRank":"Gold 5",');
    const header = replayOf(parseHpr(text)).header;

    expect(Object.keys(header).sort()).toEqual(['events', 'kind', 'summary', 'truncated']);
    expect(header.summary).toMatchObject({ gameType: 'GT_BATTLEGROUNDS', finalHand: ['BGS_039'] });
  });

  it("gives the lobby's minion types (`summary.tribes`): as written, empty, or absent", () => {
    const types = ['ABERRATION', 'DEMON', 'ELEMENTAL', 'QUILBOAR', 'UNDEAD'];
    const withTypes = battlegrounds.replace('"tribes":[]', `"tribes":${JSON.stringify(types)}`);
    expect(replayOf(parseHpr(withTypes)).header.summary?.tribes).toEqual(types);
    expect(replayOf(parseHpr(battlegrounds)).header.summary?.tribes).toEqual([]);
    expect(replayOf(parseHpr(battlegrounds.replace('"tribes":[],', ''))).header.summary?.tribes).toBeUndefined();
    expect(replayOf(parseHpr(battlegrounds.replace('"tribes":[]', '"tribes":null'))).header.summary?.tribes).toBeNull();
  });
});

/** A Battlegrounds file of these event lines. */
function file(events: string[]): string {
  return ['HPR4', JSON.stringify({ kind: 'battlegrounds', events: events.length }), ...events, ''].join('\n');
}

describe('size ceilings, as the site\'s', () => {
  it('8 MiB of text read; one character more is too large', () => {
    // The padding is a last line after the G line, which no step reads.
    const fits = `${battlegrounds}${'x'.repeat(maxTextLength - battlegrounds.length)}`;

    expect(fits).toHaveLength(maxTextLength);
    expect(parseHpr(fits).ok).toBe(true);
    expect(parseHpr(`${fits}x`)).toStrictEqual({ ok: false, error: 'TOO_LARGE' });
  });

  it('100 000 events with the format line, the header and the G line read; one line more is too large', () => {
    const events = ['E 1 L PLAY 0 TB_BaconShop_HERO_01 HERO', 'T 1 0', ...Array<string>(maxLines - 2).fill('V L RESOURCES 3')];
    const fits = `${file(events)}G {}`;

    expect(fits.split('\n')).toHaveLength(maxLines + 3);
    expect(replayOf(parseHpr(fits)).steps.map(s => s.frame.kind)).toEqual(['Start', 'TurnStart']);
    expect(parseHpr(`${fits}${'\n'.repeat(50_000)}`).ok).toBe(true);
    expect(parseHpr(`${fits}\nG {}`)).toStrictEqual({ ok: false, error: 'TOO_LARGE' });
  });

  it('a header line of 64 KiB reads; a longer one is no replay', () => {
    const header = (length: number): string => {
      const bare = '{"kind":"battlegrounds","events":2,"summary":{"pad":""}}';
      return bare.replace('"pad":""', `"pad":"${'x'.repeat(length - bare.length)}"`);
    };
    const text = (length: number): string => `HPR4\n${header(length)}\nE 1 L PLAY 0 TB_BaconShop_HERO_01 HERO\nT 1 0\n`;

    expect(header(maxHeaderLength)).toHaveLength(maxHeaderLength);
    expect(parseHpr(text(maxHeaderLength)).ok).toBe(true);
    expect(parseHpr(text(maxHeaderLength + 1))).toStrictEqual({ ok: false, error: 'NOT_A_REPLAY' });
  });

  it('a gzip bomb is inflated no further than the ceiling', async () => {
    const bomb = await gzip(`HPR4\n${bgHeader}\n${'\n'.repeat(2 * maxTextLength)}`);
    const text = await decodeHpr(bomb);

    expect(bomb.length).toBeLessThan(64 * 1024);
    expect(text.length).toBeGreaterThan(maxTextLength);
    expect(text.length).toBeLessThan(maxTextLength + 1024 * 1024);
    expect(parseHpr(text)).toStrictEqual({ ok: false, error: 'TOO_LARGE' });
  });

  it('plain bytes over the ceiling are read no further either', async () => {
    const text = await decodeHpr(new Uint8Array(3 * maxTextLength).fill(0x41));

    expect(text.length).toBeLessThan(maxTextLength + 128 * 1024);
    expect(parseHpr(text)).toStrictEqual({ ok: false, error: 'TOO_LARGE' });
  });

  it('an event line of 512 characters reads; a longer one is skipped as damaged', () => {
    // `V n TAG v` reads its first four tokens; the rest pads the line to its length.
    const line = (length: number): string => `V 6 ATK 99 ${'x'.repeat(length - 'V 6 ATK 99 '.length)}`;
    const attack = (text: string): number | undefined => replayOf(parseHpr(text)).steps
      .find(s => s.frame.kind === 'Attack' && s.frame.actor?.id === 9)?.frame.cards.find(c => c.id === 6)?.attack;

    expect(line(maxLineLength)).toHaveLength(maxLineLength);
    expect(attack(withLine(battlegrounds, 31, line(maxLineLength)))).toBe(99);
    expect(replayOf(parseHpr(withLine(battlegrounds, 31, line(maxLineLength + 1)))).steps)
      .toStrictEqual(replayOf(parseHpr(battlegrounds)).steps);
  });

  it('feeds the inflater 4 KiB at a time', async () => {
    const Real = globalThis.DecompressionStream;
    const written: number[] = [];
    vi.stubGlobal('DecompressionStream', class {
      readonly readable: ReadableStream<Uint8Array>;
      readonly writable: WritableStream<BufferSource>;
      constructor(format: CompressionFormat) {
        const inner = new Real(format);
        const spy = new TransformStream<BufferSource, BufferSource>({
          transform(chunk, controller) {
            written.push(chunk.byteLength);
            controller.enqueue(chunk);
          },
        });
        void spy.readable.pipeTo(inner.writable).catch(() => undefined);
        this.readable = inner.readable;
        this.writable = spy.writable;
      }
    });
    try {
      const noise = Array.from({ length: 20_000 }, (_, i) => String((i * 7919) % 100_003)).join(' ');
      const bytes = await gzip(`${battlegrounds}${noise}`);

      expect(await decodeHpr(bytes)).toMatch(/^HPR4\n/);
      expect(bytes.length).toBeGreaterThan(4 * inflateInputSize);
      expect(written.length).toBeGreaterThan(4);
      expect(Math.max(...written)).toBeLessThanOrEqual(inflateInputSize);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('a file within the grammar that would take all memory is cut', () => {
  it('at more cards shown at once than the ceiling', () => {
    const events = ['T 1 0'];
    for (let id = 1; id <= 1000; id++) events.push(`E ${String(id)} L PLAY 1 BGS_004 MINION ATK=1 HEALTH=1`, 'M BUY -');
    const replay = replayOf(parseHpr(file(events)));

    expect(replay.truncated).toBe(true);
    expect(Math.max(...replay.steps.map(s => s.frame.cards.length))).toBe(limits.shownCards);
    expect(replay.steps.length).toBeLessThanOrEqual(limits.shownCards + 2);
  });

  it('at more leaderboard rows than the ceiling', () => {
    const events = ['T 1 0'];
    for (let slot = 0; slot < 99; slot++) events.push(`L ${String(slot)} - BG20_HERO_102 1 30 0 1`, 'M REFRESH -');
    const replay = replayOf(parseHpr(file(events)));

    expect(replay.truncated).toBe(true);
    expect(Math.max(...replay.steps.map(s => s.frame.leaderboard.length))).toBe(limits.leaders);
  });

  it('at more cards over all frames than the ceiling', () => {
    const shown = Array.from({ length: 100 }, (_, i) => `E ${String(i + 1)} L PLAY 1 BGS_004 MINION ATK=1 HEALTH=1`);
    const replay = replayOf(parseHpr(file(['T 1 0', ...shown, ...Array<string>(50_000).fill('M BUY -')])));
    const snapshots = replay.steps.reduce((sum, s) => sum + s.frame.cards.length + s.frame.leaderboard.length, 0);

    expect(replay.truncated).toBe(true);
    expect(snapshots).toBeLessThanOrEqual(limits.snapshots);
    expect(snapshots).toBeGreaterThan(limits.snapshots - 200);
  });

  it('a ceiling met before the first frame is too large, not a file without steps', () => {
    const cards = Array.from({ length: limits.shownCards + 1 }, (_, i) => `E ${String(i + 1)} L PLAY 1 BGS_004 MINION`);
    const rows = Array.from({ length: limits.leaders + 1 }, (_, i) => `L ${String(i)} - BG20_HERO_102 1 30 0 1`);

    expect(parseHpr(file(['T 1 0', ...cards]))).toStrictEqual({ ok: false, error: 'TOO_LARGE' });
    expect(parseHpr(file([...rows, 'T 1 0']))).toStrictEqual({ ok: false, error: 'TOO_LARGE' });
    expect(replayOf(parseHpr(file(['T 1 0', ...cards.slice(0, -1)]))).truncated).toBe(false);
  });

  it('an open choice keeps at most 16 picks, however many follow', () => {
    const events = ['E 1 L PLAY 0 TB_BaconShop_HERO_01 HERO', 'T 1 0', 'C DISCOVER - BGS_004,BGS_039',
      ...Array<string>(30_000).fill('c BGS_004'), 'M BUY -'];
    const choice = replayOf(parseHpr(file(events))).steps.find(s => s.frame.kind === 'Choice')?.frame.choice;

    expect(choice?.picked).toHaveLength(limits.options);
  });

  it('a closed choice keeps at most 16 picks, however many follow', () => {
    const events = ['E 1 L PLAY 0 TB_BaconShop_HERO_01 HERO', 'T 1 0', 'C DISCOVER - BGS_004,BGS_039', 'M BUY -',
      ...Array<string>(30_000).fill('c BGS_004')];
    const choice = replayOf(parseHpr(file(events))).steps.find(s => s.frame.kind === 'Choice')?.frame.choice;

    expect(choice?.picked).toHaveLength(limits.options);
  });

  it('a choice of 16 options reads; one of 17 is a damaged line', () => {
    const kinds = (count: number): string[] => {
      const options = Array.from({ length: count }, (_, i) => `BGS_${String(i)}`).join(',');
      return replayOf(parseHpr(file(['E 1 L PLAY 0 TB_BaconShop_HERO_01 HERO', 'T 1 0', `C DISCOVER - ${options}`,
        'M BUY -']))).steps.map(s => s.frame.kind);
    };

    expect(kinds(limits.options)).toEqual(['Start', 'TurnStart', 'Choice', 'Buy']);
    expect(kinds(limits.options + 1)).toEqual(['Start', 'TurnStart', 'Buy']);
  });
});

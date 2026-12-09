import { maxTextLength } from './decode.ts';
import { fold } from './fold.ts';
import type { BgReplay, ParseError, ParseResult, ReplayHeaderJson } from './types.ts';

/** Event lines at most, as the site's `REPLAY_MAX_LINES` (the format line, the header and the G line come on top). */
export const maxLines = 100_000;

/** A longer event line is skipped as damaged, as the site's `REPLAY_MAX_LINE_LENGTH`. */
export const maxLineLength = 512;

/** A longer header line is not a replay, as Hearthpulse's `ReplayStore.MaxHeaderChars` (real ones are under 2 KB). */
export const maxHeaderLength = 64 * 1024;

/**
 * Reads a Battlegrounds replay of format 4 or 5 into its steps. Older formats, other modes and files without steps
 * give an error instead (`ReplayFile.Read` and `BattlegroundsMatchReplay.From` in Hearthpulse).
 */
export function parseHpr(text: string): ParseResult {
  if (text.length > maxTextLength || lineCount(text) > maxLines + 3) return fail('TOO_LARGE');
  const magicEnd = lineEnd(text, 0);
  const magic = trimCr(text.slice(0, magicEnd));
  const version = versionOf(magic);
  if (version === undefined) return fail(/^HPR[0-9]+$/.test(magic) ? 'UNSUPPORTED_FORMAT' : 'NOT_A_REPLAY');
  if (magicEnd === text.length) return fail('NOT_A_REPLAY');
  const headerEnd = lineEnd(text, magicEnd + 1);
  if (headerEnd - (magicEnd + 1) > maxHeaderLength) return fail('NOT_A_REPLAY');
  const header = readHeader(text.slice(magicEnd + 1, headerEnd));
  if (header === undefined) return fail('NOT_A_REPLAY');
  if (header.kind !== 'battlegrounds') return fail('NOT_BATTLEGROUNDS');
  if (version < 4 || header.events <= 0) return fail('NO_STEPS');

  // The event lines; after them comes the G line of rounds and lobby.
  const events: string[] = [];
  let read = 0;
  for (let start = headerEnd + 1; start <= text.length && read < header.events;) {
    const end = lineEnd(text, start);
    const line = trimCr(text.slice(start, end));
    start = end + 1;
    if (line.length === 0) continue;
    read++;
    if (line.length <= maxLineLength) events.push(line);
  }

  const { steps, cut } = fold(events);
  // A ceiling met before the first frame: the file is too large, not empty.
  if (steps.length === 0) return fail(cut ? 'TOO_LARGE' : 'NO_STEPS');
  const replay: BgReplay = {
    version: version === 5 ? 5 : 4, header, truncated: header.truncated === true || cut, steps,
  };
  return { ok: true, replay };
}

/** The formats read: 4 and 5 step by step, 2 and 3 only to say they have no steps. */
function versionOf(magic: string): number | undefined {
  switch (magic) {
    case 'HPR5': return 5;
    case 'HPR4': return 4;
    case 'HPR3': return 3;
    case 'HPR2': return 2;
    default: return undefined;
  }
}

/** The header's fields this package types (a missing kind is "constructed", missing events 0, as Hearthpulse reads). */
function readHeader(line: string): ReplayHeaderJson | undefined {
  let json: unknown;
  try {
    json = JSON.parse(line);
  } catch {
    return undefined;
  }

  if (typeof json !== 'object' || json === null || Array.isArray(json)) return undefined;
  const { kind = 'constructed', events = 0, truncated, summary } = json as Record<string, unknown>;
  if (typeof kind !== 'string' || typeof events !== 'number' || !Number.isInteger(events)) return undefined;
  if (truncated !== undefined && typeof truncated !== 'boolean') return undefined;
  if (summary !== undefined && summary !== null && !isSummary(summary)) return undefined;
  return {
    kind,
    events,
    ...(truncated !== undefined && { truncated }),
    ...(isSummary(summary) && { summary: withDeity(summary) }),
  };
}

/** A card id as the format writes it (`[A-Za-z0-9_]{1,64}`). */
const CARD_ID = /^[A-Za-z0-9_]{1,64}$/;

/**
 * The summary with the Deity's fields kept only in their form (a dbf id 1 to 2^31 - 1, a card id of the format,
 * `deitySigils` a boolean): a field of another form is left out, not the file (P1b and P1c wrote them after the
 * format's version, so no reader refuses).
 */
function withDeity(summary: NonNullable<ReplayHeaderJson['summary']>): NonNullable<ReplayHeaderJson['summary']> {
  const { deityDbfId, deityCardId, deitySigils } = summary as Record<string, unknown>;
  const dbfOk = deityDbfId === undefined
    || (typeof deityDbfId === 'number' && Number.isInteger(deityDbfId) && deityDbfId > 0 && deityDbfId <= 0x7fffffff);
  const cardOk = deityCardId === undefined || (typeof deityCardId === 'string' && CARD_ID.test(deityCardId));
  const sigilsOk = deitySigils === undefined || typeof deitySigils === 'boolean';
  if (dbfOk && cardOk && sigilsOk) return summary;
  const copy = { ...summary };
  if (!dbfOk) delete copy.deityDbfId;
  if (!cardOk) delete copy.deityCardId;
  if (!sigilsOk) delete copy.deitySigils;
  return copy;
}

/** The summary's fields this package types; the rest passes through. */
function isSummary(value: unknown): value is NonNullable<ReplayHeaderJson['summary']> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const { mode, heroCardId, placement, tribes } = value as Record<string, unknown>;
  return (mode === undefined || typeof mode === 'string') && (heroCardId === undefined || typeof heroCardId === 'string')
    && (placement === undefined || Number.isInteger(placement))
    && (tribes === undefined || tribes === null || (Array.isArray(tribes) && tribes.every((t) => typeof t === 'string')));
}

/** Lines as the site counts them: trailing empty lines left out. */
function lineCount(text: string): number {
  let end = text.length;
  while (end > 0 && (text.charCodeAt(end - 1) === 0x0a || text.charCodeAt(end - 1) === 0x0d)) end--;
  let count = 1;
  for (let at = text.indexOf('\n'); at >= 0 && at < end; at = text.indexOf('\n', at + 1)) count++;
  return count;
}

/** Where the line starting at `start` ends: its `\n` or the end of the text. */
function lineEnd(text: string, start: number): number {
  const end = text.indexOf('\n', start);
  return end < 0 ? text.length : end;
}

/** `TrimEnd('\r')`. */
function trimCr(line: string): string {
  let end = line.length;
  while (end > 0 && line.charCodeAt(end - 1) === 0x0d) end--;
  return end === line.length ? line : line.slice(0, end);
}

function fail(error: ParseError): ParseResult {
  return { ok: false, error };
}

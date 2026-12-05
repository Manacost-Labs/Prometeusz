import { fold } from './fold.ts';
import type { BgReplay, ParseError, ParseResult, ReplayHeaderJson } from './types.ts';

/**
 * Reads a Battlegrounds replay of format 4 or 5 into its steps. Older formats, other modes and files without steps
 * give an error instead (`ReplayFile.Read` and `BattlegroundsMatchReplay.From` in Hearthpulse).
 */
export function parseHpr(text: string): ParseResult {
  const lines = text.split('\n');
  const magic = trimCr(lines[0] ?? '');
  const version = versionOf(magic);
  if (version === undefined) return fail(/^HPR[0-9]+$/.test(magic) ? 'UNSUPPORTED_FORMAT' : 'NOT_A_REPLAY');
  const header = lines.length < 2 ? undefined : readHeader(lines[1] ?? '');
  if (header === undefined) return fail('NOT_A_REPLAY');
  if (header.kind !== 'battlegrounds') return fail('NOT_BATTLEGROUNDS');
  if (version < 4 || header.events <= 0) return fail('NO_STEPS');

  // The event lines; after them comes the G line of rounds and lobby.
  const events: string[] = [];
  for (let i = 2; i < lines.length && events.length < header.events; i++) {
    const line = trimCr(lines[i] ?? '');
    if (line.length > 0) events.push(line);
  }

  const steps = fold(events);
  if (steps.length === 0) return fail('NO_STEPS');
  const replay: BgReplay = { version: version === 5 ? 5 : 4, header, truncated: header.truncated === true, steps };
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

/** The header line, typed as Hearthpulse reads it (a missing kind is "constructed", missing events 0). */
function readHeader(line: string): ReplayHeaderJson | undefined {
  let json: unknown;
  try {
    json = JSON.parse(line);
  } catch {
    return undefined;
  }

  if (typeof json !== 'object' || json === null || Array.isArray(json)) return undefined;
  const { kind = 'constructed', events = 0, truncated, summary, ...rest } = json as Record<string, unknown>;
  if (typeof kind !== 'string' || typeof events !== 'number' || !Number.isInteger(events)) return undefined;
  if (truncated !== undefined && typeof truncated !== 'boolean') return undefined;
  if (summary !== undefined && summary !== null && !isSummary(summary)) return undefined;
  return {
    ...rest,
    kind,
    events,
    ...(truncated !== undefined && { truncated }),
    ...(isSummary(summary) && { summary }),
  };
}

/** The summary's fields this package types; the rest passes through. */
function isSummary(value: unknown): value is NonNullable<ReplayHeaderJson['summary']> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const { mode, heroCardId, placement } = value as Record<string, unknown>;
  return (mode === undefined || typeof mode === 'string') && (heroCardId === undefined || typeof heroCardId === 'string')
    && (placement === undefined || Number.isInteger(placement));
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

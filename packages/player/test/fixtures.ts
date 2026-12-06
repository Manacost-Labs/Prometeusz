import { readFileSync } from 'node:fs';
import { parseHpr } from '@hearthpulse/hpr';
import type { BgReplay } from '@hearthpulse/hpr';

/** A fixture of @hearthpulse/hpr (copied from Hearthpulse, see its README). */
export function fixture(name: string): string {
  return readFileSync(new URL(`../../hpr/test/fixtures/${name}`, import.meta.url), 'utf8');
}

export function replayOf(name: string): BgReplay {
  const parsed = parseHpr(fixture(name));
  if (!parsed.ok) throw new Error(`${name}: ${parsed.error}`);
  return parsed.replay;
}

/** The fixture with its header's `truncated` set, as Hearthpulse writes a recording cut off at its cap. */
export function truncated(name: string): string {
  const lines = fixture(name).split('\n');
  const header = JSON.parse(lines[1] ?? '{}') as Record<string, unknown>;
  lines[1] = JSON.stringify({ ...header, truncated: true });
  return lines.join('\n');
}

// The folder check (`scripts/replay-audit.ts`) finds nothing in our own games, and does find what it is for.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { auditReplay, readReplay } from '../scripts/replay-audit.ts';
import { stdLook } from '../src/constructed/standard.ts';
import { synthetic } from './fixtures.ts';

const file = (name: string) => {
  const r = readReplay(readFileSync(new URL(`../../hpr/test/fixtures/${name}`, import.meta.url)));
  if (typeof r === 'string') throw new Error(r);
  return r;
};

describe('the check of a folder of replays', () => {
  it.each(['battlegrounds-5th.web.hpr', 'battlegrounds-steps.web.hpr', 'duos-partner.web.hpr', 'synthetic-duos.hpr', 'constructed-win.web.hpr', 'synthetic-constructed.hpr'])('has nothing to say of %s', (name) => {
    expect(auditReplay(file(name), { std: stdLook({}) })).toEqual([]);
  });

  it('names an unknown card and a row that is too long', () => {
    const row = Array.from({ length: 8 }, (_, i) => `E ${String(10 + i)} L PLAY ${String(i + 1)} BG_X MINION ATK=1 HEALTH=1`);
    const replay = synthetic(['C HERO - TB_BaconShop_HERO_08', 'c TB_BaconShop_HERO_08', 'E 1 L PLAY 0 TB_BaconShop_HERO_08 HERO HEALTH=30', 'T 1 10', ...row, 'R 1']);
    const found = auditReplay(replay, { known: (id) => id !== 'BG_X' });
    expect(found.map((f) => f.kind)).toEqual(expect.arrayContaining(['card', 'row']));
  });

  it('says why a file is no replay', () => {
    expect(readReplay(Buffer.from('HPR9\n{}\n'))).toBe('UNSUPPORTED_FORMAT');
  });
});

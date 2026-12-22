import { parseReplay, type AnyReplay } from '@hearthpulse/hpr';
import { describe, expect, it } from 'vitest';
import { difference, TOLERANCE } from '../goldens/compare.ts';
import { decodePng, encodePng, type Picture } from '../goldens/png.ts';
import { REPLAYS, replayText } from '../goldens/replays.ts';
import { SCENES } from '../goldens/scenes.ts';
import { mismatch } from '../goldens/store.ts';

// The list of the goldens and the comparison, without the pack and the browser: what CI can check (docs/goldens.md).

const parsed = (text: string): AnyReplay => {
  const result = parseReplay(text);
  if (!result.ok) throw new Error(result.error);
  return result.replay;
};

describe('the replays of the goldens', () => {
  const texts = Object.entries(REPLAYS).map(([name, text]) => [name, text()] as const);

  it.each(texts)('%s is whole and names no player', (_, text) => {
    const [, header = ''] = text.split('\n');
    expect(parsed(text).truncated).toBe(false);
    // A BattleTag, and the fields a name would be in.
    expect(text).not.toMatch(/\p{L}#\d{3,}/u);
    expect(header).not.toMatch(/"(player|opponent)?(name|battleTag|accountId)"/i);
  });

  it('have the rare things', () => {
    const all = texts.map(([, text]) => text).join('\n');
    const rare = {
      secret: /^E \d+ L SECRET 1 EX1_295/m, 'their secret': /^E \d+ O SECRET \d - -/m, weapon: / WEAPON /, location: / LOCATION /,
      quest: /QUEST_PROGRESS_TOTAL=6/, 'Deity sigil': /BACON_DEITY_SIGIL/, 'frozen tavern': /^M FREEZE/m, 'frozen hero': /^V 1 FROZEN 1/m,
      immune: / IMMUNE 1/, golden: /PREMIUM=1/, fatigue: /^V L FATIGUE 1/m, reborn: /REBORN=1/, dormant: /DORMANT=1/,
      trinket: / BATTLEGROUND_TRINKET/, stealth: / STEALTH=1/, silence: / SILENCED=1/, 'ten cards': /^E \d+ L HAND 10 /m,
      'Fatigue twice': /^V L FATIGUE 2/m, 'golden location': / LOCATION PREMIUM=1/, 'golden hero power': / HERO_POWER .*PREMIUM=1/, 'arena run': /"arena":/, pass: /^M PASS \d/m, receive: /^M RECEIVE \d/m,
      finisher: /"finishers":/, 'crystals locked': /^V L OVERLOAD_LOCKED 1/m, 'empty deck': /^D L 0/m, 'the rope': /^r 75 75/m,
    };
    for (const [name, line] of Object.entries(rare)) expect(all, name).toMatch(line);
  });
});

describe('the scenes of the goldens', () => {
  it('have names of their own that make files', () => {
    expect(new Set(SCENES.map(s => s.name)).size).toBe(SCENES.length);
    for (const { name } of SCENES) expect(name).toMatch(/^(bg|duos|std|wild|arena)-[a-z0-9-]+$/);
  });

  it.each(SCENES.map(s => [s.name, s] as const))('%s shows the step it means', (_, scene) => {
    const replay = parsed(replayText(scene));
    expect(replay.steps[scene.step]?.frame.kind).toBe(scene.kind);
    // Only a Constructed game plays its first step.
    if (scene.t !== undefined && replay.kind !== 'constructed') expect(scene.step).toBeGreaterThan(0);
  });

  it('end on every place', () => {
    const ends = (mode: string): number[] => SCENES.filter(s => s.name.startsWith(`${mode}-place-`)).map(s => s.place ?? 0);
    expect(ends('bg')).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(ends('duos')).toEqual([1, 2, 3, 4]);
    for (const place of [2, 8]) {
      const text = replayText({ replay: 'battlegrounds', place });
      expect(text).toContain(`\nR ${place}\n`);
      expect(text).toContain(`"placement":${place}`);
    }
  });
});

describe('the comparison', () => {
  const picture = (change?: (data: Uint8Array) => void): Buffer => {
    const p: Picture = { width: 7, height: 5, data: Uint8Array.from({ length: 7 * 5 * 4 }, (_, i) => (i % 4 === 3 ? 255 : (i * 37) % 200)) };
    change?.(p.data);
    return encodePng(p);
  };

  it('a picture survives its PNG', () => {
    const { width, height, data } = decodePng(picture());
    expect([width, height]).toEqual([7, 5]);
    expect([...data.subarray(0, 8)]).toEqual([0, 37, 74, 255, 148, 185, 22, 255]);
    expect(encodePng({ width, height, data }).equals(picture())).toBe(true);
  });

  it('reads the filters a browser writes', () => {
    // The 3×3 stand-in of e2e/, one colour all over.
    const small = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAMAAAADCAYAAABWKLW/AAAAFElEQVR4nGOMspH7zwAFTDAGBgcAPbkBuT+5YqgAAAAASUVORK5CYII=', 'base64');
    const { width, height, data } = decodePng(small);
    expect([width, height]).toEqual([3, 3]);
    const pixels = new Set(Array.from({ length: 9 }, (_, i) => data.subarray(i * 4, i * 4 + 4).join()));
    expect(pixels.size).toBe(1);
  });

  it('says nothing of a step within the tolerance, and where one pixel went past it', () => {
    expect(difference(picture(), picture())).toBeNull();
    expect(difference(picture(), picture(d => { d[4] = (d[4] ?? 0) + TOLERANCE; }))).toBeNull();
    const found = difference(picture(), picture(d => { d[(7 * 2 + 3) * 4] = 255; }));
    expect(found).toMatchObject({ pixels: 1, box: [3, 2, 1, 1] });
  });

  it('refuses another renderer, browser or pack', () => {
    const here = { renderer: 'Metal', browser: '159', pack: '37.2' };
    expect(mismatch(here, here)).toEqual([]);
    expect(mismatch(here, { ...here, renderer: 'SwiftShader' })).toEqual(['рендерер: эталон «Metal», сейчас «SwiftShader»']);
  });
});

import { describe, expect, it } from 'vitest';
import { RENDER_GEMS } from '../src/scene/index.ts';
import { previewKey } from '../src/ui/preview.ts';
import { hasRenderGems, statMarks } from '../src/ui/preview-stats.ts';

describe('a buffed minion\'s preview shows its live stats over the render (owner 17.12)', () => {
  const stats = { attack: 24, health: 5, attackTone: 'buffed', healthTone: 'plain', golden: false } as const;

  it('places live numbers on the normal and golden Manacost frames even after GPU downsampling', () => {
    expect(statMarks(stats, 'ru', 512, 705)[0]?.at).toEqual(RENDER_GEMS.normalApi.attack);
    expect(statMarks(stats, 'ru', 360, 510)[0]?.at).toEqual(RENDER_GEMS.goldenApi.attack);
    expect(statMarks(stats, 'ru', 404, 558)).toEqual([]);
  });

  it('keeps Constructed stats on the printed gem even at the same size as a tavern card', () => {
    const card = { ...stats, constructed: true };
    expect(statMarks(card, 'ru', 360, 546)[0]?.at).toEqual(RENDER_GEMS.constructed.attack);
    expect(statMarks(card, 'ru', 512, 715)[0]?.at).toEqual(RENDER_GEMS.legendary.attack);
    expect(statMarks(card, 'ru', 512, 710)[0]?.at).toEqual(RENDER_GEMS.signature.attack);
    expect(hasRenderGems(512, 710, false)).toBe(false);
  });

  it('also recognizes the pack shape (512 x 776): the CDN\'s 404 x 558 has its gems elsewhere', () => {
    expect(hasRenderGems(512, 776)).toBe(true);
    expect(hasRenderGems(256, 388)).toBe(true);
    expect(hasRenderGems(404, 558)).toBe(false);
    expect(hasRenderGems(0, 0)).toBe(false);
  });

  it('a gem for each stat not as printed, green when buffed, red when damaged, the golden frame\'s places', () => {
    expect(statMarks(stats, 'ru')).toEqual([{ gem: 'attack', at: RENDER_GEMS.plain.attack, text: '24', tint: '#38f424', digit: 47 }]);
    const both = statMarks({ ...stats, health: 1500, healthTone: 'damaged', golden: true }, 'ru');
    expect(both.map((m) => [m.gem, m.text, m.tint, m.at])).toEqual([
      ['attack', '24', '#38f424', RENDER_GEMS.golden.attack], ['health', '1,5k', '#ff5a4c', RENDER_GEMS.golden.health],
    ]);
    expect(statMarks({ ...stats, attackTone: 'plain' }, 'en')).toEqual([]);
  });

  it('two copies of a card with other stats are two previews', () => {
    const spot = { cardId: 'BG32_820', left: 0, top: 0, width: 1, height: 1, hero: false };
    expect(previewKey(spot)).toBe('BG32_820');
    expect(previewKey({ ...spot, stats })).not.toBe(previewKey({ ...spot, stats: { ...stats, attack: 25 } }));
  });
});

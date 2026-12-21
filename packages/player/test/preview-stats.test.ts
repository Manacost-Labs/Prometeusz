import { describe, expect, it } from 'vitest';
import { costGem, RENDER_GEMS } from '../src/scene/index.ts';
import { previewKey } from '../src/ui/preview.ts';
import { costMark, statMarks } from '../src/ui/preview-stats.ts';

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
    expect(statMarks(stats, 'ru', 512, 710)).toEqual([]);
  });

  it('also recognizes the pack shape (512 x 776): the CDN\'s 404 x 558 has its gems elsewhere', () => {
    expect(statMarks(stats, 'ru', 512, 776)).toHaveLength(1);
    expect(statMarks(stats, 'ru', 256, 388)).toHaveLength(1);
    expect(statMarks(stats, 'ru', 404, 558)).toHaveLength(0);
    expect(statMarks(stats, 'ru', 0, 0)).toHaveLength(0);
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

describe("a hand card's preview shows its live cost over the render (audit 20)", () => {
  const cost = { value: 1, tone: 'buffed', type: 'MINION', premium: 0 } as const;

  it('on the printed gem of its frame, green when cheaper, red when dearer', () => {
    const { x, y } = costGem(512, 776, cost);
    expect(costMark(cost, 512, 776)).toMatchObject({ gem: 'cost', at: { x, y }, text: '1', tint: '#38f424' });
    expect(costMark({ ...cost, value: 12, tone: 'damaged' }, 512, 776)).toMatchObject({ text: '12', tint: '#ff5a4c' });
    const golden = costGem(512, 725, { type: 'MINION', premium: 1 });
    expect(costMark({ ...cost, premium: 1 }, 512, 725)?.at.y).toBe(golden.y);
    expect(golden.y).not.toBe(y);
  });

  it('nothing over a cost as printed or a picture without a size', () => {
    expect(costMark({ ...cost, tone: 'plain' }, 512, 776)).toBeNull();
    expect(costMark(cost, 0, 0)).toBeNull();
  });

  it('another cost is another preview', () => {
    const spot = { cardId: 'BE_861', left: 0, top: 0, width: 1, height: 1, hero: false };
    expect(previewKey({ ...spot, cost })).not.toBe(previewKey(spot));
    expect(previewKey({ ...spot, cost })).not.toBe(previewKey({ ...spot, cost: { ...cost, value: 2 } }));
  });
});

// The hover preview takes only what the scene answers by the contract, and stands where design.md §П5 puts it.
import { describe, expect, it } from 'vitest';
import { isCardPicture, manacostRenderUrl, packRenders } from '../src/scene/index.ts';
import { firstPicture, previewBox, previewSources, validSpot, type Picture } from '../src/ui/preview.ts';

describe('what the scene answered', () => {
  it('a card id and a finite outline', () => {
    const spot = { cardId: 'BG21_001', left: 10, top: 20, width: 100, height: 140 };

    expect(validSpot(spot)).toEqual(spot);
  });

  it.each([
    ['nothing', null],
    ['a bare id (another contract)', 'BG21_001'],
    ['no id', { left: 1, top: 1, width: 1, height: 1 }],
    ['an id that is not one', { cardId: '../x', left: 1, top: 1, width: 1, height: 1 }],
    ['an id of another type', { cardId: 42, left: 1, top: 1, width: 1, height: 1 }],
    ['no outline', { cardId: 'BG21_001' }],
    ['an outline that is not a number', { cardId: 'BG21_001', left: Number.NaN, top: 1, width: 1, height: 1 }],
  ])('%s → no preview', (_, answer) => {
    expect(validSpot(answer)).toBeNull();
  });
});

describe('where the preview stands', () => {
  const layer = { left: 0, top: 0, width: 1600, height: 1000 };
  const canvas = { left: 100, top: 50, width: 1400 };

  it('right of the object with a gap of 12, centred on its height, 20 % of the board wide', () => {
    const box = previewBox({ cardId: 'A', left: 300, top: 400, width: 120, height: 150, hero: false }, canvas, layer);

    expect(box.width).toBe(280);
    expect(box.left).toBe(100 + 300 + 120 + 12);
    expect(box.top).toBeCloseTo(50 + 400 + 75 - (280 * 558) / 404 / 2);
  });

  it('left of the object near the right edge; never out of the layer', () => {
    const right = previewBox({ cardId: 'A', left: 1250, top: 0, width: 120, height: 150, hero: false }, canvas, layer);
    const top = previewBox({ cardId: 'A', left: 300, top: -500, width: 120, height: 150, hero: false }, canvas, layer);

    expect(right.left).toBe(100 + 1250 - 12 - right.width);
    expect(top.top).toBe(8);
  });

  it('180 to 300 px wide', () => {
    const spot = { cardId: 'A', left: 0, top: 0, width: 10, height: 10, hero: false };

    expect(previewBox(spot, { ...canvas, width: 500 }, layer).width).toBe(180);
    expect(previewBox(spot, { ...canvas, width: 3000 }, layer).width).toBe(300);
  });
});

describe('where the picture comes from (P2c)', () => {
  const cdn = 'https://cdn.hearthpulse.net/api/card-image/';
  const manifest = { renders: { pattern: 'renders/{lang}/{cardId}.webp', missing: { ru: ['BG_NONE', 'BG_BLANK'], en: [] }, cdnPlaceholder: ['BG_BLANK'] } };
  const pack = { baseUrl: '/replay-assets/37.2.0.258741/', renders: packRenders(manifest) };

  it.each([[1, 'golden'], [2, 'diamond'], [3, 'signature']] as const)('uses finish %i before trying the normal card', (premium, variant) => {
    expect(previewSources('EX1_116', pack, 'ru', cdn, premium).slice(0, 2)).toEqual([
      `https://api.hs-manacost.ru/v1/renders/EX1_116/${variant}_512.webp`,
      'https://api.hs-manacost.ru/v1/renders/EX1_116/normal_512.webp',
    ]);
  });

  it("in Russian the API face first, then the pack and the CDN; in English the pack alone (the others are Russian)", () => {
    expect(previewSources('BG21_001', pack, 'ru', cdn)).toEqual([
      manacostRenderUrl('BG21_001'), '/replay-assets/37.2.0.258741/renders/ru/BG21_001.webp', `${cdn}BG21_001/full.webp`]);
    expect(previewSources('BG21_001', pack, 'en', cdn)).toEqual(['/replay-assets/37.2.0.258741/renders/en/BG21_001.webp']);
    expect(previewSources('EX1_116', { ...pack, renders: null }, 'en', cdn)).toEqual([]);
  });

  it('the API and CDN for a card the pack lacks, a pack without renders or a render pattern out of the pack', () => {
    const external = { ...pack, renders: pack.renders && { ...pack.renders, api: new Set(['BG_NONE']) } };
    expect(previewSources('BG_NONE', external, 'ru', '/own/')).toEqual(['/own/BG_NONE/full.webp']);
    expect(previewSources('BG_NONE', pack, 'ru', cdn)).toEqual([manacostRenderUrl('BG_NONE'), `${cdn}BG_NONE/full.webp`]);
    expect(previewSources('BG21_001', { ...pack, renders: packRenders({}) }, 'ru', cdn)).toEqual([manacostRenderUrl('BG21_001'), `${cdn}BG21_001/full.webp`]);
    const outside = packRenders({ renders: { pattern: 'https://example.org/{lang}/{cardId}.webp' } });
    expect(outside).toBeNull();
  });

  it('skip the CDN placeholder while retaining the API', () => {
    expect(previewSources('BG_BLANK', pack, 'ru', cdn)).toEqual([manacostRenderUrl('BG_BLANK')]);
    expect(previewSources('BG_BLANK', pack, 'en', cdn)).toEqual(['/replay-assets/37.2.0.258741/renders/en/BG_BLANK.webp']);
  });

  it("the preview takes the picture's own proportions: a pack render is 512×776", () => {
    const spot = { cardId: 'A', left: 300, top: 400, width: 120, height: 150, hero: false };
    const layer = { left: 0, top: 0, width: 1600, height: 1000 };
    const box = previewBox(spot, { left: 100, top: 50, width: 1400 }, layer, 776 / 512);

    expect(box.top).toBeCloseTo(50 + 400 + 75 - (280 * 776) / 512 / 2);
  });
});

describe('which picture the preview shows (QA P2c Q5, review m7)', () => {
  /** A picture that decodes (or fails) after `ms`, `w`×`h` once decoded; `hang` never settles. */
  function picture(spec: { ms: number; ok?: boolean; w?: number; h?: number; hang?: boolean }): Picture {
    return {
      naturalWidth: spec.w ?? 512,
      naturalHeight: spec.h ?? 776,
      decode: () => (spec.hang ? new Promise<void>(() => undefined)
        : new Promise<void>((resolve, reject) => { setTimeout(() => { if (spec.ok === false) reject(new Error('404')); else resolve(); }, spec.ms); })),
    };
  }
  const cdnBase = '/api/card-image/';
  const isCard = (src: string, p: Picture): boolean => isCardPicture(src, p.naturalWidth, p.naturalHeight, cdnBase);
  const pack = '/replay-assets/b/renders/ru/BG_A.webp';
  const cdn = '/api/card-image/BG_A/full.webp';

  it("the pack's render when it decodes; the CDN is not asked", async () => {
    const made: string[] = [];
    const got = await firstPicture([pack, cdn], src => { made.push(src); return picture({ ms: 1 }); }, isCard, 200, () => true);
    expect(got).not.toBeNull();
    expect(made).toEqual([pack]);
  });

  it("the CDN after the pack's file fails", async () => {
    const pictures: Record<string, Picture> = { [pack]: picture({ ms: 1, ok: false }), [cdn]: picture({ ms: 1, w: 404, h: 558 }) };
    expect(await firstPicture([pack, cdn], src => pictures[src] ?? picture({ ms: 1 }), isCard, 200, () => true)).toBe(pictures[cdn]);
  });

  it("the CDN's bare art (a square) is not shown, under the host's own CDN base too", async () => {
    expect(await firstPicture([cdn], () => picture({ ms: 1, w: 512, h: 512 }), isCard, 200, () => true)).toBeNull();
  });

  it('one budget for both: a slow pack failure leaves the CDN only the rest of it', async () => {
    const made: string[] = [];
    const pictures: Record<string, Picture> = { [pack]: picture({ ms: 60, ok: false }), [cdn]: picture({ ms: 60, w: 404, h: 558 }) };
    const started = performance.now();
    const got = await firstPicture([pack, cdn], src => { made.push(src); return pictures[src] ?? picture({ ms: 1 }); }, isCard, 100, () => true);
    expect(got).toBe('late');
    expect(made).toEqual([pack, cdn]);
    expect(performance.now() - started).toBeLessThan(400);
    expect(await firstPicture([pack, cdn], () => picture({ ms: 1, hang: true }), isCard, 30, () => true)).toBe('late');
  });

  it("a site that does not answer does not keep the pack's picture away; a slow one that still comes first is shown", async () => {
    const made: string[] = [];
    const ask = (first: Picture, second: Picture): Promise<Picture | 'late' | null> => {
      const pictures = [first, second];
      return firstPicture([cdn, pack], src => { made.push(src); return pictures.shift() ?? first; }, isCard, 1000, () => true);
    };
    const own = picture({ ms: 1 });
    expect(await ask(picture({ ms: 1, hang: true }), own)).toBe(own);
    const slow = picture({ ms: 350 });
    expect(await ask(slow, picture({ ms: 1, hang: true }))).toBe(slow);
    expect(made).toEqual([cdn, pack, cdn, pack]);
  });

  it('the pointer moved to another card meanwhile: nothing is shown', async () => {
    expect(await firstPicture([pack], () => picture({ ms: 1 }), isCard, 200, () => false)).toBeNull();
  });
});

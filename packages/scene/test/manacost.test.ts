import { afterEach, describe, expect, it, vi } from 'vitest';
import { blankPixels, CARD_DATA, firstPortrait, portraitBox, Portraits, portraitUrls } from '../src/manacost.ts';

const art = 'https://api.kolodahearthstone.com/uploads/art/BG31_330.jpg?v=42';
const strip = 'https://d15f34w2p8l1cc.cloudfront.net/hearthstone/strip.png';
const data = { images: { crop: strip, art, horizontal: 'https://api.kolodahearthstone.com/uploads/horizontal-art/a.webp' } };

afterEach(() => { vi.unstubAllGlobals(); });

it('takes the full art with its revision, never the deck strip; ignores malformed URLs and other hosts', () => {
  expect(portraitUrls({ data })).toEqual([art]);
  expect(portraitUrls({ data: { images: { crop: 'https://api.kolodahearthstone.com/uploads/constructed-crops/a.jpg' } } })).toEqual([]);
  for (const bad of ['http://api.hs-manacost.ru/image', 'https://api.hs-manacost.ru.example.com/', 'https://u:p@api.hs-manacost.ru/a', 'art.jpg', 7, null]) {
    expect(portraitUrls({ data: { images: { art: bad } } }), String(bad)).toEqual([]);
  }
  for (const none of [null, {}, { data: null }, { data: { images: null } }, { data: { images: [] } }]) expect(portraitUrls(none)).toEqual([]);
});

it('a host without CORS headers is not asked: WebGL would refuse its picture', () => {
  expect(portraitUrls({ data: { images: { art: strip } } })).toEqual([]);
});

it('shares lookups and falls back on missing or invalid IDs', async () => {
  const request = vi.fn().mockResolvedValueOnce(Response.json({ data })).mockResolvedValueOnce(new Response(null, { status: 404 }));
  vi.stubGlobal('fetch', request);
  const pictures = new Portraits();
  const first = pictures.get('BG31_330');
  expect(pictures.get('BG31_330')).toBe(first);
  expect(await first).toEqual([art]);
  expect(request).toHaveBeenCalledWith(CARD_DATA + 'BG31_330', expect.objectContaining({ credentials: 'omit' }));
  expect(await pictures.get('../invalid')).toEqual([]);
  expect(await pictures.get('HERO_03')).toEqual([]);
  expect(request).toHaveBeenCalledTimes(2);
  pictures.dispose();
});

describe('the order of a portrait\'s sources', () => {
  const failing = (...bad: string[]) => vi.fn((url: string, remote: boolean) => (bad.includes(url) ? Promise.reject(new Error(url)) : Promise.resolve({ url, remote })));

  it('the pack first and alone; the API only once the pack has failed or has none', async () => {
    const lookup = vi.fn(() => Promise.resolve([art]));
    expect(await firstPortrait('pack', lookup, failing(), () => true)).toEqual({ url: 'pack', remote: false });
    expect(lookup).not.toHaveBeenCalled();
    expect(await firstPortrait('pack', lookup, failing('pack'), () => true)).toEqual({ url: art, remote: true });
    expect(await firstPortrait(null, lookup, failing(), () => true)).toEqual({ url: art, remote: true });
  });

  it('rejects when no source has it, and asks for nothing more once the scene let go', async () => {
    await expect(firstPortrait('pack', () => Promise.resolve([art]), failing('pack', art), () => true)).rejects.toThrow('missing portrait');
    await expect(firstPortrait(null, () => Promise.resolve([]), failing(), () => true)).rejects.toThrow('missing portrait');
    const lookup = vi.fn(() => Promise.resolve([art]));
    await expect(firstPortrait('pack', lookup, failing('pack'), () => false)).rejects.toThrow('missing portrait');
    expect(lookup).not.toHaveBeenCalled();
  });
});

it('an art of any shape fills the height of its square; a very narrow one is widened past it', () => {
  expect(portraitBox(2000, 2000)).toEqual({ x: 0, y: 0, w: 1, h: 1 });
  const upright = portraitBox(1500, 2000), wide = portraitBox(2000, 1000), narrow = portraitBox(370, 1000);
  expect(upright).toEqual({ x: 0.125, y: 0, w: 0.75, h: 1 });
  expect(wide).toEqual({ x: -0.5, y: 0, w: 2, h: 1 });
  expect(narrow.w).toBeCloseTo(0.74);
  expect(narrow.h).toBeCloseTo(2);
  expect(narrow.y).toBeCloseTo(-0.5);
});

it('a card drawn without its art: white or see-through, not a pale picture', () => {
  expect(blankPixels([255, 255, 255, 255, 0, 0, 0, 0])).toBe(true);
  expect(blankPixels([255, 255, 255, 255, 240, 246, 255, 255])).toBe(false);
  expect(blankPixels([])).toBe(false);
});

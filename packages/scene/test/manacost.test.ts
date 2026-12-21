import { afterEach, expect, it, vi } from 'vitest';
import { CARD_DATA, Portraits, portraitUrls } from '../src/manacost.ts';

const crop = 'https://api.kolodahearthstone.com/uploads/crop.jpg?v=42';
const art = 'https://d15f34w2p8l1cc.cloudfront.net/card.png?v=7';
const data = { images: { crop, art } };

afterEach(() => { vi.unstubAllGlobals(); });

it('keeps API revisions, prefers crops and ignores malformed or unrelated hosts', () => {
  expect(portraitUrls({ data })).toEqual([crop, art]);
  expect(portraitUrls({ data: { images: { crop: 'http://api.hs-manacost.ru/image', art: 'https://api.hs-manacost.ru.example.com/' } } })).toEqual([]);
  expect(portraitUrls(null)).toEqual([]);
});

it('shares lookups and falls back on missing or invalid IDs', async () => {
  const request = vi.fn().mockResolvedValueOnce(Response.json({ data })).mockResolvedValueOnce(new Response(null, { status: 404 }));
  vi.stubGlobal('fetch', request);
  const pictures = new Portraits();
  const first = pictures.get('BG31_330');
  expect(pictures.get('BG31_330')).toBe(first);
  expect(await first).toEqual([crop, art]);
  expect(request).toHaveBeenCalledWith(CARD_DATA + 'BG31_330', expect.objectContaining({ credentials: 'omit' }));
  expect(await pictures.get('../invalid')).toEqual([]);
  expect(await pictures.get('HERO_03')).toEqual([]);
  expect(request).toHaveBeenCalledTimes(2);
  pictures.dispose();
});

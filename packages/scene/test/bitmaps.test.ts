// Pictures decoded in a worker (P4g, R6 finding 2): the page fetches, the worker decodes with the options three.js
// would use; a worker that breaks hands its pictures and all later ones to the page; a released scene decodes nothing.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BITMAP_OPTIONS, Bitmaps, isWebKit, PictureElements } from '../src/bitmaps.ts';
import { PICTURE_MS, Timeout } from '../src/fetch.ts';

/** A worker stand-in: records what is posted, answers when the test says. */
class FakeWorker extends EventTarget {
  readonly posted: { id: number; blob: Blob; options: ImageBitmapOptions }[] = [];
  terminated = false;
  postMessage(m: { id: number; blob: Blob; options: ImageBitmapOptions }): void {
    this.posted.push(m);
  }
  terminate(): void {
    this.terminated = true;
  }
  answer(id: number, data: object): void {
    this.dispatchEvent(new MessageEvent('message', { data: { id, ...data } }));
  }
}

const bitmap = (name: string): ImageBitmap => ({ name, width: 1, height: 1, close: () => undefined }) as unknown as ImageBitmap;

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('pictures decoded off the main thread (P4g)', () => {
  it('fetched on the page, decoded by the worker flipped and not premultiplied; renders scaled there too', async () => {
    const fetched: string[] = [];
    vi.stubGlobal('fetch', (url: string) => {
      fetched.push(url);
      return Promise.resolve(new Response(new Blob(['x']), { status: 200 }));
    });
    const worker = new FakeWorker();
    const local = vi.fn();
    const pictures = new Bitmaps(worker as unknown as Worker, local);
    expect(pictures.offThread).toBe(true);
    const art = pictures.load('art/a.webp');
    const render = pictures.load('renders/ru/b.webp', 360);
    await vi.waitFor(() => { expect(worker.posted).toHaveLength(2); });
    expect(fetched).toEqual(['art/a.webp', 'renders/ru/b.webp']);
    expect(worker.posted[0]?.options).toEqual(BITMAP_OPTIONS);
    expect(BITMAP_OPTIONS).toMatchObject({ imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
    expect(worker.posted[1]?.options).toMatchObject({ ...BITMAP_OPTIONS, resizeWidth: 360, resizeQuality: 'high' });
    const [a, b] = worker.posted;
    worker.answer(b?.id ?? 0, { bitmap: bitmap('b') });
    worker.answer(a?.id ?? 0, { error: 'broken picture' });
    expect(await render).toMatchObject({ name: 'b' });
    await expect(art).rejects.toThrow('broken picture');
    expect(local).not.toHaveBeenCalled();
  });

  it('an HTTP error fails the load without decoding, and its body is let go (the request ends)', async () => {
    const response = new Response('not here', { status: 404 });
    vi.stubGlobal('fetch', () => Promise.resolve(response));
    const worker = new FakeWorker();
    await expect(new Bitmaps(worker as unknown as Worker).load('art/x.webp')).rejects.toThrow('HTTP 404');
    expect(worker.posted).toHaveLength(0);
    expect(response.bodyUsed).toBe(true);
  });

  it('a picture whose server never answers fails at the deadline (M1 of the P4g review), as a timeout', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    vi.stubGlobal('fetch', (_url: string, init?: RequestInit) => new Promise<Response>((_, reject) => {
      init?.signal?.addEventListener('abort', () => { reject(new Error('aborted')); });
    }));
    try {
      const failed = new Bitmaps(new FakeWorker() as unknown as Worker).load('art/slow.webp').catch((e: unknown) => e);
      await vi.advanceTimersByTimeAsync(PICTURE_MS - 1);
      let settled = false;
      void failed.then(() => { settled = true; });
      await vi.advanceTimersByTimeAsync(0);
      expect(settled).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      expect(await failed).toBeInstanceOf(Timeout);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a reply the page cannot read (messageerror) sends the waiting pictures to the page', async () => {
    const worker = new FakeWorker();
    const local = vi.fn(() => Promise.resolve(bitmap('here')));
    const pictures = new Bitmaps(worker as unknown as Worker, local);
    const waiting = pictures.decode(new Blob(['a']), BITMAP_OPTIONS);
    worker.dispatchEvent(new Event('messageerror'));
    expect(await waiting).toMatchObject({ name: 'here' });
    expect(pictures.offThread).toBe(false);
  });

  it('a worker that fails (a policy refused it): what it held and every later picture are decoded on the page', async () => {
    const worker = new FakeWorker();
    const local = vi.fn((_blob: Blob, o: ImageBitmapOptions) => Promise.resolve(bitmap(String(o.resizeWidth ?? 'art'))));
    const pictures = new Bitmaps(worker as unknown as Worker, local);
    const held = pictures.decode(new Blob(['a']), BITMAP_OPTIONS);
    worker.dispatchEvent(new Event('error'));
    expect(worker.terminated).toBe(true);
    expect(pictures.offThread).toBe(false);
    expect(await held).toMatchObject({ name: 'art' });
    expect(await pictures.decode(new Blob(['b']), { ...BITMAP_OPTIONS, resizeWidth: 360 })).toMatchObject({ name: '360' });
    expect(local).toHaveBeenCalledTimes(2);
  });

  it('disposed: the worker ends, waiting pictures fail, later ones are not decoded anywhere', async () => {
    const worker = new FakeWorker();
    const local = vi.fn();
    const pictures = new Bitmaps(worker as unknown as Worker, local);
    const waiting = pictures.decode(new Blob(['a']), BITMAP_OPTIONS);
    pictures.dispose();
    await expect(waiting).rejects.toThrow('disposed');
    await expect(pictures.decode(new Blob(['b']), BITMAP_OPTIONS)).rejects.toThrow('disposed');
    expect(worker.terminated).toBe(true);
    expect(local).not.toHaveBeenCalled();
  });
});

describe('pictures of WebKit, decoded in <img> elements', () => {
  it('every WebKit, web views and iOS browsers too, not Chromium', () => {
    const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)';
    expect(isWebKit(`${mac} Version/26.0 Safari/605.1.15`)).toBe(true);
    expect(isWebKit(mac)).toBe(true); // WKWebView
    expect(isWebKit('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0 Mobile/15E148 Safari/604.1')).toBe(true);
    expect(isWebKit('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36')).toBe(false);
    expect(isWebKit('Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0')).toBe(false);
  });

  it('as they are, or drawn into a canvas at the width asked for; the address is let go either way', async () => {
    const revoked: string[] = [];
    let broken = false;
    vi.stubGlobal('fetch', () => Promise.resolve(new Response(new Blob(['x']), { status: 200 })));
    vi.stubGlobal('URL', { createObjectURL: () => 'blob:1', revokeObjectURL: (u: string) => { revoked.push(u); } });
    vi.stubGlobal('Image', class {
      src = '';
      naturalWidth = 512;
      naturalHeight = 776;
      decode(): Promise<void> { return broken ? Promise.reject(new Error('EncodingError')) : Promise.resolve(); }
    });
    const drawn: unknown[][] = [];
    const canvas = { width: 0, height: 0, getContext: () => ({ drawImage: (...a: unknown[]) => { drawn.push(a.slice(1)); } }) };
    vi.stubGlobal('document', { createElement: () => canvas });
    const pictures = new PictureElements();
    expect(pictures.flipped).toBe(false);
    expect(await pictures.load('a.webp')).toHaveProperty('src', 'blob:1');
    expect(drawn).toEqual([]);
    expect(await pictures.load('b.webp', 360)).toBe(canvas);
    expect(drawn).toEqual([[0, 0, 360, 546]]);
    broken = true;
    await expect(pictures.load('c.webp')).rejects.toThrow('EncodingError');
    expect(revoked).toHaveLength(3);
    pictures.dispose();
    await expect(pictures.load('d.webp')).rejects.toThrow('disposed');
  });
});

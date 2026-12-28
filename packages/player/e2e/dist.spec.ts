import { expect, test } from '@playwright/test';
import { readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import noGame, { watchNoGame } from './no-game.ts';

// Exercise Vite's output under the same prefix as the desktop host. No game files or GPU are needed.
test('the published player starts and its packaged worker decodes a picture', async ({ page, browserName }) => {
  noGame();
  const stop = watchNoGame(page);
  let finishScene!: () => void;
  const scene = new Promise<void>(resolve => { finishScene = resolve; });
  try {
    const dist = resolve('dist');
    const assets = readdirSync(resolve(dist, 'assets'));
    const worker = assets.find(name => /^decode\.worker-[\w-]+\.js$/.test(name));
    if (!worker) throw new Error('Missing built decoder');
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.context().route('**/*', async route => {
      const url = new URL(route.request().url());
      const local = url.origin === 'http://localhost:5183';
      // WebKit reads a Blob (the decoder's picture) through a request of its own and shows it here.
      if (url.protocol === 'blob:') await route.continue();
      else if (local && /^\/replay-player\/(app\.html|assets\/[\w.-]+|fonts\/[\w-]+\.woff2|ui\/logo\.svg)$/.test(url.pathname)) {
        await route.fulfill({ path: resolve(dist, url.pathname.slice('/replay-player/'.length)) });
      } else if (local && url.pathname === '/local.hpr') {
        await route.fulfill({ path: resolve('../hpr/test/fixtures/synthetic-duos.hpr') });
      } else if (local && url.pathname === '/synthetic/current.json') {
        await route.fulfill({ json: { build: '1.0' } });
      } else if (local && url.pathname === '/synthetic/1.0/manifest.json') {
        await route.fulfill({ json: { schema: 1, images: {}, scene: { file: 'scene.json' } } });
      } else if (local && url.pathname === '/synthetic/1.0/scene.json') {
        // Hold the empty model until we have tested the real decoder the scene creates before loading it.
        await scene;
        await route.fulfill({ json: {} });
      } else {
        errors.push(url.pathname);
        await route.abort();
      }
    });
    await page.addInitScript(() => {
      const probe = new URL(location.href).searchParams.has('assets');
      const proto = HTMLCanvasElement.prototype as unknown as { getContext: (this: HTMLCanvasElement, ...a: unknown[]) => unknown };
      const original = proto.getContext;
      proto.getContext = function (this: HTMLCanvasElement, ...args: unknown[]) {
        if (args[0] !== 'webgl2') return original.apply(this, args);
        return probe ? { getExtension: () => null } : null;
      };
      window.Worker = class extends Worker {
        constructor(url: URL | string, options?: WorkerOptions) {
          super(url, options);
          Object.assign(window, { decoder: this, decoderUrl: String(url) });
        }
      };
    });
    await page.goto('/replay-player/app.html?src=/local.hpr&embed=app');
    const player = page.locator('#app .hp-player[data-state="error"][data-error="webgl"]');
    await expect(player).toBeVisible();
    await expect(player).toHaveCSS('display', 'flex');
    const asked = page.waitForRequest('**/synthetic/1.0/scene.json');
    await page.goto('/replay-player/app.html?src=/local.hpr&assets=/synthetic/&embed=app');
    if (browserName === 'webkit') {
      // WebKit's pictures are decoded by `<img>` elements (the scene's `PictureElements`): no worker to start.
      await asked;
      expect(await page.evaluate(() => 'decoderUrl' in window)).toBe(false);
      expect(errors).toEqual([]);
      return;
    }
    await page.waitForFunction(() => 'decoderUrl' in window, undefined, { timeout: 8000 });
    const requested = await page.evaluate(() => (window as Window & { decoderUrl?: string }).decoderUrl);
    expect(requested).toBe('http://localhost:5183/replay-player/assets/' + worker);
    const size = await page.evaluate(async () => {
      const decoder = (window as Window & { decoder?: Worker }).decoder;
      if (!decoder) throw new Error('The player did not start a decoder');
      try {
        const canvas = document.createElement('canvas');
        canvas.width = 3;
        canvas.height = 2;
        const blob = await new Promise<Blob | null>(resolve => { canvas.toBlob(resolve); });
        if (!blob) throw new Error('PNG encoding failed');
        return await new Promise<number[]>((resolve, reject) => {
          decoder.onmessage = ({ data }: MessageEvent<{ id: number; bitmap?: ImageBitmap; error?: string }>) => {
            if (!data.bitmap) { reject(new Error(data.error ?? 'worker returned no image')); return; }
            resolve([data.id, data.bitmap.width, data.bitmap.height]);
            data.bitmap.close();
          };
          decoder.onerror = event => { reject(new Error(event.message)); };
          decoder.postMessage({ id: 7, blob, options: {} });
        });
      } finally {
        decoder.terminate();
      }
    });
    expect(size).toEqual([7, 3, 2]);
    expect(errors).toEqual([]);
  } finally {
    finishScene();
    stop();
  }
});

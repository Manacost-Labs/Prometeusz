import { expect, test } from '@playwright/test';
import { readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import noGame, { watchNoGame } from './no-game.ts';

// Exercise Vite's output under the same prefix as the desktop host. No game files or GPU are needed.
test('the published player starts and its packaged worker decodes a picture', async ({ page }) => {
  noGame();
  const stop = watchNoGame(page);
  try {
    const dist = resolve('dist');
    const assets = readdirSync(resolve(dist, 'assets'));
    const worker = assets.find(name => /^decode\.worker-[\w-]+\.js$/.test(name));
    if (!worker) throw new Error('Missing built decoder');
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.context().route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.origin === 'http://localhost:5183' && /^\/replay-player\/(app\.html|assets\/[\w.-]+|ui\/logo\.svg)$/.test(url.pathname)) {
        await route.fulfill({ path: resolve(dist, url.pathname.slice('/replay-player/'.length)) });
      } else {
        errors.push(url.pathname);
        await route.abort();
      }
    });
    await page.addInitScript(() => {
      const proto = HTMLCanvasElement.prototype as unknown as { getContext: (this: HTMLCanvasElement, ...a: unknown[]) => unknown };
      const original = proto.getContext;
      proto.getContext = function (this: HTMLCanvasElement, ...args: unknown[]) {
        return args[0] === 'webgl2' ? null : original.apply(this, args);
      };
    });
    await page.goto('/replay-player/app.html?src=/local.hpr&embed=app');
    const player = page.locator('#app .hp-player[data-state="error"][data-error="webgl"]');
    await expect(player).toBeVisible();
    await expect(player).toHaveCSS('display', 'flex');
    const size = await page.evaluate(async worker => {
      const decoder = new Worker(new URL('assets/' + worker, document.baseURI), { type: 'module' });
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
    }, worker);
    expect(size).toEqual([7, 3, 2]);
    expect(errors).toEqual([]);
  } finally {
    stop();
  }
});

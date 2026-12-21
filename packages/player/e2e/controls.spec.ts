import { expect, test, type Page } from '@playwright/test';
import noGame, { watchNoGame } from './no-game.ts';

test.use({ reducedMotion: 'reduce', actionTimeout: 5000 });

async function settle(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise<void>(resolve => { requestAnimationFrame(() => { requestAnimationFrame(() => { resolve(); }); }); });
  });
}

// Sample the composited PNG, including CSS clipping and anything covering the canvas.
async function inspect(page: Page, name: string): Promise<void> {
  await settle(page);
  const png = await page.screenshot({ path: test.info().outputPath(name + '.png'), animations: 'disabled', scale: 'css' });
  await test.info().attach(name, { body: png, contentType: 'image/png' });
  const result = await page.evaluate(async data => {
    const bytes = Uint8Array.from(atob(data), c => c.charCodeAt(0));
    const image = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
    const pixels = document.createElement('canvas');
    pixels.width = image.width;
    pixels.height = image.height;
    const ctx = pixels.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('Canvas 2D missing');
    ctx.drawImage(image, 0, 0);
    image.close();
    const box = document.querySelector('.hp-canvas')?.getBoundingClientRect();
    if (!box) throw new Error('Board canvas missing');
    const faults: string[] = [];
    if (document.documentElement.scrollWidth > innerWidth || document.documentElement.scrollHeight > innerHeight) faults.push('page scroll');
    const targets = document.querySelectorAll<HTMLElement>('.hp-canvas, .hp-panel, .hp-caption, .hp-duos, .hp-where__text, .hp-where__phase, .hp-where__tiny, .hp-timeline, button');
    for (const element of targets) {
      const r = element.getBoundingClientRect();
      if (!r.width || !r.height || !element.checkVisibility({ checkVisibilityCSS: true })) continue;
      const label = element.className;
      if (r.left < -1 || r.right > innerWidth + 1 || r.top < -1 || r.bottom > innerHeight + 1) faults.push(label + ' outside viewport');
      if (element.scrollHeight > element.clientHeight + 1 || element.scrollWidth > element.clientWidth + 1) faults.push([label, 'clipped', element.scrollWidth, element.clientWidth, element.scrollHeight, element.clientHeight, element.parentElement?.parentElement?.clientWidth].join(' '));
      if (element.tagName !== 'BUTTON') continue;
      const center = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      if (!center || !element.contains(center)) faults.push(label + ' occluded');
      if (r.width < 32 || r.height < 32) faults.push(label + ' too small');
    }
    const match = (x: number, y: number, rgb: number[]) => {
      const pixel = ctx.getImageData(Math.floor(x), Math.floor(y), 1, 1).data;
      return rgb.every((value, i) => Math.abs((pixel[i] ?? -255) - value) < 10);
    };
    for (const x of [box.left + 4, box.right - 4]) {
      for (const y of [box.top + 4, box.bottom - 4]) {
        if (!match(x, y, [227, 184, 77])) faults.push('corner ' + String(x) + ',' + String(y));
      }
    }
    if (!match(box.left + box.width / 2, box.top + box.height / 2, [24, 75, 82])) faults.push('board center');
    return { faults, w: box.width, h: box.height };
  }, png.toString('base64'));
  expect(result.faults, name).toEqual([]);
  expect(result.w / result.h).toBeCloseTo(16 / 9, 1);
  expect(result.w).toBeGreaterThanOrEqual(240);
}

for (const [mode, query] of [
  ['duos', ''], ['duos-embed', '?en&embed'], ['constructed', '?constructed&en'], ['constructed-embed', '?constructed&embed'],
] as const) {
  test(mode + ' keeps the board and controls visible on resize', async ({ page }) => {
    noGame();
    const stop = watchNoGame(page);
    const errors: string[] = [];
    page.on('pageerror', e => { errors.push(e.message); });
    await page.route(url => url.host !== 'localhost:5183', async route => {
      errors.push(route.request().url());
      await route.abort();
    });
    try {
      await page.goto('/e2e/controls.html' + query);
      await expect(page.locator('.hp-player')).toHaveAttribute('data-state', 'ready');
      for (const [width, height] of [[320, 568], [360, 640], [640, 480], [670, 700], [768, 480], [960, 600],
        [961, 600], [1000, 700], [1024, 600], [1280, 800], [1440, 900]] as const) {
        await page.setViewportSize({ width, height });
        await inspect(page, mode + '-' + String(width));
        if (mode.startsWith('duos')) {
          const board = page.locator('.hp-duos__board[data-side="L"]');
          await board.click();
          await expect(board).toHaveAttribute('aria-pressed', 'true');
          await expect(page.locator('.hp-canvas')).toHaveAttribute('data-focus', 'L');
          await page.locator('.hp-duos__back').click();
          await expect(board).toHaveAttribute('aria-pressed', 'false');
          await expect(page.locator('.hp-canvas')).toHaveAttribute('data-focus', '');
          if (!query.includes('embed')) {
            const palette = page.locator('.hp-appearance-button');
            await palette.click();
            await expect(page.locator('.hp-appearance')).toBeVisible();
            await page.keyboard.press('Escape');
            await expect(palette).toBeFocused();
          }
        }
        await page.keyboard.press('ArrowRight');
        await expect(page.locator('.hp-canvas')).toHaveAttribute('data-shown', mode.startsWith('duos') ? '7' : '4');
        await page.keyboard.press('ArrowLeft');
        await expect(page.locator('.hp-canvas')).toHaveAttribute('data-shown', mode.startsWith('duos') ? '6' : '3');
      }
    } finally {
      stop();
      expect(errors).toEqual([]);
    }
  });
}

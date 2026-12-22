import { expect, test, type Page } from '@playwright/test';
import { forgetLeaving } from './leaving.ts';
import noGame, { watchNoGame } from './no-game.ts';

// A phone held upright: the canvas is taller than 16:9 and the table larger in it (docs/player.md, "Portrait"); on its
// side, in the app's embed and in a narrow window of a computer it is the 16:9 board. packages/scene/test/portrait.test.ts
// checks that nothing on the table is cut off.

const bg = '/fixtures/battlegrounds-steps.web.hpr';
const ready = '.hp-player[data-state="ready"]';
const upright = { width: 393, height: 659 };
const phone = { viewport: upright, deviceScaleFactor: 3, hasTouch: true, isMobile: true, locale: 'ru-RU' };
const picture = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAADCAYAAAC56t6BAAAAFUlEQVR4nGOMspH7z8DAwMAEIlAYACklAbmtTgKaAAAAAElFTkSuQmCC', 'base64');

let errors: string[] = [];
let stopWatch = (): void => undefined;

test.beforeEach(() => { noGame(); errors = []; });
test.afterEach(() => { stopWatch(); expect(errors).toEqual([]); });

async function open(page: Page, query: string): Promise<void> {
  stopWatch = watchNoGame(page);
  page.on('pageerror', error => { errors.push(String(error)); });
  forgetLeaving(page, () => errors);
  await page.route('https://cdn.hearthpulse.net/**', route => route.fulfill({ body: picture, contentType: 'image/png' }));
  await page.goto(`/app.html?${query}`);
  await page.locator(ready).waitFor();
}

async function canvasOf(page: Page): Promise<{ x: number; y: number; width: number; height: number }> {
  const box = await page.locator('.hp-canvas').boundingBox();
  if (!box) throw new Error('no canvas');
  return box;
}

test.describe('a phone held upright', () => {
  test.use(phone);

  test('the canvas is taller than 16:9, turns with the phone and comes back', async ({ page }) => {
    await open(page, `src=${bg}&lang=ru&step=4`);
    const first = await canvasOf(page);
    expect(first.width).toBe(393);
    // The table is 1 / 0.78 of its size in a 16:9 canvas (221 px high).
    expect(first.height).toBe(283);
    const panel = await page.locator('.hp-panel').boundingBox();
    expect(first.y + first.height).toBeLessThanOrEqual(panel?.y ?? 0);

    await page.setViewportSize({ width: 734, height: 343 });
    await expect.poll(async () => { const c = await canvasOf(page); return c.width / c.height; }).toBeCloseTo(16 / 9, 1);
    await expect(page.locator('.hp-player')).toHaveAttribute('data-step', '4');
    await page.setViewportSize(upright);
    await expect.poll(async () => (await canvasOf(page)).height).toBe(283);
    await expect(page.locator('.hp-player')).toHaveAttribute('data-step', '4');
  });

  test('turned while a step plays, the replay goes on', async ({ page }) => {
    await open(page, `src=${bg}&lang=ru&step=4`);
    await page.locator('.hp-play').tap();
    await page.setViewportSize({ width: 734, height: 343 });
    await expect.poll(async () => { const c = await canvasOf(page); return c.width / c.height; }).toBeCloseTo(16 / 9, 1);
    await expect.poll(async () => Number(await page.locator('.hp-player').getAttribute('data-step')), { timeout: 30_000 }).toBeGreaterThan(5);
  });

  test('the pointer finds a card where it is drawn', async ({ page, browserName }) => {
    // On a bare page too: with `isMobile` and `hasTouch` its mouse sends `mousemove` and no `pointermove`.
    test.fail(browserName === 'firefox', 'Playwright\'s Firefox sends no pointer events of a mouse to a phone');
    // Step 32: a Discover of three cards; their middles in the 16:9 frame (packages/scene/src/screens/layout.ts).
    await open(page, `src=${bg}&lang=ru&step=32`);
    const c = await canvasOf(page);
    for (const x of [565, 955, 1345]) {
      // A picture past its decode budget is not shown (WebKit's first one on a busy machine): the pointer comes again.
      await expect(async () => {
        await page.mouse.move(c.x + 2, c.y + 2);
        await expect(page.locator('.hp-preview:not(.hp-preview--out)')).toHaveCount(0);
        await page.mouse.move(c.x + (0.5 + (x / 1920 - 0.5) / 0.78) * c.width, c.y + (512 / 1080) * c.height);
        await expect(page.locator('img.hp-preview:not(.hp-preview--out)')).toHaveCount(1, { timeout: 3000 });
      }).toPass({ timeout: 20_000 });
    }
  });

  test('the app\'s embed keeps the 16:9 board', async ({ page }) => {
    await open(page, `src=${bg}&lang=ru&step=4&embed=app`);
    const c = await canvasOf(page);
    expect([c.width, c.height]).toEqual([393, 221]);
  });
});

test('a narrow window of a computer keeps the 16:9 board', async ({ page }) => {
  await page.setViewportSize({ width: 500, height: 900 });
  await open(page, `src=${bg}&lang=ru&step=4`);
  const c = await canvasOf(page);
  expect([c.width, c.height]).toEqual([500, 281]);
});

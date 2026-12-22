import { resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import noGame, { watchNoGame } from './no-game.ts';

// app.html as a page of its own (a browser tab; src/shell): the start screen, a file picked or dropped, a link, the
// language, the step in the address, the gear's settings and the link to the moment, the loading card's bytes, the
// layout of a phone on its side and the fading panel of full screen. And that every host's page keeps its own: the
// app's web view, the site's frame and the app's embed get none of it.

const fixture = '/fixtures/battlegrounds-steps.web.hpr';
const fixtureFile = resolve('../hpr/test/fixtures/battlegrounds-steps.web.hpr');
const ready = '.hp-player[data-state="ready"]';
const host = 'localhost:5183';
/** The CDN's card renders, answered here as in shots.spec.ts: an upright 2×3 PNG is a card. */
const upright = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAADCAYAAAC56t6BAAAAFUlEQVR4nGOMspH7z8DAwMAEIlAYACklAbmtTgKaAAAAAElFTkSuQmCC', 'base64');

/**
 * WebKit names every request started while its page is being left, a bare page's caught `fetch` too, as this page error.
 * Only of our own host, where no access control applies.
 */
const leaving = /^(Error: )?Fetch API cannot load http: ?\/{1,2}localhost:5183\/\S* due to access control checks\.$/;
let pageErrors: string[] = [];
let stopWatch = (): void => undefined;

// The browser speaks Russian unless a test says otherwise.
test.use({ locale: 'ru-RU' });

test.beforeEach(async ({ page }) => {
  noGame();
  stopWatch = watchNoGame(page);
  pageErrors = [];
  page.on('pageerror', error => { if (!leaving.test(String(error))) pageErrors.push(String(error)); });
  await page.route('https://cdn.hearthpulse.net/**', route => route.fulfill({ body: upright, contentType: 'image/png' }));
  await page.route(url => url.host === host && url.pathname.startsWith('/api/'), route => route.fulfill({ status: 404, body: '{}' }));
});

test.afterEach(() => {
  stopWatch();
  expect(pageErrors).toEqual([]);
});

const param = (page: Page, name: string): string | null => new URL(page.url()).searchParams.get(name);

test('without a replay: the start screen in the browser\'s language, its language switch, then a picked file', async ({ page }) => {
  await page.goto('/app.html');
  const start = page.locator('.hp-start');
  await expect(start).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Откройте реплей Hearthpulse' })).toBeVisible();
  await expect(page.locator('.hp-player')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Выбрать файл' })).toBeVisible();

  await page.getByRole('button', { name: 'English' }).click();
  await expect(page.getByRole('heading', { name: 'Open a Hearthpulse replay' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'English' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  expect(param(page, 'lang')).toBe('en');
  expect(await page.evaluate(() => localStorage.getItem('hp-replay:lang'))).toBe('en');

  await page.locator('input[type="file"]').setInputFiles(fixtureFile);
  await page.locator(ready).waitFor();
  await expect(start).toBeHidden();
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
  // A file has no address to keep, so no link to it either; another replay is one click away.
  expect(param(page, 'src')).toBeNull();
  await page.locator('.hp-settings-button').click();
  await expect(page.locator('.hp-settings__share')).toHaveCount(0);
  await page.getByRole('button', { name: 'Open another replay' }).click();
  await expect(start).toBeVisible();
  await expect(page.getByRole('button', { name: 'Choose a file' })).toBeFocused();
  await expect(page.getByRole('button', { name: 'Back to the replay' })).toBeVisible();
  // Over the replay the keys are the screen's: Esc goes back, the replay is where it was.
  await page.keyboard.press('Escape');
  await expect(start).toBeHidden();
  await expect(page.locator(ready)).toBeVisible();
});

test('a link: a wrong one says so; a moment\'s link opens the replay on its step and the address keeps it', async ({ page }) => {
  await page.goto('/app.html?lang=ru');
  const field = page.getByLabel('Ссылка на реплей');
  await field.fill('просто текст');
  await page.getByRole('button', { name: 'Открыть', exact: true }).click();
  await expect(page.locator('.hp-start__error')).toHaveText('Это не ссылка на реплей Hearthpulse. Проверьте адрес.');
  await expect(field).toHaveAttribute('aria-invalid', 'true');

  await field.fill(`http://${host}/app.html?src=${encodeURIComponent(fixture)}&step=3`);
  await field.press('Enter');
  await page.locator(`${ready}[data-step="3"]`).waitFor();
  await expect.poll(() => param(page, 'src')).toBe(fixture);
  await expect.poll(() => param(page, 'step')).toBe('3');
});

test('a file dropped on the window opens; while it is dragged the window says where to drop it', async ({ page }) => {
  await page.goto('/app.html?lang=ru');
  await page.evaluate(async url => {
    const bytes = await (await fetch(url)).arrayBuffer();
    const data = new DataTransfer();
    data.items.add(new File([bytes], 'game.hpr'));
    (window as unknown as { hpDrop: DataTransfer }).hpDrop = data;
    window.dispatchEvent(new DragEvent('dragenter', { dataTransfer: data, cancelable: true }));
  }, fixture);
  await expect(page.locator('.hp-drop')).toBeVisible();
  await expect(page.locator('.hp-drop')).toContainText('Отпустите файл, чтобы открыть реплей');
  await page.evaluate(() => {
    const data = (window as unknown as { hpDrop: DataTransfer }).hpDrop;
    window.dispatchEvent(new DragEvent('drop', { dataTransfer: data, cancelable: true }));
  });
  await page.locator(ready).waitFor();
  await expect(page.locator('.hp-drop')).toBeHidden();
  await expect(page.locator('.hp-start')).toBeHidden();
});

test('a moment\'s address: ?turn opens the turn, the address follows the step, the link is the moment\'s', async ({ page }) => {
  await page.goto(`/app.html?src=${fixture}&lang=ru&turn=2&share=1`);
  await page.locator(ready).waitFor();
  const step = Number(await page.locator('.hp-player').getAttribute('data-step'));
  expect(step).toBeGreaterThan(0);
  await expect(page.locator('.hp-where__text')).toContainText('Ход 2');

  await page.keyboard.press('ArrowRight');
  await page.locator(`.hp-player[data-step="${String(step + 1)}"]`).waitFor();
  await expect.poll(() => param(page, 'step')).toBe(String(step + 1));
  expect(param(page, 'turn')).toBeNull();

  // A clipboard the page may not write: the link is shown selected, to copy by hand.
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: () => Promise.reject(new Error('denied')) } });
  });
  await page.locator('.hp-settings-button').click();
  await page.getByRole('button', { name: 'Скопировать ссылку на момент' }).click();
  const manual = page.locator('.hp-settings__link');
  await expect(manual).toBeVisible();
  await expect(manual).toBeFocused();
  await expect(page.locator('.hp-settings__note')).toContainText('Не удалось скопировать автоматически');
  const link = new URL(await manual.inputValue());
  expect(link.pathname).toBe('/app.html');
  expect(Object.fromEntries(link.searchParams)).toEqual({ src: fixture, lang: 'ru', step: String(step + 1) });
});

test('the clipboard takes the link to the moment', async ({ page, context, browserName }) => {
  test.skip(browserName !== 'chromium', 'the clipboard\'s permissions are Chromium\'s');
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto(`/app.html?src=${fixture}&lang=ru&step=5&share=1`);
  await page.locator(`${ready}[data-step="5"]`).waitFor();
  await page.locator('.hp-settings-button').click();
  await page.getByRole('button', { name: 'Скопировать ссылку на момент' }).click();
  await expect(page.locator('.hp-settings__note')).toHaveText('Ссылка на шаг 6 скопирована');
  const copied = new URL(await page.evaluate(() => navigator.clipboard.readText()));
  expect(copied.searchParams.get('step')).toBe('5');
  expect(copied.searchParams.get('share')).toBeNull();
});

test('the gear: sharpness and animation are kept, the language opens the replay again on its step', async ({ page }) => {
  await page.goto(`/app.html?src=${fixture}&lang=ru&step=4`);
  await page.locator(`${ready}[data-step="4"]`).waitFor();
  await page.locator('.hp-settings-button').click();
  const dialog = page.getByRole('dialog', { name: 'Настройки' });
  await expect(dialog).toBeVisible();

  const canvas = page.locator('.hp-canvas');
  const ratio = (): Promise<number> => canvas.evaluate(c => (c as HTMLCanvasElement).width / c.clientWidth);
  await dialog.getByLabel('Качество картинки').selectOption('high');
  await expect.poll(ratio).toBeGreaterThanOrEqual(1.45);
  await dialog.getByLabel('Качество картинки').selectOption('low');
  await expect.poll(ratio).toBeLessThan(1.05);

  await dialog.getByLabel('Анимация').selectOption('reduce');
  await expect(page.locator('html')).toHaveAttribute('data-hp-motion', 'reduce');
  expect(await page.evaluate(() => [localStorage.getItem('hp-replay:quality'), localStorage.getItem('hp-replay:motion')]))
    .toEqual(['low', 'reduce']);

  await dialog.getByLabel('Язык').selectOption('en');
  await page.locator(`${ready}[data-step="4"]`).waitFor();
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
  expect(param(page, 'lang')).toBe('en');

  await page.reload();
  await page.locator(ready).waitFor();
  await page.locator('.hp-settings-button').click();
  const settings = page.getByRole('dialog', { name: 'Settings' });
  await expect(settings.getByLabel('Picture quality')).toHaveValue('low');
  await expect(settings.getByLabel('Animation')).toHaveValue('reduce');
  await page.keyboard.press('Escape');
  await expect(settings).toBeHidden();
  await expect(page.locator('.hp-settings-button')).toBeFocused();
});

test('a missing replay offers another file; the loading card counts what came', async ({ page }) => {
  let release = (): void => undefined;
  const held = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/manifest.json', async route => {
    await held;
    await route.continue();
  });
  await page.goto(`/app.html?src=${fixture}&lang=ru`);
  await expect(page.locator('.hp-card--loading .hp-card__detail')).toHaveText(/^Загружено \d+(,\d)? (КБ|МБ)$/);
  release();
  await page.locator(ready).waitFor();

  await page.goto('/app.html?src=/fixtures/missing.hpr&lang=ru');
  await expect(page.getByRole('heading', { name: 'Реплей не найден' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Выбрать другой файл' })).toBeVisible();
});

test('the hosts\' pages keep theirs: no start screen, no address of the step, no language or link in the gear', async ({ page }) => {
  // The app's embed.
  await page.goto(`/app.html?src=${fixture}&embed=app&step=2`);
  await page.locator(`${ready}[data-step="2"]`).waitFor();
  const embedded = page.url();
  await page.keyboard.press('ArrowRight');
  await page.locator(`${ready}[data-step="3"]`).waitFor();
  await page.waitForTimeout(900);
  expect(page.url()).toBe(embedded);
  await page.locator('.hp-settings-button').click();
  await expect(page.locator('.hp-settings select[name="quality"]')).toBeVisible();
  await expect(page.locator('.hp-settings select[name="lang"]')).toHaveCount(0);
  await expect(page.locator('.hp-settings__actions')).toHaveCount(0);
  await expect(page.locator('.hp-start')).toHaveCount(0);
  // A constructed game in the app's bar: no gear (no palette was there), the line of the turn keeps its room.
  await page.goto('/app.html?src=/fixtures/synthetic-constructed.hpr&embed=app&step=2');
  await page.locator(`${ready}[data-step="2"]`).waitFor();
  await expect(page.locator('.hp-settings-button')).toHaveCount(0);

  // The site: app.html in a frame of the same origin, moved by the page around it.
  await page.route(`http://${host}/frame-host.html`, route => route.fulfill({
    contentType: 'text/html',
    body: `<!doctype html><iframe src="/app.html?id=Ab3dE6gH9k&lang=ru" style="width:1200px;height:760px;border:0"></iframe>`,
  }));
  // The later route answers first.
  const game = await (await page.request.get(fixture)).text();
  await page.route('**/api/v1/replays/Ab3dE6gH9k', route => route.fulfill({ json: { text: game } }));
  await page.goto('/frame-host.html');
  const frame = page.frameLocator('iframe');
  await frame.locator(ready).waitFor();
  await page.evaluate(() => {
    document.querySelector('iframe')?.contentWindow?.postMessage({ type: 'hp-replay-goto', step: 3 }, location.origin);
  });
  await frame.locator(`${ready}[data-step="3"]`).waitFor();
  await page.waitForTimeout(900);
  const child = page.frames().find(f => f !== page.mainFrame());
  expect(child?.url()).toBe(`http://${host}/app.html?id=Ab3dE6gH9k&lang=ru`);
  await expect(frame.locator('.hp-start')).toHaveCount(0);

  // The app's web view (WebView2) without a replay: the player's own empty card, as before.
  await page.addInitScript(() => {
    (window as unknown as { chrome: unknown }).chrome = { webview: { postMessage: () => undefined, addEventListener: () => undefined } };
  });
  await page.goto('/app.html');
  await expect(page.locator('.hp-player[data-state="empty"]')).toBeVisible();
  await expect(page.locator('.hp-start')).toHaveCount(0);
});

test('full screen, playing, the pointer still: the panel fades and keeps its place; a keyboard focus keeps it', async ({ page }) => {
  await page.goto(`/app.html?src=${fixture}&lang=ru`);
  await page.locator(ready).waitFor();
  await page.mouse.move(400, 200);
  const panel = page.locator('.hp-panel-host');
  const opacity = (): Promise<string> => panel.evaluate(el => getComputedStyle(el).opacity);
  const before = await panel.boundingBox();
  const idle = (): Promise<void> => page.locator('.hp-player').evaluate(el => {
    el.dataset['fullscreen'] = 'true';
    el.dataset['idle'] = 'true';
  });
  await idle();
  await expect.poll(opacity).toBe('0');
  expect(await panel.boundingBox()).toEqual(before);
  await expect(page.locator('.hp-footer')).toHaveCSS('opacity', '0');

  await page.locator('.hp-player').evaluate(el => { delete el.dataset['idle']; });
  await expect.poll(opacity).toBe('1');
  for (let i = 0; i < 8 && !await page.evaluate(() => document.activeElement?.closest('.hp-panel-host') != null); i++) {
    await page.keyboard.press('Tab');
  }
  await idle();
  await page.waitForTimeout(400);
  expect(await opacity()).toBe('1');
});

test.describe('a phone on its side', () => {
  test.use({ viewport: { width: 844, height: 390 }, hasTouch: true });

  test('one row of controls under the timeline, touch-sized buttons, the board most of the height', async ({ page }) => {
    await page.goto(`/app.html?src=${fixture}&lang=ru`);
    await page.locator(ready).waitFor();
    const middle = async (selector: string): Promise<number> => {
      const box = await page.locator(selector).boundingBox();
      return box ? box.y + box.height / 2 : NaN;
    };
    const row = await middle('.hp-transport');
    expect(Math.abs(await middle('.hp-where') - row)).toBeLessThanOrEqual(6);
    expect(Math.abs(await middle('.hp-tools') - row)).toBeLessThanOrEqual(6);
    await expect(page.locator('.hp-position')).toBeVisible();

    const coarse = await page.evaluate(() => matchMedia('(pointer: coarse)').matches);
    const sizes = await page.locator('.hp-panel :is(.hp-round, .hp-play):visible').evaluateAll(buttons =>
      buttons.map(b => { const r = b.getBoundingClientRect(); return Math.min(r.width, r.height); }));
    expect(sizes.length).toBeGreaterThanOrEqual(9);
    for (const size of sizes) expect(size).toBeGreaterThanOrEqual(coarse ? 44 : 40);

    const canvas = await page.locator('.hp-canvas').boundingBox();
    expect(canvas?.height).toBeGreaterThanOrEqual(250);
    // Nothing below the window or cut short: the panel's row fits, the rights holder's line is whole.
    const clipped = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.hp-panel, .hp-footer')]
      .filter(el => el.getBoundingClientRect().bottom > innerHeight + 1
        || el.scrollWidth > el.clientWidth + 1
        || (el.classList.contains('hp-footer') && el.scrollHeight > el.clientHeight + 1))
      .map(el => el.className));
    expect(clipped).toEqual([]);
    await expect(page.locator('.hp-footer')).toHaveCSS('white-space', 'normal');
  });
});

test.describe('iPhone 15 portrait and landscape', () => {
  test('portrait: start screen, turn list, help via gear, no horizontal overflow', async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 393, height: 659 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true, locale: 'ru-RU' });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', e => { errors.push(String(e)); });
    await page.route('https://cdn.hearthpulse.net/**', route => route.fulfill({ body: upright, contentType: 'image/png' }));
    try {
      await page.goto('/app.html');
      await expect(page.locator('.hp-start')).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      const pickBox = await page.locator('.hp-start__pick').boundingBox();
      expect(pickBox?.height).toBeGreaterThanOrEqual(44);

      await page.goto(`/app.html?src=${fixture}&lang=ru&step=4`);
      await page.locator(`${ready}[data-step="4"]`).waitFor();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      const canvas = await page.locator('.hp-canvas').boundingBox();
      expect(canvas?.width).toBeGreaterThanOrEqual(380);
      expect(canvas?.height).toBeGreaterThanOrEqual(210);

      // Open turns dialog and close via top close button.
      await page.locator('.hp-where').tap();
      const turns = page.locator('.hp-turns');
      await expect(turns).toBeVisible();
      const turnsBox = await turns.boundingBox();
      expect(turnsBox && turnsBox.x >= 0 && turnsBox.x + turnsBox.width <= 394).toBe(true);
      await turns.locator('.hp-popover__close').tap();
      await expect(turns).toBeHidden();

      // Open Help from Settings (available even when fullscreen replaces the keyboard icon on phones).
      await page.locator('.hp-settings-button').tap();
      await expect(page.locator('.hp-settings')).toBeVisible();
      // Safari of a phone has no full screen: the panel keeps its own help button beside it, of the same name and doing the same.
      await page.locator('.hp-settings').getByRole('button', { name: 'Справка', exact: true }).tap();
      const help = page.locator('.hp-help');
      await expect(help).toBeVisible();
      const helpBox = await help.boundingBox();
      expect(helpBox && helpBox.x >= 0 && helpBox.x + helpBox.width <= 394).toBe(true);
      await help.locator('.hp-popover__close').tap();
      await expect(help).toBeHidden();
    } finally {
      await context.close();
    }
    expect(errors).toEqual([]);
  });

  test('landscape (734x343): single control row under timeline, large readable board, no overflow', async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 734, height: 343 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true, locale: 'ru-RU' });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', e => { errors.push(String(e)); });
    await page.route('https://cdn.hearthpulse.net/**', route => route.fulfill({ body: upright, contentType: 'image/png' }));
    try {
      await page.goto(`/app.html?src=${fixture}&lang=ru&step=4`);
      await page.locator(`${ready}[data-step="4"]`).waitFor();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      const canvas = await page.locator('.hp-canvas').boundingBox();
      // Previously 167 px tall when landscape collapsed only at >= 800 px; now >= 210 px tall.
      expect(canvas?.height).toBeGreaterThanOrEqual(210);
      const transport = await page.locator('.hp-transport').boundingBox();
      const where = await page.locator('.hp-where').boundingBox();
      const tools = await page.locator('.hp-tools').boundingBox();
      expect(transport && where && tools).toBeTruthy();
      if (transport && where && tools) {
        const row = transport.y + transport.height / 2;
        expect(Math.abs((where.y + where.height / 2) - row)).toBeLessThanOrEqual(6);
        expect(Math.abs((tools.y + tools.height / 2) - row)).toBeLessThanOrEqual(6);
      }
    } finally {
      await context.close();
    }
    expect(errors).toEqual([]);
  });
});

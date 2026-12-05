// The player in a real browser on the fixtures: AC8 (first step, play to the end), AC12 (keys, buttons, reduced motion,
// 360 px), AC13 (states), AC15 (network and storage). PNGs and network.json go to SHOTS_DIR.
import { once } from 'node:events';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createGzip } from 'node:zlib';
import { expect, test, type Page, type Route } from '@playwright/test';
import noGame from './no-game.ts';

const shots = resolve(process.env['SHOTS_DIR'] ?? 'shots');
mkdirSync(shots, { recursive: true });

const fixture = '/fixtures/battlegrounds-steps.web.hpr';
const ready = '.hp-player[data-state="ready"]';
/** Every request of every page in this file, for network.json. */
const requests: string[] = [];
const host = 'localhost:5183';
const allowedHosts = new Set([host, 'cdn.hearthpulse.net']);
/** A 1×1 PNG: the CDN's card renders are answered here, the test leaves the machine for nothing. */
const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=', 'base64');

let consoleErrors: string[] = [];

test.beforeEach(async ({ page }) => {
  noGame();
  consoleErrors = [];
  page.on('request', request => { requests.push(request.url()); });
  page.on('console', message => { if (message.type() === 'error') consoleErrors.push(message.text()); });
  page.on('pageerror', error => { consoleErrors.push(String(error)); });
  await page.route('https://cdn.hearthpulse.net/**', route => route.fulfill({ body: pixel, contentType: 'image/png' }));
  // No test reaches the real site: ?id= answers come from the test.
  await page.route(url => url.host === host && url.pathname.startsWith('/api/'), route => route.fulfill({ status: 404, body: '{}' }));
});

test.afterAll(() => {
  const hosts = [...new Set(requests.map(url => new URL(url).host))].sort();
  writeFileSync(resolve(shots, 'network.json'), `${JSON.stringify({ hosts, requests: [...new Set(requests)].sort() }, null, 2)}\n`);
});

async function shot(page: Page, name: string): Promise<void> {
  await page.screenshot({ path: resolve(shots, name), animations: 'disabled' });
}

/** Zeros gzipped up to about `target` bytes: a few hundred KB that inflate to hundreds of MB. */
async function gzipBomb(target: number): Promise<Buffer> {
  const gzip = createGzip({ level: 9 });
  const out: Buffer[] = [];
  let size = 0;
  gzip.on('data', (chunk: Buffer) => { out.push(chunk); size += chunk.length; });
  const zeros = Buffer.alloc(1024 * 1024);
  while (size < target) {
    if (!gzip.write(zeros)) await once(gzip, 'drain');
  }

  gzip.end();
  await once(gzip, 'end');
  return Buffer.concat(out);
}

async function step(page: Page): Promise<number> {
  return Number(await page.locator('.hp-player').getAttribute('data-step'));
}

async function stepCount(page: Page): Promise<number> {
  return Number(await page.getByRole('slider').getAttribute('aria-valuemax'));
}

test('AC8: the first step shows within 3 s and Play goes through every step at ×1, no console errors', async ({ page }) => {
  test.setTimeout(180_000);
  const started = Date.now();
  await page.goto(`/?src=${fixture}`);
  await page.locator(`${ready}[data-step="0"]`).waitFor();
  const firstStepMs = Date.now() - started;
  expect(firstStepMs).toBeLessThan(3000);
  await shot(page, 'player-wide.png');

  const count = await stepCount(page);
  await page.getByRole('button', { name: 'Воспроизвести' }).click();
  await expect(page.locator('.hp-player')).toHaveAttribute('data-playing', 'true');
  await page.locator(`${ready}[data-playing="false"][data-step="${count - 1}"]`).waitFor({ timeout: 150_000 });
  await expect(page.getByRole('button', { name: 'Смотреть сначала' })).toBeVisible();
  await shot(page, 'player-end.png');
  writeFileSync(resolve(shots, 'ac8.json'), `${JSON.stringify({ firstStepMs, steps: count }, null, 2)}\n`);
  expect(consoleErrors).toEqual([]);
});

test('AC12: keys do what the buttons do; buttons are named and show focus', async ({ page }) => {
  await page.goto(`/?src=${fixture}`);
  await page.locator(`${ready}[data-step="0"]`).waitFor();
  const player = page.locator('.hp-player');
  const count = await stepCount(page);

  await page.keyboard.press('ArrowRight');
  await expect(player).toHaveAttribute('data-step', '1');
  await page.keyboard.press('ArrowLeft');
  await expect(player).toHaveAttribute('data-step', '0');
  await page.keyboard.press('End');
  await expect(player).toHaveAttribute('data-step', String(count - 1));
  await page.keyboard.press('Home');
  await expect(player).toHaveAttribute('data-step', '0');
  await page.keyboard.press('Control+ArrowRight');
  const segment = await step(page);
  expect(segment).toBeGreaterThan(0);
  await page.keyboard.press('PageDown');
  expect(await step(page)).toBeGreaterThan(segment);
  await page.keyboard.press('PageUp');
  await expect(player).toHaveAttribute('data-step', String(segment));
  await page.keyboard.press('+');
  await expect(player).toHaveAttribute('data-speed', '2');
  await page.keyboard.press('+');
  await page.keyboard.press('+');
  await expect(player).toHaveAttribute('data-speed', '4');
  await page.keyboard.press('-');
  await expect(player).toHaveAttribute('data-speed', '2');
  await page.keyboard.press(' ');
  await expect(player).toHaveAttribute('data-playing', 'true');
  await page.keyboard.press(' ');
  await expect(player).toHaveAttribute('data-playing', 'false');

  // The same through the buttons.
  await page.keyboard.press('Home');
  await page.getByRole('button', { name: 'Шаг вперёд' }).click();
  await expect(player).toHaveAttribute('data-step', '1');
  await page.getByRole('button', { name: 'Шаг назад' }).click();
  await expect(player).toHaveAttribute('data-step', '0');
  await expect(page.getByRole('button', { name: 'Шаг назад' })).toHaveAttribute('aria-disabled', 'true');
  await page.getByRole('button', { name: 'Следующий отрезок' }).click();
  await expect(player).toHaveAttribute('data-step', String(segment));
  await page.getByRole('button', { name: '×4' }).click();
  await expect(player).toHaveAttribute('data-speed', '4');
  await page.getByRole('button', { name: '×1' }).click();

  // The timeline: a click goes to the step under the pointer.
  const slider = page.getByRole('slider', { name: 'Таймлайн реплея' });
  const box = await slider.boundingBox();
  if (!box) throw new Error('no timeline');
  await page.mouse.click(box.x + box.width * ((count - 0.5) / count), box.y + box.height / 2);
  await expect(player).toHaveAttribute('data-step', String(count - 1));
  await page.mouse.move(box.x + 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height / 2, { steps: 5 });
  await page.mouse.up();
  expect(Math.abs(await step(page) - Math.floor(count / 2))).toBeLessThanOrEqual(1);

  // Every control is named; Tab lands on them in screen order with a visible ring.
  const names = await page.locator('.hp-panel button:visible').evaluateAll(buttons =>
    buttons.map(b => b.getAttribute('aria-label') ?? b.textContent));
  expect(names.every(n => n.trim().length > 0)).toBe(true);
  await slider.focus();
  await page.keyboard.press('Tab');
  const ring = await page.evaluate(() => getComputedStyle(document.activeElement ?? document.body).boxShadow);
  expect(ring).not.toBe('none');
  await shot(page, 'focus.png');

  await page.getByRole('button', { name: 'Горячие клавиши' }).click();
  await expect(page.getByRole('dialog', { name: 'Горячие клавиши' })).toBeVisible();
  await shot(page, 'help.png');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(page.getByRole('button', { name: 'Горячие клавиши' })).toBeFocused();

  // Step marks: off by default, a toggle in the panel.
  const marks = page.getByRole('button', { name: 'Показывать отметки шага' });
  await expect(marks).toHaveAttribute('aria-pressed', 'false');
  await marks.click();
  await expect(marks).toHaveAttribute('aria-pressed', 'true');
  await shot(page, 'marks.png');
  expect(consoleErrors).toEqual([]);
});

test.describe('AC12: reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });

  test('after a step the scene is its snapshot: nothing ever animates', async ({ page }) => {
    await page.goto(`/?src=${fixture}`);
    await page.locator(`${ready}[data-step="0"]`).waitFor();
    await page.evaluate(() => {
      const root = document.querySelector('.hp-player');
      const seen: string[] = [];
      (window as unknown as { seen: string[] }).seen = seen;
      if (root) new MutationObserver(() => { seen.push(root.getAttribute('data-animating') ?? ''); })
        .observe(root, { attributes: true, attributeFilter: ['data-animating'] });
    });

    await page.keyboard.press('ArrowRight');
    await expect(page.locator('.hp-player')).toHaveAttribute('data-step', '1');
    await page.keyboard.press('+');
    await page.keyboard.press('+');
    await page.keyboard.press(' ');
    await page.waitForFunction(() => Number(document.querySelector('.hp-player')?.getAttribute('data-step')) >= 4);
    await page.keyboard.press(' ');
    const seen = await page.evaluate(() => (window as unknown as { seen: string[] }).seen);
    expect(seen).not.toContain('true');
    // Marks are on under reduced motion.
    await expect(page.getByRole('button', { name: 'Показывать отметки шага' })).toHaveAttribute('aria-pressed', 'true');
    await shot(page, 'reduced-motion.png');
  });
});

test.describe('AC12: 360×640', () => {
  test.use({ viewport: { width: 360, height: 640 } });

  test('the board is whole and every button is at least 40×40', async ({ page }) => {
    await page.goto(`/?src=${fixture}`);
    await page.locator(`${ready}[data-step="0"]`).waitFor();
    await expect(page.locator('.hp-player')).toHaveAttribute('data-mode', 'narrow');
    const canvas = await page.locator('canvas').boundingBox();
    expect(canvas).not.toBeNull();
    if (canvas) {
      expect(canvas.x).toBeGreaterThanOrEqual(0);
      expect(canvas.y).toBeGreaterThanOrEqual(0);
      expect(canvas.x + canvas.width).toBeLessThanOrEqual(360);
      expect(canvas.y + canvas.height).toBeLessThanOrEqual(640);
      expect(canvas.width / canvas.height).toBeCloseTo(16 / 9, 1);
    }

    const sizes = await page.locator('.hp-panel button:visible').evaluateAll(buttons =>
      buttons.map(b => { const r = b.getBoundingClientRect(); return [r.width, r.height, r.right]; }));
    expect(sizes.length).toBe(8);
    for (const [w, h, right] of sizes) {
      expect(w).toBeGreaterThanOrEqual(40);
      expect(h).toBeGreaterThanOrEqual(40);
      expect(right).toBeLessThanOrEqual(360);
    }

    const scroll = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(scroll).toBeLessThanOrEqual(360);
    await shot(page, 'narrow.png');
  });
});

test.describe('AC13: states', () => {
  async function serve(page: Page, path: string, body: string): Promise<void> {
    await page.route(url => url.host === host && url.pathname === path,
      route => route.fulfill({ body, contentType: 'application/octet-stream' }));
  }

  async function errorCard(page: Page, kind: string): Promise<void> {
    await page.locator(`.hp-player[data-state="error"][data-error="${kind}"]`).waitFor();
    await expect(page.getByRole('alert')).toBeVisible();
  }

  test('not an .hpr', async ({ page }) => {
    await serve(page, '/e2e/notes.hpr', 'Just a text file\n');
    await page.goto('/?src=/e2e/notes.hpr');
    await errorCard(page, 'not-replay');
    await expect(page.getByRole('heading', { name: 'Это не реплей Hearthpulse' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Выбрать другой файл' })).toBeVisible();
    await shot(page, 'error-not-hpr.png');
  });

  test('Constructed, and ?lang=en', async ({ page }) => {
    await serve(page, '/e2e/ranked.hpr', 'HPR4\n{"kind":"constructed","events":1}\nT 1 0\n');
    await page.goto('/?src=/e2e/ranked.hpr');
    await errorCard(page, 'constructed');
    await expect(page.getByRole('heading', { name: 'Пока только Поля сражений' })).toBeVisible();
    await shot(page, 'error-constructed.png');
    await page.goto('/?src=/e2e/ranked.hpr&lang=en');
    await errorCard(page, 'constructed');
    await expect(page.getByRole('heading', { name: 'Battlegrounds only for now' })).toBeVisible();
    await shot(page, 'error-constructed-en.png');
  });

  test('HPR3: no step-by-step record', async ({ page }) => {
    await serve(page, '/e2e/old.hpr', 'HPR3\n{"kind":"battlegrounds","events":1}\nT 1 0\n');
    await page.goto('/?src=/e2e/old.hpr');
    await errorCard(page, 'no-steps');
    await shot(page, 'error-no-steps.png');
  });

  test('a site replay that is gone: 404', async ({ page }) => {
    await page.goto('/?id=Ab3dE6gH9k');
    await errorCard(page, 'not-found');
    await expect(page.getByRole('heading', { name: 'Реплей не найден' })).toBeVisible();
    await shot(page, 'error-404.png');
  });

  test('the API down, then Try again loads it', async ({ page }) => {
    const text = await (await page.request.get(fixture)).text();
    let up = false;
    await page.route(url => url.host === host && url.pathname === '/api/v1/replays/Ab3dE6gH9k', (route: Route) => up
      ? route.fulfill({ json: { id: 'Ab3dE6gH9k', kind: 'battlegrounds', createdAt: '', header: {}, text, cardNames: {} } })
      : route.fulfill({ status: 503, body: 'busy' }));
    await page.goto('/?id=Ab3dE6gH9k');
    await errorCard(page, 'network');
    await shot(page, 'error-network.png');
    up = true;
    await page.getByRole('button', { name: 'Повторить' }).click();
    await page.locator(`${ready}[data-step="0"]`).waitFor();
  });

  test('the pack missing, then Try again loads it', async ({ page }) => {
    await page.route('**/replay-assets/current.json', route => route.fulfill({ status: 500, body: '' }));
    await page.goto(`/?src=${fixture}`);
    await errorCard(page, 'assets');
    await expect(page.getByText('HP_ASSETS_DIR')).toBeVisible();
    await shot(page, 'error-assets.png');
    await page.unroute('**/replay-assets/current.json');
    await page.getByRole('button', { name: 'Повторить' }).click();
    await page.locator(`${ready}[data-step="0"]`).waitFor();
  });

  test('no WebGL', async ({ page }) => {
    await page.addInitScript(() => {
      const proto = HTMLCanvasElement.prototype as unknown as { getContext: (this: HTMLCanvasElement, ...a: unknown[]) => unknown };
      const original = proto.getContext;
      proto.getContext = function (this: HTMLCanvasElement, ...args: unknown[]) {
        return typeof args[0] === 'string' && args[0].startsWith('webgl') ? null : original.apply(this, args);
      };
    });
    await page.goto(`/?src=${fixture}`);
    await errorCard(page, 'webgl');
    await shot(page, 'error-webgl.png');
  });

  test('a cut-off recording plays with the banner, which can be dismissed', async ({ page }) => {
    const text = await (await page.request.get(fixture)).text();
    const lines = text.split('\n');
    lines[1] = JSON.stringify({ ...JSON.parse(lines[1] ?? '{}') as object, truncated: true });
    await serve(page, '/e2e/cut.hpr', lines.join('\n'));
    await page.goto('/?src=/e2e/cut.hpr');
    await page.locator(`${ready}[data-step="0"]`).waitFor();
    await expect(page.getByRole('status').filter({ hasText: 'Запись обрезана' })).toBeVisible();
    await shot(page, 'truncated.png');
    await page.getByRole('button', { name: 'Скрыть уведомление' }).click();
    await expect(page.getByText('Запись обрезана')).toBeHidden();
  });

  test('a gzip bomb under the site 512 KiB limit stops at 8 MiB of text: too large, at once', async ({ page }) => {
    const bomb = await gzipBomb(500 * 1024);
    expect(bomb.length).toBeLessThan(512 * 1024);
    await page.goto('/');
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Выбрать файл' }).click();
    const started = Date.now();
    await (await chooser).setFiles({ name: 'bomb.hpr', mimeType: 'application/octet-stream', buffer: bomb });
    await errorCard(page, 'too-large');
    const ms = Date.now() - started;
    writeFileSync(resolve(shots, 'bomb.json'), `${JSON.stringify({ gzipBytes: bomb.length, ms })}
`);
    await expect(page.getByRole('heading', { name: 'Файл реплея слишком большой' })).toBeVisible();
    await shot(page, 'error-too-large.png');
    expect(ms).toBeLessThan(3000);
  });

  test('the dev page without a replay', async ({ page }) => {
    await page.goto('/');
    await page.locator('.hp-player[data-state="empty"]').waitFor();
    await expect(page.getByRole('heading', { name: 'Откройте реплей Hearthpulse' })).toBeVisible();
    await shot(page, 'dev-empty.png');
  });

  test('a file chosen on the dev page', async ({ page }) => {
    const text = await (await page.request.get(fixture)).text();
    await page.goto('/');
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Выбрать файл' }).click();
    await (await chooser).setFiles({ name: 'game.hpr', mimeType: 'application/octet-stream', buffer: Buffer.from(text) });
    await page.locator(`${ready}[data-step="0"]`).waitFor();
    await expect(page.getByText('Открыт: game.hpr')).toBeVisible();
  });
});

test('hover over a card: the full card from the CDN', async ({ page }) => {
  await page.goto(`/?src=${fixture}`);
  await page.locator(`${ready}[data-step="0"]`).waitFor();
  await page.keyboard.press('Control+ArrowRight');
  const canvas = await page.locator('canvas').boundingBox();
  if (!canvas) throw new Error('no canvas');
  // The stand-in scene puts our hero at the bottom centre.
  await page.mouse.move(canvas.x + canvas.width / 2, canvas.y + canvas.height * 0.76);
  const preview = page.locator('img.hp-preview');
  await expect(preview).toHaveCount(1);
  expect(await preview.getAttribute('src')).toMatch(/^https:\/\/cdn\.hearthpulse\.net\/api\/card-image\/[A-Za-z0-9_]+\/full\.webp$/);
  await page.mouse.move(canvas.x - 10, canvas.y - 10);
  await expect(preview).toHaveCount(0);
});

test('AC15: the browser keeps only the speed and the language', async ({ page }) => {
  await page.goto(`/?src=${fixture}`);
  await page.locator(`${ready}[data-step="0"]`).waitFor();
  await page.keyboard.press('+');
  await page.getByRole('button', { name: 'EN' }).click();
  await page.locator(ready).waitFor();
  const keys = await page.evaluate(() => Object.keys(localStorage).sort());
  expect(keys).toEqual(['hp-replay:lang', 'hp-replay:speed']);
  const cookies = await page.context().cookies();
  expect(cookies).toEqual([]);
});

test('AC9/AC15: every request goes to this host or cdn.hearthpulse.net', () => {
  const hosts = new Set(requests.map(url => new URL(url).host));
  expect(hosts.size).toBeGreaterThan(0);
  for (const host of hosts) expect(allowedHosts, host).toContain(host);
});

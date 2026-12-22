// The player in a real browser on the fixtures: AC8 (first step, play to the end), AC12 (keys, buttons, reduced motion,
// 360 px), AC13 (states), AC15 (network and storage). PNGs and network.json go to SHOTS_DIR.
import { once } from 'node:events';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createGzip } from 'node:zlib';
import { parseHpr } from '@hearthpulse/hpr';
import { project, StepScenes, type Obj } from '@hearthpulse/scene';
import { expect, test, type Page, type Route } from '@playwright/test';
import { forgetLeaving } from './leaving.ts';
import noGame, { watchNoGame } from './no-game.ts';

const shots = resolve(process.env['SHOTS_DIR'] ?? 'shots');
mkdirSync(shots, { recursive: true });

const fixture = '/fixtures/battlegrounds-steps.web.hpr';
const ready = '.hp-player[data-state="ready"]';
/** Every request of every page in this file, for network.json. */
const requests: string[] = [];
const host = 'localhost:5183';
const allowedHosts = new Set([host, 'cdn.hearthpulse.net', 'api.hs-manacost.ru']);
/**
 * The CDN's card renders are answered here, the test leaves the machine for nothing: an upright 2×3 PNG is a card; the
 * 3×3 square is the bare art the CDN sends for some cards, which the player refuses (QA P2c Q5).
 */
const upright = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAADCAYAAAC56t6BAAAAFUlEQVR4nGOMspH7z8DAwMAEIlAYACklAbmtTgKaAAAAAElFTkSuQmCC', 'base64');
const square = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAMAAAADCAYAAABWKLW/AAAAFElEQVR4nGOMspH7zwAFTDAGBgcAPbkBuT+5YqgAAAAASUVORK5CYII=', 'base64');

let consoleErrors: string[] = [];
let stopWatch = (): void => undefined;

test.beforeEach(async ({ page }) => {
  noGame();
  stopWatch = watchNoGame(page);
  consoleErrors = [];
  // WebKit names the page's own `blob:` pictures too: they leave for no host.
  page.on('request', request => { if (!request.url().startsWith('blob:')) requests.push(request.url()); });
  page.on('console', message => { if (message.type() === 'error') consoleErrors.push(message.text()); });
  page.on('pageerror', error => { consoleErrors.push(String(error)); });
  forgetLeaving(page, () => consoleErrors);
  await page.route('https://api.hs-manacost.ru/**', route => route.fulfill({ json: {}, headers: { 'Access-Control-Allow-Origin': '*' } }));
  await page.route('https://cdn.hearthpulse.net/**', route => route.fulfill({ body: upright, contentType: 'image/png' }));
  // No test reaches the real site: ?id= answers come from the test.
  await page.route(url => url.host === host && url.pathname.startsWith('/api/'), route => route.fulfill({ status: 404, body: '{}' }));
});

test.afterEach(() => { stopWatch(); });

/** AC9/AC15: every request of the file's tests went to this host or cdn.hearthpulse.net. */
test.afterAll(() => {
  const hosts = [...new Set(requests.map(url => new URL(url).host))].sort();
  writeFileSync(resolve(shots, 'network.json'), `${JSON.stringify({ hosts, requests: [...new Set(requests)].sort() }, null, 2)}\n`);
  for (const one of hosts) expect(allowedHosts, one).toContain(one);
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
  return Number(await page.locator('.hp-timeline').getAttribute('aria-valuemax'));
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
  // Dragging selects no text (the turn numbers of the spans).
  expect(await page.evaluate(() => String(getSelection()))).toBe('');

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
  const marks = page.getByRole('button', { name: 'Отметки шага' });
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
    await expect(page.getByRole('button', { name: 'Отметки шага' })).toHaveAttribute('aria-pressed', 'true');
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

    // Five transport buttons, speed, marks, sound, appearance, full screen (the shortcuts' place: a phone has no keys) and the line
    // of the turn, which opens the list of turns (P4p).
    const sizes = await page.locator('.hp-panel button:visible').evaluateAll(buttons =>
      buttons.map(b => { const r = b.getBoundingClientRect(); return [r.width, r.height, r.right]; }));
    expect(sizes.length).toBe(11);
    const palette = page.locator('.hp-appearance-button');
    await expect(palette).toBeVisible();
    await palette.click();
    await expect(page.locator('.hp-appearance')).toBeVisible();
    await expect(palette).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press('Escape');
    await expect(page.locator('.hp-appearance')).toBeHidden();
    await expect(palette).toBeFocused();
    await expect(page.getByRole('button', { name: 'Полный экран' })).toBeVisible();
    await expect(page.locator('.hp-where')).toBeVisible();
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

test('AC12: a held → steps without animation; the live region is off while playing and speaks on pause', async ({ page }) => {
  await page.goto(`/?src=${fixture}`);
  await page.locator(`${ready}[data-step="0"]`).waitFor();
  await page.evaluate(() => {
    const root = document.querySelector('.hp-player');
    const seen: string[] = [];
    (window as unknown as { seen: string[] }).seen = seen;
    if (root) {
      new MutationObserver(() => { seen.push(`${root.getAttribute('data-step') ?? ''}:${root.getAttribute('data-animating') ?? ''}`); })
        .observe(root, { attributes: true, attributeFilter: ['data-step', 'data-animating'] });
    }
  });
  await page.keyboard.down('ArrowRight');
  await page.keyboard.down('ArrowRight');
  await page.keyboard.up('ArrowRight');
  const player = page.locator('.hp-player');
  await expect(player).toHaveAttribute('data-step', '2');
  await expect(player).toHaveAttribute('data-animating', 'false');
  const seen = await page.evaluate(() => (window as unknown as { seen: string[] }).seen);
  expect(seen).toContain('1:true');
  expect(seen).not.toContain('2:true');

  const live = page.locator('.hp-live');
  await page.keyboard.press(' ');
  await expect(live).toHaveAttribute('aria-live', 'off');
  await page.keyboard.press(' ');
  await expect(live).toHaveAttribute('aria-live', 'polite');
  await expect(live).toHaveText(/^Шаг \d+ из 38, ход \d+\. /);
});

test('AC12: on any step of a combat the timeline names the combat\'s result', async ({ page }) => {
  await page.goto(`/?src=${fixture}`);
  await page.locator(`${ready}[data-step="0"]`).waitFor();
  await page.keyboard.press('Control+ArrowRight');
  await page.keyboard.press('Control+ArrowRight');
  await page.keyboard.press('ArrowRight');
  const value = await page.locator('.hp-timeline').getAttribute('aria-valuetext');
  expect(value).toContain('бой против');
  expect(value).toMatch(/победа|поражение|ничья/);
});

/** What the page saw of one switch to reduced motion: page clock (ms) and its animation frames. */
interface MotionLog { flags: [string, number][]; change: number[]; frames: number[] }

test('AC12: reduced motion switched on mid-step reaches the scene: the step ends on its snapshot, marks turn on', async ({ page }) => {
  // On the page's own clock and in its frames, not the runner's wall clock (QA P4i Q10: a 600 ms limit failed under the
  // load of other builds, the runner's round trips in it). The step plays on the page's clock: ended before its own end
  // would come, it was cut; within a few frames of the media's change event, the switch did it.
  const steps = fixtureSteps();
  // The game's end animates for a second at ×1.
  const length = steps.timeline(steps.count - 1).duration;
  await page.goto(`/?src=${fixture}`);
  await page.locator(`${ready}[data-step="0"]`).waitFor();
  const player = page.locator('.hp-player');
  await page.evaluate(() => {
    const log: MotionLog = { flags: [], change: [], frames: [] };
    (window as unknown as { motion: MotionLog }).motion = log;
    const root = document.querySelector('.hp-player');
    if (root) {
      new MutationObserver(() => { log.flags.push([root.getAttribute('data-animating') ?? '', performance.now()]); })
        .observe(root, { attributes: true, attributeFilter: ['data-animating'] });
    }
    matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', (e) => { if (e.matches) log.change.push(performance.now()); });
    const tick = (t: number): void => { log.frames.push(t); requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  });
  await page.keyboard.press('End');
  await page.keyboard.press('ArrowLeft');
  await expect(player).toHaveAttribute('data-animating', 'false');
  // A switch that reached the page only after the step's own end says nothing (a loaded machine): such a run is played
  // again, at most three times; a conclusive one decides.
  let seen: { start: number; change: number; end: number; frames: number } | null = null;
  for (let attempt = 0; attempt < 3 && !seen; attempt++) {
    await page.evaluate(() => { const m = (window as unknown as { motion: MotionLog }).motion; m.flags.length = 0; m.change.length = 0; });
    await page.keyboard.press('ArrowRight');
    await expect(player).toHaveAttribute('data-animating', 'true');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect(player).toHaveAttribute('data-animating', 'false', { timeout: length + 10_000 });
    const m = await page.evaluate(() => (window as unknown as { motion: MotionLog }).motion);
    const start = m.flags.find(([v]) => v === 'true')?.[1] ?? NaN;
    const end = m.flags.find(([v, t]) => v === 'false' && t > start)?.[1] ?? NaN;
    const change = m.change[0] ?? NaN;
    if (change < start + length) seen = { start, change, end, frames: m.frames.filter((t) => t > change && t <= end).length };
    else {
      await page.emulateMedia({ reducedMotion: 'no-preference' });
      await page.keyboard.press('ArrowLeft');
      await expect(player).toHaveAttribute('data-animating', 'false');
    }
  }
  if (!seen) throw new Error('reduced motion never reached the page while the step played (3 runs)');
  expect(seen.change).toBeGreaterThan(seen.start);
  // Cut: the end came before the step's own end, on the clock the step plays on.
  expect(seen.end - seen.start).toBeLessThan(length);
  // Promptly: at most three animation frames after the change.
  expect(seen.frames).toBeLessThanOrEqual(3);
  await expect(page.getByRole('button', { name: 'Отметки шага' })).toHaveAttribute('aria-pressed', 'true');
});

test.describe('AC12: 320×640', () => {
  test.use({ viewport: { width: 320, height: 640 } });

  test('the panel\'s buttons shrink together and never overlap', async ({ page }) => {
    await page.goto(`/?src=${fixture}`);
    await page.locator(`${ready}[data-step="0"]`).waitFor();
    const boxes = await page.locator('.hp-panel button:visible').evaluateAll(buttons =>
      buttons.map(b => b.getBoundingClientRect()).map(r => ({ left: r.left, right: r.right, top: r.top, bottom: r.bottom })));
    expect(boxes.length).toBe(11);
    await expect(page.locator('.hp-appearance-button')).toBeVisible();
    for (const [i, a] of boxes.entries()) {
      expect(a.left).toBeGreaterThanOrEqual(0);
      expect(a.right - a.left).toBeGreaterThanOrEqual(32);
      expect(a.bottom - a.top).toBeGreaterThanOrEqual(32);
      expect(a.right).toBeLessThanOrEqual(320);
      for (const b of boxes.slice(i + 1)) {
        const apart = a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top;
        expect(apart, `${JSON.stringify(a)} / ${JSON.stringify(b)}`).toBe(true);
      }
    }

    for (const selector of ['.hp-where__text', '.hp-caption']) {
      const field = page.locator(selector);
      await expect(field).toBeVisible();
      expect(await field.evaluate(e => e.scrollWidth <= e.clientWidth)).toBe(true);
    }

    await shot(page, 'narrow-320.png');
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

  // P4r: a Constructed game plays (e2e/constructed.spec.ts); one without a card is a file without steps.
  test('Constructed without a step: no step-by-step record, and ?lang=en', async ({ page }) => {
    await serve(page, '/e2e/ranked.hpr', 'HPR4\n{"kind":"constructed","events":1}\nT 1 L 0\n');
    await page.goto('/?src=/e2e/ranked.hpr');
    await errorCard(page, 'no-steps');
    await page.goto('/?src=/e2e/ranked.hpr&lang=en');
    await errorCard(page, 'no-steps');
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

  test('the API and the pack down together: one Try again loads both', async ({ page }) => {
    const text = await (await page.request.get(fixture)).text();
    let up = false;
    let current = 0;
    await page.route(url => url.host === host && url.pathname === '/api/v1/replays/Ab3dE6gH9k', (route: Route) => up
      ? route.fulfill({ json: { id: 'Ab3dE6gH9k', kind: 'battlegrounds', createdAt: '', header: {}, text, cardNames: {} } })
      : route.fulfill({ status: 503, body: 'busy' }));
    await page.route('**/replay-assets/current.json', route => {
      current++;
      return up ? route.fallback() : route.fulfill({ status: 503, body: '' });
    });
    await page.goto('/?id=Ab3dE6gH9k');
    await errorCard(page, 'network');
    up = true;
    await page.getByRole('button', { name: 'Повторить' }).click();
    await page.locator(`${ready}[data-step="0"]`).waitFor();
    expect(current).toBe(2);
  });

  test('the pack missing, then Try again loads it without asking for the replay again', async ({ page }) => {
    let replayAsked = 0;
    page.on('request', request => { if (new URL(request.url()).pathname === fixture) replayAsked++; });
    await page.route('**/replay-assets/current.json', route => route.fulfill({ status: 500, body: '' }));
    await page.goto(`/?src=${fixture}`);
    await errorCard(page, 'assets');
    await expect(page.getByText('HP_ASSETS_DIR')).toBeVisible();
    await shot(page, 'error-assets.png');
    await page.unroute('**/replay-assets/current.json');
    await page.getByRole('button', { name: 'Повторить' }).click();
    await page.locator(`${ready}[data-step="0"]`).waitFor();
    expect(replayAsked).toBe(1);
  });

  test('cards.json does not come: the player plays without the pack\'s names, asking for it once', async ({ page }) => {
    let asked = 0;
    await page.route('**/cards.json', route => {
      asked++;
      return route.fulfill({ status: 503, body: '' });
    });
    await page.goto(`/?src=${fixture}`);
    await page.locator(`${ready}[data-step="0"]`).waitFor();
    expect(asked).toBe(1);
  });

  test('the scene failing after it came up (its resize throws): the unforeseen error', async ({ page }) => {
    await page.addInitScript(() => {
      const proto = WebGL2RenderingContext.prototype as unknown as { viewport: (this: WebGL2RenderingContext, ...a: number[]) => void };
      const viewport = proto.viewport;
      proto.viewport = function (this: WebGL2RenderingContext, ...args: number[]) {
        if ((window as unknown as { broken?: boolean }).broken) throw new Error('scene broke');
        viewport.apply(this, args);
      };
    });
    await page.goto(`/?src=${fixture}`);
    await page.locator(`${ready}[data-step="0"]`).waitFor();
    await page.evaluate(() => { (window as unknown as { broken?: boolean }).broken = true; });
    await page.setViewportSize({ width: 1400, height: 900 });
    await errorCard(page, 'unknown');
    await expect(page.getByRole('button', { name: 'Обновить страницу' })).toBeVisible();
    // The broken gl.viewport also fails the scene's own frames until the player disposes it: page errors are expected.
  });

  test('the first scene files are shared with the renderer even without an HTTP cache', async ({ page }) => {
    const seen = new Map<string, number>();
    await page.route(/\/scene\/(scene|fsm|portraits)\.json$/, async route => {
      const file = new URL(route.request().url()).pathname.split('/').pop() ?? '';
      seen.set(file, (seen.get(file) ?? 0) + 1);
      await route.continue();
    });
    await page.goto(`/?src=${fixture}`);
    await page.locator(`${ready}[data-step="0"]`).waitFor();
    expect(Object.fromEntries(seen)).toEqual({ 'scene.json': 1, 'fsm.json': 1, 'portraits.json': 1 });
  });

  test('a failed early scene request is retried once by the renderer', async ({ page }) => {
    let calls = 0;
    await page.route('**/scene/scene.json', route =>
      ++calls === 1 ? route.fulfill({ status: 503 }) : route.continue());
    await page.goto(`/?src=${fixture}`);
    await page.locator(`${ready}[data-step="0"]`).waitFor();
    expect(calls).toBe(2);
  });

  test('the loading card names the stage: the board and cards while the pack is on its way', async ({ page }) => {
    await page.route('**/manifest.json', async route => {
      await new Promise(done => setTimeout(done, 1500));
      await route.fallback();
    });
    await page.goto(`/?src=${fixture}`);
    await expect(page.locator('.hp-card--loading')).toContainText('Загружаем стол и карты…');
    await page.locator(`${ready}[data-step="0"]`).waitFor();
  });

  test('a step whose table is still on its way: a small loading card over the frame, gone once it comes (QA P4g Q2)', async ({ page }) => {
    let release = (): void => undefined;
    const late = new Promise<void>(done => { release = done; });
    // The combat table's own pictures (Default_C_*): asked for after the first step, held until the test lets them go.
    await page.route('**/scene/tex/Default_C_*', async route => {
      await late;
      await route.fallback();
    });
    await page.goto(`/?src=${fixture}`);
    await page.locator(`${ready}[data-step="0"]`).waitFor();
    await page.keyboard.press('Control+ArrowRight');
    await page.keyboard.press('Control+ArrowRight');
    await page.keyboard.press('ArrowRight');
    const card = page.locator('.hp-card--waiting');
    await expect(card).toContainText('Загружаем стол и карты…');
    await expect(card).toHaveAttribute('role', 'status');
    // No veil: the frame on screen stays as it is around the card.
    await expect(page.locator('.hp-cover')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    release();
    // Well before the step's own limit (SHOW_WAIT_MS, 2.5 s after the key).
    await expect(card).toHaveCount(0, { timeout: 1200 });
    expect(consoleErrors).toEqual([]);
  });

  test('a lost board comes back on its step with Try again', async ({ page }) => {
    await page.goto(`/?src=${fixture}`);
    await page.locator(`${ready}[data-step="0"]`).waitFor();
    await page.keyboard.press('End');
    const last = await stepCount(page) - 1;
    await page.locator(`${ready}[data-step="${last}"]`).waitFor();
    await page.evaluate(() => { document.querySelector('canvas')?.dispatchEvent(new Event('webglcontextlost')); });
    await errorCard(page, 'webgl-lost');
    await shot(page, 'error-webgl-lost.png');
    await page.getByRole('button', { name: 'Повторить' }).click();
    // On the step that was on screen.
    await page.locator(`${ready}[data-step="${last}"]`).waitFor();
  });

  test('a picked file that can no longer be read: the unforeseen error, not an endless loading', async ({ page }) => {
    await page.addInitScript(() => {
      const proto = Blob.prototype as unknown as { arrayBuffer: (this: Blob) => Promise<ArrayBuffer> };
      const original = proto.arrayBuffer;
      proto.arrayBuffer = function (this: Blob) {
        return this instanceof File ? Promise.reject(new DOMException('gone', 'NotReadableError')) : original.call(this);
      };
    });
    await page.goto('/');
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Выбрать файл' }).click();
    await (await chooser).setFiles({ name: 'gone.hpr', mimeType: 'application/octet-stream', buffer: Buffer.from('HPR4\n') });
    await errorCard(page, 'unknown');
    await expect(page.getByRole('button', { name: 'Обновить страницу' })).toBeVisible();
    await shot(page, 'error-unknown.png');
  });

  test('a broken ?src and another host\'s ?src: the empty state, nothing asked of that host', async ({ page }) => {
    await page.goto('/?src=http://[');
    await page.locator('.hp-player[data-state="empty"]').waitFor();
    await page.goto('/?src=https://example.invalid/x.hpr');
    await page.locator('.hp-player[data-state="empty"]').waitFor();
    expect(requests.some(url => new URL(url).host === 'example.invalid')).toBe(false);
  });

  test('WebGL 1 alone skips replay and asset downloads', async ({ page }) => {
    const requests: string[] = [];
    page.on('request', request => {
      if (request.resourceType() === 'fetch') requests.push(request.url());
    });
    await page.addInitScript(() => {
      const proto = HTMLCanvasElement.prototype as unknown as { getContext: (this: HTMLCanvasElement, ...a: unknown[]) => unknown };
      const original = proto.getContext;
      proto.getContext = function (this: HTMLCanvasElement, ...args: unknown[]) {
        return args[0] === 'webgl2' ? null : original.apply(this, args);
      };
    });
    await page.goto(`/?src=${fixture}`);
    await errorCard(page, 'webgl');
    expect(requests).toEqual([]);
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

/**
 * The hover preview's picture of a card: the pack's Russian render (P2c), the CDN for a card the pack lacks, none for
 * one the CDN has only a placeholder for.
 */
function previewSrc(cardId: string): string | null {
  const assets = resolve(process.env['HP_ASSETS_DIR'] ?? 'D:\\Hearthpulse\\hs-assets');
  const { build } = JSON.parse(readFileSync(resolve(assets, 'current.json'), 'utf8')) as { build: string };
  const manifest = JSON.parse(readFileSync(resolve(assets, build, 'manifest.json'), 'utf8')) as {
    renders?: { missing: { ru: string[] }; cdnPlaceholder?: string[] };
  };
  if (manifest.renders && !manifest.renders.missing.ru.includes(cardId)) return `/replay-assets/${build}/renders/ru/${cardId}.webp`;
  if (manifest.renders?.cdnPlaceholder?.includes(cardId)) return null;
  return `https://cdn.hearthpulse.net/api/card-image/${cardId}/full.webp`;
}

const fixtureSteps = (): StepScenes => {
  const parsed = parseHpr(readFileSync(resolve('../hpr/test/fixtures', fixture.split('/').at(-1) ?? ''), 'utf8'));
  if (!parsed.ok) throw new Error(parsed.error);
  return new StepScenes(parsed.replay);
};

/**
 * Turn by turn (Ctrl+Right) to a table with a card of ours, a minion (else a hand card), not golden; its id and its
 * centre on the page. Not a hero: a hero's card is the scene's own (P4f).
 */
async function ourCard(page: Page): Promise<{ cardId: string; x: number; y: number }> {
  const scenes = fixtureSteps();
  let o: Obj | undefined;
  for (let turn = 0; !o && turn < 12; turn++) {
    await page.keyboard.press('Control+ArrowRight');
    const all = Object.values(scenes.snapshot(await step(page)).objects).filter(ob => !ob.golden && ob.cardId !== '');
    o = all.find(ob => ob.kind === 'minion' && ob.side === 'L') ?? all.find(ob => ob.kind === 'hand');
  }
  if (!o) throw new Error('no card of ours');
  return { cardId: o.cardId, ...await onPage(page, o) };
}

/** The centre of a card on the page. */
async function onPage(page: Page, o: Obj): Promise<{ x: number; y: number }> {
  const canvas = await page.locator('canvas').boundingBox();
  if (!canvas) throw new Error('no canvas');
  // The 16:9 frame inside the canvas, as the scene fits it.
  const w = Math.min(canvas.width, canvas.height * 16 / 9);
  const h = w * 9 / 16;
  const [px, py] = project([o.x, o.y + o.lift, o.z], w, h);
  return { x: canvas.x + (canvas.width - w) / 2 + px, y: canvas.y + (canvas.height - h) / 2 + py };
}

test('hover over a card: the full card of that card from the pack (else the CDN), right of it', async ({ page }) => {
  await page.goto(`/?src=${fixture}`);
  await page.locator(`${ready}[data-step="0"]`).waitFor();
  const card = await ourCard(page);
  const canvas = await page.locator('canvas').boundingBox();
  if (!canvas) throw new Error('no canvas');
  const x = card.x;
  await page.mouse.move(card.x, card.y);
  const preview = page.locator('img.hp-preview');
  const src = previewSrc(card.cardId);
  if (src === null) {
    await page.waitForTimeout(1500);
    await expect(preview).toHaveCount(0);
    return;
  }
  await expect(preview).toHaveCount(1);
  expect(await preview.getAttribute('src')).toBe(src);
  expect((await preview.boundingBox())?.x).toBeGreaterThan(x);
  await page.mouse.move(canvas.x - 10, canvas.y - 10);
  await expect(preview).toHaveCount(0);
});

test('a pointer that comes to a card before its table is drawn gets the preview once it is, without moving again', async ({ page }) => {
  let release = (): void => undefined;
  const late = new Promise<void>(done => { release = done; });
  // The combat table's own pictures, held until the pointer rests where the card will be.
  await page.route('**/scene/tex/Default_C_*', async route => {
    await late;
    await route.fallback();
  });
  await page.goto(`/?src=${fixture}`);
  await page.locator(`${ready}[data-step="0"]`).waitFor();
  await page.keyboard.press('Control+ArrowRight');
  await page.keyboard.press('Control+ArrowRight');
  await expect(page.locator('.hp-card--waiting')).toBeVisible();
  const scenes = fixtureSteps();
  const minion = Object.values(scenes.snapshot(await step(page)).objects)
    .find(o => o.kind === 'minion' && o.side === 'L' && !o.golden && previewSrc(o.cardId) !== null);
  if (!minion) throw new Error('no minion of ours in the combat');
  const at = await onPage(page, minion);
  await page.mouse.move(at.x, at.y);
  release();
  const preview = page.locator('img.hp-preview:not(.hp-preview--out)');
  await expect(preview).toHaveCount(1);
  expect(await preview.getAttribute('src')).toBe(previewSrc(minion.cardId));
});

test('app.html: a Battlegrounds game is played, ready names its turns with the combat results; the card under the pointer goes to the host', async ({ page }) => {
  await page.addInitScript(() => {
    const told: unknown[] = [];
    Object.assign(window, { told, chrome: { webview: { postMessage: (m: unknown) => { told.push(m); } } } });
  });
  const told = (type: string): Promise<Record<string, unknown>[]> => page.evaluate(t =>
    (window as unknown as { told: { type: string }[] }).told.filter(m => m.type === t), type);
  await page.goto(`/app.html?src=${fixture}&embed=app`);
  await page.locator(`${ready}[data-step="0"]`).waitFor();
  await expect.poll(async () => (await told('hp-replay-ready')).length).toBe(1);
  const [message] = await told('hp-replay-ready');
  const turns = message?.['turns'] as { kind: string; side: string | null; result?: string }[];
  expect(message?.['mode']).toBe('battlegrounds');
  expect(message?.['steps']).toBe(await stepCount(page));
  expect(turns[0]?.kind).toBe('start');
  expect(turns.filter(t => t.kind === 'turn').length).toBeGreaterThan(1);
  expect(turns.some(t => t.result !== undefined && ['WIN', 'LOSS', 'TIE'].includes(t.result))).toBe(true);
  expect(turns.every(t => t.side === null)).toBe(true);
  expect(await told('hp-replay-error')).toEqual([]);

  // A card of ours under the pointer: told once it settles; none as the pointer leaves.
  const card = await ourCard(page);
  await page.mouse.move(card.x, card.y);
  await expect.poll(async () => (await told('hp-replay-card')).at(-1)).toEqual({
    type: 'hp-replay-card', cardId: card.cardId, zone: expect.stringMatching(/^(play|hand)$/) as unknown, side: 'friendly',
  });
  // Resting on it tells nothing more.
  const count = (await told('hp-replay-card')).length;
  await page.mouse.move(card.x + 1, card.y + 1);
  await page.waitForTimeout(600);
  expect((await told('hp-replay-card')).length).toBe(count);
  // Off the board, onto the bar under it.
  const bar = await page.locator('.hp-panel-host').boundingBox();
  if (!bar) throw new Error('no bar');
  await page.mouse.move(bar.x + bar.width / 2, bar.y + bar.height / 2, { steps: 4 });
  await expect.poll(async () => (await told('hp-replay-card')).at(-1)).toEqual({ type: 'hp-replay-card', cardId: null });
});

test('hover over a hero: no picture, the scene pops out its card (Bacon_Leaderboard_Hero, P4f)', async ({ page }) => {
  await page.goto(`/?src=${fixture}`);
  await page.locator(`${ready}[data-step="0"]`).waitFor();
  await page.keyboard.press('Control+ArrowRight');
  const canvas = await page.locator('canvas').boundingBox();
  if (!canvas) throw new Error('no canvas');
  // Our hero at the bottom centre of the table.
  await page.mouse.move(canvas.x + canvas.width / 2, canvas.y + canvas.height * 0.76);
  await page.waitForTimeout(1000);
  await expect(page.locator('img.hp-preview')).toHaveCount(0);
  await shot(page, 'hero-card.png');
});

test("hover over a card the pack lacks: the CDN's card is shown, its bare art is not (QA P2c Q5)", async ({ page }) => {
  // A pack without the renders section: every render comes from the CDN, none is known as a placeholder.
  await page.route('**/manifest.json', async route => {
    const manifest = await (await route.fetch()).json() as Record<string, unknown>;
    delete manifest['renders'];
    await route.fulfill({ json: manifest });
  });
  const hover = async (): Promise<string> => {
    await page.goto(`/?src=${fixture}`);
    await page.locator(`${ready}[data-step="0"]`).waitFor();
    const card = await ourCard(page);
    await page.mouse.move(card.x, card.y);
    return card.cardId;
  };
  const preview = page.locator('img.hp-preview');
  const cardId = await hover();
  await expect(preview).toHaveCount(1);
  expect(await preview.getAttribute('src')).toBe(`https://cdn.hearthpulse.net/api/card-image/${cardId}/full.webp`);

  await page.route(`https://cdn.hearthpulse.net/api/card-image/${cardId}/full.webp`, route => route.fulfill({ body: square, contentType: 'image/png' }));
  await hover();
  await page.waitForTimeout(1500);
  await expect(preview).toHaveCount(0);
});

test("a host's own card image base: its square picture is bare art, no preview; a card is shown (QA P2c R1)", async ({ page }) => {
  // A pack without the renders section: the preview goes to the host's base, which the dev page takes from ?cdn=.
  await page.route('**/manifest.json', async route => {
    const manifest = await (await route.fetch()).json() as Record<string, unknown>;
    delete manifest['renders'];
    await route.fulfill({ json: manifest });
  });
  const base = '/host-cards/';
  const hover = async (): Promise<string> => {
    await page.goto(`/?src=${fixture}&cdn=${encodeURIComponent(base)}`);
    await page.locator(`${ready}[data-step="0"]`).waitFor();
    const card = await ourCard(page);
    await page.mouse.move(card.x, card.y);
    return card.cardId;
  };
  const preview = page.locator('img.hp-preview');
  await page.route(`**${base}**`, route => route.fulfill({ body: square, contentType: 'image/png' }));
  await hover();
  await page.waitForTimeout(1500);
  await expect(preview).toHaveCount(0);

  await page.unroute(`**${base}**`);
  await page.route(`**${base}**`, route => route.fulfill({ body: tallPicture(), contentType: 'image/webp' }));
  const cardId = await hover();
  await expect(preview).toHaveCount(1);
  expect(await preview.getAttribute('src')).toBe(`${base}${cardId}/full.webp`);
});

/** A picture taller than wide: a card render of the pack (512 x 776). */
function tallPicture(): Buffer {
  const assets = resolve(process.env['HP_ASSETS_DIR'] ?? 'D:\\Hearthpulse\\hs-assets');
  const { build } = JSON.parse(readFileSync(resolve(assets, 'current.json'), 'utf8')) as { build: string };
  const dir = resolve(assets, build, 'renders', 'ru');
  const first = readdirSync(dir).find(f => f.endsWith('.webp'));
  if (!first) throw new Error('no render in the pack');
  return readFileSync(resolve(dir, first));
}

test('the preview follows the table while a step plays: a card that vanishes mid-step loses it (QA P4c risk 3)', async ({ page }) => {
  const parsed = parseHpr(readFileSync(resolve('../hpr/test/fixtures', fixture.split('/').at(-1) ?? ''), 'utf8'));
  if (!parsed.ok) throw new Error(parsed.error);
  const steps = new StepScenes(parsed.replay);
  // A Deaths step whose dying minion stood still before it.
  const at = parsed.replay.steps.findIndex((s, i) => s.frame.kind === 'Deaths' && i > 0
    && s.frame.cards.some(c => c.dying && c.type === 'MINION' && steps.snapshot(i - 1).objects[`c${String(c.id)}`]));
  if (at < 1) throw new Error('no Deaths step');
  const dying = parsed.replay.steps[at]?.frame.cards.find(c => c.dying && c.type === 'MINION');
  const o = dying ? steps.snapshot(at - 1).objects[`c${String(dying.id)}`] : undefined;
  if (!o) throw new Error('no dying minion');
  await page.goto(`/?src=${fixture}`);
  await page.locator(`${ready}[data-step="0"]`).waitFor();
  // Step back from the last step: each step back is shown at once, the table at rest.
  await page.keyboard.press('End');
  while (await step(page) > at - 1) await page.keyboard.press('ArrowLeft');
  await page.locator('.hp-player[data-animating="false"]').waitFor();
  const canvas = await page.locator('canvas').boundingBox();
  if (!canvas) throw new Error('no canvas');
  // The 16:9 frame inside the canvas, as the scene fits it.
  const w = Math.min(canvas.width, canvas.height * 16 / 9);
  const h = w * 9 / 16;
  const [px, py] = project([o.x, o.y, o.z], w, h);
  await page.mouse.move(canvas.x + (canvas.width - w) / 2 + px, canvas.y + (canvas.height - h) / 2 + py);
  const preview = page.locator('img.hp-preview');
  await expect(preview).toHaveCount(1);
  const started = Date.now();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('.hp-player[data-animating="true"]')).toHaveCount(1);
  // The card is gone 0.43 s into the step (0.63 s in the browser, QA P4d); checked every 0.1 s, the preview leaves
  // well before the step ends: without those checks it stays until the end.
  await expect(preview).toHaveCount(0, { timeout: steps.duration(at) - 200 });
  expect(Date.now() - started).toBeLessThan(steps.duration(at));
});


test.describe('P4p: easier to use', () => {
  /** The fixture's spans in order, from the timeline: [phase class, first step]. */
  async function spans(page: Page): Promise<{ kind: string; first: number }[]> {
    const count = await stepCount(page);
    return page.locator('.hp-seg').evaluateAll((list, n) => list.map(el => ({
      kind: [...el.classList].find(c => c.startsWith('hp-seg--') && c !== 'hp-seg--current')?.slice(8) ?? '',
      first: Math.round((parseFloat((el as HTMLElement).style.left) / 100) * n),
    })), count);
  }

  test('turns: Shift+←/→ and ‹ ›, the line of where the step is', async ({ page }) => {
    await page.goto(`/?src=${fixture}`);
    await page.locator(`${ready}[data-step="0"]`).waitFor();
    const player = page.locator('.hp-player');
    const where = page.locator('.hp-where__text');
    const list = await spans(page);
    const taverns = list.filter(s => s.kind === 'shop').map(s => s.first);
    const combats = list.filter(s => !['shop', 'start', 'end'].includes(s.kind)).map(s => s.first);
    expect(taverns.length).toBeGreaterThanOrEqual(2);

    await expect(where).toHaveText('Выбор героя');
    await page.keyboard.press('Shift+ArrowRight');
    await expect(player).toHaveAttribute('data-step', String(taverns[0]));
    await expect(where).toHaveText(/^Ход 1 · Таверна · соперник: .+/);
    await page.keyboard.press('Shift+ArrowRight');
    await expect(player).toHaveAttribute('data-step', String(taverns[1]));
    // Inside a turn ‹ goes to its start, from there to the turn before.
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Shift+ArrowLeft');
    await expect(player).toHaveAttribute('data-step', String(taverns[1]));
    await page.keyboard.press('Shift+ArrowLeft');
    await expect(player).toHaveAttribute('data-step', String(taverns[0]));
    // The buttons do the same.
    await page.getByRole('button', { name: 'Следующий ход' }).click();
    await expect(player).toHaveAttribute('data-step', String(taverns[1]));
    await page.getByRole('button', { name: 'Предыдущий ход' }).click();
    await expect(player).toHaveAttribute('data-step', String(taverns[0]));
    // A combat: its phase and opponent; the action beside it, the step without the turn on the right.
    await page.keyboard.press('Control+ArrowRight');
    await expect(player).toHaveAttribute('data-step', String(combats[0]));
    await expect(where).toHaveText(/^Ход 1 · Бой · соперник: .+/);
    await expect(page.locator('.hp-position')).toHaveText(`Шаг ${String((combats[0] ?? 0) + 1)} / ${String(await stepCount(page))}`);
    await page.keyboard.press('End');
    await expect(where).toHaveText(/^Конец игры · \d-е место$/);
    await expect(page.getByRole('button', { name: 'Следующий ход' })).toHaveAttribute('aria-disabled', 'true');
    expect(consoleErrors).toEqual([]);
  });

  test('the list of turns: opens on the line of the turn, a pick goes there, ↑/↓ walk it, Esc closes', async ({ page }) => {
    await page.goto(`/?src=${fixture}`);
    await page.locator(`${ready}[data-step="0"]`).waitFor();
    const player = page.locator('.hp-player');
    const list = await spans(page);
    const secondCombat = list.filter(s => !['shop', 'start', 'end'].includes(s.kind))[1];
    if (!secondCombat) throw new Error('no second combat');

    const opener = page.locator('.hp-where');
    await opener.click();
    const dialog = page.getByRole('dialog', { name: 'Ходы' });
    await expect(dialog).toBeVisible();
    await expect(opener).toHaveAttribute('aria-expanded', 'true');
    // Focus on the current item: the hero choice.
    await expect(page.locator('.hp-turns__item[aria-current]')).toBeFocused();
    await expect(page.locator('.hp-turns__item[aria-current]')).toHaveText('Выбор героя');
    // Each turn: tavern with its tier, combat with result, opponent and health.
    await expect(dialog.locator('.hp-turns__row--turn').first()).toContainText('Ход 1');
    await expect(dialog.locator('.hp-turns__item--won, .hp-turns__item--lost, .hp-turns__item--tie').first())
      .toHaveAttribute('aria-label', /^Ход 1 · бой против: .+ · (победа|поражение|ничья).*здоровье после боя \d+/);
    await shot(page, 'p4p-turns.png');
    await page.keyboard.press('ArrowDown');
    await expect(dialog.locator('.hp-turns__item').nth(1)).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(dialog.locator('.hp-turns__item').nth(0)).toBeFocused();

    // A pick: that combat's first step, the list closed, focus back on its opener.
    await dialog.locator('.hp-turns__row--turn').nth(1).locator('.hp-turns__item').nth(1).click();
    await expect(player).toHaveAttribute('data-step', String(secondCombat.first));
    await expect(dialog).toBeHidden();
    await expect(opener).toBeFocused();
    await expect(page.locator('.hp-where__text')).toHaveText(/^Ход 2 · Бой/);

    // Open again: the current item is the combat; Esc closes, a click outside too.
    await opener.click();
    await expect(page.locator('.hp-turns__item[aria-current]')).toHaveClass(/hp-turns__item--(won|lost|tie)/);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await opener.click();
    await page.locator('canvas').click({ position: { x: 20, y: 20 } });
    await expect(dialog).toBeHidden();
    expect(consoleErrors).toEqual([]);
  });

  test('keys: 1/2/4 set the speed, ? the shortcuts, F full screen', async ({ page }) => {
    await page.goto(`/?src=${fixture}`);
    await page.locator(`${ready}[data-step="0"]`).waitFor();
    const player = page.locator('.hp-player');
    await page.keyboard.press('4');
    await expect(player).toHaveAttribute('data-speed', '4');
    await expect(page.getByRole('button', { name: '×4' })).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('2');
    await expect(player).toHaveAttribute('data-speed', '2');
    await page.keyboard.press('1');
    await expect(player).toHaveAttribute('data-speed', '1');

    await page.keyboard.press('?');
    const help = page.getByRole('dialog', { name: 'Горячие клавиши' });
    await expect(help).toBeVisible();
    await expect(help.locator('kbd', { hasText: 'Shift' }).first()).toBeVisible();
    await shot(page, 'p4p-help.png');
    await page.keyboard.press('?');
    await expect(help).toBeHidden();

    // F: the player alone on the screen, its board as large as fits above the panel; F again comes back.
    const before = await page.locator('canvas').boundingBox();
    // Headless Firefox has a screen of 1366×768, smaller than the window: there the board has nowhere to grow.
    const room = await page.evaluate(() => screen.width >= innerWidth && screen.height >= innerHeight);
    await page.keyboard.press('f');
    await expect(player).toHaveAttribute('data-fullscreen', 'true');
    expect(await page.evaluate(() => document.fullscreenElement?.className)).toBe('hp-player');
    await expect(page.getByRole('button', { name: 'Выйти из полного экрана' })).toBeVisible();
    const full = await page.locator('canvas').boundingBox();
    if (room) expect(full?.width ?? 0).toBeGreaterThan(before?.width ?? 0);
    else expect(full?.width ?? 0).toBeGreaterThan(0);
    await shot(page, 'p4p-fullscreen.png');
    await page.keyboard.press('f');
    await expect(player).toHaveAttribute('data-fullscreen', 'false');
    expect(await page.evaluate(() => document.fullscreenElement)).toBeNull();
    // The button does the same.
    await page.getByRole('button', { name: 'Полный экран' }).click();
    await expect(player).toHaveAttribute('data-fullscreen', 'true');
    await page.getByRole('button', { name: 'Выйти из полного экрана' }).click();
    await expect(player).toHaveAttribute('data-fullscreen', 'false');
    expect(consoleErrors).toEqual([]);
  });

  test('a hero out: a skull on the timeline, named on hover and in the list of turns', async ({ page }) => {
    await page.goto('/?src=/fixtures/battlegrounds-5th.web.hpr');
    await page.locator(`${ready}[data-step="0"]`).waitFor();
    const skull = page.locator('.hp-timeline__out').first();
    await expect(skull).toBeAttached();
    const box = await skull.boundingBox();
    const bar = await page.locator('.hp-timeline').boundingBox();
    if (!box || !bar) throw new Error('no skull');
    await page.mouse.move(box.x + box.width / 2, bar.y + bar.height / 2);
    await expect(page.locator('.hp-tip')).toContainText('выбыл: ');
    await shot(page, 'p4p-out.png');
    await page.locator('.hp-where').click();
    // This game ended 5th: the hero out is ours, named as ours.
    await expect(page.locator('.hp-turns__out').first()).toContainText(/^Выбыл: .+ \(вы\)$/);
    expect(consoleErrors).toEqual([]);
  });

  test('en: the line of the turn and the list in English', async ({ page }) => {
    await page.goto(`/?src=${fixture}&lang=en`);
    await page.locator(`${ready}[data-step="0"]`).waitFor();
    await page.keyboard.press('Shift+ArrowRight');
    await expect(page.locator('.hp-where__text')).toHaveText(/^Turn 1 · Tavern · vs .+/);
    await page.locator('.hp-where').click();
    await expect(page.getByRole('dialog', { name: 'Turns' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Next turn' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Full screen' })).toBeVisible();
    await shot(page, 'p4p-turns-en.png');
  });

  test('the panel changes when the step does, not every frame', async ({ page }) => {
    await page.goto(`/?src=${fixture}`);
    await page.locator(`${ready}[data-step="0"]`).waitFor();
    await page.keyboard.press('4');
    await page.evaluate(() => {
      const w = window as unknown as { batches: number; steps: Set<string> };
      w.batches = 0;
      w.steps = new Set();
      const root = document.querySelector('.hp-player');
      const host = document.querySelector('.hp-panel-host');
      if (!root || !host) return;
      new MutationObserver(() => { w.batches++; w.steps.add(root.getAttribute('data-step') ?? ''); })
        .observe(host, { subtree: true, childList: true, attributes: true, characterData: true });
    });
    await page.keyboard.press(' ');
    await page.waitForTimeout(3000);
    await page.keyboard.press(' ');
    const { batches, steps } = await page.evaluate(() => {
      const w = window as unknown as { batches: number; steps: Set<string> };
      return { batches: w.batches, steps: w.steps.size };
    });
    expect(steps).toBeGreaterThan(2);
    // A step's start and its end (and play, pause): a handful per step, never one a frame (3 s ≈ 180 frames).
    expect(batches).toBeLessThanOrEqual(steps * 3 + 4);
  });
});

test('AC15: the browser keeps only the speed and the language', async ({ page }) => {
  await page.goto(`/?src=${fixture}`);
  await page.locator(`${ready}[data-step="0"]`).waitFor();
  await page.keyboard.press('+');
  // The controls of P4p keep nothing either: turns, the list, the speed keys, the shortcuts.
  await page.keyboard.press('Shift+ArrowRight');
  await page.keyboard.press('4');
  await page.locator('.hp-where').click();
  await page.keyboard.press('Escape');
  await page.keyboard.press('?');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'EN' }).click();
  await page.locator(ready).waitFor();
  const keys = await page.evaluate(() => Object.keys(localStorage).sort());
  expect(keys).toEqual(['hp-replay:lang', 'hp-replay:speed']);
  const cookies = await page.context().cookies();
  expect(cookies).toEqual([]);
});

test('the dev server serves the scene export at /scene-data/, without dot folders', async ({ page }) => {
  // The R3D export is a research folder (HP_SCENE_DIR, vite.config.ts): not on every machine.
  test.skip(!existsSync(resolve(process.env['HP_SCENE_DIR'] ?? 'D:\\Hearthpulse\\reference\\tasks\\TASK-2026-12-05-web-replay-player\\research-3d\\out\\scenes', 'minion_spec.json')), 'no R3D scene export here');
  expect((await page.request.get('/scene-data/minion_spec.json')).status()).toBe(200);
  expect((await page.request.get('/scene-data/.cache/x.json')).status()).toBe(404);
});

test('AC9: the real scene at the moments of design.md §П1, no console errors', async ({ page }) => {
  test.setTimeout(180_000);
  const parsed = parseHpr(readFileSync(resolve('../hpr/test/fixtures', fixture.split('/').at(-1) ?? ''), 'utf8'));
  if (!parsed.ok) throw new Error(parsed.error);
  const frames = parsed.replay.steps.map(st => st.frame);
  const find = (kind: string, ok: (f: (typeof frames)[number]) => boolean = () => true): number => {
    const at = frames.findIndex(f => f.kind === kind && ok(f));
    if (at < 1) throw new Error(`no ${kind} step`);
    return at;
  };
  // The real card renders of cards the pack lacks (cdn.hearthpulse.net, an allowed host), not the test's picture.
  await page.unroute('https://cdn.hearthpulse.net/**');
  await page.goto(`/?src=${fixture}`);
  await page.locator(`${ready}[data-step="0"]`).waitFor();
  const slider = page.locator('.hp-timeline');
  const seek = async (step: number): Promise<void> => {
    const box = await slider.boundingBox();
    if (!box) throw new Error('no timeline');
    await page.mouse.click(box.x + box.width * ((step + 0.5) / frames.length), box.y + box.height / 2);
    await expect(page.locator('.hp-player')).toHaveAttribute('data-step', String(step));
    // Off the timeline (no tooltip, no focus ring on it); a moment for the step's textures.
    await page.mouse.move(2, 2);
    await page.locator('.hp-player').focus();
    await page.waitForTimeout(400);
  };
  /** The step animated from the one before it, shot `afterMs` into it (design.md §П1, «Снимки P4»). */
  const moment = async (name: string, step: number, afterMs: number): Promise<void> => {
    await seek(step - 1);
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(afterMs);
    await shot(page, name);
    await expect(page.locator('.hp-player')).toHaveAttribute('data-animating', 'false', { timeout: 5000 });
  };

  await seek(find('TurnStart', f => f.turn === 2));
  await shot(page, 'tavern.png');
  await moment('buy-mid.png', find('Buy'), 175);
  await moment('play-mid.png', find('Play'), 175);
  await moment('combat-start.png', find('CombatStart'), 455);
  await moment('attack-mid.png', find('Attack', f => f.cards.some(c => c.dying) || f.target !== undefined), 400);
  await moment('deaths-mid.png', find('Deaths'), 300);
  // The fixture's first decided combat end follows the hero's own Attack step: no stars and no second hit (scene
  // `PART.afterHeroAttack`, 150 ms + the pause); at 2 s the table stands as the step left it (review K3b m3, QA m14).
  await moment('combat-end.png', find('CombatEnd', f => f.result !== 'TIE'), 2000);
  expect(consoleErrors).toEqual([]);
});

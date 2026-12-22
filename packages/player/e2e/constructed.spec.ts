// P4r: a Constructed replay (Standard, Wild, Arena) in a real browser — it opens and plays to the end, the turn line,
// the list of turns, the keys, the mode and format, English; the key moments shot (mulligan, a play, an attack, the
// end). On the synthetic game of @hearthpulse/hpr, and on a copy of an owner's game when HP_OWNER_CONSTRUCTED names one
// (a temp folder, never in git). PNGs go to SHOTS_DIR as in shots.spec.ts.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { parseReplay, type CnFrame } from '@hearthpulse/hpr';
import { expect, test, type Page } from '@playwright/test';
import { forgetLeaving } from './leaving.ts';
import noGame, { watchNoGame } from './no-game.ts';

const shots = resolve(process.env['SHOTS_DIR'] ?? 'shots');
mkdirSync(shots, { recursive: true });

const fixture = '/fixtures/synthetic-constructed.hpr';
const ready = '.hp-player[data-state="ready"]';
const host = 'localhost:5183';
const owner = process.env['HP_OWNER_CONSTRUCTED'];
/** The CDN's card renders, answered here as in shots.spec.ts: an upright 2×3 PNG is a card. */
const upright = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAADCAYAAAC56t6BAAAAFUlEQVR4nGOMspH7z8DAwMAEIlAYACklAbmtTgKaAAAAAElFTkSuQmCC', 'base64');

let consoleErrors: string[] = [];
let stopWatch = (): void => undefined;
const hosts = new Set<string>();

test.beforeEach(async ({ page }) => {
  noGame();
  stopWatch = watchNoGame(page);
  consoleErrors = [];
  // WebKit names the page's own `blob:` pictures too: they leave for no host.
  page.on('request', request => { if (!request.url().startsWith('blob:')) hosts.add(new URL(request.url()).host); });
  page.on('console', message => { if (message.type() === 'error') consoleErrors.push(message.text()); });
  page.on('pageerror', error => { consoleErrors.push(String(error)); });
  forgetLeaving(page, () => consoleErrors);
  // The console says only "404"; the URL says which file.
  page.on('response', response => { if (response.status() >= 400) consoleErrors.push(`${String(response.status())} ${response.url()}`); });
  await page.route('https://api.hs-manacost.ru/**', route => route.fulfill({ json: {}, headers: { 'Access-Control-Allow-Origin': '*' } }));
  await page.route('https://cdn.hearthpulse.net/**', route => route.fulfill({ body: upright, contentType: 'image/png' }));
  await page.route(url => url.host === host && url.pathname.startsWith('/api/'), route => route.fulfill({ status: 404, body: '{}' }));
});

test.afterEach(() => { stopWatch(); });

test.afterAll(() => {
  for (const one of hosts) expect([host, 'cdn.hearthpulse.net', 'api.hs-manacost.ru'], one).toContain(one);
});

async function shot(page: Page, name: string): Promise<void> {
  await page.screenshot({ path: resolve(shots, name), animations: 'disabled' });
}

async function stepCount(page: Page): Promise<number> {
  return Number(await page.locator('.hp-timeline').getAttribute('aria-valuemax'));
}

const frames = ((): CnFrame[] => {
  const parsed = parseReplay(readFileSync(resolve('../hpr/test/fixtures/synthetic-constructed.hpr'), 'utf8'));
  if (!parsed.ok || parsed.replay.kind !== 'constructed') throw new Error('the synthetic game does not read');
  return parsed.replay.steps.map(s => s.frame);
})();

test('P4r: a Constructed replay opens within 3 s and plays to the end at ×1, no console errors', async ({ page }) => {
  test.setTimeout(180_000);
  const started = Date.now();
  await page.goto(`/?src=${fixture}`);
  await page.locator(`${ready}[data-step="0"]`).waitFor();
  expect(Date.now() - started).toBeLessThan(3000);
  const player = page.locator('.hp-player');
  await expect(player).toHaveAttribute('data-kind', 'constructed');
  await expect(page.locator('.hp-match')).toHaveText('Рейтинговая · Стандарт');
  await expect(page.locator('.hp-where__text')).toHaveText('Муллиган');
  await expect(page.locator('.hp-end')).toHaveAttribute('data-shown', 'false');

  const count = await stepCount(page);
  expect(count).toBe(frames.length);
  await page.getByRole('button', { name: 'Воспроизвести' }).click();
  await page.locator(`${ready}[data-playing="false"][data-step="${String(count - 1)}"]`).waitFor({ timeout: 150_000 });
  await expect(page.locator('.hp-end')).toHaveAttribute('data-shown', 'true');
  await expect(page.locator('.hp-end')).toHaveText('Победа');
  await expect(page.locator('.hp-where__text')).toHaveText('Конец игры · Победа');
  expect(consoleErrors).toEqual([]);
});

test('P4r: the turn line, Shift+←/→ and Ctrl+←/→ by turns, the list of turns with what each side played', async ({ page }) => {
  await page.goto(`/?src=${fixture}`);
  await page.locator(`${ready}[data-step="0"]`).waitFor();
  const player = page.locator('.hp-player');
  const where = page.locator('.hp-where__text');
  const firstOf = (turn: number, side: 'L' | 'O'): number => frames.findIndex(f => !f.mulligan && f.playerTurn === turn && f.active === side);

  // The timeline: the mulligan, then each side's turn with its number.
  const kinds = await page.locator('.hp-seg').evaluateAll(list => list.map(el => [...el.classList].find(c => c.startsWith('hp-seg--'))));
  expect(kinds).toEqual(['hp-seg--start', 'hp-seg--theirs', 'hp-seg--ours', 'hp-seg--theirs', 'hp-seg--ours', 'hp-seg--end']);

  await page.keyboard.press('Shift+ArrowRight');
  await expect(player).toHaveAttribute('data-step', String(firstOf(1, 'O')));
  await expect(where).toHaveText('Ход 1 · Ход соперника');
  await page.keyboard.press('Control+ArrowRight');
  await expect(player).toHaveAttribute('data-step', String(firstOf(1, 'L')));
  await expect(where).toHaveText('Ход 1 · Ваш ход');
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('.hp-caption')).toContainText('Вы сыграли:');
  await page.keyboard.press('Shift+ArrowRight');
  await expect(player).toHaveAttribute('data-step', String(firstOf(2, 'O')));

  await page.locator('.hp-where').click();
  const dialog = page.getByRole('dialog', { name: 'Ходы' });
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('.hp-turns__item--theirs').first()).toContainText('Ход соперника');
  await expect(dialog.locator('.hp-turns__item--theirs').first()).toContainText('карта');
  await expect(dialog.locator('.hp-turns__item--ours').first()).toContainText('Ваш ход');
  await shot(page, 'cn-turns.png');
  await dialog.locator('.hp-turns__item--ours').nth(1).click();
  await expect(player).toHaveAttribute('data-step', String(firstOf(2, 'L')));
  await expect(dialog).toBeHidden();
  // Keys of P4p work here too: speed, the shortcuts, End.
  await page.keyboard.press('4');
  await expect(player).toHaveAttribute('data-speed', '4');
  await page.keyboard.press('1');
  await page.keyboard.press('End');
  await expect(player).toHaveAttribute('data-step', String(frames.length - 1));
  expect(consoleErrors).toEqual([]);
});

test('app.html tells the app\'s web view each step and its turn (hp-replay-step)', async ({ page }) => {
  // WebView2's bridge, as the WPF app's web view has it.
  await page.addInitScript(() => {
    const told: unknown[] = [];
    Object.assign(window, { told, chrome: { webview: { postMessage: (m: unknown) => { told.push(m); } } } });
  });
  await page.goto(`/app.html?src=${fixture}&step=2`);
  await page.locator(`${ready}[data-step="2"]`).waitFor();
  // The other messages (progress, ready, card) are of their own tests.
  const told = async (): Promise<unknown[]> => (await page.evaluate(() => (window as unknown as { told: { type: string }[] }).told))
    .filter(m => m.type === 'hp-replay-step');
  await expect.poll(told).toEqual([expect.objectContaining({ type: 'hp-replay-step', step: 2 })]);
  const next = frames.findIndex(f => !f.mulligan && f.playerTurn === 1);
  await page.keyboard.press('Shift+ArrowRight');
  await page.locator(`${ready}[data-step="${String(next)}"]`).waitFor();
  await expect.poll(async () => (await told()).at(-1)).toEqual({ type: 'hp-replay-step', step: next, turn: 1 });
  // Once per step: a redraw of the same step tells nothing new.
  expect((await told()).length).toBe(2);
  expect(consoleErrors).toEqual([]);
});

/** Graphite, the app's theme, as the app passes it. */
const graphite = 'bg=%230d0f12&surface=%2315181d&border=%232b313b&text=%23e7e9ec&muted=%239aa2ad&accent=%234c8dff'
  + '&accentText=%230b1730&radius=0';

/** WebView2's bridge that keeps what the player tells, as the WPF app's web view has it. */
async function listen(page: Page): Promise<() => Promise<{ type: string; [key: string]: unknown }[]>> {
  await page.addInitScript(() => {
    const told: unknown[] = [];
    Object.assign(window, { told, chrome: { webview: { postMessage: (m: unknown) => { told.push(m); } } } });
  });
  return () => page.evaluate(() => (window as unknown as { told: { type: string }[] }).told);
}

test('app.html tells the host its progress while it loads, then ready with the turns', async ({ page }) => {
  const told = await listen(page);
  await page.goto(`/app.html?src=${fixture}&embed=app`);
  await page.locator(`${ready}[data-step="0"]`).waitFor();
  await expect.poll(async () => (await told()).some(m => m.type === 'hp-replay-ready')).toBe(true);
  const all = await told();
  const progress = all.filter(m => m.type === 'hp-replay-progress');
  expect(progress[0]).toEqual({ type: 'hp-replay-progress', loaded: 0, total: 5 });
  expect(progress.at(-1)).toEqual({ type: 'hp-replay-progress', loaded: 5, total: 5 });
  const loaded = progress.map(m => m['loaded'] as number);
  expect(loaded).toEqual([...loaded].sort((a, b) => a - b));
  // Ready after the last progress and before the first step.
  const types = all.map(m => m.type);
  expect(types.indexOf('hp-replay-ready')).toBeGreaterThan(types.lastIndexOf('hp-replay-progress'));
  expect(types.indexOf('hp-replay-ready')).toBeLessThan(types.indexOf('hp-replay-step'));
  const ready_ = all.find(m => m.type === 'hp-replay-ready') as unknown as {
    mode: string; steps: number; turns: { turn: number; firstStep: number; lastStep: number; kind: string; side: string | null }[];
  };
  expect(ready_.mode).toBe('constructed');
  expect(ready_.steps).toBe(frames.length);
  expect(ready_.turns.map(t => [t.kind, t.side])).toEqual([
    ['start', null], ['turn', 'opposing'], ['turn', 'friendly'], ['turn', 'opposing'], ['turn', 'friendly'], ['end', null],
  ]);
  // The turns cover every step once, in order.
  expect(ready_.turns[0]?.firstStep).toBe(0);
  expect(ready_.turns.at(-1)?.lastStep).toBe(frames.length - 1);
  for (let i = 1; i < ready_.turns.length; i++) expect(ready_.turns[i]?.firstStep).toBe((ready_.turns[i - 1]?.lastStep ?? 0) + 1);
  for (const t of ready_.turns.filter(x => x.kind === 'turn')) {
    expect(frames[t.firstStep]?.active).toBe(t.side === 'friendly' ? 'L' : 'O');
    expect(frames[t.firstStep]?.playerTurn).toBe(t.turn);
  }
  expect(all.some(m => m.type === 'hp-replay-error')).toBe(false);
  expect(consoleErrors).toEqual([]);
});

const embedShots = process.env['EMBED_SHOTS_DIR'];

test('app.html?embed=app: a broken pack is pack-broken, its own compact card, never "check the connection"', async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 700 });
  const told = await listen(page);
  await page.route('**/manifest.json', route => route.fulfill({ status: 200, body: '{"schema":1, "images":', contentType: 'application/json' }));
  await page.goto(`/app.html?src=${fixture}&embed=app&${graphite}`);
  const player = page.locator('.hp-player[data-state="error"]');
  await player.waitFor();
  await expect(player).toHaveAttribute('data-pack', 'broken');
  await expect(page.locator('.hp-card__title')).toHaveText('Пакет графики повреждён');
  await expect(page.locator('.hp-card')).not.toContainText('соединен');
  await expect.poll(async () => (await told()).filter(m => m.type === 'hp-replay-error'))
    .toEqual([{ type: 'hp-replay-error', code: 'pack-broken', detail: expect.stringMatching(/^assets:manifest\.json/) as unknown }]);
  // Compact: no wider than 360 px, in the host's surface colour.
  const card = await page.locator('.hp-card').boundingBox();
  expect(card?.width).toBeLessThanOrEqual(360);
  expect(await page.locator('.hp-card').evaluate(el => getComputedStyle(el).backgroundColor)).toBe('rgb(21, 24, 29)');
  expect((await told()).some(m => m.type === 'hp-replay-ready')).toBe(false);
  await shot(page, 'embed-error-1000.png');
  if (embedShots) await page.screenshot({ path: resolve(embedShots, 'embed-error-pack-broken-1000.png'), animations: 'disabled' });
});

test('app.html?embed=app: no pack is pack-missing; a pack of another schema is pack-version', async ({ page }) => {
  const told = await listen(page);
  await page.route('**/replay-assets/current.json', route => route.fulfill({ status: 404, body: 'no' }));
  await page.goto(`/app.html?src=${fixture}&embed=app`);
  await page.locator('.hp-player[data-state="error"][data-pack="missing"]').waitFor();
  await expect(page.locator('.hp-card')).not.toContainText('соединен');
  await expect.poll(async () => (await told()).find(m => m.type === 'hp-replay-error')?.['code']).toBe('pack-missing');
  if (embedShots) {
    await page.setViewportSize({ width: 1000, height: 700 });
    await page.screenshot({ path: resolve(embedShots, 'embed-error-pack-missing-1000.png'), animations: 'disabled' });
  }

  await page.unroute('**/replay-assets/current.json');
  await page.route('**/manifest.json', async route => {
    const manifest = await (await route.fetch()).json() as Record<string, unknown>;
    await route.fulfill({ json: { ...manifest, schema: 2 } });
  });
  await page.goto(`/app.html?src=${fixture}&embed=app`);
  await page.locator('.hp-player[data-state="error"][data-pack="version"]').waitFor();
  await expect.poll(async () => (await told()).find(m => m.type === 'hp-replay-error')?.['code']).toBe('pack-version');
  await expect(page.locator('.hp-card__title')).toHaveText('Пакет графики другой версии');
});

test('app.html: a file that is no replay is replay-unsupported', async ({ page }) => {
  const told = await listen(page);
  await page.route('**/not-a-replay.hpr', route => route.fulfill({ status: 200, body: 'hello, not a replay' }));
  await page.goto('/app.html?src=/not-a-replay.hpr&embed=app');
  await page.locator('.hp-player[data-state="error"]').waitFor();
  await expect.poll(async () => (await told()).find(m => m.type === 'hp-replay-error')?.['code']).toBe('replay-unsupported');
});

test('app.html?embed=app while it loads: the compact loading card at 1000 px', async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 700 });
  const told = await listen(page);
  // The pack's manifest held back: the player waits on it.
  let release = (): void => undefined;
  const held = new Promise<void>(r => { release = r; });
  await page.route('**/manifest.json', async route => {
    await held;
    await route.continue();
  });
  await page.goto(`/app.html?src=${fixture}&embed=app&${graphite}`);
  await page.locator('.hp-player[data-state="loading"] .hp-card--loading').waitFor();
  await page.waitForTimeout(700);
  const progress = (await told()).filter(m => m.type === 'hp-replay-progress');
  expect(progress.length).toBeGreaterThan(0);
  expect(progress.at(-1)?.['loaded']).toBeLessThan(5);
  await shot(page, 'embed-loading-1000.png');
  if (embedShots) await page.screenshot({ path: resolve(embedShots, 'embed-loading-1000.png'), animations: 'disabled' });
  release();
  await page.locator(`${ready}[data-step="0"]`).waitFor();
  await expect.poll(async () => (await told()).filter(m => m.type === 'hp-replay-progress').at(-1)?.['loaded']).toBe(5);
});

test('app.html?embed=app: one compact bar in the host\'s theme, turn·step·play·step·turn, hp-replay-goto and -theme', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 860 });
  await page.goto(`/app.html?src=${fixture}&embed=app&${graphite}`);
  await page.locator(`${ready}[data-step="0"]`).waitFor();
  const player = page.locator('.hp-player');
  // No page chrome: the player is the page.
  await expect(page.locator('.hp-dev__header')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Открыть файл/ })).toHaveCount(0);

  // The tokens drive the panel; radius 0; buttons 32 px squares; the play button in the accent.
  const style = (selector: string, prop: string): Promise<string> =>
    page.locator(selector).first().evaluate((el, p) => getComputedStyle(el).getPropertyValue(p), prop);
  expect(await style('.hp-panel-host', 'background-color')).toBe('rgb(21, 24, 29)');
  expect(await style('.hp-play', 'background-color')).toBe('rgb(76, 141, 255)');
  expect(await style('.hp-play', 'color')).toBe('rgb(11, 23, 48)');
  expect(await style('.hp-play', 'border-radius')).toBe('0px');
  expect(await style('.hp-stage', 'background-color')).toBe('rgb(13, 15, 18)');
  for (const box of await page.locator('.hp-transport > button').evaluateAll(list =>
    list.map(b => { const r = b.getBoundingClientRect(); return [r.width, r.height]; }))) expect(box).toEqual([32, 32]);
  const names = await page.locator('.hp-transport > button').evaluateAll(list => list.map(b => b.getAttribute('aria-label')));
  expect(names).toEqual(['Предыдущий ход', 'Шаг назад', 'Воспроизвести', 'Шаг вперёд', 'Следующий ход']);
  // One bar: the transport, the step line and the tools on one row under the timeline.
  const rows = await page.locator('.hp-transport, .hp-info, .hp-tools').evaluateAll(list =>
    list.map(el => Math.round(el.getBoundingClientRect().top + el.getBoundingClientRect().height / 2)));
  expect(new Set(rows).size).toBe(1);
  // The rights line: one small line, its whole text a hover away.
  const footer = page.locator('.hp-footer');
  expect((await footer.boundingBox())?.height).toBeLessThanOrEqual(20);
  expect(await footer.getAttribute('title')).toContain('Blizzard');
  await shot(page, 'embed-graphite-1400.png');

  // ↓ and ↑ go by turn; the caption stays one line.
  await page.keyboard.press('ArrowDown');
  await expect(player).not.toHaveAttribute('data-step', '0');
  const caption = await page.locator('.hp-caption').boundingBox();
  expect(caption?.height).toBeLessThanOrEqual(22);
  await page.keyboard.press('ArrowUp');
  await expect(player).toHaveAttribute('data-step', '0');

  // The host: a step to show, then a new theme (a token left out is Graphite again).
  // The page's own postMessage is no host's: only a parent frame of this origin or the web view is heard.
  await page.evaluate(() => { window.postMessage({ type: 'hp-replay-goto', step: 3 }, location.origin); });
  await page.evaluate(() => {
    (window as unknown as { hpReplay: { message(d: unknown): void } }).hpReplay.message({ type: 'hp-replay-goto', step: 5 });
  });
  await expect(player).toHaveAttribute('data-step', '5');
  await page.evaluate(() => {
    (window as unknown as { hpReplay: { message(d: unknown): void } }).hpReplay
      .message('{"type":"hp-replay-theme","tokens":{"surface":"#f4f5f7","text":"#15181d","accent":"#e0592a","radius":6}}');
  });
  await expect.poll(() => style('.hp-panel-host', 'background-color')).toBe('rgb(244, 245, 247)');
  // The panel takes its new colour at once, the button's eases over (`--hp-motion-fast`): it needs a wait of its own.
  await expect.poll(() => style('.hp-play', 'background-color')).toBe('rgb(224, 89, 42)');
  expect(await style('.hp-play', 'border-radius')).toBe('6px');
  expect(await style('.hp-stage', 'background-color')).toBe('rgb(13, 15, 18)');
  // A bad token is dropped, not applied.
  await page.evaluate(() => {
    (window as unknown as { hpReplay: { message(d: unknown): void } }).hpReplay
      .message({ type: 'hp-replay-theme', tokens: { accent: 'red;x:url(//evil)' } });
  });
  await expect.poll(() => style('.hp-play', 'background-color')).toBe('rgb(76, 141, 255)');
  expect(consoleErrors).toEqual([]);
});

test('app.html hears the host through WebView2 and a same-origin parent frame', async ({ page }) => {
  // WebView2's `chrome.webview`: an event target whose `message` events carry the host's JSON.
  await page.addInitScript(() => {
    const target = new EventTarget();
    Object.assign(target, { postMessage: () => undefined });
    Object.assign(window, { chrome: { webview: target } });
  });
  await page.goto(`/app.html?src=${fixture}&embed=app`);
  await page.locator(`${ready}[data-step="0"]`).waitFor();
  await page.evaluate(() => {
    const target = (window as unknown as { chrome: { webview: EventTarget } }).chrome.webview;
    target.dispatchEvent(new MessageEvent('message', { data: { type: 'hp-replay-goto', step: 4 } }));
  });
  await expect(page.locator('.hp-player')).toHaveAttribute('data-step', '4');

  // The site: app.html in an iframe of the same origin.
  await page.goto('/app.html');
  await page.evaluate(src => {
    document.body.innerHTML = '';
    const frame = document.createElement('iframe');
    frame.id = 'replay';
    frame.style.cssText = 'width:1000px;height:600px';
    frame.src = src;
    document.body.append(frame);
  }, `/app.html?src=${fixture}&embed=app`);
  const inner = page.frameLocator('#replay');
  await inner.locator(`${ready}[data-step="0"]`).waitFor();
  await page.evaluate(() => {
    const frame = document.getElementById('replay') as HTMLIFrameElement;
    frame.contentWindow?.postMessage({ type: 'hp-replay-goto', step: 7 }, location.origin);
    frame.contentWindow?.postMessage({ type: 'hp-replay-theme', tokens: { accent: '#22aa55' } }, location.origin);
  });
  await expect(inner.locator('.hp-player')).toHaveAttribute('data-step', '7');
  await expect.poll(() => inner.locator('.hp-play').evaluate(el => getComputedStyle(el).backgroundColor)).toBe('rgb(34, 170, 85)');
  expect(consoleErrors).toEqual([]);
});

test('app.html?embed=app at 1000 and 900 wide and in a short window: nothing overflows, nothing moves while it plays', async ({ page }) => {
  for (const [width, height, name] of [[1000, 700, 'embed-graphite-1000.png'], [900, 420, 'embed-graphite-900-short.png']] as const) {
    await page.setViewportSize({ width, height });
    await page.goto(`/app.html?src=${fixture}&embed=app&${graphite}&step=6`);
    await page.locator(`${ready}[data-step="6"]`).waitFor();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    expect(overflow).toBe(0);
    const panel = page.locator('.hp-panel-host');
    const before = await panel.boundingBox();
    const bar = await page.locator('.hp-transport, .hp-info, .hp-tools').evaluateAll(list =>
      list.map(el => Math.round(el.getBoundingClientRect().top)));
    expect(new Set(bar).size, `${String(width)}: one row`).toBe(1);
    for (let i = 0; i < 6; i++) {
      await page.keyboard.press('ArrowRight');
      expect(await panel.boundingBox(), `${String(width)}: step ${String(i)}`).toEqual(before);
    }
    // Hover on the timeline names the turn.
    const box = await page.locator('.hp-timeline').boundingBox();
    if (box) await page.mouse.move(box.x + box.width * 0.6, box.y + box.height / 2);
    await expect(page.locator('.hp-tip')).toBeVisible();
    await expect(page.locator('.hp-tip')).toContainText('Ход');
    await shot(page, name);
  }
  expect(consoleErrors).toEqual([]);
});

/** What the line of the turn shows: hidden, or its one visible text, whole (not cut), and the box's width. */
async function whereShown(page: Page): Promise<{ shown: boolean; text: string; whole: boolean; width: number }> {
  return page.evaluate(() => {
    const where = document.querySelector<HTMLElement>('.hp-where');
    const box = where?.getBoundingClientRect();
    if (!where || !box || box.width === 0 || getComputedStyle(where).display === 'none') {
      return { shown: false, text: '', whole: true, width: 0 };
    }
    const span = [...where.querySelectorAll<HTMLElement>('.hp-where__text, .hp-where__tiny')]
      .find(el => getComputedStyle(el).display !== 'none' && el.getBoundingClientRect().width > 0);
    return {
      shown: true,
      text: span?.textContent ?? '',
      whole: span !== undefined && span.scrollWidth <= span.clientWidth + 1,
      width: Math.round(box.width),
    };
  });
}

test('app.html?embed=app: the line of the turn is whole or «Ход N» by the room, never an empty box', async ({ page }) => {
  // 670: the board in the app's 1000 px window; 1000 and 1400: the board alone.
  for (const [width, short] of [[670, true], [1000, false], [1400, false]] as const) {
    await page.setViewportSize({ width, height: 700 });
    await page.goto(`/app.html?src=${fixture}&embed=app&${graphite}&step=8`);
    await page.locator(`${ready}[data-step="8"]`).waitFor();
    const where = await whereShown(page);
    expect(where.shown, `${String(width)}: shown`).toBe(true);
    expect(where.whole, `${String(width)}: whole`).toBe(true);
    if (short) expect(where.text).toMatch(/^Ход \d+$/);
    else expect(where.text).toMatch(/^Ход \d+ · (Ваш ход|Ход соперника)$/);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
    if (embedShots && width === 1000) await page.screenshot({ path: resolve(embedShots, 'embed-turn-1000.png'), animations: 'disabled' });
    if (embedShots && width === 670) await page.screenshot({ path: resolve(embedShots, 'embed-turn-670.png'), animations: 'disabled' });
    // The list still opens from it.
    await page.locator('.hp-where').click();
    await expect(page.getByRole('dialog', { name: 'Ходы' })).toBeVisible();
    await page.keyboard.press('Escape');
  }
  // Every width between: a text, or no box at all.
  for (let width = 520; width <= 1400; width += 20) {
    await page.setViewportSize({ width, height: 700 });
    await page.waitForTimeout(30);
    const where = await whereShown(page);
    if (where.shown) {
      expect(where.text, `${String(width)}: text`).not.toBe('');
      expect(where.whole || where.width > 120, `${String(width)}: readable`).toBe(true);
    }
  }
  // No room at all (a host squeezing the line): the box goes, with its caret.
  await page.setViewportSize({ width: 670, height: 700 });
  await page.locator('.hp-info').evaluate(el => { el.style.maxWidth = '60px'; });
  expect((await whereShown(page)).shown).toBe(false);
  expect(consoleErrors).toEqual([]);
});

test('app.html?embed=app&turnlist=0: no line of the turn and no list; the turn\'s arrows and keys stay', async ({ page }) => {
  for (const width of [1000, 1400]) {
    await page.setViewportSize({ width, height: 700 });
    await page.goto(`/app.html?src=${fixture}&embed=app&${graphite}&turnlist=0`);
    await page.locator(`${ready}[data-step="0"]`).waitFor();
    await expect(page.locator('.hp-where')).toBeHidden();
    await expect(page.getByRole('dialog', { name: 'Ходы' })).toBeHidden();
    // The bar is still one row (one middle line) and nothing overflows.
    const rows = await page.locator('.hp-transport, .hp-info, .hp-tools').evaluateAll(list =>
      list.map(el => Math.round(el.getBoundingClientRect().top + el.getBoundingClientRect().height / 2)));
    expect(new Set(rows).size, `${String(width)}: one row`).toBe(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
    const player = page.locator('.hp-player');
    await page.keyboard.press('ArrowDown');
    await expect(player).not.toHaveAttribute('data-step', '0');
    await page.getByRole('button', { name: 'Предыдущий ход' }).click();
    await expect(player).toHaveAttribute('data-step', '0');
    await expect(page.locator('.hp-caption')).not.toBeEmpty();
    if (embedShots && width === 1000) await page.screenshot({ path: resolve(embedShots, 'embed-turnlist-0-1000.png'), animations: 'disabled' });
  }
  // By default the line and its list are there.
  await page.goto(`/app.html?src=${fixture}&embed=app&${graphite}`);
  await page.locator(`${ready}[data-step="0"]`).waitFor();
  await expect(page.locator('.hp-where')).toBeVisible();
  expect(consoleErrors).toEqual([]);
});

test('P4r: English', async ({ page }) => {
  await page.goto(`/?src=${fixture}&lang=en`);
  await page.locator(`${ready}[data-step="0"]`).waitFor();
  await expect(page.locator('.hp-match')).toHaveText('Ranked · Standard');
  await expect(page.locator('.hp-where__text')).toHaveText('Mulligan');
  await page.keyboard.press('Shift+ArrowRight');
  await expect(page.locator('.hp-where__text')).toHaveText('Turn 1 · Opponent\'s turn');
  await page.keyboard.press('End');
  await expect(page.locator('.hp-end')).toHaveText('Victory');
  expect(consoleErrors).toEqual([]);
});

test("an Arena game's end shows the run's score before and after; a file without it as before", async ({ page }) => {
  const [magic = '', head = '', ...rest] = readFileSync(resolve('../hpr/test/fixtures/synthetic-constructed.hpr'), 'utf8').split('\n');
  const header = JSON.parse(head) as { summary?: object };
  const arena = { winsBefore: 11, lossesBefore: 2, winsAfter: 12, lossesAfter: 2 };
  const summary = { ...header.summary, mode: 'Arena', gameType: 'GT_ARENA', arena };
  await page.route('**/fixtures/arena-run.hpr', route => route.fulfill({ body: [magic, JSON.stringify({ ...header, summary }), ...rest].join('\n') }));
  const plate = page.locator('.hp-run');
  for (const [lang, counts] of [['ru', ['Победы11→12', 'Поражения2']], ['en', ['Wins11→12', 'Losses2']]] as const) {
    await page.goto(`/?src=/fixtures/arena-run.hpr&lang=${lang}`);
    await page.locator(`${ready}[data-step="0"]`).waitFor();
    await expect(plate).toHaveCSS('opacity', '0');
    await page.keyboard.press('End');
    await expect(plate).toHaveCSS('opacity', '1');
    await expect(plate.locator('.hp-run__count')).toHaveText([...counts]);
  }
  // It stays inside the frame of a phone held upright, too.
  await page.setViewportSize({ width: 360, height: 740 });
  // The player lays itself out after the page has its new size: how far the plate reaches past the frame, in one look.
  await expect.poll(() => page.locator('.hp-frame').evaluate(el => {
    const frame = el.getBoundingClientRect();
    const plate = document.querySelector('.hp-run__plate')?.getBoundingClientRect();
    if (!plate || plate.width === 0) return 'no plate';
    if (frame.width > 360) return 'the old size';
    return Math.max(frame.left - plate.left, plate.right - frame.right, plate.bottom - frame.bottom) <= 0 ? 'inside' : 'outside';
  })).toBe('inside');
  await page.goto(`/?src=${fixture}`);
  await page.locator(`${ready}[data-step="0"]`).waitFor();
  await page.keyboard.press('End');
  await expect(plate).toHaveCount(0);
  expect(consoleErrors).toEqual([]);
});

/** The text of a replay file (gzip or not). */
function textOf(file: string): string {
  const bytes = readFileSync(file);
  return bytes[0] === 0x1f && bytes[1] === 0x8b ? gunzipSync(bytes).toString('utf8') : bytes.toString('utf8');
}

test('P4r: the key moments — mulligan, a play, an attack, the end', async ({ page }) => {
  test.setTimeout(240_000);
  // The real card renders of the CDN (an allowed host), as AC9 shoots them.
  await page.unroute('https://cdn.hearthpulse.net/**');
  let steps = frames;
  if (owner) {
    const parsed = parseReplay(textOf(owner));
    if (!parsed.ok || parsed.replay.kind !== 'constructed') throw new Error('HP_OWNER_CONSTRUCTED is not a Constructed replay');
    steps = parsed.replay.steps.map(s => s.frame);
    await page.goto('/');
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Выбрать файл' }).click();
    await (await chooser).setFiles({ name: basename(owner), mimeType: 'application/octet-stream', buffer: readFileSync(owner) });
  } else {
    await page.goto(`/?src=${fixture}`);
  }

  await page.locator(`${ready}[data-step="0"]`).waitFor();
  const slider = page.locator('.hp-timeline');
  const seek = async (step: number): Promise<void> => {
    const box = await slider.boundingBox();
    if (!box) throw new Error('no timeline');
    await page.mouse.click(box.x + box.width * ((step + 0.5) / steps.length), box.y + box.height / 2);
    await expect(page.locator('.hp-player')).toHaveAttribute('data-step', String(step));
    await page.mouse.move(2, 2);
    await page.locator('.hp-player').focus();
    await page.waitForTimeout(700);
  };
  const moment = async (name: string, step: number, afterMs: number): Promise<void> => {
    await seek(step - 1);
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(afterMs);
    await shot(page, name);
    await expect(page.locator('.hp-player')).toHaveAttribute('data-animating', 'false', { timeout: 8000 });
  };
  const find = (ok: (f: CnFrame) => boolean): number => {
    const at = steps.findIndex((f, i) => i > 0 && ok(f));
    if (at < 1) throw new Error('no such step');
    return at;
  };

  await seek(find(f => f.kind === 'Mulligan' && f.offer?.stage === 'choose'));
  await shot(page, 'cn-mulligan.png');
  await moment('cn-play-theirs.png', find(f => f.kind === 'Play' && f.by === 'O' && f.actor?.cardId !== '' && f.actor?.type === 'MINION'
    || f.kind === 'Play' && f.by === 'O' && f.actor?.cardId !== ''), 550);
  await moment('cn-play-ours.png', find(f => f.kind === 'Play' && f.by === 'L' && f.actor?.type === 'SPELL'), 500);
  await moment('cn-attack.png', find(f => f.kind === 'Attack' && f.cards.some(c => c.dying)), 700);
  await seek(steps.length - 1);
  await page.waitForTimeout(800);
  await shot(page, 'cn-end.png');
  await expect(page.locator('.hp-end')).toHaveAttribute('data-shown', 'true');
  expect(consoleErrors).toEqual([]);
});

test('P4r: the owner\'s Constructed replay opens within 3 s and plays to the end at ×1 without console errors', async ({ page }) => {
  test.skip(!owner, 'HP_OWNER_CONSTRUCTED is not set');
  if (!owner) return;
  test.setTimeout(30 * 60_000);
  await page.goto('/');
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Выбрать файл' }).click();
  const started = Date.now();
  await (await chooser).setFiles({ name: basename(owner), mimeType: 'application/octet-stream', buffer: readFileSync(owner) });
  await page.locator(`${ready}[data-step="0"]`).waitFor();
  const firstStepMs = Date.now() - started;
  const count = await stepCount(page);
  const playStarted = Date.now();
  await page.getByRole('button', { name: 'Воспроизвести' }).click();
  const end = page.locator(`${ready}[data-playing="false"][data-step="${String(count - 1)}"]`);
  while (Date.now() - playStarted < 25 * 60_000 && !(await end.isVisible())) {
    noGame();
    await end.waitFor({ timeout: 5000 }).catch(() => undefined);
  }

  await expect(end).toBeVisible();
  const playMs = Date.now() - playStarted;
  await shot(page, 'cn-owner-end.png');
  writeFileSync(resolve(shots, 'cn-owner.json'), `${JSON.stringify({ file: basename(owner), steps: count, firstStepMs, playMs, errors: consoleErrors }, null, 2)}\n`);
  expect(firstStepMs).toBeLessThan(3000);
  expect(consoleErrors).toEqual([]);
});

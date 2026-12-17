// P4r: a Constructed replay (Standard, Wild, Arena) in a real browser — it opens and plays to the end, the turn line,
// the list of turns, the keys, the mode and format, English; the key moments shot (mulligan, a play, an attack, the
// end). On the synthetic game of @hearthpulse/hpr, and on a copy of an owner's game when HP_OWNER_CONSTRUCTED names one
// (a temp folder, never in git). PNGs go to SHOTS_DIR as in shots.spec.ts.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { parseReplay, type CnFrame } from '@hearthpulse/hpr';
import { expect, test, type Page } from '@playwright/test';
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
  page.on('request', request => { hosts.add(new URL(request.url()).host); });
  page.on('console', message => { if (message.type() === 'error') consoleErrors.push(message.text()); });
  page.on('pageerror', error => { consoleErrors.push(String(error)); });
  // The console says only "404"; the URL says which file.
  page.on('response', response => { if (response.status() >= 400) consoleErrors.push(`${String(response.status())} ${response.url()}`); });
  await page.route('https://cdn.hearthpulse.net/**', route => route.fulfill({ body: upright, contentType: 'image/png' }));
  await page.route(url => url.host === host && url.pathname.startsWith('/api/'), route => route.fulfill({ status: 404, body: '{}' }));
});

test.afterEach(() => { stopWatch(); });

test.afterAll(() => {
  for (const one of hosts) expect([host, 'cdn.hearthpulse.net'], one).toContain(one);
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
  const told = (): Promise<unknown[]> => page.evaluate(() => (window as unknown as { told: unknown[] }).told);
  await expect.poll(told).toEqual([expect.objectContaining({ type: 'hp-replay-step', step: 2 })]);
  const next = frames.findIndex(f => !f.mulligan && f.playerTurn === 1);
  await page.keyboard.press('Shift+ArrowRight');
  await page.locator(`${ready}[data-step="${String(next)}"]`).waitFor();
  await expect.poll(async () => (await told()).at(-1)).toEqual({ type: 'hp-replay-step', step: next, turn: 1 });
  // Once per step: a redraw of the same step tells nothing new.
  expect((await told()).length).toBe(2);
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

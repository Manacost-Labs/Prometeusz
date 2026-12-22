import { mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { decodeHpr, isDuos, parseHpr } from '@hearthpulse/hpr';
import { project, StepScenes } from '@hearthpulse/scene';
import { expect, test, type Page } from '@playwright/test';
import { forgetLeaving } from './leaving.ts';
import noGame, { watchNoGame } from './no-game.ts';

const game = readFileSync(resolve('../hpr/test/fixtures/synthetic-duos.hpr'), 'utf8');
const fixture = '/fixtures/synthetic-duos.hpr';
const ready = '.hp-player[data-state="ready"]';
const board = (side: string) => `.hp-duos__board[data-side="${side}"]`;
const pass = '.hp-duos__transfer';
const stepAt = (page: Page, step: number) => expect(page.locator(ready)).toHaveAttribute('data-step', String(step), { timeout: 15_000 });
let stopWatch = (): void => undefined;
let errors: string[] = [];

test.use({ actionTimeout: 8000 });

test.beforeEach(async ({ page }) => {
  noGame();
  stopWatch = watchNoGame(page);
  errors = [];
  page.on('pageerror', e => { errors.push(e.message); });
  forgetLeaving(page, () => errors);
  // WebKit routes the page's own `blob:` pictures too.
  await page.route(url => url.host !== 'localhost:5183' && url.protocol !== 'blob:', async route => {
    if (new URL(route.request().url()).origin === 'https://api.hs-manacost.ru') {
      await route.fulfill({ json: {}, headers: { 'Access-Control-Allow-Origin': '*' } });
      return;
    }
    errors.push(route.request().url());
    await route.abort();
  });
});

test.afterEach(() => {
  stopWatch();
  expect(errors).toEqual([]);
});

async function shot(page: Page, name: string): Promise<void> {
  const dir = process.env['SHOTS_DIR'];
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  await page.screenshot({ path: resolve(dir, 'duos-' + name + '.png') });
}

async function fits(page: Page): Promise<void> {
  expect(await page.evaluate(() => {
    const clipped: string[] = [];
    if (document.documentElement.scrollWidth > innerWidth) clipped.push('page');
    for (const el of document.querySelectorAll<HTMLElement>('.hp-duos, .hp-duos__board, .hp-duos__transfer, .hp-duos__note, .hp-panel, .hp-canvas')) {
      if (el.hidden) continue;
      const box = el.getBoundingClientRect();
      if (box.left < -1 || box.right > innerWidth + 1 || box.bottom > innerHeight + 1 || box.height <= 0 ||
        el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1) clipped.push(el.className);
    }
    return clipped;
  })).toEqual([]);
}

async function go(page: Page, step: number): Promise<void> {
  await page.evaluate(step => {
    (window as unknown as { hpReplay: { message(m: unknown): void } }).hpReplay.message({ type: 'hp-replay-goto', step });
  }, step);
  await stepAt(page, step);
}

test.describe('Site loader at phone width', () => {
  test.use({ hasTouch: true, viewport: { width: 320, height: 568 }, reducedMotion: 'reduce' });

  test('shows the recorded pass, full local render, arrival, both boards, rewind and a language change', async ({ page }) => {
    await page.route('**/api/v1/replays/Ab3dE6gH9k', route => route.fulfill({ json: { text: game } }));
    await page.goto('/?id=Ab3dE6gH9k&lang=ru');
    await stepAt(page, 0);
    await expect(page.locator('.hp-duos__note')).toHaveText('Стол напарника виден только в бою');
    await fits(page);
    const frame = page.locator('.hp-frame');
    const start = await frame.boundingBox();
    for (let i = 1; i <= 3; i++) {
      await page.keyboard.press('ArrowRight');
      await stepAt(page, i);
    }
    await expect(page.locator('.hp-caption')).toHaveText('Вы передали напарнику «Заклинатель гнева»');
    await expect(page.locator(pass)).toHaveAccessibleName('Вы передали напарнику «Заклинатель гнева»');
    await expect(page.locator(pass + ' .hp-duos__from')).toHaveText('Вы');
    await expect(page.locator(pass + ' .hp-duos__to')).toHaveText('Напарник');
    await expect(page.locator('.hp-duos__portal')).toBeVisible();
    await fits(page);
    await shot(page, 'mobile-pass-ru');
    await page.locator(pass).tap();
    const zoom = page.locator('.hp-duos__zoom img');
    await expect(zoom).toBeVisible();
    await expect.poll(() => zoom.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(100);
    await expect(zoom).toHaveAttribute('src', /BGS_004/);
    await expect(page.locator('.hp-duos__stats')).toBeVisible();
    expect((await zoom.boundingBox())?.height).toBeGreaterThan(400);
    await shot(page, 'mobile-card-ru');
    await page.keyboard.press('Escape');
    await expect(zoom).toHaveCount(0);
    await page.keyboard.press('ArrowRight');
    await stepAt(page, 4);
    await expect(page.locator('.hp-caption')).toHaveText('Напарник передал вам «Шалопайка»');
    await page.locator(pass).tap();
    await expect(zoom).toHaveAttribute('src', /BGS_061/);
    await page.keyboard.press('Control+ArrowRight');
    await stepAt(page, 6);
    await expect(zoom).toHaveCount(0);
    await expect(page.locator('.hp-duos__portal')).toBeHidden();
    await expect(page.locator(board('P'))).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator(board('P'))).toHaveAttribute('data-active', 'true');
    await page.getByRole('button', { name: 'Ваш стол' }).tap();
    await expect(page.locator('.hp-caption')).toHaveText('Ваш стол');
    await expect(page.locator('.hp-canvas')).toHaveAttribute('aria-label', /Ваш стол/);
    await expect(page.locator('.hp-timeline')).toHaveAttribute('aria-valuetext', /Ваш стол/);
    await expect(page.locator(board('L'))).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator(board('P'))).toHaveAttribute('data-active', 'true');
    expect(await frame.boundingBox()).toEqual(start);
    await fits(page);
    await shot(page, 'mobile-combat-ru');
    await page.getByRole('button', { name: 'К бою' }).tap();
    await stepAt(page, 6);
    await expect(page.locator('.hp-caption')).toContainText('Бой против');
    await expect(page.locator(board('P'))).toHaveAttribute('aria-pressed', 'true');
    await page.locator(board('L')).tap();
    await page.keyboard.press('ArrowRight');
    await stepAt(page, 7);
    await expect(page.locator(board('P'))).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: 'English' }).tap();
    await stepAt(page, 7);
    await expect(page.locator('.hp-duos')).toHaveCount(1);
    await expect(page.locator('.hp-canvas')).toHaveAttribute('aria-label', /Partner’s board/);
    await page.keyboard.press('End');
    await stepAt(page, 17);
    await page.keyboard.press('ArrowLeft');
    await stepAt(page, 16);
    await expect(page.locator(pass)).toBeDisabled();
    await expect(page.locator(pass)).toContainText('Unknown card');
    await expect(page.locator(pass + ' img')).toHaveCount(0);
    await fits(page);
    await page.keyboard.press('Home');
    await stepAt(page, 0);
    await expect(page.locator(board('P'))).toBeHidden();
  });
});

test('compact app, repeated host seeks, partner card identity, play and return to the tavern', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 420 });
  await page.addInitScript(() => {
    const messages: unknown[] = [];
    Object.assign(window, { messages, chrome: { webview: { postMessage: (m: unknown) => { messages.push(m); } } } });
  });
  const messages = () => page.evaluate(() =>
    (window as unknown as { messages: { type: string; cardId?: string; side?: string }[] }).messages);
  await page.goto(`/app.html?src=${fixture}&embed=app&lang=en&step=9&turnlist=0`);
  await stepAt(page, 9);
  expect(await messages()).toContainEqual(expect.objectContaining({ type: 'hp-replay-ready', mode: 'battlegrounds', steps: 18 }));
  await expect(page.locator(board('L'))).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.hp-duos__row img')).toHaveCount(4);
  await fits(page);
  await page.locator(board('P')).click();
  await expect(page.locator(board('P'))).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator(board('L'))).toHaveAttribute('data-active', 'true');
  await expect(page.locator('.hp-caption')).toHaveText('Partner’s board');
  await shot(page, 'app-inspect-en');
  const parsed = parseHpr(game);
  if (!parsed.ok) throw new Error(parsed.error);
  const minion = new StepScenes(parsed.replay).snapshot(9, 'P').objects.c11;
  const box = await page.locator('.hp-canvas').boundingBox();
  if (!box || !minion) throw new Error('board missing');
  const [x, y] = project([minion.x, minion.y, minion.z], box.width, box.height);
  await page.mouse.move(box.x + x, box.y + y);
  const lastCard = async () => (await messages()).filter(m => m.type === 'hp-replay-card').at(-1);
  await expect.poll(lastCard).toMatchObject({ side: 'partner', cardId: 'BGS_039' });
  await go(page, 9);
  await expect(page.locator(board('L'))).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.hp-caption')).toHaveText('Wrath Weaver attacked Lullabot');
  await expect.poll(lastCard).toMatchObject({ side: 'friendly', cardId: 'BGS_061' });
  expect((await messages()).filter(m => m.type === 'hp-replay-step')).toHaveLength(1);
  await page.locator(board('P')).click();
  const bar = await page.locator('.hp-timeline').boundingBox();
  if (!bar) throw new Error('timeline missing');
  const moveTo = (i: number) => page.mouse.move(bar.x + (i + 0.5) * bar.width / 18, bar.y + bar.height / 2);
  await moveTo(9);
  await page.mouse.down();
  await moveTo(14);
  await stepAt(page, 14);
  await expect(page.locator(board('P'))).toBeHidden();
  await moveTo(7);
  await stepAt(page, 7);
  await expect(page.locator(board('P'))).toHaveAttribute('aria-pressed', 'true');
  await moveTo(9);
  await page.mouse.up();
  await stepAt(page, 9);
  await expect(page.locator(board('L'))).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.hp-duos__back')).toBeHidden();
  await page.mouse.move(2, 2);
  await go(page, 3);
  await page.locator(pass).click();
  await expect(page.locator('.hp-duos__zoom img')).toHaveAttribute('src', /BGS_004/);
  await go(page, 3);
  await expect(page.locator('.hp-duos__zoom')).toBeHidden();
  await page.locator(pass).click();
  await go(page, 4);
  await expect(page.locator('.hp-duos__zoom')).toBeHidden();
  await expect(page.locator('.hp-caption')).toHaveText('Your partner passed you Scallywag');
  await go(page, 6);
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.locator(ready)).toHaveAttribute('data-playing', 'true');
  await page.locator(board('L')).click();
  await expect(page.locator(ready)).toHaveAttribute('data-playing', 'false');
  await expect(page.locator(board('L'))).toHaveAttribute('aria-pressed', 'true');
  await go(page, 14);
  await expect(page.locator(board('P'))).toBeHidden();
  await expect(page.locator('.hp-duos__note')).toHaveText('Partner’s board shown in combat only');
  await go(page, 2);
  await page.keyboard.press('4');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await stepAt(page, 17);
  await expect(page.locator(ready)).toHaveAttribute('data-playing', 'false');
  await fits(page);
});

test('an older HPR5 has its separate rows and an older upload only its recorded local board', async ({ page }) => {
  await page.setViewportSize({ width: 568, height: 320 });
  await page.goto('/app.html?src=/fixtures/duos-partner.web.hpr&embed=app&step=3');
  await stepAt(page, 3);
  await expect(page.locator(board('P'))).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator(board('L') + ' .hp-duos__count')).toHaveText('1');
  await expect(page.locator(board('P') + ' .hp-duos__count')).toHaveText('1');
  await fits(page);
  await go(page, 4);
  await expect(page.locator(board('L'))).toHaveAttribute('aria-pressed', 'true');
  await go(page, 1);
  await expect(page.locator(pass)).toBeHidden();
  // The old upload removed partner 10, its attack and all its changes, preserving the local cards and mode.
  const legacy = readFileSync(resolve('../hpr/test/fixtures/duos-partner.web.hpr'), 'utf8').trim().split(/\r?\n/);
  const rows = legacy.slice(2).filter(l => !/^(?:[EXYZV] 10\b|M ATTACK 10\b)/.test(l));
  const old = ['HPR4', legacy[1]?.replace('"events":45', '"events":41'), ...rows].join('\n');
  await page.route(url => url.pathname === '/fixtures/old-duos.hpr', route => route.fulfill({ body: old }));
  await page.goto('/app.html?src=/fixtures/old-duos.hpr&embed=app&step=3');
  await stepAt(page, 3);
  await expect(page.locator('.hp-duos__note')).toHaveText('В записи нет стола напарника');
  await expect(page.locator('.hp-duos button:visible')).toHaveCount(0);
  await fits(page);
  await page.goto('/app.html?src=/fixtures/battlegrounds-steps.web.hpr&embed=app');
  await stepAt(page, 0);
  await expect(page.locator('.hp-duos, .hp-duos__portal, .hp-duos__zoom')).toHaveCount(0);
});

test('the site embed keeps both seven-minion rows readable across the mobile breakpoints', async ({ page }) => {
  const extra: string[] = [];
  for (let i = 3; i <= 7; i++) {
    extra.push(`E ${20 + i} L PLAY ${i} BGS_004 MINION ATK=1 HEALTH=3`,
      `E ${30 + i} P PLAY ${i} BGS_061 MINION ATK=3 HEALTH=1`);
  }
  const text = game.replace('"events":58', '"events":68').replace('M ATTACK 11 9', [...extra, 'M ATTACK 11 9'].join('\n'));
  await page.route('**/api/v1/replays/Ab3dE6gH9k', route => route.fulfill({ json: { text } }));
  await page.goto('/app.html?id=Ab3dE6gH9k&step=6&lang=ru');
  await stepAt(page, 6);
  for (const side of ['P', 'L']) {
    await expect(page.locator(board(side) + ' .hp-duos__count')).toHaveText('7');
    await expect(page.locator(board(side) + ' .hp-duos__row img')).toHaveCount(7);
  }
  const partner = page.locator(board('P'));
  await expect(partner).toHaveAccessibleDescription(/За этим столом следит плеер/);
  const icon = await partner.locator('.hp-duos__row img').first().elementHandle();
  await go(page, 7);
  expect(await icon.evaluate(img => img.isConnected)).toBe(true);
  for (const width of [1000, 789, 762, 745, 460, 360, 320]) {
    await page.setViewportSize({ width, height: 600 });
    await page.evaluate(() => new Promise<void>(resolve => { requestAnimationFrame(() => { requestAnimationFrame(() => { resolve(); }); }); }));
    await fits(page);
    if (width === 1000) await shot(page, 'full-rows-ru');
  }
  await page.locator(board('L')).focus();
  await page.keyboard.press('Space');
  await expect(page.locator(board('L'))).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator(ready)).toHaveAttribute('data-playing', 'false');
});

// Optional local Companion exports. Serve them in memory only, without names in URLs, screenshots or the tree.
const recorded = process.env['HP_DUOS_DIR'];
if (recorded) test('local Duos captures from Companion', async ({ page }) => {
  const files = readdirSync(recorded).filter(name => /\.hpr(?:\.gz)?$/i.test(name)).sort();
  expect(files.length).toBeGreaterThan(0);
  for (const [i, file] of files.entries()) {
    const body = readFileSync(resolve(recorded, file));
    const parsed = parseHpr(await decodeHpr(body));
    if (!parsed.ok) throw new Error(parsed.error);
    expect(isDuos(parsed.replay)).toBe(true);
    const steps = new StepScenes(parsed.replay);
    const url = `/fixtures/local-${i}.hpr`;
    await page.setViewportSize(i % 2 === 0 ? { width: 320, height: 568 } : { width: 900, height: 420 });
    await page.route(request => request.pathname === url, route => route.fulfill({ body }));
    await page.goto(`/app.html?embed=app&lang=ru&src=${url}`);
    await stepAt(page, 0);
    await expect(page.locator('.hp-duos')).toBeVisible();
    const before = steps.duos?.findIndex(b => b?.beforeCombat && b.P.length > 0) ?? -1;
    const both = steps.duos?.findIndex(b => b && b.L.length > 0 && b.P.length > 0) ?? -1;
    const unseen = steps.duos?.findIndex(b => b && !b.localKnown && !b.beforeCombat) ?? -1;
    const sample = [before, both, unseen].filter(at => at >= 0);
    if (!sample.length) sample.push(steps.duos?.findIndex(Boolean) ?? -1);
    for (const at of sample) {
      const rows = steps.duos?.[at];
      if (!rows) {
        await expect(page.locator(board('P'))).toBeHidden();
        continue;
      }
      await go(page, at);
      await expect(page.locator(board(rows.focus))).toHaveAttribute('aria-pressed', 'true');
      await fits(page);
      const alternate = page.locator(board(rows.focus === 'P' ? 'L' : 'P'));
      if (!rows.localKnown && !rows.beforeCombat) {
        await expect(alternate).toBeDisabled();
        await expect(alternate.locator('.hp-duos__count')).toHaveText('—');
        continue;
      }
      const current = await page.locator('.hp-caption').textContent();
      await alternate.click();
      await stepAt(page, at);
      await expect(alternate).toHaveAttribute('aria-pressed', 'true');
      await fits(page);
      if (rows.beforeCombat) {
        await expect(page.locator('.hp-canvas')).toHaveAttribute('aria-label', /Ваш стол до боя/);
        await expect(page.locator('.hp-caption')).toHaveText('Ваш стол до боя');
        await expect(alternate.locator('.hp-duos__count')).toHaveText(String(rows.beforeCombat.cards.length));
      }
      await page.keyboard.press('Escape');
      await stepAt(page, at);
      await expect(alternate).toHaveAttribute('aria-pressed', 'false');
      await expect(page.locator('.hp-caption')).toHaveText(current ?? '');
      await alternate.click();
      await go(page, at);
      await expect(alternate).toHaveAttribute('aria-pressed', 'false');
    }
    for (const kind of ['Pass', 'Receive']) {
      const move = parsed.replay.steps.find(s => s.frame.kind === kind);
      if (!move) continue;
      await go(page, move.frame.index);
      await expect(page.locator(pass)).toBeVisible();
      await expect(page.locator(pass + ' .hp-duos__from')).toHaveText(kind === 'Pass' ? 'Вы' : 'Напарник');
    }
    await go(page, steps.count - 1);
    await go(page, 0);
    await fits(page);
  }
});

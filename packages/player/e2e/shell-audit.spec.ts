// The shell's look on real replays, every state on four devices: a screenshot audit, not a pass/fail check.
// HP_AUDIT_REPLAYS names a folder of copies of .hpr files (never the originals, never in git); without it the file is
// skipped. HP_AUDIT_OUT is where the PNGs and audit.json go (default shots/audit/<browser>).
// Run one browser at a time: `npx playwright test shell-audit.spec.ts --browser firefox`.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { expect, test, type Page } from '@playwright/test';
import { forgetLeaving } from './leaving.ts';
import noGame, { watchNoGame } from './no-game.ts';

const folder = process.env['HP_AUDIT_REPLAYS'];

interface Game { file: string; body: Buffer; kind: string; mode: string }

function games(): Game[] {
  if (!folder) return [];
  return readdirSync(folder).filter(f => f.endsWith('.hpr')).map(file => {
    const body = readFileSync(resolve(folder, file));
    const text = (body[0] === 0x1f ? gunzipSync(body) : body).toString('utf8');
    const header = JSON.parse(text.split('\n')[1] ?? '{}') as { kind?: string; summary?: { mode?: string } };
    return { file, body, kind: header.kind ?? '?', mode: header.summary?.mode ?? '?' };
  });
}

const all = games();
const battlegrounds = all.filter(g => g.kind === 'battlegrounds').sort((a, b) => b.body.length - a.body.length)[0];
const constructed = all.find(g => g.kind === 'constructed' && g.mode !== 'Arena');
const arena = all.find(g => g.mode === 'Arena');

const devices = [
  { name: 'desktop-1920', viewport: { width: 1920, height: 1080 }, touch: false, scale: 1 },
  { name: 'desktop-1366', viewport: { width: 1366, height: 768 }, touch: false, scale: 1 },
  { name: 'phone-portrait', viewport: { width: 390, height: 844 }, touch: true, scale: 2 },
  { name: 'phone-landscape', viewport: { width: 844, height: 390 }, touch: true, scale: 2 },
] as const;

const notes: Record<string, unknown> = {};

// A Russian browser: a page of its own speaks the browser's language, the baseline spoke Russian.
test.use({ locale: 'ru-RU' });

test.beforeEach(({ page }, info) => {
  test.skip(!folder || !battlegrounds, 'HP_AUDIT_REPLAYS is not set');
  noGame();
  const stop = watchNoGame(page);
  page.on('close', stop);
  const errors: string[] = [];
  notes[info.title] = errors;
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => { errors.push(String(e)); });
  forgetLeaving(page, () => errors);
});

test.afterAll(({ browserName }) => {
  if (!folder) return;
  const dir = out(browserName);
  writeFileSync(resolve(dir, 'audit.json'), `${JSON.stringify(notes, null, 2)}\n`);
});

function out(browser: string): string {
  const dir = resolve(process.env['HP_AUDIT_OUT'] ?? 'shots/audit', browser);
  mkdirSync(dir, { recursive: true });
  return dir;
}

/** HP_AUDIT_DIST: a built `dist/` (a copy) whose app.html and assets stand in for the dev server's, as a baseline. */
const dist = process.env['HP_AUDIT_DIST'];

async function serveGames(page: Page): Promise<void> {
  if (dist) {
    await page.route(url => url.host === 'localhost:5183' && (url.pathname === '/app.html' || url.pathname.startsWith('/assets/')),
      r => r.fulfill({ path: resolve(dist, new URL(r.request().url()).pathname.slice(1)) }));
  }
  // By path: a glob would match the page's own address too (`app.html?src=/audit/…`).
  await page.route(url => url.pathname.startsWith('/audit/'), r => {
    const name = new URL(r.request().url()).pathname.slice('/audit/'.length);
    const game = all.find(g => g.file === name);
    if (game) return r.fulfill({ body: game.body, contentType: 'application/octet-stream' });
    if (name === 'text.hpr') return r.fulfill({ body: 'just some text', contentType: 'text/plain' });
    return r.fulfill({ status: 404, body: 'no' });
  });
  await page.route('https://cdn.hearthpulse.net/**', r => r.abort());
  await page.route(url => url.pathname.startsWith('/api/'), r => r.fulfill({ status: 404, body: '{}' }));
}

async function settle(page: Page, ms = 400): Promise<void> {
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(ms);
}

for (const device of devices) {
  test.describe(device.name, () => {
    test.use({ viewport: device.viewport, hasTouch: device.touch, deviceScaleFactor: device.scale });

    test(`${device.name}: start, errors`, async ({ page, browserName }) => {
      const dir = out(browserName);
      await serveGames(page);
      await page.goto('/app.html');
      await page.locator('.hp-player, .hp-start').first().waitFor();
      await settle(page);
      await page.screenshot({ path: resolve(dir, `${device.name}-start-app.png`) });
      await page.goto('/');
      await page.locator('.hp-player[data-state="empty"], .hp-start').first().waitFor();
      await settle(page);
      await page.screenshot({ path: resolve(dir, `${device.name}-start-dev.png`) });
      for (const [name, query] of [['not-found', 'src=/audit/missing.hpr'], ['not-replay', 'src=/audit/text.hpr'],
        ['assets', `src=/audit/${battlegrounds?.file ?? ''}&assets=/nope/`]] as const) {
        await page.goto(`/app.html?${query}`);
        await page.locator('.hp-player[data-state="error"]').waitFor({ timeout: 30_000 });
        await settle(page);
        await page.screenshot({ path: resolve(dir, `${device.name}-error-${name}.png`) });
      }
    });

    test(`${device.name}: battlegrounds`, async ({ page, browserName }) => {
      test.setTimeout(240_000);
      const dir = out(browserName);
      const shot = (name: string) => page.screenshot({ path: resolve(dir, `${device.name}-bg-${name}.png`) });
      await serveGames(page);
      let release!: () => void;
      const held = new Promise<void>(r => { release = r; });
      await page.route('**/replay-assets/*/manifest.json', async route => { await held; await route.continue(); });
      const started = Date.now();
      await page.goto(`/app.html?src=/audit/${battlegrounds?.file ?? ''}`);
      await page.locator('.hp-card--loading').waitFor({ timeout: 10_000 }).catch(() => undefined);
      await settle(page, 300);
      await shot('loading');
      release();
      const ready = page.locator('.hp-player[data-state="ready"], .hp-player[data-state="error"]');
      await ready.waitFor({ timeout: 180_000 });
      notes[`${device.name} bg ready ms`] = Date.now() - started;
      const state = await page.locator('.hp-player').getAttribute('data-state');
      if (state === 'error') {
        notes[`${device.name} bg error`] = await page.locator('.hp-player').getAttribute('data-error');
        await shot('error');
        return;
      }
      await page.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => undefined);
      await settle(page, 800);
      await shot('ready');
      const steps = Number(await page.locator('.hp-timeline').getAttribute('aria-valuemax'));
      // Playing: the panel as it is while the board moves, and after the pointer has rested.
      await page.locator('.hp-play').click();
      await page.waitForTimeout(1500);
      await shot('playing');
      await page.mouse.move(device.viewport.width / 2, device.viewport.height / 4);
      await page.waitForTimeout(3200);
      await shot('playing-idle');
      await page.locator('.hp-play').click();
      // A combat in the middle of the game, paused.
      const mid = Math.floor(steps * 0.55);
      await page.evaluate(step => { (window as unknown as { hpReplay: { message(m: unknown): void } }).hpReplay.message({ type: 'hp-replay-goto', step }); }, mid);
      await page.locator(`.hp-player[data-step="${mid}"]`).waitFor();
      await settle(page, 1200);
      await shot('paused');
      if (!device.touch) {
        const bar = await page.locator('.hp-timeline').boundingBox();
        if (bar) {
          await page.mouse.move(bar.x + bar.width * 0.3, bar.y + bar.height / 2);
          await settle(page, 300);
          await shot('timeline-hover');
          await page.mouse.move(bar.x + bar.width * 0.3, bar.y - 200);
        }
      }
      const where = page.locator('.hp-where');
      if (await where.isVisible()) {
        await where.click();
        await settle(page, 300);
        await shot('turns');
        await page.keyboard.press('Escape');
      }
      const palette = page.locator('.hp-appearance-button');
      if (await palette.isVisible()) {
        await palette.click();
        await settle(page, 300);
        await shot('appearance');
        await page.keyboard.press('Escape');
      }
      await page.keyboard.press('Shift+Slash');
      await settle(page, 300);
      await shot('help');
      await page.keyboard.press('Escape');
      await page.keyboard.press('End');
      await page.locator(`.hp-player[data-step="${steps - 1}"]`).waitFor();
      await settle(page, 1500);
      await shot('end');
      expect(steps).toBeGreaterThan(0);
    });

    test(`${device.name}: constructed`, async ({ page, browserName }) => {
      test.setTimeout(240_000);
      const dir = out(browserName);
      await serveGames(page);
      for (const [name, game] of [['standard', constructed], ['arena', arena]] as const) {
        if (!game) continue;
        const shot = (state: string) => page.screenshot({ path: resolve(dir, `${device.name}-${name}-${state}.png`) });
        await page.goto(`/app.html?src=/audit/${game.file}&lang=en`);
        await page.locator('.hp-player[data-state="ready"], .hp-player[data-state="error"]').waitFor({ timeout: 180_000 });
        await page.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => undefined);
        await settle(page, 800);
        await shot('ready');
        const steps = Number(await page.locator('.hp-timeline').getAttribute('aria-valuemax'));
        if (!steps) continue;
        await page.keyboard.press('End');
        await page.locator(`.hp-player[data-step="${steps - 1}"]`).waitFor();
        await settle(page, 1500);
        await shot('end');
      }
    });
  });
}

test('embed=app in the app\'s page, 1000 wide', async ({ page, browserName }) => {
  test.setTimeout(240_000);
  const dir = out(browserName);
  await serveGames(page);
  await page.setViewportSize({ width: 1000, height: 700 });
  await page.goto(`/app.html?src=/audit/${battlegrounds?.file ?? ''}&embed=app`);
  await page.locator('.hp-player[data-state="ready"], .hp-player[data-state="error"]').waitFor({ timeout: 180_000 });
  await settle(page, 1000);
  await page.screenshot({ path: resolve(dir, 'embed-1000.png') });
});

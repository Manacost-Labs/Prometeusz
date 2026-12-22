// AC8 on a real game: HP_OWNER_REPLAY names a copy of one of the owner's .hpr files (in a temp folder, never in git).
// Skipped without it. Opens the file as the owner would, times the first step, plays it to the end at ×1.
import { readFileSync, writeFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import { forgetLeaving } from './leaving.ts';
import noGame from './no-game.ts';

const file = process.env['HP_OWNER_REPLAY'];
const shots = resolve(process.env['SHOTS_DIR'] ?? 'shots');

test('AC8: the owner\'s replay opens within 3 s and plays to the end at ×1 without console errors', async ({ page }) => {
  test.skip(!file, 'HP_OWNER_REPLAY is not set');
  if (!file) return;
  noGame();
  test.setTimeout(30 * 60_000);
  const errors: string[] = [];
  const hosts = new Set<string>();
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  page.on('pageerror', error => { errors.push(String(error)); });
  forgetLeaving(page, () => errors);
  page.on('request', request => { hosts.add(new URL(request.url()).host); });

  await page.goto('/');
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Выбрать файл' }).click();
  const started = Date.now();
  await (await chooser).setFiles({ name: basename(file), mimeType: 'application/octet-stream', buffer: readFileSync(file) });
  await page.locator('.hp-player[data-state="ready"][data-step="0"]').waitFor();
  const firstStepMs = Date.now() - started;
  const steps = Number(await page.locator('.hp-timeline').getAttribute('aria-valuemax'));
  await page.screenshot({ path: resolve(shots, 'owner-first.png'), animations: 'disabled' });

  const playStarted = Date.now();
  await page.getByRole('button', { name: 'Воспроизвести' }).click();
  // Minutes of play: waited for in 5 s pieces, the game checked between them.
  const end = page.locator(`.hp-player[data-playing="false"][data-step="${steps - 1}"]`);
  while (Date.now() - playStarted < 25 * 60_000 && !(await end.isVisible())) {
    noGame();
    await end.waitFor({ timeout: 5000 }).catch(() => undefined);
  }

  await expect(end).toBeVisible();
  const playMs = Date.now() - playStarted;
  await page.screenshot({ path: resolve(shots, 'owner-end.png'), animations: 'disabled' });

  writeFileSync(resolve(shots, 'owner.json'), `${JSON.stringify({ steps, firstStepMs, playMs, errors, hosts: [...hosts].sort() }, null, 2)}\n`);
  expect(firstStepMs).toBeLessThan(3000);
  expect(errors).toEqual([]);
});

// The player for a keyboard, a screen reader, a sensitive or a weak eye: on the synthetic games of controls.html, without
// the asset pack (docs/player.md, "Accessibility"). A touch context is what `(pointer: coarse)` answers for; Firefox has
// none and sits those out.
import { expect, test, type Page } from '@playwright/test';
import noGame from './no-game.ts';

test.beforeEach(() => { noGame(); });

const games = [['constructed', '?constructed'], ['duos', '?duos']] as const;

async function open(page: Page, query: string, width = 1280, height = 800): Promise<number> {
  await page.setViewportSize({ width, height });
  await page.goto(`/e2e/controls.html${query}`);
  await page.locator('.hp-player[data-state="ready"]').waitFor();
  return Number(await page.locator('.hp-timeline').getAttribute('aria-valuemax'));
}

const captionCut = (page: Page): Promise<boolean> => page.locator('.hp-caption').evaluate(el =>
  el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1);

test.describe('the step\'s action', () => {
  for (const [game, query] of games) {
    test(`${game}: whole on every step of the app's embed, and the bar stays in its place`, async ({ page }) => {
      for (const width of [360, 1260]) {
        const count = await open(page, `${query}&embed`, width);
        await page.keyboard.press('Home');
        const places = new Set<number>();
        for (let step = 0; step < count; step++) {
          await expect(page.locator('.hp-player')).toHaveAttribute('data-step', String(step));
          expect(await captionCut(page), `${width} px, step ${step}`).toBe(false);
          places.add((await page.locator('.hp-timeline').boundingBox())?.y ?? NaN);
          await page.keyboard.press('ArrowRight');
        }
        expect(places.size, String(width)).toBe(1);
        // Plain text, no stop of Tab.
        await expect(page.locator('.hp-caption')).not.toHaveAttribute('role', 'button');
      }
    });
  }

  for (const [name, query, width] of [['the embed at 360 px', '&embed', 360], ['the embed at 1260 px', '&embed', 1260], ['the site', '', 1400]] as const) {
    test(`${name}: one too long for its line opens whole by a key and a click`, async ({ page }) => {
      await open(page, `?duos&longnames${query}`, width);
      await page.keyboard.press('Home');
      for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight');
      const line = page.locator('.hp-caption');
      const whole = page.locator('.hp-caption-full');
      await expect(line).toHaveAttribute('role', 'button');
      await expect(whole).toBeHidden();
      await line.focus();
      await page.keyboard.press('Enter');
      await expect(whole).toBeVisible();
      await expect(line).toHaveAttribute('aria-expanded', 'true');
      const text = await line.textContent();
      expect(text?.length).toBeGreaterThan(200);
      await expect(whole).toHaveText(text ?? '');
      const box = await whole.boundingBox();
      expect(await whole.evaluate(el => el.scrollHeight <= el.clientHeight + 1)).toBe(true);
      expect(box?.x).toBeGreaterThanOrEqual(0);
      expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(width);
      await page.keyboard.press('Escape');
      await expect(whole).toBeHidden();
      await expect(line).toBeFocused();
      await line.click();
      await expect(whole).toBeVisible();
      // A step whose action fits takes it away.
      await page.keyboard.press('Home');
      await expect(whole).toBeHidden();
      await expect(line).not.toHaveAttribute('role', 'button');
    });
  }
});

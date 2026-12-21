// The panel on a phone and a computer (docs/visual-audit.md, 17-19, 21): on the synthetic games of controls.html, without
// the asset pack. A touch context is what `(pointer: coarse)` answers for; Firefox has no such context and sits out.
import { expect, test, type Browser, type Page } from '@playwright/test';
import noGame from './no-game.ts';

const portrait = [{ width: 393, height: 659 }, { width: 360, height: 640 }] as const;

test.beforeEach(() => { noGame(); });

/** Runs `check` on `url` in a phone of this size, with no error on the page. */
async function onPhone(browser: Browser, viewport: { width: number; height: number }, url: string,
  check: (page: Page) => Promise<void>): Promise<void> {
  test.skip(browser.browserType().name() === 'firefox', 'no touch context');
  const base = test.info().project.use.baseURL ?? '';
  const context = await browser.newContext({ baseURL: base, viewport, deviceScaleFactor: 2, hasTouch: true, isMobile: true, locale: 'ru-RU' });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', e => { errors.push(String(e)); });
  await page.route(u => u.origin !== base, route => route.abort());
  try {
    await page.goto(url);
    await check(page);
  } finally {
    await context.close();
  }
  expect(errors).toEqual([]);
}

async function ready(page: Page): Promise<number> {
  await page.locator('.hp-player[data-state="ready"]').waitFor();
  return Number(await page.locator('.hp-timeline').getAttribute('aria-valuemax'));
}

for (const size of portrait) {
  for (const [game, query] of [['constructed', '?constructed'], ['constructed, English', '?constructed&en'], ['duos', '?']] as const) {
    test(`${size.width} px, ${game}: a step's action is whole and never moves the panel`, async ({ browser }) => {
      await onPhone(browser, size, `/e2e/controls.html${query}`, async page => {
        const count = await ready(page);
        await page.keyboard.press('Home');
        const places = new Set<string>();
        const cut: string[] = [];
        let lines = 0;
        for (let step = 0; step < count; step++) {
          await expect(page.locator('.hp-player')).toHaveAttribute('data-step', String(step));
          const seen = await page.evaluate(() => {
            const top = (s: string): number => document.querySelector(s)?.getBoundingClientRect().top ?? NaN;
            const caption = document.querySelector<HTMLElement>('.hp-caption');
            if (!caption) throw new Error('no caption');
            return { place: [top('.hp-timeline'), top('.hp-where'), top('.hp-play'), top('.hp-footer')].join(' '),
              cut: caption.scrollHeight > caption.clientHeight + 1 || caption.scrollWidth > caption.clientWidth + 1,
              lines: Math.round(caption.clientHeight / 18), text: caption.textContent };
          });
          places.add(seen.place);
          if (seen.cut) cut.push(seen.text);
          lines = Math.max(lines, seen.lines);
          if (step < count - 1) await page.keyboard.press('ArrowRight');
        }
        expect(cut).toEqual([]);
        expect(places.size).toBe(1);
        expect(lines).toBeLessThanOrEqual(3);
        if (game !== 'duos') expect(lines).toBeGreaterThan(1);
      });
    });
  }
}

test('the app\'s embed keeps its one-line action on a narrow page', async ({ page }) => {
  await page.setViewportSize({ width: 393, height: 659 });
  await page.goto('/e2e/controls.html?constructed&embed');
  await ready(page);
  await expect(page.locator('.hp-caption')).toHaveCSS('white-space', 'nowrap');
  expect((await page.locator('.hp-caption').boundingBox())?.height).toBe(18);
});

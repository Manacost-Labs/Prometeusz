// The panel on a phone and a computer (docs/visual-audit.md, 17-19, 21): on the synthetic games of controls.html, without
// the asset pack. A touch context is what `(pointer: coarse)` answers for; Firefox has no such context and sits out.
import { expect, test, type Browser, type Page } from '@playwright/test';
import { forgetLeaving } from './leaving.ts';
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
  forgetLeaving(page, () => errors);
  await page.route(u => u.origin !== base, route => route.abort());
  // An iPhone lets no element go full screen.
  await page.addInitScript(() => { Object.defineProperty(document, 'fullscreenEnabled', { value: false }); });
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
        // The games' longest action wraps on the narrower phone: more than one line is seen there.
        if (game !== 'duos' && size.width === 360) expect(lines).toBeGreaterThan(1);
      });
    });
  }
}

/** The badge of the mode and format, the board and the panel, in CSS px; whether the badge's text is whole. */
async function badge(page: Page) {
  return page.evaluate(() => {
    const box = (s: string): DOMRect => {
      const el = document.querySelector(s);
      if (!el) throw new Error(`no ${s}`);
      return el.getBoundingClientRect();
    };
    const el = document.querySelector<HTMLElement>('.hp-match');
    return { badge: box('.hp-match').toJSON() as DOMRect, board: box('.hp-canvas').toJSON() as DOMRect,
      panel: box('.hp-panel').toJSON() as DOMRect, whole: !!el && el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight };
  });
}

for (const size of portrait) {
  test(`${size.width} px: the mode and format stand whole between the board and the panel`, async ({ browser }) => {
    await onPhone(browser, size, '/e2e/controls.html?constructed', async page => {
      await ready(page);
      await expect(page.locator('.hp-match')).toHaveText('Рейтинговая · Стандарт');
      const seen = await badge(page);
      expect(seen.whole).toBe(true);
      expect(seen.badge.top).toBeGreaterThanOrEqual(seen.board.bottom);
      expect(seen.badge.bottom).toBeLessThanOrEqual(seen.panel.top);
      expect(seen.badge.height).toBeLessThan(24);
    });
  });
}

/** The font of the system may be a wide one, as DejaVu Sans of a bare Linux is (Verdana has its widths). */
const wideFont = (page: Page): Promise<unknown> => page.addStyleTag({ content: 'html .hp-player { --hp-font-ui: Verdana, "DejaVu Sans", sans-serif !important; }' });

for (const [name, size] of [['no strip under the board', { width: 393, height: 490 }], ['on its side', { width: 734, height: 343 }]] as const) {
  for (const font of ['the system\'s font', 'a wide font']) {
    test(`${name}, ${font}: the mode and format stay in the board's corner, short of the opponent's hand`, async ({ browser }) => {
      await onPhone(browser, size, '/e2e/controls.html?constructed', async page => {
        await ready(page);
        if (font === 'a wide font') {
          await wideFont(page);
          await page.evaluate(() => new Promise(resolve => { requestAnimationFrame(() => { requestAnimationFrame(resolve); }); }));
        }
        const seen = await badge(page);
        expect(seen.whole).toBe(true);
        // Two lines: neither word breaks.
        expect(seen.badge.height).toBeLessThan(40);
        expect(seen.badge.top).toBeGreaterThanOrEqual(seen.board.top);
        expect(seen.badge.bottom).toBeLessThan(seen.board.top + seen.board.height / 4);
        // The hand of ten begins at a third of the 16:9 frame.
        expect(seen.badge.right).toBeLessThan(seen.board.left + seen.board.width / 3);
      });
    });
  }
}

/** The open list of turns: the texts cut short, whether it stands in the window, and the focused turns the head covers. */
async function turnList(page: Page): Promise<{ cut: string[]; inside: boolean; covered: string[]; width: number }> {
  await page.locator('.hp-where').click();
  const list = page.locator('.hp-turns');
  await expect(list).toBeVisible();
  const seen = await list.evaluate(el => {
    const r = el.getBoundingClientRect();
    return { cut: [...el.querySelectorAll<HTMLElement>('.hp-turns__name, .hp-turns__opponent, .hp-turns__result')]
      .filter(t => t.scrollWidth > t.clientWidth + 1 && t.clientWidth > 0).map(t => t.textContent),
    inside: r.left >= 0 && r.right <= innerWidth && r.top >= 0, width: r.width };
  });
  const covered: string[] = [];
  const turns = await page.locator('.hp-turns__item').count();
  for (const key of ['ArrowDown', 'ArrowUp']) {
    for (let i = 0; i < turns; i++) {
      await page.keyboard.press(key);
      const under = await page.evaluate(() => {
        const at = document.activeElement?.getBoundingClientRect();
        const head = document.querySelector('.hp-turns .hp-popover__head')?.getBoundingClientRect();
        return at && head && at.top < head.bottom - 1 ? document.activeElement?.textContent ?? '' : null;
      });
      if (under !== null) covered.push(under);
    }
  }
  await page.keyboard.press('Escape');
  await expect(page.locator('.hp-where')).toBeFocused();
  return { ...seen, covered };
}

for (const [game, query] of [['constructed', '?constructed'], ['constructed, English', '?constructed&en'], ['duos', '?']] as const) {
  test(`${game}: the list of turns cuts nothing on a computer and a phone`, async ({ page, browser }) => {
    for (const width of [1920, 1280, 1000, 700]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto(`/e2e/controls.html${query}`);
      await ready(page);
      const seen = await turnList(page);
      expect(seen, String(width)).toMatchObject({ cut: [], inside: true, covered: [] });
      expect(seen.width).toBeLessThanOrEqual(760);
    }
    for (const size of [...portrait, { width: 734, height: 343 }]) {
      await onPhone(browser, size, `/e2e/controls.html${query}`, async phone => {
        await ready(phone);
        expect(await turnList(phone), String(size.width)).toMatchObject({ cut: [], inside: true, covered: [] });
        await phone.locator('.hp-where').click();
        const heights = await phone.locator('.hp-turns button').evaluateAll(list => list.map(b => (b as HTMLElement).offsetHeight));
        expect(Math.min(...heights)).toBeGreaterThanOrEqual(44);
      });
    }
  });
}

for (const [game, query] of [['constructed', '?constructed'], ['constructed, English', '?constructed&en'], ['duos', '?duos']] as const) {
  test(`${game}: the list of turns cuts nothing in the app's embed either`, async ({ page }) => {
    for (const width of [360, 700, 1260]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto(`/e2e/controls.html${query}&embed`);
      await ready(page);
      const seen = await turnList(page);
      expect(seen, String(width)).toMatchObject({ cut: [], inside: true, covered: [] });
      expect(seen.width).toBeGreaterThanOrEqual(Math.min(460, width - 40));
      expect(seen.width).toBeLessThanOrEqual(760);
    }
  });
}

const DESKTOP = /клавиш|наведите|клик|мыш|компьютер|shortcut|keyboard|click|point at|computer|mouse/i;

for (const [lang, help, words] of [['', 'Справка', /Коснитесь/], ['&en', 'Help', /Tap/]] as const) {
  test(`a phone's help speaks of taps and buttons (${help})`, async ({ browser }) => {
    for (const game of ['constructed', 'duos']) {
      // On its side the help is behind the gear, which a constructed game of controls.html has no settings for.
      for (const size of game === 'duos' ? [...portrait, { width: 734, height: 343 }] : portrait) {
        await onPhone(browser, size, `/e2e/controls.html?${game}${lang}`, async page => {
          await ready(page);
          // The help's own button, or the gear's line.
          const own = page.locator('.hp-help-button');
          if (await own.isVisible()) await expect(own).toHaveAccessibleName(help);
          else await page.locator('.hp-settings-button').tap();
          await page.getByRole('button', { name: help, exact: true }).tap();
          const dialog = page.getByRole('dialog', { name: help, exact: true });
          await expect(dialog).toBeVisible();
          const text = await dialog.innerText();
          expect(text).toMatch(words);
          expect(text).not.toMatch(DESKTOP);
          expect(await dialog.locator('kbd').count()).toBe(0);
          expect(await dialog.getByRole('img').count()).toBeGreaterThanOrEqual(7);
          const box = await dialog.boundingBox();
          expect(box && box.x >= 0 && box.y >= 0 && box.x + box.width <= size.width).toBe(true);
          const targets = await dialog.locator('button').evaluateAll(list => list.map(b => (b as HTMLElement).offsetHeight));
          expect(Math.min(...targets)).toBeGreaterThanOrEqual(44);
          await page.keyboard.press('Escape');
          await expect(dialog).toBeHidden();
          // The ? of a keyboard beside the phone still lists the keys.
          await page.keyboard.press('Shift+Slash');
          await expect(page.locator('.hp-help kbd').first()).toBeVisible();
        });
      }
    }
  });

  test(`a phone's start screen asks for no mouse and no computer (${help})`, async ({ browser }) => {
    for (const size of portrait) {
      await onPhone(browser, size, `/app.html?lang=${lang ? 'en' : 'ru'}`, async page => {
        const start = page.locator('.hp-start');
        await expect(start).toBeVisible();
        const text = await start.innerText();
        expect(text).toContain(lang ? 'on this device' : 'на этом устройстве');
        expect(text).not.toMatch(DESKTOP);
        expect(text).not.toMatch(/перетащите|drop an/i);
      });
    }
  });
}

test('a computer keeps the shortcuts and the drop', async ({ page }) => {
  await page.goto('/e2e/controls.html?constructed');
  await ready(page);
  await page.getByRole('button', { name: 'Горячие клавиши' }).click();
  const dialog = page.getByRole('dialog', { name: 'Горячие клавиши' });
  await expect(dialog.locator('kbd').first()).toBeVisible();
  await expect(dialog).toContainText('Наведите указатель на карту');
  await page.goto('/app.html?lang=ru');
  await expect(page.locator('.hp-start')).toContainText('Перетащите файл .hpr');
});

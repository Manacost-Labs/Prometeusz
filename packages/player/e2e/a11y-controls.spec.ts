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

/** The host's tokens of a light and a dark theme (docs/player.md, "Theme"). */
const themes = {
  light: { bg: '#ffffff', surface: '#f4f5f7', border: '#d5d9e0', text: '#15181d', muted: '#5b6470', accent: '#e0592a', 'accent-text': '#ffffff' },
  dark: { bg: '#0f1115', surface: '#171a20', border: '#2a2f38', text: '#e8eaee', muted: '#9aa2ad', accent: '#e0592a', 'accent-text': '#ffffff' },
} as const;

const wearTheme = (page: Page, theme: keyof typeof themes): Promise<void> => page.evaluate(tokens => {
  for (const [name, value] of Object.entries(tokens)) document.documentElement.style.setProperty(`--hpt-${name}`, value);
}, themes[theme]);

/** The page as it is seen: the site (dark), the app's embed in its own colours and in the tokens of both themes. */
const looks = [['the site', '', null], ['the embed', '&embed', null], ['the embed, dark', '&embed', 'dark'], ['the embed, light', '&embed', 'light']] as const;

test.describe('the keyboard', () => {
  test.beforeEach(({ browserName }) => { test.skip(browserName === 'webkit', 'Tab of WebKit skips buttons unless the system says so'); });

  for (const [game, query] of games) {
    for (const width of [360, 900, 1400]) {
      for (const embed of ['', '&embed']) {
        test(`${game}${embed}, ${width} px: Tab goes through the panel as it is laid out, Shift+Tab back`, async ({ page }) => {
          await open(page, query + embed, width);
          const stop = (): Promise<{ name: string; x: number; top: number; bottom: number } | null> => page.evaluate(() => {
            const el = document.activeElement;
            if (!el?.closest('.hp-panel')) return null;
            const r = el.getBoundingClientRect();
            return { name: el.className, x: r.left, top: r.top, bottom: r.bottom };
          });
          await page.locator('.hp-timeline').focus();
          const there: string[] = [];
          for (let at = await stop(), before = at; at; before = at, at = await stop()) {
            there.push(at.name);
            // The next stop is to the right in the same row, or in a row below.
            const below = at.top + at.bottom > (before?.bottom ?? 0) * 2;
            const above = at.bottom <= (before?.top ?? 0) + 1;
            expect(above, `${before?.name} → ${at.name} goes up`).toBe(false);
            expect(below || at.x >= (before?.x ?? 0), `${before?.name} → ${at.name} goes left`).toBe(true);
            await page.keyboard.press('Tab');
            expect(there.length).toBeLessThan(40);
          }
          const buttons = await page.locator('.hp-panel > :not(.hp-popover)').locator('button:visible, input:visible').count();
          expect(there.length).toBeGreaterThanOrEqual(buttons);
          const back: string[] = [];
          for (let i = 0; i < there.length; i++) {
            await page.keyboard.press('Shift+Tab');
            back.push(await page.evaluate(() => document.activeElement?.className ?? ''));
          }
          expect(back.reverse()).toEqual(there);
        });
      }
    }
  }

  for (const [look, query, theme] of looks) {
    test(`${look}: every stop of Tab has a frame, 3 to 1 against what is around it`, async ({ page }) => {
      await open(page, `?duos${query}`);
      if (theme) await wearTheme(page, theme);
      // A pressed button has a shadow of its own: the frame is what the focus adds.
      await page.evaluate(() => {
        for (const el of document.querySelectorAll<HTMLElement>('.hp-player *')) el.dataset['rest'] = getComputedStyle(el).boxShadow;
      });
      const bad: string[] = [];
      let stops = 0;
      for (; stops < 40; stops++) {
        await page.keyboard.press('Tab');
        const seen = await page.evaluate(() => {
          const el = document.activeElement;
          if (!(el instanceof HTMLElement) || !el.closest('.hp-player')) return null;
          const { boxShadow, outlineStyle, outlineWidth, outlineColor } = getComputedStyle(el);
          const probe = document.createElement('i');
          probe.style.color = 'var(--hp-focus)';
          el.append(probe);
          const focus = getComputedStyle(probe).color;
          probe.remove();
          const outlined = outlineStyle !== 'none' && parseFloat(outlineWidth) >= 2 && outlineColor === focus;
          return { name: `${el.className} ${el.getAttribute('aria-pressed') ?? ''}`, framed: outlined || boxShadow !== el.dataset['rest'] && boxShadow.includes(focus) };
        });
        if (!seen) break;
        if (!seen.framed) bad.push(seen.name);
      }
      expect(stops).toBeGreaterThan(12);
      expect(bad).toEqual([]);
      const ratio = await page.evaluate(contrastOf, ['--hp-focus', '--hp-panel'] as const);
      expect(ratio).toBeGreaterThanOrEqual(3);
    });
  }

  for (const [name, query, width, opener] of [
    ['the turns, the site', '?constructed', 1280, '.hp-where'], ['the turns, a phone\'s width', '?duos', 360, '.hp-where'],
    ['the turns, the embed', '?constructed&embed', 1260, '.hp-where'],
    ['the settings, the site', '?duos', 1280, '.hp-settings-button'], ['the settings, a phone\'s width', '?duos', 360, '.hp-settings-button'],
    ['the help, the site', '?constructed', 1280, '.hp-help-button'], ['the help, the embed', '?duos&embed', 1260, '.hp-help-button'],
  ] as const) {
    test(`${name}: Tab stays inside, Esc gives the focus back to the button`, async ({ page }) => {
      await open(page, query, width);
      const button = page.locator(opener);
      await button.focus();
      await page.keyboard.press('Enter');
      const popover = page.locator('.hp-popover:visible');
      await expect(popover).toHaveCount(1);
      await expect(button).toHaveAttribute('aria-expanded', 'true');
      for (const key of ['Tab', 'Shift+Tab'] as const) {
        for (let i = 0; i < 10; i++) {
          await page.keyboard.press(key);
          expect(await page.evaluate(() => document.activeElement?.closest('.hp-popover') !== null), `${key} ${i + 1}`).toBe(true);
        }
      }
      await page.keyboard.press('Escape');
      await expect(popover).toHaveCount(0);
      await expect(button).toBeFocused();
      await expect(button).toHaveAttribute('aria-expanded', 'false');
    });
  }

  test('the timeline: its value says the turn, whose it is and the step; arrows, Home and End move it', async ({ page }) => {
    const count = await open(page, '?constructed');
    const line = page.getByRole('slider', { name: 'Таймлайн реплея' });
    await line.focus();
    await page.keyboard.press('Home');
    await expect(line).toHaveAttribute('aria-valuetext', `Муллиган, шаг 1 из ${count}`);
    for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowRight');
    await expect(line).toHaveAttribute('aria-valuetext', `Ход 1, ваш ход, шаг 7 из ${count}`);
    await expect(line).toHaveAttribute('aria-valuenow', '7');
    await page.keyboard.press('ArrowLeft');
    await expect(line).toHaveAttribute('aria-valuenow', '6');
    await page.keyboard.press('End');
    await expect(line).toHaveAttribute('aria-valuenow', String(count));
    await open(page, '?constructed&en');
    await expect(page.locator('.hp-timeline')).toHaveAttribute('aria-valuetext', new RegExp(`^Turn 1, opponent's turn, step 4 of ${count}$`));
  });
});

test.describe('the screen reader', () => {
  for (const [lang, query, alien] of [['ru', '', /^[^а-яё]*$/i], ['en', '&en', /[а-яё]/i]] as const) {
    test(`${lang}: every control has a name of its language`, async ({ page }) => {
      for (const [, game] of games) {
        for (const embed of ['', '&embed']) {
          await open(page, game + query + embed);
          const names = await page.locator('.hp-player').locator('button:not([hidden], [hidden] *), select, input, [role="slider"], [role="dialog"], [role="group"], canvas')
            .evaluateAll(all => all.map(el => {
              const labelled = (el.getAttribute('aria-labelledby') ?? '').split(' ').map(id => document.getElementById(id)?.textContent ?? '').join(' ');
              const field = el instanceof HTMLInputElement || el instanceof HTMLSelectElement ? el.labels?.[0]?.textContent ?? '' : '';
              return { el: el.outerHTML.slice(0, 90), name: (el.getAttribute('aria-label') ?? (labelled.trim() || field || el.textContent)).trim() };
            }));
          expect(names.length).toBeGreaterThan(12);
          expect(names.filter(n => n.name === '' || alien.test(n.name))).toEqual([]);
        }
      }
    });
  }

  test('what is on: play, the sound, the speed, the marks', async ({ page }) => {
    await open(page, '?constructed');
    const play = page.locator('.hp-play');
    await expect(play).toHaveAccessibleName('Воспроизвести');
    await play.click();
    await expect(play).toHaveAccessibleName('Пауза');
    await play.click();
    const sound = page.getByRole('button', { name: 'Звук', exact: true });
    const before = await sound.getAttribute('aria-pressed');
    expect(before).toMatch(/^(true|false)$/);
    await sound.click();
    await expect(sound).toHaveAttribute('aria-pressed', String(before !== 'true'));
    await page.getByRole('button', { name: 'Скорость ×4', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Скорость ×4', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('button', { name: 'Скорость ×1', exact: true })).toHaveAttribute('aria-pressed', 'false');
    const marks = page.locator('.hp-marks');
    const on = await marks.getAttribute('aria-pressed');
    await marks.click();
    await expect(marks).toHaveAttribute('aria-pressed', String(on !== 'true'));
  });

  test('×4 is silent, the slider in focus too; a pause and a step by hand say one sentence', async ({ page }) => {
    await open(page, '?constructed');
    await page.keyboard.press('Home');
    await page.locator('.hp-timeline').focus();
    await page.evaluate(() => {
      const told: string[] = [];
      Object.assign(window, { told });
      const live = document.querySelector('.hp-live');
      const line = document.querySelector('.hp-timeline');
      if (!live || !line) throw new Error('no player');
      new MutationObserver(() => { if (live.textContent) told.push(`live ${live.textContent}`); }).observe(live, { childList: true, characterData: true, subtree: true });
      new MutationObserver(() => { told.push(`value ${line.getAttribute('aria-valuetext')}`); }).observe(line, { attributeFilter: ['aria-valuetext'] });
    });
    const told = (): Promise<string[]> => page.evaluate(() => (window as unknown as { told: string[] }).told.splice(0));
    await page.keyboard.press('4');
    await page.keyboard.press('Space');
    await expect(page.locator('.hp-live')).toHaveAttribute('aria-live', 'off');
    await expect.poll(async () => Number(await page.locator('.hp-player').getAttribute('data-step'))).toBeGreaterThan(3);
    expect(await told()).toEqual([]);
    await page.keyboard.press('Space');
    await expect(page.locator('.hp-live')).toHaveAttribute('aria-live', 'polite');
    const paused = await told();
    expect(paused.filter(s => s.startsWith('live'))).toHaveLength(1);
    expect(paused.filter(s => s.startsWith('value'))).toHaveLength(1);
    await page.keyboard.press('ArrowLeft');
    await expect.poll(async () => (await told()).filter(s => s.startsWith('live'))).toHaveLength(1);
  });

  test('the board is told: whose turn, the last action, the heroes\' health', async ({ page }) => {
    await open(page, '?constructed');
    await page.keyboard.press('Home');
    for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowRight');
    const board = page.getByRole('img', { name: /^Стол: / });
    await expect(board).toHaveAccessibleName(/^Стол: Ход 1 · Ваш ход · Вы сыграли: .+\. Вы: здоровье \d+.*\. Соперник: здоровье \d+/);
    await open(page, '?duos&en');
    await expect(page.locator('.hp-stage canvas')).toHaveAccessibleName(/^Board: .*Turn \d+ .*You: \d+ health/);
  });
});

/** The contrast of two colours of the player's own (custom properties of the root element); runs on the page. */
function contrastOf([one, other]: readonly [string, string]): number {
  const root = document.querySelector('.hp-player');
  const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  if (!root || !ctx) throw new Error('no player');
  const light = (name: string): number => {
    const probe = document.createElement('i');
    probe.style.color = `var(${name})`;
    root.append(probe);
    ctx.fillStyle = getComputedStyle(probe).color;
    probe.remove();
    ctx.fillRect(0, 0, 1, 1);
    const [r = 0, g = 0, b = 0] = [...ctx.getImageData(0, 0, 1, 1).data].map(v => v / 255).map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const [a, b] = [light(one), light(other)];
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

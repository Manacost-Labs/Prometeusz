import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import noGame, { watchNoGame } from './no-game.ts';

// One replay of each mode in Chromium, WebKit (Safari) and Firefox, every step shown: a shader that does not compile or
// link, or any other error in the console, fails (docs/player.md "Checks"). three.js reports a program only when it is
// first drawn, and the warm-up compiles more than these replays show (the first place's end frame), so every program is
// asked itself. The browsers are started here, so the usual run covers all three; `--browser firefox` runs that one
// alone. Skipped without the asset pack.

const pack = resolve(process.env['HP_ASSETS_DIR'] ?? 'D:\\Hearthpulse\\hs-assets', 'current.json');
const replays = { battlegrounds: 'battlegrounds-steps.web.hpr', duos: 'synthetic-duos.hpr', standard: 'synthetic-constructed.hpr' };
const card = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAADCAYAAAC56t6BAAAAFUlEQVR4nGOMspH7z8DAwMAEIlAYACklAbmtTgKaAAAAAElFTkSuQmCC', 'base64');
// Headless Chromium draws without the GPU by default, which turns the low quality on and the particles off.
const chromiumArgs = ['--mute-audio', ...(process.platform === 'darwin' ? ['--use-angle=metal'] : [])];

/** Whether a line of the console is a fault. three.js warns with the whole program log: Firefox names unread outputs in it. */
function isFault(type: string, text: string): boolean {
  if (type === 'error') return true;
  if (text.includes('THREE.WebGLProgram')) {
    return text.replace('THREE.WebGLProgram: Program Info Log:', '').split('\n')
      .some(line => line.trim() !== '' && !/WARNING: Output of vertex shader '\w+' not read by fragment shader/.test(line));
  }
  return /GL_INVALID|INVALID_(?:OPERATION|ENUM|VALUE)|shader error/i.test(text);
}

/** In the page, before its scripts: keeps every program linked; `shaderFaults()` gives the logs of those that failed. */
function watchPrograms(): void {
  const linked: [WebGL2RenderingContext, WebGLProgram, WebGLShader[]][] = [];
  const proto = WebGL2RenderingContext.prototype;
  // eslint-disable-next-line @typescript-eslint/unbound-method
  const link = proto.linkProgram;
  proto.linkProgram = function (program) {
    linked.push([this, program, this.getAttachedShaders(program) ?? []]);
    link.call(this, program);
  };
  Object.assign(window, {
    shaderFaults: () => ({
      programs: linked.length,
      faults: linked.filter(([gl, program]) => gl.isProgram(program) && gl.getProgramParameter(program, gl.LINK_STATUS) === false)
        .map(([gl, program, shaders]) => [gl.getProgramInfoLog(program), ...shaders.map(one => gl.getShaderInfoLog(one))].join('\n')),
    }),
  });
}

for (const name of ['chromium', 'webkit', 'firefox'] as const) {
  test(`${name}: no shader errors in Battlegrounds, Duos and Standard`, async ({ playwright, browserName, baseURL }) => {
    test.skip(!existsSync(pack), 'no asset pack (HP_ASSETS_DIR)');
    test.skip(browserName !== 'chromium' && browserName !== name, `--browser ${browserName}`);
    noGame();
    const browser = await playwright[name].launch(name === 'chromium' ? { args: chromiumArgs } : name === 'firefox' ? { firefoxUserPrefs: { 'media.volume_scale': '0.0' } } : {});
    try {
      for (const [mode, file] of Object.entries(replays)) {
        const page = await browser.newPage({ baseURL: baseURL ?? '', viewport: { width: 1280, height: 800 } });
        const stop = watchNoGame(page);
        const faults: string[] = [];
        page.on('console', m => { if (isFault(m.type(), m.text())) faults.push(`${m.type()}: ${m.text()}`); });
        page.on('pageerror', e => { faults.push(String(e)); });
        await page.addInitScript(watchPrograms);
        await page.route('https://cdn.hearthpulse.net/**', route => route.fulfill({ body: card, contentType: 'image/png' }));
        await page.route('https://api.hs-manacost.ru/**', route => route.fulfill({ json: {}, headers: { 'Access-Control-Allow-Origin': '*' } }));
        try {
          await page.goto(`/app.html?src=/fixtures/${file}&lang=ru`);
          await page.locator('.hp-player[data-state="ready"][data-step="0"]').waitFor({ timeout: 30_000 });
          const count = Number(await page.locator('.hp-timeline').getAttribute('aria-valuemax'));
          expect(count).toBeGreaterThan(1);
          for (let step = 1; step < count; step++) {
            await page.keyboard.press('ArrowRight');
            await page.locator(`.hp-player[data-state="ready"][data-step="${step}"]`).waitFor();
            // The step's animation starts: its first frames draw what only moves.
            await page.waitForTimeout(100);
          }
          const shaders = await page.evaluate(() =>
            (window as unknown as { shaderFaults(): { programs: number; faults: string[] } }).shaderFaults());
          expect(shaders.programs).toBeGreaterThan(10);
          faults.push(...shaders.faults);
        } finally {
          stop();
        }
        expect(faults, mode).toEqual([]);
        await page.close();
      }
    } finally {
      await browser.close();
    }
  });
}

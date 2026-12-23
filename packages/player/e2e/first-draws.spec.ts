import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import { replayText, type ReplayName } from '../goldens/replays.ts';
import noGame, { watchNoGame } from './no-game.ts';

// A step that shows an effect for the first time does not stop for the GPU's driver (docs/scene.md "First draws"): once
// a loaded replay rests, playing it to the end links no program and draws nothing on the canvas in a way (program,
// blending, vertex layout) that was not drawn there before. A material a new look brings is held to it as well, with
// nothing to list here. Also: no two programs of the same code. Skipped without the asset pack.

const pack = resolve(process.env['HP_ASSETS_DIR'] ?? 'D:\\Hearthpulse\\hs-assets', 'current.json');
const replays = { Battlegrounds: 'battlegrounds-steps.web.hpr', Duos: 'synthetic-duos.hpr', Standard: 'synthetic-constructed.hpr' };
/** The goldens' games of what the three above do not show (docs/goldens.md: each has a scene with it). */
const shown: Record<string, ReplayName> = {
  'the rope': 'standard-rope', 'the column of played cards': 'standard-history', 'signature cards': 'standard-signature',
  'the badges of a minion, a weapon, a power': 'standard-badges', 'an aura, a taunt in stealth': 'standard-marks',
  'the badges of Battlegrounds': 'battlegrounds-marks', 'golden hero powers': 'battlegrounds-golden-power', 'the portal and the teams': 'duos',
};
const games = [...Object.entries(replays).map(([name, file]) => ({ name, src: `/fixtures/${file}`, text: null })),
  ...Object.entries(shown).map(([name, replay]) => ({ name, src: '/goldens/replay.hpr', text: replayText({ replay }) }))];
const card = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAADCAYAAAC56t6BAAAAFUlEQVR4nGOMspH7z8DAwMAEIlAYACklAbmtTgKaAAAAAElFTkSuQmCC', 'base64');

interface Seen { looks: string[]; programs: string[] }

/** In the page, before its scripts: `seenDraws()` gives every program linked (its code) and every way a draw on the canvas was set up. */
function watchDraws(): void {
  const proto = WebGL2RenderingContext.prototype as unknown as Record<string, (...a: unknown[]) => unknown>;
  const code = new WeakMap<object, string>();
  const programs: string[] = [];
  const looks = new Set<string>();
  const layouts = new WeakMap<object, Map<number, string>>();
  const none = {};
  let program = '', blend = '', array: object = none, canvas = true, blends = false;
  const layout = (): Map<number, string> => {
    let l = layouts.get(array);
    if (!l) layouts.set(array, (l = new Map<number, string>()));
    return l;
  };
  const before = (name: string, look: (args: never) => void): void => {
    const own = proto[name];
    if (!own) throw new Error(name);
    proto[name] = function (this: unknown, ...a: unknown[]) {
      look(a as never);
      return own.apply(this, a);
    };
  };
  // three writes the material's name into the code; it makes no other program.
  before('shaderSource', ([shader, text]: [object, string]) => { code.set(shader, text.replace(/#define SHADER_NAME.*\n/g, '')); });
  before('attachShader', ([p, shader]: [object, object]) => { code.set(p, `${code.get(p) ?? ''}${code.get(shader) ?? ''}`); });
  before('linkProgram', ([p]: [object]) => { programs.push(code.get(p) ?? ''); });
  before('useProgram', ([p]: [object | null]) => { program = p ? code.get(p) ?? '' : ''; });
  before('blendFuncSeparate', (a: number[]) => { blend = a.join(); });
  before('blendFunc', (a: number[]) => { blend = a.join(); });
  before('enable', ([what]: [number]) => { if (what === 3042) blends = true; });
  before('disable', ([what]: [number]) => { if (what === 3042) blends = false; });
  before('bindFramebuffer', ([target, buffer]: [number, object | null]) => { if (target !== 36008) canvas = buffer === null; });
  before('bindVertexArray', ([a]: [object | null]) => { array = a ?? none; });
  before('vertexAttribPointer', ([i, size, type, normalized]: [number, number, number, boolean]) => {
    layout().set(i, `${String(i)}:${String(size)}x${String(type)}${String(normalized)}`);
  });
  for (const name of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) {
    before(name, () => { if (canvas) looks.add(`${blends ? blend : 'opaque'} | ${[...layout().values()].sort().join(' ')} | ${program}`); });
  }
  Object.assign(window, { seenDraws: () => ({ looks: [...looks], programs }) });
}

for (const { name, src, text } of games) {
  test(`${name}: a rested replay plays without a look the GPU has not drawn yet`, async ({ page }) => {
    test.skip(!existsSync(pack), 'no asset pack (HP_ASSETS_DIR)');
    noGame();
    const stop = watchNoGame(page);
    try {
      await page.addInitScript(watchDraws);
      await page.route('https://cdn.hearthpulse.net/**', route => route.fulfill({ body: card, contentType: 'image/png' }));
      await page.route('https://api.hs-manacost.ru/**', route => route.fulfill({ json: {}, headers: { 'Access-Control-Allow-Origin': '*' } }));
      if (text) await page.route(`**${src}`, route => route.fulfill({ body: text, contentType: 'text/plain; charset=utf-8' }));
      const seen = (): Promise<Seen> => page.evaluate(() => (window as unknown as { seenDraws(): Seen }).seenDraws());
      await page.goto(`/app.html?src=${src}&lang=ru`);
      await page.locator('.hp-player[data-state="ready"][data-step="0"]').waitFor({ timeout: 30_000 });
      // The first draws come a few a frame: over once none has come for two seconds.
      let rested = await seen();
      for (let count = 0; count !== rested.looks.length + rested.programs.length;) {
        count = rested.looks.length + rested.programs.length;
        await page.waitForTimeout(2000);
        rested = await seen();
      }
      const last = String(Number(await page.locator('.hp-timeline').getAttribute('aria-valuemax')) - 1);
      await page.keyboard.press('4');
      await page.keyboard.press('Space');
      await page.locator(`.hp-player[data-step="${last}"]`).waitFor({ timeout: 90_000 });
      await page.waitForTimeout(1000);
      const played = await seen();
      const named = (text: string): string => `${text.slice(0, 120)} … ${text.slice(-400)}`;
      expect(played.programs.slice(rested.programs.length).map(named)).toEqual([]);
      expect(played.looks.filter(one => !rested.looks.includes(one)).map(named)).toEqual([]);
      expect(played.programs.length).toBeGreaterThan(10);
      expect(new Set(played.programs).size).toBe(played.programs.length);
    } finally {
      stop();
    }
  });
}

// A phone held upright: the canvas cuts the empty sides of the 16:9 frame off (docs/scene.md "Portrait"). What stands
// on the table, and what flies over it, stays inside what is left; what is under a finger is what it was.
import { readFileSync } from 'node:fs';
import { parseReplay, type AnyReplay } from '@hearthpulse/hpr';
import { describe, expect, it } from 'vitest';
import { sceneAt } from '../src/choreo.ts';
import { stdLook } from '../src/constructed/standard.ts';
import { cardAt, outline, spotOf } from '../src/hit.ts';
import { ASPECT, project } from '../src/layout.ts';
import type { Obj, SceneState } from '../src/model.ts';
import { Playback } from '../src/playback.ts';
import { fit } from '../src/render/view.ts';
import { sceneSteps, StepScenes, type SceneSteps } from '../src/scene.ts';
import { discoverAt, HERO_ROW, heroOptionAt, VIDEO_H, VIDEO_W } from '../src/screens/layout.ts';
import { fixtureReplay } from './fixtures.ts';

/** The player's share (`PORTRAIT_SHARE`). */
const SHARE = 0.78;
const LEFT = (1 - SHARE) / 2;

function replay(file: string): AnyReplay {
  const r = parseReplay(readFileSync(new URL(`../../hpr/test/fixtures/${file}`, import.meta.url), 'utf8'));
  if (!r.ok) throw new Error(`${file}: ${r.error}`);
  return r.replay;
}

/** The left and right edges of what is seen, in shares of the 16:9 frame's width. */
function edges(o: Obj): [number, number] {
  const [l, , r] = outline(o, ASPECT, 1);
  return [l / ASPECT, r / ASPECT];
}

function inside(state: SceneState, where: string): void {
  for (const o of Object.values(state.objects)) {
    if (o.alpha < 0.3) continue;
    const [l, r] = edges(o);
    expect(l, `${where} ${o.key}`).toBeGreaterThanOrEqual(LEFT);
    expect(r, `${where} ${o.key}`).toBeLessThanOrEqual(1 - LEFT);
  }
}

describe('the frame in a canvas taller than 16:9', () => {
  it('fills the canvas, its sides cut off equally', () => {
    const vp = fit(786, 566, SHARE);
    expect(vp).toEqual({ x: -110, y: 0, w: 1006, h: 566 });
  });

  it('never cuts more than the share allows, and a wide canvas nothing', () => {
    const tall = fit(780, 1600, SHARE);
    expect(tall.w).toBe(1000);
    expect(tall.y).toBeGreaterThan(0);
    for (const [w, h] of [[1600, 900], [2000, 900], [734, 230]] as const) expect(fit(w, h, SHARE)).toEqual(fit(w, h));
  });
});

describe('everything on the table stays on screen', () => {
  for (const file of ['battlegrounds-5th.web.hpr', 'battlegrounds-steps.web.hpr', 'duos-partner.web.hpr', 'synthetic-duos.hpr',
    'constructed-win.web.hpr', 'synthetic-constructed.hpr']) {
    it(file, () => {
      const game = replay(file);
      const steps = sceneSteps(game, undefined, game.kind === 'constructed' ? stdLook({}) : undefined);
      steps.setVisible(SHARE);
      for (let i = 0; i < steps.count; i++) {
        inside(steps.snapshot(i), `step ${String(i)}`);
        const tl = steps.timeline(i);
        for (let t = 0; t < tl.duration; t += 100) inside(sceneAt(tl, t), `step ${String(i)} at ${String(t)}`);
      }
    });
  }

  it('a Discover of up to five cards and four offered heroes', () => {
    for (let n = 1; n <= 5; n++) {
      const xs = Array.from({ length: n }, (_, i) => project(discoverAt(i, n, SHARE), VIDEO_W, VIDEO_H)[0]);
      expect((xs[0] as number) - 156, String(n)).toBeGreaterThanOrEqual(LEFT * VIDEO_W);
      expect((xs[n - 1] as number) + 156, String(n)).toBeLessThanOrEqual((1 - LEFT) * VIDEO_W);
      // A card is 285 px wide: none lies over its neighbour.
      for (let i = 1; i < n; i++) expect((xs[i] as number) - (xs[i - 1] as number)).toBeGreaterThan(285);
      // Up to four stand where the game has them.
      if (n < 5) expect(discoverAt(0, n, SHARE)).toEqual(discoverAt(0, n));
    }
    const [first] = project(heroOptionAt(0, 4), VIDEO_W, VIDEO_H);
    expect(first - HERO_ROW.step / 2).toBeGreaterThanOrEqual(LEFT * VIDEO_W);
  });
});

describe('a canvas that turns with the phone', () => {
  const states = (steps: SceneSteps): SceneState[] => Array.from({ length: steps.count }, (_, i) => steps.snapshot(i));

  it('the table is the one of a wide canvas again after a turn and back', () => {
    const game = fixtureReplay('battlegrounds-steps');
    const steps = new StepScenes(game);
    const wide = structuredClone(states(steps));
    expect(steps.setVisible(1)).toBe(false);
    expect(steps.setVisible(SHARE)).toBe(true);
    expect(steps.setVisible(SHARE)).toBe(false);
    expect(steps.setVisible(1)).toBe(true);
    expect(states(steps)).toEqual(wide);
  });

  it('a still step shows its new table at once, a playing one goes on and ends on it', async () => {
    const steps = new StepScenes(fixtureReplay('battlegrounds-steps'));
    let now = 0;
    const playback = new Playback(steps, false, () => now);
    await playback.show(4, false, 1);
    steps.setVisible(SHARE);
    playback.relayout();
    expect(playback.state).toBe(steps.snapshot(4));

    const shown = playback.show(5, true, 1);
    now = 50;
    playback.tick(now);
    steps.setVisible(1);
    playback.relayout();
    expect(playback.animating).toBe(true);
    playback.finish();
    await shown;
    expect(playback.state).toBe(steps.snapshot(5));
  });
});

describe('the card under a finger (AC: the same objects as before)', () => {
  it('every card answers at its own middle, in both canvases', () => {
    const steps = new StepScenes(fixtureReplay('battlegrounds-5th'));
    const ratio = 2;
    const whole = { ...fit(393 * ratio, 221 * ratio), ratio };
    const cut = { ...fit(393 * ratio, 283 * ratio, SHARE), ratio };
    let seen = 0;
    for (let i = 0; i < steps.count; i++) {
      const objects = Object.values(steps.snapshot(i).objects);
      for (const o of objects.filter((one) => one.cardId !== '' && one.kind !== 'button' && one.kind !== 'screen')) {
        const [a, b] = [whole, cut].map((frame) => {
          const s = spotOf(o, frame, (id) => id);
          // A hand card's lower half is under the canvas's edge.
          return cardAt(objects, s.left + s.width / 2, s.top + Math.min(s.height, 40) / 2, frame, (id) => id);
        });
        if (o.kind !== 'hand') expect(b?.cardId, `${String(i)} ${o.key}`).toBe(a?.cardId);
        expect(b, `${String(i)} ${o.key}`).not.toBeNull();
        if (a && b && a.kind === b.kind && a.cardId === b.cardId) expect(b.width / a.width).toBeCloseTo(283 / 221, 1);
        seen++;
      }
    }
    expect(seen).toBeGreaterThan(100);
  });
});

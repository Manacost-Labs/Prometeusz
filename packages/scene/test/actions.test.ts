import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { sceneAt } from '../src/choreo.ts';
import { createActor, type ActorContext } from '../src/render/actors.ts';
import type { Kit } from '../src/render/kit.ts';
import { Digits } from '../src/render/numbers.ts';
import { StepScenes } from '../src/scene.ts';
import { CLIENT } from '../src/timings.ts';
import { synthetic } from './fixtures.ts';

// P4h: the steps' own looks by the recording and the client's data (items 5-7, 9).

/** A combat: our 2/1 attacks their 2/1, both die; their hero is at 10. */
const combat = synthetic([
  'E 1 L PLAY 0 TB_BaconShop_HERO_01 HERO HEALTH=30', 'T 1 10', 'E 3 L PLAY 1 BG28_300 MINION ATK=2 HEALTH=1 TECH_LEVEL=1',
  'F 1 20', 'E 10 O PLAY 0 BG36_HERO_101 HERO HEALTH=30', 'E 12 O PLAY 1 BG31_330 MINION ATK=2 HEALTH=1 TECH_LEVEL=1',
  'M ATTACK 3 12', 'V 3 DAMAGE 2', 'V 12 DAMAGE 1', 'M DEATHS -', 'Y 3', 'Y 12', 'f TIE 0 0', 'X 10', 'T 2 60',
]);

describe('the attacking minion\'s red outline (QA P4f: recording 841-880, 1058-1061)', () => {
  const steps = new StepScenes(combat, undefined, false);
  const i = combat.steps.findIndex((s) => s.frame.kind === 'Attack');
  const tl = steps.timeline(i);

  it('on from the rise to the impact, then gone; never on the defender; off in the snapshots', () => {
    const at = (t: number, key: string): number => sceneAt(tl, t).objects[key]?.outline ?? 0;
    expect(tl.impact).toBe(CLIENT.attackBirth + CLIENT.moveToTarget);
    expect(at(0, 'c3')).toBe(1);
    expect(at((tl.impact ?? 0) - 1, 'c3')).toBe(1);
    expect(at(tl.impact ?? 0, 'c3')).toBe(0);
    expect(at(100, 'c12')).toBe(0);
    for (let k = 0; k < steps.count; k++) for (const o of Object.values(steps.snapshot(k).objects)) expect(o.outline).toBe(0);
  });

  it('a hero that hits gets none', () => {
    const hero = synthetic([
      'E 1 L PLAY 0 TB_BaconShop_HERO_01 HERO HEALTH=30 ATK=3', 'T 1 10', 'F 1 20', 'E 10 O PLAY 0 BG36_HERO_101 HERO HEALTH=30',
      'M ATTACK 1 10', 'V 10 DAMAGE 3', 'f WIN 0 3', 'X 10', 'T 2 60',
    ]);
    const s = new StepScenes(hero, undefined, false);
    const k = hero.steps.findIndex((st) => st.frame.kind === 'Attack');
    expect(s.timeline(k).tracks.some((tr) => tr.prop === 'outline')).toBe(false);
  });

  it('the minion draws the band while it is outlined, under its card', () => {
    const tex = new THREE.Texture();
    const kit: Kit = { boards: { tavern: [], combat: [] }, templates: { minion: { parts: [], anchors: {} } }, ensure: () => Promise.resolve() };
    const ctx: ActorContext = {
      kit, tex: () => tex, digits: new Digits({ lineHeight: 80, base: 64, scaleW: 64, scaleH: 64, glyphs: new Map() }, tex),
      lang: 'en', partnerWord: '', art: () => tex, render: () => tex, image: () => null, goldenOf: (id) => id,
    };
    const a = createActor('minion', ctx);
    const o = steps.snapshot(i - 1).objects.c3;
    if (!o) throw new Error('c3');
    const band = (): THREE.Mesh | undefined => a.root.children.flatMap((c) => c.children).find((m): m is THREE.Mesh => m instanceof THREE.Mesh && m.renderOrder === 2_999_000);
    a.apply(o);
    expect(band()).toBeUndefined();
    a.apply({ ...o, outline: 1 });
    expect(band()?.visible).toBe(true);
    expect(band()?.position.y).toBeLessThan(0.011);
    a.apply({ ...o, outline: 0 });
    expect(band()?.visible).toBe(false);
  });
});

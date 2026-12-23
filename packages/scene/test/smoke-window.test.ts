// The Fatigue card's smoke through its window: the client draws its particles into a texture alone, the plane over the
// hero shows it by `Custom/FX/FX_SneakySmoke`. A pack without that formula has the puffs over the table, as before.
import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { EffectDef } from '../src/fx/def.ts';
import { renderToTexture, Offscreen, surfaceShare, windowed, type RenderToTextureDef } from '../src/fx/offscreen.ts';
import { particleMaterial } from '../src/fx/materials.ts';
import type { EffectData } from '../src/fx/types.ts';
import { ParticleWorld } from '../src/fx/world.ts';
import { readFormulas } from '../src/render/formulas.ts';
import { makeMaterial } from '../src/render/materials.ts';
import { packFile } from './pack-data.ts';

const SMOKE = 'Custom/FX/FX_SneakySmoke', KEY = 'std.fatigue.death';
const withFormula = (): void => { readFormulas({ shaders: { [SMOKE]: { formula: { vertex: [], fragment: [] } } } }); };
const flat = (code: string): string => code.replace(/\s+/g, ' ');

afterEach(() => { readFormulas(null); });

describe('the smoke of the Fatigue card', () => {
  it('thin smoke has `_Color`, thick `_SecondColor`: the red of what was drawn says which', () => {
    withFormula();
    // `GenFX_SneakySmokeRenderPlane`.
    const m = makeMaterial({ name: 'plane', shader: SMOKE, queue: -1, tex: {}, floats: { _Intensity: 1 }, colors: { _Color: [0.176, 0.157, 0.176, 1], _SecondColor: [0.039, 0, 0.078, 0.502] } }, () => new THREE.Texture());
    expect((m.uniforms.tint?.value as THREE.Vector4).toArray()).toEqual([0.176, 0.157, 0.176, 1]);
    expect((m.uniforms.second?.value as THREE.Vector4).toArray()).toEqual([0.039, 0, 0.078, 0.502]);
    expect(flat(m.fragmentShader)).toContain('m = texture2D(map, vUv).r * vCol.a * tint.a; gl_FragColor = vec4(clamp(mix(tint.rgb, second.rgb, m) * inten, 0.0, 1.0), clamp(m * inten, 0.0, 1.0) * uFade)');
    expect([m.blendSrc, m.blendDst, m.depthWrite]).toEqual([THREE.SrcAlphaFactor, THREE.OneMinusSrcAlphaFactor, false]);
  });

  it('only a pack with the formula has the window', () => {
    expect(windowed(KEY)).toBe(false);
    withFormula();
    expect([windowed(KEY), windowed('hero.death')]).toEqual([true, false]);
  });

  it('a particle in the window is capped by the window\'s height, not by its depth', () => {
    const { vertexShader } = particleMaterial(null, null, { mode: 0, align: 0, maxSize: 0.5 });
    expect(vertexShader).toContain('projectionMatrix[3][3] == 1.0 ? 1.0 : depth');
    // Half of 5.96 of the window's height.
    const p = new THREE.OrthographicCamera(-3.29, 3.29, 2.98, -2.98, -1.31, 0.5).projectionMatrix.elements;
    expect(p[15]).toBe(1);
    expect((0.5 * 2) / p[5]).toBeCloseTo(2.98);
    expect(new THREE.PerspectiveCamera(40, 1, 1, 10).projectionMatrix.elements[15]).toBe(0);
  });

  const effect = (packFile('particles.json') as { effects: Record<string, EffectData> } | null)?.effects[KEY];
  it.runIf(effect)('the pack\'s effect: its three systems drawn into the texture by their own materials, the soul spiral too', () => {
    const e = effect as EffectData;
    expect(new EffectDef(KEY, e, () => null).drawn).toEqual([true, true, false]);
    withFormula();
    const def = new EffectDef(KEY, e, () => null);
    expect([def.window, def.drawn]).toEqual([true, [true, true, true]]);
    expect(def.data).toBe(e);
    const world = new ParticleWorld({ texture: () => null, geometry: () => null });
    world.warm([def]);
    const box = world.windowOf(def);
    // They hang in the window's group, hidden from the table but while the programs are compiled.
    expect([box.children.length, world.group.children, box.visible]).toEqual([3, [box], false]);
    world.showAll(true);
    expect(box.visible).toBe(true);
    world.showAll(false);
    expect(box.visible).toBe(false);
    const rtt = renderToTexture((e as { behaviours?: unknown }).behaviours, Infinity) as RenderToTextureDef;
    expect([rtt.width, rtt.height, rtt.near, rtt.far, rtt.resolution, rtt.clear]).toEqual([6.58, 5.96, -1.31, 0.5, 256, [0, 0, 0, 0]]);
    expect(surfaceShare(rtt, 2.9)).toBe(1);
    const off = new Offscreen(rtt);
    const seen: boolean[] = [];
    const renderer = {
      getRenderTarget: () => null, setRenderTarget: () => undefined, getClearColor: (c: THREE.Color) => c, getClearAlpha: () => 1,
      setClearColor: () => undefined, clear: () => undefined, render: (s: THREE.Scene) => { s.traverseVisible((o) => { seen.push(o === box); }); },
    } as unknown as THREE.WebGLRenderer;
    off.render(renderer, box);
    expect(seen).toContain(true);
    expect(world.group.children).toEqual([]);
    off.dispose();
    world.dispose();
  });
});

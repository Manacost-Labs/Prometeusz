// The table behind an end screen: taken once, blurred small, shown again while it stands still (render/behind.ts).
import { beforeEach, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { Behind } from '../src/render/behind.ts';

describe('the table behind an end screen', () => {
  let calls: string[] = [];
  let target: THREE.WebGLRenderTarget | null = null;
  const renderer = {
    getPixelRatio: () => 2,
    getRenderTarget: () => target,
    setRenderTarget: (t: THREE.WebGLRenderTarget | null) => { target = t; },
    copyFramebufferToTexture: (t: THREE.Texture, at: THREE.Vector2) => {
      const { width, height } = t.image as { width: number; height: number };
      calls.push(`copy ${[at.x, at.y, width, height].join(' ')}`);
    },
    setViewport: (...a: number[]) => calls.push(`viewport ${a.join(' ')}`),
    setScissor: (...a: number[]) => calls.push(`scissor ${a.join(' ')}`),
    render: () => calls.push(target ? `render ${target.width}x${target.height}` : 'render'),
  } as unknown as THREE.WebGLRenderer;
  const uniform = (b: Behind, name: string): unknown => (b as unknown as { show: THREE.ShaderMaterial }).show.uniforms[name]?.value;
  beforeEach(() => { calls = []; target = null; });

  it('one copy and three small draws make the picture; showing it again is one draw', () => {
    const b = new Behind();
    b.size({ x: 0, y: 20, w: 1600, h: 900 }, 1600, 940);
    expect(b.ready).toBe(false);
    b.take(renderer, 1, true);
    expect(calls).toEqual(['copy 0 20 1600 900', 'render 640x360', 'render 640x360', 'render 640x360']);
    expect([b.ready, target, uniform(b, 'blurred')]).toEqual([true, null, 1]);
    calls = [];
    b.apply(renderer, 0.5);
    expect(calls).toEqual(['viewport 0 10 800 450', 'scissor 0 10 800 450', 'render']);
    expect(uniform(b, 'amount')).toBe(0.5);
    b.dispose();
  });

  it('low quality only loses its colour: no small picture, no blur', () => {
    const b = new Behind();
    b.size({ x: 0, y: 0, w: 1000, h: 562 }, 1000, 562);
    b.take(renderer, 1, false);
    expect(calls).toEqual(['copy 0 0 1000 562']);
    expect(uniform(b, 'blurred')).toBe(0);
    b.dispose();
  });

  it('another size of the canvas and the end of the screen need a new picture; the same size keeps it', () => {
    const b = new Behind();
    const vp = { x: -100, y: 0, w: 1000, h: 562 };
    b.size(vp, 800, 562);
    b.take(renderer, 1, true);
    expect(calls[0]).toBe('copy 0 0 800 562');
    b.size(vp, 800, 562);
    expect(b.ready).toBe(true);
    b.size({ ...vp, x: 0 }, 1000, 562);
    expect(b.ready).toBe(false);
    b.take(renderer, 1, true);
    b.release();
    expect(b.ready).toBe(false);
    b.dispose();
  });
});

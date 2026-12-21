// The pass that smooths a frame's edges on a canvas without MSAA (render/edges.ts).
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { Edges } from '../src/render/edges.ts';

describe('the edges pass', () => {
  const calls: string[] = [];
  const renderer = {
    getPixelRatio: () => 2,
    copyFramebufferToTexture: (t: THREE.Texture, at: THREE.Vector2) => {
      const { width, height } = t.image as { width: number; height: number };
      calls.push(`copy ${[at.x, at.y, width, height].join(' ')}`);
    },
    setViewport: (...a: number[]) => calls.push(`viewport ${a.join(' ')}`),
    setScissor: (...a: number[]) => calls.push(`scissor ${a.join(' ')}`),
    render: () => calls.push('render'),
  } as unknown as THREE.WebGLRenderer;

  it('copies the frame and draws it back in place; the sides a tall canvas cuts off are not copied', () => {
    const edges = new Edges();
    edges.apply(renderer);
    expect(calls).toEqual([]);
    edges.size({ x: 0, y: 20, w: 1600, h: 900 }, 1600, 940);
    edges.apply(renderer);
    expect(calls.splice(0)).toEqual(['copy 0 20 1600 900', 'viewport 0 10 800 450', 'scissor 0 10 800 450', 'render']);
    edges.size({ x: -100, y: 0, w: 1000, h: 562 }, 800, 562);
    edges.apply(renderer);
    expect(calls.splice(0)[0]).toBe('copy 0 0 800 562');
    edges.dispose();
  });
});

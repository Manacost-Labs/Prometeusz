import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { TableLight } from '../src/render/lighting.ts';
import { makeMaterial, shared, type MatDef } from '../src/render/materials.ts';
import {
  anisotropy, applyAnisotropyQuality, detectRenderer, isLowQuality, isSoftwareRenderer, LOW_MAX_PIXELS,
  LOW_FINE_MAX_RATIO, LOW_FINE_PIXELS, LOW_MIN_WIDTH, lowRenderRatio, renderRatio, setAnisotropy,
} from '../src/render/quality.ts';
import { emptyState } from '../src/snapshot.ts';
import { StepScenes } from '../src/scene.ts';
import { fixtureReplay } from './fixtures.ts';

describe('low-quality rendering tier', () => {
  it('detects software renderers and leaves hardware GPUs alone', () => {
    expect(isSoftwareRenderer('ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)')).toBe(true);
    expect(isSoftwareRenderer('Google SwiftShader')).toBe(true);
    expect(isSoftwareRenderer('llvmpipe (LLVM 15.0.7, 256 bits)')).toBe(true);
    expect(isSoftwareRenderer('Microsoft Basic Render Driver')).toBe(true);
    expect(isSoftwareRenderer('ANGLE (NVIDIA, NVIDIA GeForce RTX 4070 Direct3D11 vs_5_0 ps_5_0)')).toBe(false);
    expect(isSoftwareRenderer('Apple GPU')).toBe(false);
    expect(isSoftwareRenderer('Adreno (TM) 740')).toBe(false);
  });

  it('reads UNMASKED_RENDERER_WEBGL when available, falling back to RENDERER', () => {
    const withExt = {
      RENDERER: 0x1f01,
      getExtension: (name: string) => (name === 'WEBGL_debug_renderer_info' ? { UNMASKED_RENDERER_WEBGL: 0x9246 } : null),
      getParameter: (p: number) => (p === 0x9246 ? 'Google SwiftShader' : 'WebKit WebGL'),
    };
    expect(detectRenderer(withExt)).toBe('Google SwiftShader');

    const fallback = {
      RENDERER: 0x1f01,
      getExtension: () => null,
      getParameter: (p: number) => (p === 0x1f01 ? 'WebGL 2.0 (SwiftShader)' : ''),
    };
    expect(detectRenderer(fallback)).toBe('WebGL 2.0 (SwiftShader)');
  });

  it('asks for no extension where RENDERER names the GPU: Firefox warns about it', () => {
    const asked: string[] = [];
    const firefox = {
      RENDERER: 0x1f01,
      getExtension: (name: string) => { asked.push(name); return { UNMASKED_RENDERER_WEBGL: 0x9246 }; },
      getParameter: () => 'Apple M1, or similar',
    };
    expect(detectRenderer(firefox)).toBe('Apple M1, or similar');
    expect(asked).toEqual([]);
  });

  it('activates low quality explicitly or automatically on software renderers', () => {
    expect(isLowQuality('low', false)).toBe(true);
    expect(isLowQuality('auto', true)).toBe(true);
    expect(isLowQuality('auto', false)).toBe(false);
    expect(isLowQuality('high', true)).toBe(false);
  });

  it('lowers resolution on large screens while keeping phone card text legible', () => {
    // 1366x768 board (~1130x635): no 1.5x supersampling, stays within LOW_MAX_PIXELS
    const desktop = lowRenderRatio(1130, 635, 1);
    expect(desktop).toBeLessThan(1);
    expect(1130 * 635 * desktop * desktop).toBeLessThanOrEqual(LOW_MAX_PIXELS + 1);

    // 1920x1080 board: bounded by LOW_MIN_RATIO so stat digits never turn unreadable
    expect(lowRenderRatio(1680, 945, 1)).toBeGreaterThanOrEqual(0.65);
    expect(lowRenderRatio(1680, 945, 1)).toBeLessThan(0.8);

    // iPhone 15 portrait board (393x221, DPR 3): keeps at least LOW_MIN_WIDTH pixels across
    const phone = lowRenderRatio(393, 221, 3);
    expect(393 * phone).toBeGreaterThanOrEqual(LOW_MIN_WIDTH - 2);
    expect(phone).toBeLessThanOrEqual(LOW_FINE_MAX_RATIO);
    // The larger portrait board and a phone on its side: the same pixels; a 2x phone and a PC's embed as before.
    for (const [cw, ch] of [[393, 283], [610, 343]] as const) {
      const r = lowRenderRatio(cw, ch, 3);
      expect(cw * ch * r * r).toBeGreaterThan(LOW_FINE_PIXELS * 0.98);
      expect(cw * ch * r * r).toBeLessThanOrEqual(LOW_FINE_PIXELS + 1);
    }
    expect(lowRenderRatio(393, 283, 2)).toBeCloseTo(LOW_MIN_WIDTH / 393, 5);
    expect(lowRenderRatio(600, 338, 2)).toBe(1);

    // renderRatio dispatches by quality tier while keeping legacy defaults
    expect(renderRatio(1130, 635, 1, false, 'low')).toBe(desktop);
    expect(renderRatio(1130, 635, 1, false, 'high')).toBe(1.5);
    expect(renderRatio(1130, 635, 1, false, 'auto')).toBe(1.5);
  });

  it('drops anisotropy to 1 in low quality and restores GPU max when leaving it', () => {
    setAnisotropy(16, true);
    expect(anisotropy()).toBe(1);
    expect(applyAnisotropyQuality(false)).toBe(8);
    expect(anisotropy()).toBe(8);
    expect(applyAnisotropyQuality(true)).toBe(1);
  });

  it('disables projected table shadows in low quality even when lighting is full', () => {
    const light = new TableLight(false, {});
    const steps = new StepScenes(fixtureReplay('battlegrounds-steps'));
    const state = emptyState();
    state.board = 'tavern';
    for (let i = 0; i < steps.count; i++) {
      const found = Object.values(steps.snapshot(i).objects).find((o) => o.kind === 'minion');
      if (found) {
        state.objects[found.key] = found;
        break;
      }
    }
    light.update(state, null, 'full', false);
    expect(light.full).toBe(true);
    expect(light.mesh.visible).toBe(true);

    light.update(state, null, 'full', true);
    expect(light.full).toBe(false);
    expect(light.mesh.visible).toBe(false);
    expect(light.mesh.geometry.instanceCount).toBe(0);
    light.mesh.material.dispose();
    light.mesh.geometry.dispose();
  });

  it('binds shared.simple to materials for shader-side simplification without recompilation', () => {
    const tex = new THREE.Texture();
    const def: MatDef = {
      name: 'GoldenCard', shader: 'Custom/Card/UnlitTextureReflection', queue: 2000,
      tex: {
        _MainTex: { url: 'a', scale: [1, 1], offset: [0, 0], clamp: [true, true] },
        _SpecTex: { url: 'b', scale: [1, 1], offset: [0, 0], clamp: [true, true] },
        _ReflTex: { url: 'c', scale: [1, 1], offset: [0, 0], clamp: [false, false] },
      },
      floats: {}, colors: {},
    };
    const mat = makeMaterial(def, () => tex);
    expect(mat.uniforms.uSimple).toBe(shared.simple);
    expect(mat.fragmentShader).toContain('uSimple');
    mat.dispose();
  });
});

// The large card of a play comes and goes as one picture (render/overlays.ts `layered`): no layer of it through another.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { sceneAt } from '../src/choreo.ts';
import { CN_KEYS } from '../src/constructed/snapshot.ts';
import { CN_MS } from '../src/constructed/times.ts';
import { Crossfade } from '../src/render/overlays.ts';
import { game } from './cn-game.ts';
import { packFile } from './pack-data.ts';

describe('the large card that fades', () => {
  // The opponent's: a spell of ours goes in its own glow (`cn-one-card.test.ts`).
  const { tl } = game(['S MAIN_READY', 'E 30 O HAND 1 - - ORIGIN=start', 'T 2 O 10', 'S MAIN_READY', 'B', 'X 30', 'E 40 O PLAY 0 SPELL_1 SPELL COST=1', 'P 40 1', 'V 1 DAMAGE 3', 'E 40 O GRAVEYARD 0 SPELL_1 SPELL COST=1']).at('Play');
  const alpha = (t: number): number => sceneAt(tl, t).objects[CN_KEYS.played]?.alpha ?? 0;
  const times = Array.from({ length: Math.ceil(tl.duration / 10) }, (_, i) => i * 10);

  it('is drawn as one picture whenever it is neither whole nor gone, and nothing else is', () => {
    const half = times.filter((t) => alpha(t) > 0.001 && alpha(t) < 0.999);
    expect(half.length).toBeGreaterThanOrEqual(CN_MS.shownOut / 10 - 1);
    for (const t of times) expect(Crossfade.fading(sceneAt(tl, t))?.key, String(t)).toBe(half.includes(t) ? CN_KEYS.played : undefined);
  });

  it('the table without the card is copied and lies over the frame with the whole card at the rest', () => {
    const calls: string[] = [];
    const fade = new Crossfade();
    const quad = (fade as unknown as { material: THREE.MeshBasicMaterial }).material;
    const renderer = {
      copyFramebufferToTexture: () => calls.push('copy'), clear: () => calls.push('clear'),
      render: () => calls.push(`over ${quad.opacity.toFixed(2)}`),
    } as unknown as THREE.WebGLRenderer;
    fade.size(160, 90, { x: 0, y: 0, w: 320, h: 180 });
    fade.kept = true;
    fade.layered(renderer, 0.3, (card) => calls.push(card ? 'with' : 'without'));
    expect(calls).toEqual(['without', 'copy', 'clear', 'with', 'over 0.70']);
    // The texture held a turn's frame: it does not any more.
    expect(fade.kept).toBe(false);
    fade.dispose();
  });

  interface Shader { passes: { name: string; blend: { src: string; dst: string }; zWrite: boolean }[] }
  const shaders = (packFile('shaders.json') as { shaders: Record<string, Shader> } | null)?.shaders;
  it.runIf(shaders)('the client\'s shaders of a card\'s face have no opacity: they write over what is under them', () => {
    for (const name of ['Hero/Diffuse/DiffuseColor', 'Custom/Card/Unlit_Portrait', 'Custom/Card/Unlit_2Texture2uv', 'Hero/Unlit/Unlit_Texture']) {
      const face = shaders?.[name]?.passes[0];
      expect(face, name).toMatchObject({ blend: { src: 'One', dst: 'Zero' }, zWrite: true });
    }
  });
});

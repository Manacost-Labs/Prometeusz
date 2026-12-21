import { describe, expect, it } from 'vitest';
import type { CnFrame } from '@hearthpulse/hpr';
import { Builder, sceneAt, type Timeline } from '../src/choreo.ts';
import { animateSpellEffect, effectVisual, spellEffect } from '../src/constructed/play-effects.ts';
import { blank, emptyState } from '../src/snapshot.ts';
import type { SceneState } from '../src/model.ts';

function frameOf(cardId: string, target?: number): CnFrame {
  return {
    kind: 'Play', by: 'L', actor: { type: 'SPELL', cardId }, ...(target && { target: { id: target } }),
  } as CnFrame;
}

describe('Constructed play effects', () => {
  it('distinguishes the most frequent spells by card ID and only shows the pulse during the play', () => {
    const cases = [['CATA_585', 'torch'], ['TIME_750', 'strike'], ['BT_753', 'burn']] as const;
    for (const [id, visual] of cases) {
      const frame = frameOf(id);
      const effect = spellEffect(frame);
      if (!effect) throw new Error(`missing effect for ${id}`);
      expect(effectVisual(effect)).toBe(visual);
      const prev = emptyState();
      const next: SceneState = { ...prev, objects: { [effect.key]: effect } };
      const b = new Builder(prev, next);
      animateSpellEffect(b, frame, 300);
      const tl: Timeline = { kind: 'Play', prev, next, tracks: b.tracks, impact: 300, duration: 900, carry: [] };
      expect(sceneAt(tl, 299).objects[effect.key]?.alpha ?? 0).toBe(0);
      expect(sceneAt(tl, 360).objects[effect.key]?.alpha).toBeGreaterThan(0.7);
      expect(sceneAt(tl, 899).objects[effect.key]).toEqual(effect);
    }
    expect(spellEffect(frameOf('UNKNOWN'))).toBeNull();
  });

  it('uses the recorded target even if the spell removed it', () => {
    const frame = frameOf('CATA_585', 14);
    const effect = spellEffect(frame);
    if (!effect) throw new Error('missing effect for Torch');
    const prev = { ...emptyState(), objects: { c14: blank('c14', 'minion', [2, 0, 3], 1) } };
    const b = new Builder(prev, { ...prev, objects: { [effect.key]: effect } });
    animateSpellEffect(b, frame, 100);
    expect(b.tracks.find(track => track.prop === 'x')?.to).toBe(2);
    expect(b.tracks.find(track => track.prop === 'z')?.to).toBe(3);
  });
});

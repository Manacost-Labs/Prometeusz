// A dying minion's look (`Card_Play_Ally_Death`, `AllyInPlay_Death` of 37.2.2; row 19).
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { actorFx, makeMaterial, type ActorFx, type MatDef } from '../src/render/materials.ts';

const def = (shader: string): MatDef => ({ name: 'm', shader, queue: -1, tex: {}, floats: {}, colors: {} });
const get = (): THREE.Texture => new THREE.Texture();
const minion = (): ActorFx => ({ ...actorFx(), dying: { value: 0 } });
const PORTRAIT = 'Custom/Card/Unlit_Desaturate_2Texture2uv';
const GEM = 'Hero/Diffuse/DiffuseAlphaMaskScroller';

describe('a dying minion', () => {
  it("takes its picture to the client's grey: 0.3 * 1.076 * (r + g + b) in 0.824, no longer to a black one", () => {
    const fx = minion();
    const m = makeMaterial(def(PORTRAIT), get, fx, true);
    expect(m.uniforms.uDying).toBe(fx.dying);
    expect(m.fragmentShader).toContain('0.3 * mix(1.268657, 1.076349, uDying) * (t.r + t.g + t.b)');
    expect(m.fragmentShader).toContain('mix(0.992157, 0.823529, uDying)');
    // The last thing the program does, and only while it dies.
    expect(m.fragmentShader.lastIndexOf('gl_FragColor')).toBe(m.fragmentShader.indexOf('gl_FragColor.rgb = mix(t'));
    expect(m.fragmentShader).toContain('if (uDying > 0.0)');
  });

  it('darkens its gems by the clip, and leaves the stone of its frame', () => {
    expect(makeMaterial(def(GEM), get, minion()).fragmentShader).toContain('gl_FragColor.rgb *= mix(1.0, 0.64, uDying);');
    expect(makeMaterial(def('Custom/Card/Diffuse'), get, minion()).fragmentShader).not.toContain('uDying');
  });

  it('is another program for a minion that can die so alone: the rest keep theirs', () => {
    for (const portrait of [true, false]) expect(makeMaterial(def(portrait ? PORTRAIT : GEM), get, actorFx(), portrait).fragmentShader).not.toContain('uDying');
  });
});

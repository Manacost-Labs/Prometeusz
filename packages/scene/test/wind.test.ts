import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { makeMaterial } from '../src/render/materials.ts';
import { curlAt } from '../src/render/wind.ts';

describe('windfury\'s curls', () => {
  it('move and brighten as `FX_WindFuryCurlsIdle` and `…Idle2` do', () => {
    expect(curlAt('WindCurl3', 0)).toEqual({ scroll: -1.7, color: 0.690196, height: 0.5 });
    expect(curlAt('WindCurl3', 1.3).scroll).toBeCloseTo((-1.7 + 1.33) / 2, 3);
    expect(curlAt('WindCurl3', 2.6 + 1.3).scroll).toBeCloseTo(curlAt('WindCurl3', 1.3).scroll, 6);
    expect(curlAt('WindCurl3', 2.59).color).toBeCloseTo(0.721569, 6);
    // The second one starts still and speeds up.
    expect(curlAt('WindCurl3b', 0.1).scroll).toBeCloseTo(1.26, 1);
    expect(curlAt('WindCurl3b', 2.999).scroll).toBeCloseTo(-3.44, 1);
    expect(curlAt('WindCurl3b', 2.6).color).toBeCloseTo(0.392157, 6);
  });

  it('are told apart by their mesh: both have the material FX_Wind1', () => {
    const def = { name: 'FX_Wind1', shader: 'Hero/Additive/AdditiveFresnelScroll', queue: -1, tex: {}, floats: { _UScroll: 0.4, _Intensity: 2 }, colors: { _Color: [1, 1, 1, 1] } };
    const drawnOn = (path: string, time = 5.2): THREE.ShaderMaterial => {
      const mat = makeMaterial(def, () => new THREE.Texture());
      mat.uniforms.time = { value: time };
      const mesh = new THREE.Mesh(new THREE.BufferGeometry(), mat);
      mesh.name = path;
      mat.onBeforeRender(null as never, null as never, null as never, mesh.geometry, mesh, null as never);
      return mat;
    };
    expect(drawnOn('A/WindCurlsRoot1/WindCurl3').uniforms.place?.value).toBeCloseTo(-1.7, 6);
    expect(drawnOn('A/WindCurlsRoot2/WindCurl3b', 6).uniforms.place?.value).toBeCloseTo(1.26, 6);
    // Reduced motion: the clock stands, the gust is seen.
    expect(drawnOn('A/WindCurlsRoot1/WindCurl3', 0).uniforms.place?.value).toBe(0);
    // The burst's curls, with clips of their own, keep the material's scroll.
    const burst = drawnOn('B/WindCurlsRoot/WindCurl1');
    expect(burst.uniforms.place?.value).toBe(0);
    expect((burst.uniforms.scroll?.value as THREE.Vector2).x).toBe(0.4);
  });
});

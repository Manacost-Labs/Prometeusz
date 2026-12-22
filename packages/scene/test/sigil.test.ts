import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { SIGIL_CLIP, SIGIL_CLIP_FILE, SIGIL_MS, SigilBirth, sigilSpawn } from '../src/constructed/sigil.ts';
import { readFormulas } from '../src/render/formulas.ts';
import type { Part } from '../src/render/kit.ts';
import type { SecInstance } from '../src/render/section.ts';
import type { Clip } from '../src/screens/clips.ts';
import { packFile } from './pack-data.ts';

const ROOT = 'Card_Play_Sigil_DemonHunter';
const SPAWN = `${ROOT}/RootObject/Card_InPlay_Sigil_Spawn`;
const inst = {
  transforms: [[ROOT, -1, 5], [`${ROOT}/RootObject`, 0, 0], [SPAWN, 1, 0], [`${SPAWN}/Mesh_BackGlow`, 2, 0]]
    .map(([path, parent, x]) => ({ path, parent, p: [x, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1], active: true })),
  nodes: [],
} as unknown as SecInstance;
const part = { name: `${SPAWN}/Mesh_BackGlow` } as Part;
const key = (t: number, v: number) => ({ t, v: [v], in: [0], out: [0] });
const clip: Clip = {
  name: SIGIL_CLIP, length: 1.25,
  curves: [
    { path: 'Mesh_BackGlow', prop: 'float', attr: 'material._AlphaMul', keys: [key(0, 0), key(1.25, 0.5)] },
    { path: 'Mesh_BackGlow', prop: 'scale', keys: [{ t: 0, v: [2, 2, 2], in: [0, 0, 0], out: [0, 0, 0] }, { t: 1.25, v: [2, 2, 2], in: [0, 0, 0], out: [0, 0, 0] }] },
  ],
};

afterEach(() => { readFormulas(null); });

describe('row 88: a sigil\'s glow', () => {
  it('is in the kit only with the program\'s formula', () => {
    expect(sigilSpawn(inst, () => [part])).toBeNull();
    readFormulas({ shaders: { 'FX/CommonFX': { formula: {} } } });
    const t = sigilSpawn(inst, (under) => { expect(under).toBe('/Card_InPlay_Sigil_Spawn/'); return [part]; });
    expect(t?.parts).toHaveLength(1);
    // The prefab's own place is not the token's.
    expect(t?.rig?.transforms[0]?.p).toEqual([0, 0, 0]);
  });

  it('plays the clip; the token stands from 0.5 s', () => {
    readFormulas({ shaders: { 'FX/CommonFX': { formula: {} } } });
    const rig = sigilSpawn(inst, () => [part])?.rig;
    if (!rig) throw new Error('no rig');
    const mat = new THREE.ShaderMaterial({ uniforms: { cMap: { value: null }, cAlpha: { value: 1 } } });
    const mesh = new THREE.Mesh(new THREE.BufferGeometry(), mat);
    mesh.name = part.name;
    mesh.matrixAutoUpdate = false;
    const group = new THREE.Group().add(mesh);
    const b = new SigilBirth(group, rig);
    expect(b.draw(clip, 1)).toBe(false);
    expect([group.visible, mat.uniforms.cAlpha?.value, mesh.matrix.elements[0]]).toEqual([true, 0, 2]);
    expect(b.draw(clip, 1 - (SIGIL_MS.token + 1) / SIGIL_MS.birth)).toBe(true);
    expect(mat.uniforms.cAlpha?.value).toBeCloseTo(0.5 * (3 * 0.4 ** 2 - 2 * 0.4 ** 3), 2);
    expect(b.draw(clip, 0)).toBe(true);
    expect(group.visible).toBe(false);
    // Without the clip the token alone.
    expect(b.draw(undefined, 1)).toBe(true);
    expect(group.visible).toBe(false);
  });

  const index = packFile('clips/index.json') as { animators: Record<string, { file: string } | undefined> } | null;
  it.runIf(index)('the pack\'s clip lasts as long', () => {
    const file = index?.animators[SIGIL_CLIP_FILE]?.file ?? '';
    const doc = packFile(file.replace('scene/', '')) as { clips: Record<string, Clip> } | null;
    const c = Object.values(doc?.clips ?? {}).find((x) => x.name === SIGIL_CLIP);
    expect((c?.length ?? 0) * 1000).toBeCloseTo(SIGIL_MS.birth, 0);
  });
});

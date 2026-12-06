import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { PackError } from '../src/pack.ts';
import { readGlb, unmirrorMatrix } from '../src/render/kit.ts';

/** A one-triangle glTF binary as the pipeline writes it: X mirrored, `v` flipped, winding reversed (docs/assets.md). */
function glb(positions: number[], uvs: number[], indices: number[]): ArrayBuffer {
  const pos = new Float32Array(positions);
  const uv = new Float32Array(uvs);
  const idx = new Uint32Array(indices);
  const bin = new Uint8Array(pos.byteLength + uv.byteLength + idx.byteLength);
  bin.set(new Uint8Array(pos.buffer), 0);
  bin.set(new Uint8Array(uv.buffer), pos.byteLength);
  bin.set(new Uint8Array(idx.buffer), pos.byteLength + uv.byteLength);
  const json = JSON.stringify({
    meshes: [{ primitives: [{ attributes: { POSITION: 0, TEXCOORD_0: 1 }, indices: 2, material: 0 }] }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: positions.length / 3, type: 'VEC3' },
      { bufferView: 1, componentType: 5126, count: uvs.length / 2, type: 'VEC2' },
      { bufferView: 2, componentType: 5125, count: indices.length, type: 'SCALAR' },
    ],
    bufferViews: [
      { byteOffset: 0, byteLength: pos.byteLength },
      { byteOffset: pos.byteLength, byteLength: uv.byteLength },
      { byteOffset: pos.byteLength + uv.byteLength, byteLength: idx.byteLength },
    ],
  });
  const jsonBytes = new TextEncoder().encode(json.padEnd(Math.ceil(json.length / 4) * 4, ' '));
  const out = new Uint8Array(12 + 8 + jsonBytes.length + 8 + bin.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, 0x46546c67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, out.length, true);
  view.setUint32(12, jsonBytes.length, true);
  view.setUint32(16, 0x4e4f534a, true);
  out.set(jsonBytes, 20);
  view.setUint32(20 + jsonBytes.length, bin.length, true);
  view.setUint32(24 + jsonBytes.length, 0x004e4942, true);
  out.set(bin, 28 + jsonBytes.length);
  return out.buffer;
}

describe('pack models back in Unity space', () => {
  it('negates X, flips v and restores the winding', () => {
    const geo = readGlb(glb([1, 2, 3, 4, 5, 6, 7, 8, 9], [0, 0.25, 1, 0, 0.5, 1], [0, 1, 2]));
    expect([...geo.getAttribute('position').array]).toEqual([-1, 2, 3, -4, 5, 6, -7, 8, 9]);
    expect([...geo.getAttribute('uv').array]).toEqual([0, 0.75, 1, 1, 0.5, 0]);
    expect([...(geo.getIndex()?.array ?? [])]).toEqual([0, 2, 1]);
    expect(geo.groups).toEqual([{ start: 0, count: 3, materialIndex: 0 }]);
  });

  it('a node matrix S·M·S becomes M again', () => {
    const unity = new THREE.Matrix4().compose(
      new THREE.Vector3(0.43, 0.09, -0.6),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(0.1, 0.4, -0.2)),
      new THREE.Vector3(0.92, 0.92, 0.92),
    );
    const s = new THREE.Matrix4().makeScale(-1, 1, 1);
    const stored = s.clone().multiply(unity).multiply(s);
    const back = unmirrorMatrix(stored.toArray());
    back.elements.forEach((v, i) => { expect(v).toBeCloseTo(unity.elements[i] ?? NaN, 6); });
  });
});

describe('a broken model file is a PackError, never a shorter mesh (review m3)', () => {
  const good = (): ArrayBuffer => glb([1, 2, 3, 4, 5, 6, 7, 8, 9], [0, 0.25, 1, 0, 0.5, 1], [0, 1, 2]);

  it('cut short, not glTF, or a chunk past the end', () => {
    const whole = good();
    expect(() => readGlb(whole.slice(0, whole.byteLength - 4))).toThrow(PackError);
    expect(() => readGlb(whole.slice(0, 16))).toThrow(PackError);
    const magic = good();
    new DataView(magic).setUint32(0, 0x12345678, true);
    expect(() => readGlb(magic)).toThrow(/not a glTF/);
    const json = good();
    new DataView(json).setUint32(12, 1_000_000, true);
    expect(() => readGlb(json)).toThrow(PackError);
  });

  it('an index past the vertices', () => {
    expect(() => readGlb(glb([1, 2, 3, 4, 5, 6, 7, 8, 9], [0, 0.25, 1, 0, 0.5, 1], [0, 1, 3]))).toThrow(/index 3 past 3/);
  });

  it('an accessor of another component type or past its view', () => {
    const bytes = new Uint8Array(good());
    const text = new TextDecoder().decode(bytes);
    const swap = (from: string, to: string): ArrayBuffer => {
      const i = text.indexOf(from);
      const out = bytes.slice();
      out.set(new TextEncoder().encode(to.padEnd(from.length, ' ')), i);
      return out.buffer;
    };
    expect(() => readGlb(swap('"componentType":5125', '"componentType":5123'))).toThrow(/5123/);
    expect(() => readGlb(swap('"count":3,"type":"VEC3"', '"count":9,"type":"VEC3"'))).toThrow(/runs past/);
  });
});

describe('negative or fractional offsets are refused (review N4)', () => {
  it('a buffer view that starts before the BIN chunk', () => {
    const bytes = new Uint8Array(glb([1, 2, 3, 4, 5, 6, 7, 8, 9], [0, 0.25, 1, 0, 0.5, 1], [0, 1, 2]));
    const text = new TextDecoder().decode(bytes);
    const i = text.indexOf('"byteOffset":36,');
    expect(i).toBeGreaterThan(0);
    bytes.set(new TextEncoder().encode('"byteOffset":-4,'), i);
    expect(() => readGlb(bytes.buffer)).toThrow(/runs past/);
  });
});

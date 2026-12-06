// Mesh bytes checked before any geometry is made of them (review m3): every range inside its buffer, every index
// inside the vertices, the attribute widths the shaders expect. A broken file is a `PackError`, never a mesh cut short.
import * as THREE from 'three';
import { PackError } from '../pack.ts';

/** A mesh of the scene section or the R3D export: `[byteOffset, components]` per attribute, `[byteOffset, count]` per submesh. */
export interface RawMesh {
  id: string; vcount: number; sub: [number, number][];
  pos: [number, number]; nrm?: [number, number]; uv0?: [number, number]; uv1?: [number, number]; col?: [number, number];
}

const int = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0;

/** Throws unless `bytes` bytes at `off` lie inside `buf` and `off` is 4-byte aligned. */
export function inside(buf: ArrayBuffer, off: number, bytes: number, what: string): void {
  if (!int(off) || !int(bytes) || off % 4 !== 0 || off + bytes > buf.byteLength) {
    throw new PackError(`${what}: ${String(bytes)} bytes at ${String(off)} outside ${String(buf.byteLength)}`);
  }
}

/** Throws when an index points past the vertices. */
export function indicesWithin(idx: Uint32Array, vcount: number, what: string): void {
  for (const i of idx) if (i >= vcount) throw new PackError(`${what}: index ${String(i)} past ${String(vcount)} vertices`);
}

export function meshGeometry(g: RawMesh, buf: ArrayBuffer): THREE.BufferGeometry {
  const what = `mesh ${g.id}`;
  if (!int(g.vcount) || !Array.isArray(g.sub)) throw new PackError(`${what}: no vertex count or submeshes`);
  const f32 = (o: [number, number], width: number, name: string): Float32Array => {
    if (o[1] !== width) throw new PackError(`${what} ${name}: ${String(o[1])} components, ${String(width)} expected`);
    inside(buf, o[0], g.vcount * width * 4, `${what} ${name}`);
    return new Float32Array(buf, o[0], g.vcount * width);
  };
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(f32(g.pos, 3, 'pos'), 3));
  const up = new Float32Array(g.vcount * 3);
  for (let i = 1; i < up.length; i += 3) up[i] = 1;
  geo.setAttribute('normal', new THREE.BufferAttribute(g.nrm ? f32(g.nrm, 3, 'nrm') : up, 3));
  const uv = new THREE.BufferAttribute(g.uv0 ? f32(g.uv0, 2, 'uv0') : new Float32Array(g.vcount * 2), 2);
  geo.setAttribute('uv', uv);
  geo.setAttribute('uv1x', g.uv1 ? new THREE.BufferAttribute(f32(g.uv1, 2, 'uv1'), 2) : uv);
  geo.setAttribute('color4', new THREE.BufferAttribute(g.col ? f32(g.col, 4, 'col') : new Float32Array(g.vcount * 4).fill(1), 4));
  const lists = g.sub.map(([off, n], i) => {
    inside(buf, off, n * 4, `${what} submesh ${String(i)}`);
    const list = new Uint32Array(buf, off, n);
    indicesWithin(list, g.vcount, `${what} submesh ${String(i)}`);
    return list;
  });
  const idx = new Uint32Array(lists.reduce((n, l) => n + l.length, 0));
  let at = 0;
  lists.forEach((l, i) => {
    idx.set(l, at);
    geo.addGroup(at, l.length, i);
    at += l.length;
  });
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  return geo;
}

// A template's meshes moved by the client's clips: the prefab's transform tree with a clip's curves on it (the shards of a
// broken taunt, the armor's halves, the dormant glass). A pose is a function of the clip's time and allocates nothing.
import * as THREE from 'three';
import { eulerQuat, sample, type Clip } from '../screens/clips.ts';
import { COMMON_CURVES } from './commonfx.ts';
import type { RigData } from './kit.ts';
import type { MatDef } from './materials.ts';

interface Joint {
  path: string; parent: number;
  p: THREE.Vector3; q: THREE.Quaternion; s: THREE.Vector3;
  rest: { p: THREE.Vector3; q: THREE.Quaternion; s: THREE.Vector3 };
  world: THREE.Matrix4;
}

const V: number[] = [0, 0, 0, 0];
const Q: number[] = [0, 0, 0, 1];

export class Rig {
  private readonly joints: Joint[];
  private readonly byPath = new Map<string, number>();
  private readonly meshes: { mesh: THREE.Object3D; t: number }[] = [];
  /** Each clip's curves' joints under a node, looked up once. */
  private readonly targets = new Map<string, Int32Array>();
  /** What the whole prefab is moved by (a phone's place of the armor, its shake). */
  readonly base = new THREE.Matrix4();

  /** `meshes`: the template's, each named by its node's path (`partMeshes`). */
  constructor(data: RigData, meshes: readonly THREE.Object3D[]) {
    this.joints = data.transforms.map((t) => {
      const pose = data.poses?.[t.path];
      const v = (a: readonly number[]): THREE.Vector3 => new THREE.Vector3(a[0], a[1], a[2]);
      const r = pose?.r ?? t.r;
      const rest = { p: v(pose?.p ?? t.p), q: new THREE.Quaternion(r[0], r[1], r[2], r[3]), s: v(pose?.s ?? t.s) };
      return { path: t.path, parent: t.parent, p: rest.p.clone(), q: rest.q.clone(), s: rest.s.clone(), rest, world: new THREE.Matrix4() };
    });
    this.joints.forEach((j, i) => this.byPath.set(j.path, i));
    for (const mesh of meshes) {
      const t = this.byPath.get(mesh.name);
      if (t !== undefined) this.meshes.push({ mesh, t });
    }
  }

  /** Back to the template's own pose; the moves after it add to that. */
  rest(): this {
    for (const j of this.joints) {
      j.p.copy(j.rest.p);
      j.q.copy(j.rest.q);
      j.s.copy(j.rest.s);
    }
    return this;
  }

  /** The node whose path ends with `end`, scaled by `k` of its rest. */
  scale(end: string, k: number): this {
    const j = this.joints.find((x) => x.path.endsWith(end));
    j?.s.copy(j.rest.s).multiplyScalar(k);
    return this;
  }

  /** The node whose path ends with `end`, at the scale `x`, `y`, `z` of its own. */
  size(end: string, x: number, y: number, z: number): this {
    this.joints.find((j) => j.path.endsWith(end))?.s.set(x, y, z);
    return this;
  }

  /** The clip's transform curves at `t` s, its paths under the node whose path ends with `end`. */
  play(clip: Clip, end: string, t: number): this {
    const key = `${end}|${clip.name}|${clip.curves[0]?.path ?? ''}`;
    let at = this.targets.get(key);
    if (!at) {
      const root = this.joints.find((x) => x.path.endsWith(end))?.path;
      at = Int32Array.from(clip.curves, (c) => (root === undefined || c.prop === 'float' ? -1 : this.byPath.get(c.path === '' ? root : `${root}/${c.path}`) ?? -1));
      this.targets.set(key, at);
    }
    clip.curves.forEach((c, i) => {
      const j = this.joints[at[i] ?? -1];
      if (!j) return;
      const [x = 0, y = 0, z = 0, w = 1] = sample(c.keys, t, V);
      if (c.prop === 'position') j.p.set(x, y, z);
      else if (c.prop === 'scale') j.s.set(x, y, z);
      else if (c.prop === 'rotation') j.q.set(x, y, z, w).normalize();
      else if (c.prop === 'euler') {
        const [qx = 0, qy = 0, qz = 0, qw = 1] = eulerQuat(V, Q);
        j.q.set(qx, qy, qz, qw);
      }
    });
    return this;
  }

  /** The matrix of a node by its index, kept up to date by `place`. */
  world(t: number): THREE.Matrix4 | null {
    return this.joints[t]?.world ?? null;
  }

  /** Writes the pose into the meshes. */
  place(): void {
    this.joints.forEach((j) => {
      j.world.compose(j.p, j.q, j.s);
      const parent = this.joints[j.parent];
      j.world.premultiply(parent ? parent.world : this.base);
    });
    for (const { mesh, t } of this.meshes) {
      mesh.matrix.copy((this.joints[t] as Joint).world);
      mesh.matrixWorldNeedsUpdate = true;
    }
  }
}

/** The clip's float curves at `t` s (`material._Color.r`, `m_Enabled`), told by their node's path and name. */
export function clipFloats(clip: Clip, t: number, set: (path: string, attr: string, value: number) => void): void {
  for (const c of clip.curves) {
    if (c.prop === 'float' && c.attr !== undefined) set(c.path, c.attr.replace(/^material\./, ''), sample(c.keys, t, V)[0] ?? 0);
  }
}

/** A clip's material floats by the uniform that takes them; a colour's by its component. */
const UNIFORMS: Readonly<Record<string, string>> = { _Color: 'tint', _TintColor: 'tint2', _Intensity: 'inten', _FxIntensity: 'inten', _power: 'pw', _ColorMul: 'mul', _Xamount: 'burn' };
const COMPONENT: Readonly<Record<string, 'x' | 'y' | 'z' | 'w'>> = { r: 'x', g: 'y', b: 'z', a: 'w' };

/** Sets a material's property as a clip animates it; a property our program lacks is left alone. */
export function setFloat(mesh: THREE.Object3D, attr: string, value: number): void {
  if (attr === 'm_Enabled') {
    mesh.visible = value > 0.5;
    return;
  }
  const mat = (mesh as Partial<THREE.Mesh>).material;
  const [prop = '', component] = attr.split('.');
  if (mat instanceof THREE.ShaderMaterial && special(mat, prop, value)) return;
  // `FX/CommonFX` has uniforms of its own.
  const u = mat instanceof THREE.ShaderMaterial ? mat.uniforms[(mat.uniforms.cMap ? COMMON_CURVES : UNIFORMS)[prop] ?? ''] : undefined;
  if (!u) return;
  const axis = component === undefined ? undefined : COMPONENT[component];
  if (u.value instanceof THREE.Vector4) {
    if (axis) u.value[axis] = value;
  } else if (component === undefined) u.value = value;
}

/** The properties our programs join into a uniform of another make-up; true when `prop` was one of them. */
function special(mat: THREE.ShaderMaterial, prop: string, value: number): boolean {
  const { st1, scroll, tint2, inten, alphaI, fxInten, rim } = mat.uniforms;
  const def = (mat.userData as { def?: MatDef }).def;
  const glass = def?.shader === 'Hero/Particle/Particles_Transparent';
  if (prop === '_ScrollX' || prop === '_ScaleX') {
    // The second texture's offset as the clip sets it, not a speed; the program's own scroll stands still.
    if (st1?.value instanceof THREE.Vector4) st1.value[prop === '_ScrollX' ? 'z' : 'x'] = value;
    if (scroll?.value instanceof THREE.Vector2) scroll.value.set(0, 0);
    return true;
  }
  if (prop === '_ScrollY' && st1?.value instanceof THREE.Vector4 && def?.signature) {
    st1.value.w = value;
    return true;
  }
  if (prop === '_AlphaIntensity' && alphaI) alphaI.value = value;
  else if (prop === '_FxIntensity' && fxInten) fxInten.value = value;
  else if (prop === '_FresnelWidth' && rim?.value instanceof THREE.Vector3) rim.value.x = value;
  else if (prop === '_Alpha' && glass && tint2?.value instanceof THREE.Vector4) tint2.value.w = (def.colors._TintColor?.[3] ?? 0.5) * value;
  else if (prop === '_Intensity' && glass && inten) inten.value = 2 * value;
  else return prop === '_Alpha' || prop === '_AlphaIntensity';
  return true;
}

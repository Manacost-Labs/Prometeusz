import * as THREE from 'three';
import type { Lighting } from '../appearance.ts';
import type { Obj, SceneState } from '../model.ts';
import { shared } from './materials.ts';
import { changesOf, type Moment } from './moment.ts';
import type { Kit, TemplateName } from './kit.ts';
import { shadowChannel } from './silhouette.ts';
import type { SecInstance } from './section.ts';

/** The fallback is Bacon_Wrapper's directional light, also shipped in the older packs' scene/layout.json. */
const DEFAULT = {
  direction: [-0.574919, -0.746057, -0.335956], color: [1, 1, 1], intensity: 0.3, shadowStrength: 0.634791,
  shadowColor: { r: 0.235, g: 0.18135, b: 0.098, a: 0.45098 },
};
const AMBIENT = new THREE.Vector3(0.8015, 0.6781, 0.607);
const limit = (v: unknown, fallback: number, max = 1): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(0, v)) : fallback;
const record = (v: unknown): Record<string, unknown> => v && typeof v === 'object' ? v as Record<string, unknown> : {};
const triple = (v: unknown, fallback: number[]): THREE.Vector3 =>
  new THREE.Vector3().fromArray(Array.isArray(v) && v.length >= 3 && v.slice(0, 3).every(Number.isFinite) ? v as number[] : fallback);

export function economical(hardware: { hardwareConcurrency?: number; deviceMemory?: number }, textureLimit: number): boolean {
  return (hardware.hardwareConcurrency ?? 8) <= 4 || (hardware.deviceMemory ?? 8) <= 4 || textureLimit <= 4096;
}

export function boardAmbient(instance?: SecInstance): THREE.Vector3 | null {
  const { r, g, b } = record(instance?.behaviours?.find((b) => b.fields?.m_AmbientColor)?.fields?.m_AmbientColor);
  const channel = (v: unknown): v is number => typeof v === 'number' && v >= 0 && v <= 2;
  return channel(r) && channel(g) && channel(b) ? new THREE.Vector3(r, g, b) : null;
}

/**
 * The standard table's own light, as `TableLight` reads a source: its `Board` sets the intensity of the light it names
 * (0.275; the prefab's 0.55 is only what the light was saved with) and the shadows' colour. Null for a pack without it.
 */
export function boardLight(instance?: SecInstance): object | null {
  const board = record(instance?.behaviours?.find((b) => b.class === 'Board')?.fields);
  const light = instance?.lights?.find((l) => l.path === record(board.m_DirectionalLight).node);
  if (!light || !Array.isArray(light.m) || typeof board.m_DirectionalLightIntensity !== 'number') return null;
  return {
    // The light looks along its own +z: the third column.
    direction: light.m.slice(8, 11), color: light.color, intensity: board.m_DirectionalLightIntensity,
    shadowStrength: record(light).shadowStrength, shadowColor: board.m_ShadowColor,
  };
}

/**
 * A table's light comes after the table (`m_AmbientTransitionDelay` 0.5 s and `m_AmbientTransitionTime` 0.25 s, the same
 * for the combat's, of `BaconBoard*SkinBehaviour`): the one before it stays, then goes over evenly. Counted from the turn
 * of the table (допущение: when the client asks for it is its code). Both classic tables have one colour; skins do not.
 */
export const AMBIENT_TURN = { delay: 500, time: 250 } as const;

/** The light of the table `now`, or on its way there from the table `of` a turn just before the frame. */
export function turnedAmbient(
  now: THREE.Vector3 | null, moment: Pick<Moment, 'clock' | 'steps'> | null, of: (board: SceneState['board']) => THREE.Vector3 | null,
): THREE.Vector3 | null {
  const turn = changesOf<SceneState['board']>(moment, 'board', AMBIENT_TURN.delay + AMBIENT_TURN.time)[0];
  const was = turn && turn.from !== turn.to ? of(turn.from) : null;
  if (!turn || !was || !now) return now;
  return was.clone().lerp(now, Math.max(0, (turn.since - AMBIENT_TURN.delay) / AMBIENT_TURN.time));
}

/** local centre (xz), cone radius at the portrait, intensity. The prefab's light is off at rest. */
export function spotlight(actor?: SecInstance): THREE.Vector4 | null {
  const spot = actor?.lights?.find((l) => l.path.endsWith('/Spotlight'));
  if (!spot || !Array.isArray(spot.m) || spot.m.length !== 16 || !spot.m.every(Number.isFinite)) return null;
  const height = Math.abs(spot.m[13] ?? 0);
  const reach = limit(spot.range, 0, 100);
  if (!height || reach <= height) return null;
  const radius = height * Math.tan(limit(spot.spotAngle, 0, 150) * Math.PI / 360);
  if (radius < 0.01) return null;
  return new THREE.Vector4(spot.m[12], spot.m[14], radius, limit(spot.intensity, 0, 4) * (1 - (height / reach) ** 2));
}

const FOOTPRINT: Partial<Record<Obj['kind'], readonly [number, number]>> = {
  minion: [0.91, 1.15], hero: [1.01, 1.16], bob: [1.01, 1.16], spell: [0.86, 1.05],
  heroPower: [0.78, 0.78], button: [0.88, 0.88], weapon: [0.8, 0.8], location: [0.91, 1.05],
};
/** The casters with a mask of their own shape: its channel, the pack's actor and the kit's template it is drawn from. */
type Caster = readonly [channel: number, actor: string, template: TemplateName];
const CASTERS: Partial<Record<Obj['kind'], Caster>> = { minion: [0, 'minion', 'minion'], hero: [1, 'hero', 'hero'], bob: [2, 'bob', 'bob'] };
const STD_CASTERS: Partial<Record<Obj['kind'], Caster>> = {
  minion: [0, 'minion', 'minion'], hero: [1, 'std.hero', 'std:hero'], weapon: [2, 'std.weapon', 'std:weapon'],
  location: [3, 'std.location', 'std:location'],
};
const CAPACITY = 32;

const MASK_SIZE = 64;
const MASK_HALF = 1.65;

/** A single instanced draw. ProjectedShadow actors share a mipmapped mask, older kits use soft footprints. */
export class TableLight {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private readonly bounds = new THREE.InstancedBufferAttribute(new Float32Array(CAPACITY * 4), 4).setUsage(THREE.DynamicDrawUsage);
  private readonly level = new THREE.InstancedBufferAttribute(new Float32Array(CAPACITY * 2), 2).setUsage(THREE.DynamicDrawUsage);
  private readonly pose = new THREE.InstancedBufferAttribute(new Float32Array(CAPACITY * 4), 4).setUsage(THREE.DynamicDrawUsage);
  private readonly channels: Partial<Record<Obj['kind'], number>> = {};
  private readonly pixels = new Uint8Array(MASK_SIZE * MASK_SIZE * 4);
  private readonly masks = new THREE.DataTexture(this.pixels, MASK_SIZE, MASK_SIZE);
  private readonly direction = new THREE.Vector3();
  private readonly color = new THREE.Vector3();
  private readonly shadow = new THREE.Vector4();
  private readonly fallbackDirection = new THREE.Vector3().fromArray(DEFAULT.direction).normalize();
  private readonly fallbackColor = new THREE.Vector3().setScalar(DEFAULT.intensity);
  private readonly compact: boolean;
  private readonly kit: Kit | undefined;
  private readonly standard: boolean;
  full = false;

  /** `standard`: the light of the standard table (`boardLight`), not of the Battlegrounds ones. */
  constructor(compact: boolean, source: unknown, kit?: Kit, standard = false) {
    this.kit = kit;
    this.standard = standard;
    this.compact = compact;
    const raw = record(source);
    this.direction.copy(triple(raw.direction, DEFAULT.direction)).normalize();
    if (this.direction.y > -0.15) this.direction.copy(this.fallbackDirection);
    this.color.copy(triple(raw.color, DEFAULT.color)).clampScalar(0, 1).multiplyScalar(limit(raw.intensity, DEFAULT.intensity, 2));
    const s = record(raw.shadowColor);
    const d = DEFAULT.shadowColor;
    this.shadow.set(limit(s.r, d.r), limit(s.g, d.g), limit(s.b, d.b),
      limit(s.a, d.a) * limit(raw.shadowStrength, DEFAULT.shadowStrength));
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    geometry.setIndex([0, 2, 1, 0, 3, 2]);
    geometry.setAttribute('bounds', this.bounds);
    geometry.setAttribute('level', this.level);
    geometry.setAttribute('pose', this.pose);
    this.masks.generateMipmaps = true;
    this.masks.minFilter = THREE.LinearMipmapLinearFilter;
    this.masks.magFilter = THREE.LinearFilter;
    this.masks.needsUpdate = true;
    geometry.instanceCount = 0;
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
      uniforms: { tint: { value: this.shadow }, masks: { value: this.masks } },
      vertexShader: `
        attribute vec4 bounds; attribute vec2 level; attribute vec4 pose;
        varying float channel;
        varying vec2 at; varying vec2 strength;
        void main(){
          at = position.xy; strength = level;
          channel = pose.z;
          vec2 pos = bounds.xy + mat2(pose.x, -pose.y, pose.y, pose.x) * (at * bounds.zw);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(pos.x, pose.w, pos.y, 1.0);
        }`,
      fragmentShader: `
        uniform vec4 tint;
        uniform sampler2D masks;
        varying float channel;
        varying vec2 at; varying vec2 strength;
        void main(){
          float d = dot(at, at);
          float a = 1.0 - smoothstep(0.35, 1.0, d);
          if (channel >= 0.0) {
            vec4 mask = textureLod(masks, at * 0.5 + 0.5, 1.55 + 1.55 * strength.y);
            a = channel < 1.5 ? (channel < 0.5 ? mask.r : mask.g) : (channel < 2.5 ? mask.b : mask.a);
          }
          gl_FragColor = vec4(tint.rgb, tint.a * a * strength.x);
        }`,
    });
    this.mesh = new THREE.Mesh(geometry, mat);
    mat.addEventListener('dispose', () => { this.masks.dispose(); });
    this.mesh.name = 'Replay projected shadows';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2_500_000;
  }

  private channel(kind: Obj['kind']): number {
    const caster = (this.standard ? STD_CASTERS : CASTERS)[kind];
    if (!caster) return -1;
    const known = this.channels[kind];
    if (known !== undefined) return known;
    const [slot, actor, template] = caster;
    const parts = this.kit?.templates[template]?.parts;
    if (!parts) return -1;
    if (this.kit.section?.actors[actor]?.behaviours?.some(b => b.class === 'ProjectedShadow')
        && shadowChannel(parts, this.pixels, slot, MASK_SIZE, MASK_HALF)) {
      this.masks.needsUpdate = true;
      this.channels[kind] = slot;
      return slot;
    }
    this.channels[kind] = -1;
    return -1;
  }

  update(state: SceneState, ambient: THREE.Vector3 | null, mode: Lighting, lowQuality = false): void {
    const active = (state.board === 'standard') === this.standard && mode !== 'off';
    this.full = !lowQuality && active && (mode === 'full' || (mode === 'auto' && !this.compact));
    const dir = active ? this.direction : this.fallbackDirection;
    shared.lightDir.value.set(-dir.x, -dir.y, dir.z);
    shared.lightCol.value.copy(active ? this.color : this.fallbackColor);
    shared.ambient.value.copy(active && ambient ? ambient : AMBIENT);
    let count = 0;
    if (this.full) for (const key in state.objects) {
      const o = state.objects[key] as Obj;
      const shape = FOOTPRINT[o.kind];
      if (!shape || o.alpha < 0.005 || o.scale <= 0 || o.dissolve >= 1) continue;
      // The standard table's trays stand over its play surface: a shadow lies as high as its caster's socket there.
      const ground = this.standard ? Math.max(0, o.y) : 0;
      const lift = Math.max(0, o.lift + o.y - ground);
      const h = Math.min(1.6, lift + 0.15) / -dir.y;
      const channel = this.channel(o.kind);
      const scale = o.scale * (1 + 0.14 * o.pop);
      const angle = o.rot * Math.PI / 180;
      this.pose.setXYZW(count, Math.cos(angle), Math.sin(angle), channel, ground - 0.018);
      this.bounds.setXYZW(count, o.x + dir.x * h, o.z + dir.z * h,
        (channel < 0 ? shape[0] : MASK_HALF) * scale, (channel < 0 ? shape[1] : MASK_HALF) * scale);
      this.level.setXY(count, o.alpha * (1 - o.dissolve) / (1 + 0.85 * lift), Math.min(1, lift));
      if (++count === CAPACITY) break;
    }
    this.mesh.visible = count > 0;
    this.mesh.geometry.instanceCount = count;
    if (count) this.bounds.needsUpdate = this.level.needsUpdate = this.pose.needsUpdate = true;
  }
}

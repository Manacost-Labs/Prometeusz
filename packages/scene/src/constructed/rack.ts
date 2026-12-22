// A side's mana on P2l's table (`cn:mana:L`, `cn:mana:O`): the counter, and our row of crystals with their locks. A crystal
// is spent and filled, a lock comes, shuts and opens by the client's clips; the object's old look and how far it has gone
// from it are `objects.ts`'s.
import * as THREE from 'three';
import type { Obj } from '../model.ts';
import { Actor, Num, partMeshes, type ActorContext } from '../render/actors.ts';
import type { Part, Template } from '../render/kit.ts';
import { actorFx, type ActorFx, type MatDef } from '../render/materials.ts';
import { TONES } from '../render/numbers.ts';
import { clipFloats, Rig, setFloat } from '../render/rig.ts';
import { sample, type Clip } from '../screens/clips.ts';
import { STD, STD_EM } from './layout.ts';
import { crystalOf, OBJECT_MS, rackOf, unpackRack } from './objects.ts';

/** The clips of a crystal and of its lock. */
export const RACK_CLIPS = {
  used: 'ManaGemUsed', restore: 'ManaGem_Restore', echo: 'ManaEcho_Out', close: 'ManaLock_Close', open: 'ManaLock_Open',
} as const;
/** The lock's own times (fsm.json `actor:std.mana.lock`), s: its halves show 0.2 s into its echo; opened, they fade in 0.4 s. */
const LOCK = { shown: 0.2, fade: 0.4 } as const;

/** `ManaCrystalMgr`'s looks (P2l): the temporary crystal's material, the overloaded crystal's red texture. */
function crystalLooks(ctx: ActorContext): { temp: MatDef | null; red: string | null } {
  const mgr = ctx.kit.section?.boards.standard?.behaviours?.find((b) => b.class === 'ManaCrystalMgr')?.fields;
  const table = mgr?.m_ManaCrystalAssetTable;
  const first = Array.isArray(table) ? (table[0] as Record<string, unknown> | undefined) : undefined;
  const tempId = (first?.m_tempManaCrystalMaterial as { material?: string } | undefined)?.material;
  const redId = (mgr?.redCrystalTexture as { texture?: string } | undefined)?.texture;
  return {
    temp: tempId ? ctx.kit.poolMaterial?.(tempId) ?? null : null,
    red: redId ? ctx.kit.poolTexture?.(redId)?.url ?? null : null,
  };
}

type CrystalKind = 'blue' | 'temp' | 'red';

/** A crystal's gem material by its kind: the prefab's blue, `ManaCrystalMgr`'s purple, or the blue with the red picture. */
function gemLook(def: MatDef, kind: CrystalKind, looks: ReturnType<typeof crystalLooks>): MatDef {
  if (kind === 'temp' && looks.temp) return looks.temp;
  const main = def.tex._MainTex;
  if (kind === 'red' && looks.red && main) return { ...def, tex: { ...def.tex, _MainTex: { ...main, url: looks.red } } };
  return def;
}

/** What a crystal's clip has at `t` s: how bright its picture is (`_Fade`) and how strong its glow (`_tint`, 1 at rest). */
export function gemLight(clip: Clip | undefined, t: number): { fade: number; glow: number } | null {
  const at = (attr: string, k: number): number | undefined => {
    const c = clip?.curves.find((x) => x.path === '' && x.attr === attr);
    return c && sample(c.keys, k)[0];
  };
  const fade = at('_Fade.r', t), tint = at('_tint.b', t);
  return fade === undefined || tint === undefined ? null : { fade, glow: tint };
}

/** Without the clips: a full crystal, a spent one. */
const FULL = { fade: 1, glow: 1 };
const SPENT = { fade: 0.462745, glow: 0 };

/** A gem's light on its material: the picture times `_Fade`, the drifting glow in `_tint`'s colour over it. */
interface GemMaterial { glow: THREE.Vector4; whole: THREE.Vector4; tint: readonly number[] }

function gemMaterials(meshes: readonly THREE.Object3D[]): GemMaterial[] {
  return meshes.flatMap((m) => {
    const mat = m instanceof THREE.Mesh && m.name.endsWith('/Gem_Mana') ? (m.material as unknown) : null;
    if (!(mat instanceof THREE.ShaderMaterial)) return [];
    const { tint2, tintFx } = mat.uniforms;
    const glow: unknown = tint2?.value, whole: unknown = tintFx?.value;
    return glow instanceof THREE.Vector4 && whole instanceof THREE.Vector4 ? [{ glow, whole, tint: whole.toArray() }] : [];
  });
}

/**
 * `DiffuseAlphaMaskScroller` is not read (its program is not in the pack). `ManaGemUsed` takes `_tint` to black and
 * `_Fade` to 0.46 while the spent gem is still seen, so `_tint` colours the glow alone and `_Fade` darkens the whole
 * (допущение). Our program multiplies the two by `_tint` (`render/materials.ts`): its factors here give that sum.
 */
function lightGem(g: GemMaterial, { fade, glow }: { fade: number; glow: number }): void {
  g.whole.set(fade, fade, fade, 1);
  g.glow.set(((g.tint[0] ?? 0) * glow) / fade, ((g.tint[1] ?? 0) * glow) / fade, ((g.tint[2] ?? 0) * glow) / fade, 1);
}

/** Where a lock is: coming (its echo, then its halves by the crystal), waiting there, shutting on it, shut, opening. */
export type LockState = { at: 'waiting' | 'shut' } | { at: 'coming' | 'shutting' | 'opening'; t: number };

/** One lock (`Resource_Lock`) on a crystal: its two halves, posed by its clips on `Lock_Mana`, and the echo of its birth. */
class ManaLock {
  readonly group = new THREE.Group();
  private readonly fade = { value: 1 };
  private readonly rig: Rig | null;
  private readonly echo: THREE.Object3D | null;
  private readonly halves: THREE.Object3D[];
  private readonly ctx: ActorContext;

  constructor(t: Template, ctx: ActorContext, fx: ActorFx, mats: Parameters<typeof partMeshes>[3]) {
    this.ctx = ctx;
    const meshes = partMeshes(t.parts, ctx, { ...fx, fade: this.fade }, mats, []);
    for (const m of meshes) this.group.add(m);
    this.rig = t.rig ? new Rig(t.rig, meshes) : null;
    this.echo = meshes.find((m) => m.name.endsWith('/FX_ManaEchoQuad')) ?? null;
    this.halves = meshes.filter((m) => m !== this.echo);
    this.group.scale.setScalar(1 / STD.mana.scale);
  }

  draw(s: LockState | null, alpha: number): void {
    this.group.visible = s !== null;
    if (!s) return;
    const t = 't' in s ? s.t : 0;
    const echo = s.at === 'coming' ? this.ctx.clip?.(RACK_CLIPS.echo) : undefined;
    const clip = this.ctx.clip?.(s.at === 'opening' ? RACK_CLIPS.open : RACK_CLIPS.close);
    this.fade.value = alpha;
    if (this.echo) {
      this.echo.visible = echo !== undefined && t < echo.length;
      if (echo) clipFloats(echo, t, (_path, attr, value) => { if (this.echo && this.echo.visible) setFloat(this.echo, attr, value); });
    }
    for (const h of this.halves) h.visible = s.at !== 'coming' || t >= LOCK.shown;
    if (!this.rig) return;
    this.rig.rest();
    if (clip && s.at !== 'coming' && s.at !== 'waiting') {
      this.rig.play(clip, '/Lock_Mana', s.at === 'shut' ? clip.length : Math.min(t, clip.length));
      if (s.at === 'opening') this.fade.value *= 1 - Math.min(Math.max(t - clip.length, 0) / LOCK.fade, 1);
    }
    this.rig.place();
  }
}

/** One crystal of our row: its meshes by kind, the lock on it and the lock of the next turn by it. */
interface Crystal {
  group: THREE.Group;
  gems: Partial<Record<CrystalKind, { group: THREE.Group; materials: GemMaterial[] }>>;
  lock: ManaLock | null;
  owed: ManaLock | null;
}

/** A side's counter, and our rack under it: spent gems dark, temporary ones purple, locked ones red. */
export class StdManaActor extends Actor {
  private readonly counter: Num;
  private readonly crystals: Crystal[] = [];
  private looks: ReturnType<typeof crystalLooks> | null = null;

  constructor(ctx: ActorContext) {
    super('mana', ctx);
    this.counter = new Num(ctx.digits, this.fx.fade, STD_EM.mana, new THREE.Matrix4(), { fit: 1.05, onTop: true, uber: true });
    this.body.add(this.counter.mesh);
    this.owned.push(this.counter);
  }

  private crystal(i: number): Crystal {
    let c = this.crystals[i];
    if (!c) {
      const group = new THREE.Group();
      group.position.x = (i * STD.mana.step) / STD.mana.scale;
      this.body.add(group);
      this.crystals[i] = c = { group, gems: {}, lock: null, owed: null };
    }
    return c;
  }

  private gemOf(c: Crystal, kind: CrystalKind, parts: readonly Part[]): GemMaterial[] {
    let gem = c.gems[kind];
    if (!gem) {
      this.looks ??= crystalLooks(this.ctx);
      const looks = this.looks;
      const meshes = partMeshes(parts.map((p) => (p.name.endsWith('/Gem_Mana') ? { ...p, mats: p.mats.map((d) => gemLook(d, kind, looks)) } : p)), this.ctx, { ...actorFx(), fade: this.fx.fade }, this.mats, []);
      gem = c.gems[kind] = { group: new THREE.Group(), materials: gemMaterials(meshes) };
      for (const m of meshes) gem.group.add(m);
      c.group.add(gem.group);
    }
    for (const g of Object.values(c.gems)) g.group.visible = g === gem;
    return gem.materials;
  }

  private lockOf(c: Crystal, which: 'lock' | 'owed', state: LockState | null, alpha: number): void {
    const t = state && !c[which] ? this.template('std:manaLock') : undefined;
    if (t) {
      c[which] = new ManaLock(t, this.ctx, this.fx, this.mats);
      c.group.add(c[which].group);
    }
    c[which]?.draw(state, alpha);
  }

  protected update(o: Obj): void {
    const ours = o.side === 'L';
    const [x, y, z] = ours ? STD.manaCounter.L : STD.manaCounter.O;
    this.counter.mesh.matrix.setPosition((x - o.x) / o.scale, (y - o.y) / o.scale, (z - o.z) / o.scale);
    this.counter.mesh.matrixWorldNeedsUpdate = true;
    // available / this turn's crystals (RESOURCES + TEMP_RESOURCES).
    this.counter.set(`${String(o.attack)}/${String(o.health)}`, TONES.plain, true);
    // The client shows the opponent's mana as the number only: `ManaCrystalMgr` is one row, on our side of the table.
    const parts = ours ? this.template('std:mana')?.parts : undefined;
    if (!parts) return;
    const temp = Number(o.look ?? 0) || 0;
    const turning = o.usedTurn < 1;
    const t = (o.usedTurn * OBJECT_MS.rack) / 1000;
    const now = rackOf(o);
    const old = turning ? unpackRack(o.rank) : now;
    // The counter already has the crystals still being born (`summon`): their places are empty until they lie in them.
    const lying = now.total - o.summon;
    for (let i = 0; i < 10; i++) {
      const whole = crystalOf(now, temp, i), was = crystalOf(old, temp, i);
      const c = i < lying || i >= now.total ? whole : { ...whole, on: false, spent: false, locked: false };
      if (!c.on && !c.owed && !was.locked && !was.owed && !this.crystals[i]) continue;
      const made = this.crystal(i);
      made.group.visible = c.on || c.owed || was.locked || was.owed;
      const goes = turning && c.on && was.on && !was.locked && !c.locked && c.spent !== was.spent;
      const light = goes ? gemLight(this.ctx.clip?.(c.spent ? RACK_CLIPS.used : RACK_CLIPS.restore), t) : null;
      if (c.on) for (const g of this.gemOf(made, c.kind, parts)) lightGem(g, light ?? (c.spent ? SPENT : FULL));
      else for (const g of Object.values(made.gems)) g.group.visible = false;
      // A lock shuts on its crystal, opens and fades; the lock of the next turn waits by it from its echo on.
      const lock: LockState | null = c.locked ? (was.locked ? { at: 'shut' } : { at: 'shutting', t }) : was.locked ? { at: 'opening', t } : null;
      this.lockOf(made, 'lock', lock, o.alpha);
      this.lockOf(made, 'owed', !c.owed ? null : was.owed ? { at: 'waiting' } : { at: 'coming', t }, o.alpha);
    }
  }
}

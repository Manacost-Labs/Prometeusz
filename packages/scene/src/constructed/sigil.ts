// A Demon Hunter's sigil as it comes (`actor:std.sigil`, fsm.json Birth): the clip `Card_InPlay_Sigil_Spawn` draws its
// lines, two flares run along them and a glow swells behind; the token itself stands from 0.5 s on (Birth 3). The lines
// and the glow are `FX/CommonFX`: a pack without its formula has the token alone.
import type * as THREE from 'three';
import { COMMON_FX } from '../render/commonfx.ts';
import { hasFormula } from '../render/formulas.ts';
import type { Template } from '../render/kit.ts';
import { clipFloats, Rig, setFloat } from '../render/rig.ts';
import type { SecInstance } from '../render/section.ts';
import type { Clip } from '../screens/clips.ts';

const NODE = '/Card_InPlay_Sigil_Spawn';

/** The parts that only the birth shows, a template of their own. */
export const SIGIL_SPAWN = 'std:sigilSpawn';
/** The clip and the file it is in (`scene/clips/index.json` `animators`). */
export const SIGIL_CLIP = 'Card_InPlay_Sigil_Spawn';
export const SIGIL_CLIP_FILE = 'actors.std.sigil|Card_Play_Sigil_DemonHunter/RootObject/Card_InPlay_Sigil_Spawn';
/** The clip's length and when the token shows in it (the waits of Birth 1 and 2: 0.4667 + 0.0333 s), ms. */
export const SIGIL_MS = { birth: 1250, token: 500 } as const;

/** The template: the spawn's meshes with their tree, its root where the token's actor stands. */
export function sigilSpawn(a: SecInstance, parts: (under: string) => Template['parts']): Template | null {
  if (!hasFormula(COMMON_FX)) return null;
  const list = parts(`${NODE}/`);
  if (list.length === 0) return null;
  return { parts: list, anchors: {}, rig: { transforms: a.transforms.map((t, i) => (i === 0 ? { ...t, p: [0, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1] } : t)) } };
}

/** The birth's meshes on a sigil's actor. */
export class SigilBirth {
  readonly group: THREE.Group;
  private readonly rig: Rig;

  constructor(group: THREE.Group, data: NonNullable<Template['rig']>) {
    this.group = group;
    this.rig = new Rig(data, group.children);
    group.visible = false;
  }

  /** Poses it with `left` of the birth to come (0 born); whether the token shows. `probe`: a warm-up's, shown for its programs. */
  draw(clip: Clip | undefined, left: number, probe = false): boolean {
    this.group.visible = probe || (clip !== undefined && left > 0);
    if (!clip || left <= 0) return true;
    const t = ((1 - left) * SIGIL_MS.birth) / 1000;
    this.rig.rest().play(clip, NODE, t).place();
    clipFloats(clip, t, (path, attr, value) => {
      const mesh = this.group.children.find((m) => m.name.endsWith(`${NODE}/${path}`));
      if (mesh) setFloat(mesh, attr, value);
    });
    return t * 1000 >= SIGIL_MS.token;
  }
}

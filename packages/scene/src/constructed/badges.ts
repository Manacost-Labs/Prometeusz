// The keywords a hero and a weapon of the standard game show, and the doors over a locked secret: the client's own spells
// of each (`Card_Play_Hero_Taunt`, `Card_Play_Weapon_Lifesteal_Quick`, `Card_Play_Secret_Locked`…; docs/scene.md "The
// living table"). As `MinionDetails`: a picture is a function of the object, its `*Turn` and the scene's clock. A pack
// without a spell draws none.
import { easeOf } from '../fx/node-ops.ts';
import type { Obj } from '../model.ts';
import { Pieces, type Host, type Piece } from '../render/changes.ts';
import { DETAIL_MS, played } from '../render/details.ts';
import { overItsStar } from '../render/materials.ts';
import { setFloat } from '../render/rig.ts';

/** `Armor`'s scale in the prefab and where the Idle State's tween takes it (x and z, y), with their eases (iTween's numbers). */
const TAUNT = { from: [5, 5], to: [4.5, 1], grow: 30, shrink: 4 } as const;

/** The taunt's armor at `t` s of its change: its scale (x and z, y) and `_Intensity` (null: the material's own). */
export function heroTauntAt(on: boolean, t: number): { size: readonly [number, number]; light: number | null } {
  const { on: grow, off: shrink } = DETAIL_MS.heroTaunt;
  const { from, to } = TAUNT;
  if (on) {
    const u = easeOf(TAUNT.grow, Math.min((t * 1000) / grow, 1));
    return { size: [from[0] + (to[0] - from[0]) * u, from[1] + (to[1] - from[1]) * u], light: null };
  }
  const u = easeOf(TAUNT.shrink, Math.min((t * 1000) / shrink, 1));
  return { size: [to[0] * (1 - u), to[1] * (1 - u)], light: u };
}

export class HeroBadges extends Pieces {
  draw(o: Obj): void {
    this.alpha = o.alpha;
    const breaks = !o.taunt && o.tauntTurn < 1;
    const taunt = this.show('heroTaunt', o.taunt || breaks);
    if (taunt) {
      const { on, off } = DETAIL_MS.heroTaunt;
      const { size, light } = heroTauntAt(o.taunt, played(o.tauntTurn, o.taunt ? on : off));
      taunt.pose(o.tauntTurn < 1 ? (rig) => { rig.size('/Armor', size[0], size[1], size[0]); } : null);
      const armor = taunt.mesh('/Armor_Whole_mesh');
      if (armor) setFloat(armor, '_Intensity', light ?? taunt.own(armor, '_Intensity'));
    }
    this.show('heroStealth', o.stealth);
    const wind = this.show('heroWindfury', o.windfury || o.windfuryTurn < 1);
    if (!wind) return;
    // The client takes the colour of its adding material to black: the same as its opacity.
    wind.opacity(o.alpha * (o.windfury ? 1 : 1 - o.windfuryTurn));
    const second = wind.mesh('/WindCurl3b');
    if (second) second.visible = !o.windfury || o.windfuryTurn >= 1;
  }
}

/** A badge's parts are nearer than the card's own of the same queue (a weapon's doors): drawn after them. */
const OVER_CARD = 500;

/** One badge a keyword as a minion's: the drip, the bolt, the heart (допущение: which wins is the client's code). */
export class WeaponBadges extends Pieces {
  draw(o: Obj): void {
    this.alpha = o.alpha;
    this.show('weaponDeathrattle', o.deathrattle);
    this.show('weaponPoison', o.poisonous);
    this.show('weaponTrigger', o.trigger && !o.poisonous);
    this.show('weaponLifesteal', o.lifesteal && !o.poisonous && !o.trigger);
    this.show('weaponImmune', o.immune);
  }

  protected override made(piece: Piece): void {
    for (const m of piece.group.children) m.renderOrder += OVER_CARD;
    if (piece.name === 'weaponTrigger' || piece.name === 'weaponLifesteal') overItsStar(piece.group);
  }
}

/** The bolt of a location (`Card_Play_Location_Trigger_Quick`) or a hero power (`Card_Play_HeroPower_Trigger_Quick`) that triggers. */
export class TriggerBadge extends Pieces {
  private readonly name: 'locationTrigger' | 'powerTrigger';

  constructor(host: Host, name: 'locationTrigger' | 'powerTrigger') {
    super(host);
    this.name = name;
  }

  draw(o: Obj): void {
    this.alpha = o.alpha;
    this.show(this.name, o.trigger);
  }

  protected override made(piece: Piece): void {
    for (const m of piece.group.children) m.renderOrder += OVER_CARD;
    overItsStar(piece.group);
  }
}

/** The classes whose colour the lock's FSM knows (`SendEventBasedOnEntityTagAction` by CLASS); another's stops before the doors. */
const GLOW: Readonly<Record<string, readonly [number, number, number]>> = {
  mage: [0.95793, 0.481132, 1], hunter: [0.228488, 1, 0.198113], paladin: [1, 0.714207, 0], rogue: [0.45283, 0.70537, 1],
};

/** The class of a secret whose lock is drawn, by its look; null for another. */
export function lockClass(look: string | undefined): string | null {
  const cls = look?.startsWith('std:secret:') ? look.slice('std:secret:'.length) : '';
  return cls in GLOW ? cls : null;
}

/**
 * How far over the actor's root the lock stands: with its saved height (0.03) it would lie inside the token, whose top is
 * at 0.49. The clip that lays the doors (`Card_Play_Secret_Lock`) is not in the pack: допущение.
 */
export const LOCK_LIFT = 0.48;

export class SecretLock extends Pieces {
  /** Whether the lock covers the token. */
  draw(o: Obj): boolean {
    this.alpha = o.alpha;
    const cls = lockClass(o.look);
    const lock = this.show('secretLocked', cls !== null && (o.locked || o.lockTurn < 1));
    if (lock) lock.group.position.y = LOCK_LIFT;
    const glow = lock?.mesh('/Mesh_Glow');
    if (glow && cls) (['r', 'g', 'b'] as const).forEach((c, i) => { setFloat(glow, `_Color.${c}`, GLOW[cls]?.[i] ?? 1); });
    return lock !== null && lock.group.children.length > 0;
  }
}

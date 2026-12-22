// The face of a signature card in a hand, the mulligan or shown large (docs/scene.md "Signature cards"): its frame with
// the class's colour and the gem of its rarity, the picture over the whole card, its numbers, name, race and text, and
// how the text goes and comes (`signature-text.ts`). `StdCardActor` shows it in place of the plain card's parts.
import * as THREE from 'three';
import type { Obj } from '../model.ts';
import { CARD_W, GEM_FIT, Num, partMeshes, type ActorContext } from '../render/actors.ts';
import type { Part, Template } from '../render/kit.ts';
import { setMainTexture, type ActorFx, type MatDef, type SceneMaterial } from '../render/materials.ts';
import { formatStat, TONES } from '../render/numbers.ts';
import { setFloat } from '../render/rig.ts';
import {
  handMark, liveCardText, nameTexture, NAME_BOX, NO_MARKS, PRINTED, runeMat, textShare, textTexture, TEXT_BOX, wordQuad, wordsMesh,
  type CardMarks, type CardWords,
} from './actors.ts';
import { costTone } from './cost-gem.ts';
import { PREVIEW_KEY } from './preview.ts';
import type { SignatureCard } from './signature.ts';
import { withPicture } from './signature-recipes.ts';
import { between, TEXT_OFF, textShareAt, type TextPlaces, type TextShare } from './signature-text.ts';
import type { CardLook } from './standard.ts';

type Rgb = readonly [number, number, number];

/** `_Color` of the class's part of the frame (`layout.json`, `code.signature.classColors`); a location's own. */
export const CLASS_COLORS: Readonly<Record<string, Rgb>> = {
  NEUTRAL: [0.7, 0.7, 0.7], DEATHKNIGHT: [0.0667, 0.5294, 0.5843], DEMONHUNTER: [0.0902, 0.2275, 0.1961], DRUID: [0.42, 0.29, 0.14],
  HUNTER: [0.26, 0.54, 0.18], MAGE: [0.44, 0.48, 0.69], PALADIN: [0.71, 0.49, 0.2], PRIEST: [1, 1, 1], ROGUE: [0.23, 0.23, 0.23],
  SHAMAN: [0, 0.32, 0.71], WARLOCK: [0.33, 0.2, 0.4], WARRIOR: [0.43, 0.14, 0.14],
};
export const LOCATION_COLORS: Readonly<Record<string, Rgb>> = {
  NEUTRAL: [0.7, 0.7, 0.7], DEATHKNIGHT: [0.07, 0.53, 0.58], DEMONHUNTER: [0.1406, 0.3773, 0.3247], DRUID: [0.3301, 0.2281, 0.1105],
  HUNTER: [0.1492, 0.3679, 0.0885], MAGE: [0.3037, 0.5386, 0.8584], PALADIN: [0.6792, 0.4239, 0.0865], PRIEST: [0.8207, 0.8207, 0.8207],
  ROGUE: [0.1981, 0.1981, 0.1981], SHAMAN: [0, 0.2101, 0.5377], WARLOCK: [0.3967, 0.1721, 0.5], WARRIOR: [0.5566, 0.1128, 0.1762],
};
/** `_tint` of every rarity's gem but the oldest frame's (`code.signature.gemTint`). */
export const GEM_TINT = 0.549;

const RIBBON = 'Custom/Card/UnlitDualClassTextureTint';

/** The class's part of the frame in the colours of the card's classes. */
export function classRibbon(def: MatDef, { type, cardClass, second }: Pick<CardLook, 'type' | 'cardClass' | 'second'>): MatDef {
  const colors = type === 'LOCATION' ? LOCATION_COLORS : CLASS_COLORS;
  const own = colors[cardClass] ?? CLASS_COLORS.NEUTRAL ?? [1, 1, 1];
  const other = colors[second];
  return {
    ...def, floats: { ...def.floats, _EnableDualClass: other ? 1 : 0 },
    colors: { ...def.colors, _Color: [...own, 1], ...(other && { _SecondColor: [...other, 1] }) },
  };
}

/** The gem a card of `rarity` has: a free one's is a common one's; '' without one. */
export const gemRarity = (rarity: string): string => {
  const r = rarity === 'FREE' ? 'COMMON' : rarity;
  return r === 'COMMON' || r === 'RARE' || r === 'EPIC' || r === 'LEGENDARY' ? r : '';
};

/**
 * The gem's material: of the frames with a gem mesh for each rarity its light is one for all; the oldest frame's one gem
 * takes its place in the texture and its light from the rarity's gem of the plain cards (`usual`).
 */
export function gemMaterial(def: MatDef, usual: MatDef | null): MatDef {
  if (def.shader !== 'Hero/Diffuse/DiffuseAlphaMaskScroller') return def;
  if (!usual) return { ...def, colors: { ...def.colors, _tint: [GEM_TINT, GEM_TINT, GEM_TINT, 1] } };
  const [main, from] = [def.tex._MainTex, usual.tex._MainTex];
  const tint = usual.colors._tint;
  return {
    ...def, tex: { ...def.tex, ...(main && from && { _MainTex: { ...main, scale: from.scale, offset: from.offset } }) },
    colors: { ...def.colors, ...(tint && { _tint: tint }) },
  };
}

const GEM = /\/RarityGem_(?:(Common|Rare|Epic|Legendary)_)?Mesh$/;

/** The parts of a card: what its rarity, its races (the oldest frame's plates) and its runes switch on. */
export function faceParts(t: Template, card: SignatureCard, look: CardLook, marks: CardMarks, ctx: Pick<ActorContext, 'kit'>): Part[] {
  const rarity = gemRarity(look.rarity);
  const parts = t.parts.flatMap((p): Part[] => {
    if (p.name.endsWith('/RacePlate_Mesh') && marks.races !== 1) return [];
    if (p.name.endsWith('/Multi_RacePlate_Mesh ') && marks.races < 2) return [];
    if (!handMark(p.name, marks, t.runes)) return [];
    const gem = GEM.exec(p.name);
    if (gem) {
      if (!rarity || (gem[1] && gem[1].toUpperCase() !== rarity)) return [];
      const id = gem[1] ? undefined : ctx.kit.section?.rarityGems?.[rarity];
      const usual = id ? ctx.kit.poolMaterial?.(id) ?? null : null;
      return [{ ...p, mats: p.mats.map((m) => gemMaterial(m, usual)) }];
    }
    const rune = runeMat(p.name, marks.runes, t.runes);
    if (rune) return [{ ...p, mats: p.mats.map(() => rune) }];
    return [p.mats.some((m) => m.shader === RIBBON) ? { ...p, mats: p.mats.map((m) => (m.shader === RIBBON ? classRibbon(m, look) : m)) } : p];
  });
  return withPicture(parts, card, ctx.kit.poolTexture);
}

/**
 * What is seen of a card from above: what its outline goes round. The picture counts by the prefab's shader
 * (`Unlit_Portrait`, one of the silhouette's): by the card's own the outline would go round the inside of the frame too.
 */
export const facePlain = (parts: readonly Part[]): Part[] =>
  parts.filter((p) => !p.name.includes('/RuneBanner/') && !GEM.test(p.name) && !/\/(TextGradient|Divider)$/.test(p.name))
    .map((p) => (p.portrait === null ? p : { ...p, mats: p.mats.map((m, k) => (k === p.portrait ? { ...m, shader: 'Custom/Card/Unlit_Portrait' } : m)) }));

/** The race line is this much smaller than the plate it is drawn for: `m_FontSize` 37 where the plate's is 40. */
const RACE_LINE = 37 / 40;

/**
 * How large the face is where the cards beside it are the ready renders: a render drawn 250 px wide has a frame of 204
 * (`STD_CARD_W`), the prefab's frame is 1.978 wide. In our hand (`code.hand.scale`) and in the preview it is the
 * prefab's own size.
 */
export const BESIDE_RENDERS = (CARD_W * (204 / 250)) / 1.978;

/** The size of the face of `o` in its actor; `renders`: the other cards are ready renders, not the prefabs. */
export const faceScale = (o: Pick<Obj, 'kind' | 'key'>, renders: boolean): number => (!renders || o.kind === 'hand' || o.key === PREVIEW_KEY ? 1 : BESIDE_RENDERS);

interface Word { mesh: THREE.Mesh; owned: { dispose(): void }[] }

export class SignatureFace {
  readonly group = new THREE.Group();
  readonly parts: readonly Part[];
  readonly card: SignatureCard;
  private readonly ctx: ActorContext;
  private readonly fx: ActorFx;
  private readonly t: Template;
  private readonly cardId: string;
  private readonly type: string;
  private readonly marks: CardMarks;
  private readonly portraits: SceneMaterial[] = [];
  private readonly nums: { cost: Num | null; attack: Num | null; health: Num | null };
  private readonly divider: THREE.Object3D | undefined;
  private readonly gradient: THREE.Object3D | undefined;
  private words: CardWords | null = null;
  private name: Word | null = null;
  private race: Word | null = null;
  private text: (Word & { shown: string }) | null = null;
  /** The opacity of the text and of the race's line, with the card's own. */
  private readonly textFade = { value: 1 };
  private readonly raceFade = { value: 1 };
  private readonly share: TextShare = { text: 1, race: 1, sunk: 0, slid: 0 };
  /** Where the text's things stand now; the words made later take their place from it. */
  private placed = Number.NaN;

  /** Its materials go into the actor's `mats`. */
  constructor(ctx: ActorContext, fx: ActorFx, mats: SceneMaterial[], t: Template, card: SignatureCard, cardId: string, look: CardLook) {
    this.ctx = ctx;
    this.fx = fx;
    this.t = t;
    this.card = card;
    this.cardId = cardId;
    this.type = look.type;
    const marks = ctx.cardMarks?.(cardId) ?? NO_MARKS;
    this.marks = look.type === 'MINION' ? marks : { races: 0, runes: marks.runes };
    this.parts = faceParts(t, card, look, this.marks, ctx);
    for (const m of partMeshes(this.parts, ctx, fx, mats, this.portraits)) this.group.add(m);
    this.divider = this.group.children.find((m) => m.name.endsWith('/Divider'));
    this.gradient = this.group.children.find((m) => m.name.endsWith('/TextGradient'));
    const num = (key: string): Num | null => {
      const at = t.anchors[key];
      const em = t.ems?.[key];
      if (!at || em === undefined) return null;
      const n = new Num(ctx.digits, fx.fade, em, at, { fit: GEM_FIT * 1.2, uber: true });
      this.group.add(n.mesh);
      return n;
    };
    this.nums = {
      cost: num('CostUberText'),
      attack: look.type === 'MINION' || look.type === 'WEAPON' ? num('AttackUberText') : null,
      health: look.type === 'SPELL' ? null : num(look.type === 'HERO' ? 'ArmorUberText' : 'HealthUberText'),
    };
  }

  update(o: Obj, look: CardLook): void {
    this.group.scale.setScalar(faceScale(o, this.ctx.signature?.renders === true));
    if (!this.ctx.probe) {
      const picture = this.ctx.signature?.picture(this.cardId) ?? null;
      for (const m of this.portraits) setMainTexture(m, picture);
    }
    this.nums.cost?.set(String(look.cost), TONES[costTone(look)], true);
    this.nums.attack?.set(formatStat(o.attack, this.ctx.lang), TONES[o.attackTone], true);
    const hero = this.type === 'HERO';
    const health = hero ? o.armor : o.health;
    this.nums.health?.set(formatStat(health, this.ctx.lang), hero ? TONES.plain : TONES[o.healthTone], !hero || health > 0);
    const w = this.ctx.probe ? null : this.ctx.words?.(this.cardId, this.type) ?? null;
    if (!this.name || (w && w.texture !== this.words?.texture)) {
      this.words = w ?? this.words;
      this.setName();
      this.setRace();
      this.dropText();
      this.placed = Number.NaN;
    }
    this.setText(liveCardText(this.ctx.cardText?.(this.cardId) ?? '', look.live));
    // At rest a card in the hand has no text, one shown large has it (`Obj.text`).
    this.place(o.text ?? (o.kind === 'hand' ? TEXT_OFF.whole : 0));
  }

  /** The name, the line under it, the text and its gradient `ms` into their going away. */
  private place(ms: number): void {
    const s = this.t.texts ? textShareAt(Math.max(ms, 0), this.share) : this.share;
    this.textFade.value = this.fx.fade.value * s.text;
    this.raceFade.value = this.fx.fade.value * s.race;
    if (this.text) this.text.mesh.visible = s.text > 0;
    if (this.race) this.race.mesh.visible = s.race > 0;
    const states = this.t.texts;
    if (!states || ms === this.placed) return;
    this.placed = ms;
    const shown = this.text ? states.on : states.bare;
    const move = (mesh: THREE.Object3D | undefined, node: keyof TextPlaces, u: number): void => {
      const [a, b] = [shown[node], states.off[node]];
      if (!mesh || !a || !b) return;
      between(a, b, u, mesh.matrix);
      mesh.matrixWorldNeedsUpdate = true;
    };
    move(this.name?.mesh, 'name', s.slid);
    move(this.divider, 'divider', s.slid);
    move(this.gradient, 'gradient', s.slid);
    move(this.text?.mesh, 'text', s.sunk);
    if (this.divider) {
      this.divider.visible = s.text > 0;
      setFloat(this.divider, '_Color.a', s.text);
    }
  }

  private add(mesh: THREE.Mesh, own: { dispose(): void }[]): Word {
    this.group.add(mesh);
    return { mesh, owned: [mesh.material as THREE.Material, ...own] };
  }

  private setName(): void {
    drop(this.name);
    this.name = null;
    const { strip, anchors } = this.t;
    const at = strip?.matrix ?? anchors.NameUberText;
    if (!at) return;
    if (this.words) {
      const [w, h] = this.words.layout.name.box;
      const own = strip ? null : new THREE.PlaneGeometry(w, h);
      this.name = this.add(wordsMesh(own ?? (strip as NonNullable<Template['strip']>).geometry, at, this.words, 'name', this.fx.fade), own ? [own] : []);
      return;
    }
    // Until the words' picture comes, or without one.
    const tex = nameTexture(this.ctx.cardName?.(this.cardId) ?? '');
    if (!tex) return;
    this.ctx.upload?.(tex);
    this.name = this.canvas(tex, NAME_BOX.w * 1.06, NAME_BOX.w * 1.06 * (82 / 512), anchors.NameUberText ?? at, this.fx.fade);
  }

  /** A picture drawn on a canvas, lying at `at` with its scale. */
  private canvas(tex: THREE.Texture, w: number, h: number, at: THREE.Matrix4, fade: { value: number }): Word {
    const owned: { dispose(): void }[] = [];
    const mesh = wordQuad(tex, w, h, undefined, fade, owned);
    // `wordQuad` lies on the table; an anchor stands, as `UberText` does.
    mesh.geometry.rotateX(-Math.PI / 2);
    mesh.matrixAutoUpdate = false;
    mesh.matrix.copy(at);
    this.group.add(mesh);
    return { mesh, owned };
  }

  /** The race over the card's bottom edge in the frame's own colour; on the oldest frame the plate's words. */
  private setRace(): void {
    drop(this.race);
    this.race = null;
    const { words: w } = this;
    if (!w || this.marks.races === 0) return;
    const part = this.marks.races > 1 ? 'multiRace' : 'race';
    const l = w.layout[part];
    const at = this.t.anchors[part === 'race' ? 'RaceUberText' : 'MultiRaceUberText'];
    if (!l || !at) return;
    const line = this.t.texts !== undefined;
    const k = line ? RACE_LINE : 1;
    const geo = new THREE.PlaneGeometry(l.box[0] * k, l.box[1] * k);
    const mesh = wordsMesh(geo, at, w, part, this.raceFade);
    if (line) paint(mesh, this.t.texts?.race ?? [1, 1, 1], true);
    this.race = this.add(mesh, [geo]);
  }

  private dropText(): void {
    drop(this.text);
    this.text = null;
  }

  /** The card's text as `StdCardActor.setText` has it, white. */
  private setText(shown: string): void {
    const at = this.t.anchors.PowersUberText;
    const w = this.words;
    const printed = w !== null && shown === liveCardText(this.ctx.cardText?.(this.cardId) ?? '', PRINTED);
    const key = shown && printed ? `\u0000${shown}` : shown;
    if (!at || key === (this.text?.shown ?? '')) return;
    this.dropText();
    this.placed = Number.NaN;
    if (!shown) return;
    if (printed) {
      const share = textShare(w.layout, this.marks.races);
      const [bw, bh] = w.layout.text.box;
      const geo = new THREE.PlaneGeometry(bw, bh * share).translate(0, (bh * (1 - share)) / 2, 0);
      const mesh = wordsMesh(geo, at, w, 'text', this.textFade, share);
      paint(mesh, [1, 1, 1], false);
      this.text = { ...this.add(mesh, [geo]), shown: key };
      return;
    }
    const tex = textTexture(shown);
    if (!tex) return;
    this.ctx.upload?.(tex);
    this.text = { ...this.canvas(tex, TEXT_BOX.w, TEXT_BOX.h, at, this.textFade), shown: key };
  }

  /** The words and the numbers; the materials of the parts are the actor's. */
  dispose(): void {
    this.group.removeFromParent();
    drop(this.name);
    drop(this.race);
    this.dropText();
    for (const n of Object.values(this.nums)) n?.dispose();
  }
}

/** Words of a picture in `rgb`; `fill`: by the mask of their fill, without the outline drawn round it. */
function paint(mesh: THREE.Mesh, rgb: Rgb, fill: boolean): void {
  const u = (mesh.material as THREE.ShaderMaterial).uniforms;
  (u.uColour?.value as THREE.Color).setRGB(...rgb);
  if (!fill || !u.uShape || !u.uFill) return;
  (u.uShape.value as THREE.Vector4).copy(u.uFill.value as THREE.Vector4);
  (u.uFill.value as THREE.Vector4).set(0, 0, 0, 0);
}

function drop(w: Word | null): void {
  w?.mesh.removeFromParent();
  for (const d of w?.owned ?? []) d.dispose();
}

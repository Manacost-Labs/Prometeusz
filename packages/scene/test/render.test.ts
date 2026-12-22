import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { STAT_LOOK } from '../src/render/num-look.ts';
import { outline } from '../src/hit.ts';
import type { Mark } from '../src/marks.ts';
import type { Obj } from '../src/model.ts';
import { ICONS, PALETTE } from '../src/palette.ts';
import { attackMaterial, createActor, fillMasks, GEM_FIT, handOutline, HIGHLIGHT_FRAG, HIGHLIGHT_VERT, OUTLINE_FRAG, type ActorContext } from '../src/render/actors.ts';
import { disposeKit, type Kit, type Part, type Template } from '../src/render/kit.ts';
import { actorFx, type MatDef } from '../src/render/materials.ts';
import { drawPartners, drawStepMarks } from '../src/render/marks-draw.ts';
import { Digits, type BmFont } from '../src/render/numbers.ts';
import { coinLevels } from '../src/render/coins.ts';
import { boardGroup, Crossfade, freeRenderer, msaaFor, plateShown } from '../src/render/view.ts';
import { templatesOf } from '../src/render/needs.ts';
import { crossfadeAlpha } from '../src/choreo.ts';
import { VIDEO } from '../src/timings.ts';
import { partnerWord, StepScenes } from '../src/scene.ts';
import { fixtureReplay } from './fixtures.ts';

/** A synthetic atlas: digits 40 units of advance on an 80-unit line. */
function font(): BmFont {
  const glyphs = new Map<string, { x: number; y: number; w: number; h: number; xo: number; yo: number; adv: number }>();
  '0123456789,.kM-'.split('').forEach((ch, i) => {
    const narrow = ch === ',' || ch === '.';
    glyphs.set(ch, { x: i * 50, y: 0, w: narrow ? 16 : 44, h: 70, xo: -2, yo: 5, adv: narrow ? 14 : 40 });
  });
  return { lineHeight: 80, base: 64, scaleW: 1024, scaleH: 128, glyphs };
}

const digits = new Digits(font(), new THREE.Texture());

const BANNER: MatDef = {
  name: 'Bacon_TechLevelBanner', shader: 'Custom/Card/Diffuse', queue: -1,
  tex: { _MainTex: { url: 'banner', scale: [1, 1], offset: [0, 0], clamp: [false, false] } }, floats: {}, colors: {},
};
/** The tier flag of `Card_Play_Ally` as the section kit cuts it: the shield and the stars of tiers 1 and 2. */
const FLAG: Part[] = ['Bacon_TechLevel_Shield', 'Stars/Lv1/Bacon_TechLevel_Star (1)', 'Stars/Lv2/Bacon_TechLevel_Star (2)', 'Stars/Lv2/Bacon_TechLevel_Star (3)']
  .map((name, order) => ({ name: `Card_Play_Ally/TierShield/Root/${name}`, geometry: new THREE.BufferGeometry(), matrix: new THREE.Matrix4(), mats: [BANNER], portrait: null, order }));

function context(flag = false): ActorContext {
  const at = (x: number, z: number): THREE.Matrix4 => new THREE.Matrix4().makeTranslation(x, 0, z);
  const kit: Kit = {
    boards: { tavern: [], combat: [] },
    templates: {
      minion: { parts: [], anchors: { AttackUberText: at(-0.6, -0.7), HealthUberText: at(0.6, -0.7) } },
      minionGolden: { parts: [], anchors: { AttackUberText: at(-0.65, -0.75), HealthUberText: at(0.65, -0.75) } },
      hero: { parts: [], anchors: { HealthUberText: at(0.55, -0.6) } },
      ...(flag ? { tierShield: { parts: FLAG, anchors: { TierShield: at(0, 0.97) } } } : {}),
    },
    ensure: () => Promise.resolve(),
  };
  const tex = new THREE.Texture();
  return {
    kit, tex: () => tex, digits, lang: 'ru', partnerWord: 'Напарник',
    art: () => tex, render: () => tex, image: () => null, goldenOf: (id) => `${id}_G`,
  };
}

const replay = fixtureReplay('battlegrounds-steps');
const steps = new StepScenes(replay);
const all = (kind: Obj['kind']): Obj[] => {
  for (let i = 0; i < steps.count; i++) {
    const found = Object.values(steps.snapshot(i).objects).filter((o) => o.kind === kind);
    if (found.length > 0) return found;
  }
  throw new Error(`no ${kind} in the fixture`);
};

/** The digit meshes in the actor's tree (their material samples the atlas). */
function digitMeshes(root: THREE.Object3D): THREE.Object3D[] {
  const out: THREE.Object3D[] = [];
  root.traverse((ob) => {
    const m = (ob as Partial<THREE.Mesh>).material;
    if (m instanceof THREE.ShaderMaterial && m.uniforms.map?.value === digits.texture) out.push(ob);
  });
  return out;
}

describe('a minion that turns golden where it stands (review M4)', () => {
  it('keeps exactly its two numbers: the old frame takes its digits along', () => {
    const minion = all('minion')[0] as Obj;
    const a = createActor('minion', context());
    a.apply({ ...minion, golden: false });
    expect(digitMeshes(a.root)).toHaveLength(2);
    a.apply({ ...minion, golden: true });
    expect(digitMeshes(a.root)).toHaveLength(2);
    a.apply({ ...minion, golden: false });
    expect(digitMeshes(a.root)).toHaveLength(2);
    a.dispose();
    expect(a.root.parent).toBeNull();
  });
});

describe('numbers fit their gem (QA Q3)', () => {
  const width = (text: string, max?: number): number => {
    const geo = new THREE.BufferGeometry();
    digits.layout(text, 0.5, geo, max);
    geo.computeBoundingBox();
    const box = geo.boundingBox as THREE.Box3;
    return box.max.x - box.min.x;
  };

  it('"2,9k" shrinks to the gem; a short number keeps its size', () => {
    expect(width('2,9k')).toBeGreaterThan(GEM_FIT);
    expect(width('2,9k', GEM_FIT)).toBeCloseTo(GEM_FIT, 5);
    expect(width('7', GEM_FIT)).toBeCloseTo(width('7'), 5);
    expect(width('12', GEM_FIT)).toBeCloseTo(width('12'), 5);
  });

  it('stays centered on the gem', () => {
    const geo = new THREE.BufferGeometry();
    digits.layout('2,9k', 0.5, geo, GEM_FIT);
    geo.computeBoundingBox();
    const box = geo.boundingBox as THREE.Box3;
    expect(box.min.x + box.max.x).toBeCloseTo(0, 5);
  });
});

describe('the actors fit their stat numbers to the gem (QA Q3, repeat check)', () => {
  /** Widths of the digit meshes' text in the actor (geometry of each number, in its own units). */
  const widths = (root: THREE.Object3D): number[] => digitMeshes(root).filter((m) => m.visible).map((m) => {
    const geo = (m as Partial<THREE.Mesh>).geometry as THREE.BufferGeometry;
    geo.computeBoundingBox();
    const box = geo.boundingBox as THREE.Box3;
    return box.max.x - box.min.x;
  });

  it('a minion with 2900 attack and health: both numbers within GEM_FIT', () => {
    const a = createActor('minion', context());
    a.apply({ ...(all('minion')[0] as Obj), attack: 2900, health: 2900, golden: false });
    const w = widths(a.root);
    expect(w).toHaveLength(2);
    for (const x of w) expect(x).toBeLessThanOrEqual(GEM_FIT + 1e-6);
    expect(Math.max(...w)).toBeGreaterThan(GEM_FIT * 0.9);
  });

  it("a hero with 2900 health: the number within GEM_FIT", () => {
    const a = createActor('hero', context());
    a.apply({ ...(all('hero')[0] as Obj), health: 2900, armor: 0 });
    const w = widths(a.root);
    expect(w).toHaveLength(1);
    expect(w[0]).toBeLessThanOrEqual(GEM_FIT + 1e-6);
  });
});

describe('a hand card shows its live stats over the render (owner 17.12)', () => {
  const gem = new THREE.Texture();
  const ctx = (): ActorContext => ({
    ...context(),
    render: id => {
      const tex = new THREE.Texture();
      tex.image = { width: 512, height: id.endsWith('_G') ? 725 : 705 };
      return tex;
    },
    image: (key) => (key.startsWith('minion.') ? gem : null),
  });
  const shown = (root: THREE.Object3D): { digits: number; gems: number } => {
    let gems = 0;
    root.traverse((ob) => {
      const m = (ob as Partial<THREE.Mesh>).material;
      if (ob.visible && m instanceof THREE.ShaderMaterial && m.uniforms.map?.value === gem) gems++;
    });
    return { digits: digitMeshes(root).filter((m) => m.visible).length, gems };
  };
  const card = { ...(all('hand')[0] as Obj), cardId: 'BG_TEST', attack: 3, health: 2 };

  it('as printed: no gems over the render', () => {
    const a = createActor('hand', ctx());
    a.apply({ ...card, attackTone: 'plain', healthTone: 'plain' });
    expect(shown(a.root)).toEqual({ digits: 0, gems: 0 });
  });

  it('a buffed attack: its gem and number; the health stays the render\'s', () => {
    const a = createActor('hand', ctx());
    a.apply({ ...card, attack: 7, attackTone: 'buffed', healthTone: 'plain' });
    expect(shown(a.root)).toEqual({ digits: 1, gems: 1 });
    a.apply({ ...card, attack: 7, health: 9, attackTone: 'buffed', healthTone: 'buffed' });
    expect(shown(a.root)).toEqual({ digits: 2, gems: 2 });
  });

  it('a golden card: the golden frame gems alone', () => {
    const a = createActor('hand', ctx());
    a.apply({ ...card, golden: false, attack: 7, attackTone: 'buffed', healthTone: 'plain' });
    expect(shown(a.root)).toEqual({ digits: 1, gems: 1 });
    a.apply({ ...card, golden: true, attack: 7, health: 9, attackTone: 'buffed', healthTone: 'buffed' });
    expect(shown(a.root)).toEqual({ digits: 2, gems: 2 });
  });

  it('a card back gets none', () => {
    const a = createActor('hand', ctx());
    a.apply({ ...card, cardId: '', attack: 7, attackTone: 'buffed' });
    expect(shown(a.root).gems).toBe(0);
  });
});

describe('the word of the partner mark (review m9, QA)', () => {
  it("the player's string when given, else ours by lang", () => {
    expect(partnerWord({ partner: 'Teammate' }, 'ru')).toBe('Teammate');
    expect(partnerWord(undefined, 'ru')).toBe('Напарник');
    expect(partnerWord({}, 'en')).toBe('Partner');
  });
});

describe('a rejected createScene keeps the canvas context; dispose loses it (review M5)', () => {
  it('freeRenderer loses the context only when asked', () => {
    const calls: string[] = [];
    const r = { dispose: () => { calls.push('dispose'); }, forceContextLoss: () => { calls.push('lose'); } };
    freeRenderer(r, false);
    expect(calls).toEqual(['dispose']);
    freeRenderer(r, true);
    expect(calls).toEqual(['dispose', 'dispose', 'lose']);
  });
});

/** Is the object drawn: it and every parent visible. */
function shown(ob: THREE.Object3D): boolean {
  for (let o: THREE.Object3D | null = ob; o; o = o.parent) if (!o.visible) return false;
  return true;
}

/** Names of the drawn meshes of the actor's tier flag. */
function flagParts(root: THREE.Object3D): string[] {
  const out: string[] = [];
  root.traverse((ob) => {
    if (ob instanceof THREE.Mesh && ob.name.includes('/TierShield/') && shown(ob)) out.push(ob.name.slice(ob.name.indexOf('Root/') + 5));
  });
  return out.sort();
}

describe('the tavern tier (gaps.md B3, S7)', () => {
  const discs = (root: THREE.Object3D): THREE.Object3D[] => {
    const out: THREE.Object3D[] = [];
    root.traverse((ob) => {
      if ((ob as Partial<THREE.Mesh>).geometry instanceof THREE.CircleGeometry) out.push(ob);
    });
    return out;
  };

  it('no tier on either hero: the game shows none on the opponent in combat', () => {
    const hero = all('hero')[0] as Obj;
    for (const side of ['O', 'L'] as const) {
      const a = createActor('hero', context(true));
      a.apply({ ...hero, side, tier: 5 });
      expect(discs(a.root)).toEqual([]);
      expect(flagParts(a.root)).toEqual([]);
    }
  });

  it("Bob: a pack without the tier badge shows the tier flag of Card_Play_Ally with the stars of the tier, purple as in the game", () => {
    const bob = createActor('bob', context(true));
    bob.apply({ ...(all('bob')[0] as Obj), tier: 2 });
    expect(flagParts(bob.root)).toEqual(['Bacon_TechLevel_Shield', 'Stars/Lv2/Bacon_TechLevel_Star (2)', 'Stars/Lv2/Bacon_TechLevel_Star (3)']);
    let field: THREE.Mesh | undefined;
    bob.root.traverse((ob) => { if (ob instanceof THREE.Mesh && ob.name.endsWith('/Bacon_TechLevel_Shield')) field = ob; });
    // The recording (0:21, 9:23): the field is the texture's own purple, not recoloured.
    expect((field?.material as THREE.ShaderMaterial).fragmentShader).not.toContain('smoothstep');
    bob.apply({ ...(all('bob')[0] as Obj), tier: 1 });
    expect(flagParts(bob.root)).toEqual(['Bacon_TechLevel_Shield', 'Stars/Lv1/Bacon_TechLevel_Star (1)']);
  });

  it("Bob's minions carry the flag of their tier; ours, a tavern spell (its render has its own) and a pack without the flag do not", () => {
    const minion = all('minion')[0] as Obj;
    const offer = createActor('minion', context(true));
    offer.apply({ ...minion, side: 'B', tier: 2 });
    expect(flagParts(offer.root)).toHaveLength(3);
    const ours = createActor('minion', context(true));
    ours.apply({ ...minion, side: 'L', tier: 2 });
    expect(flagParts(ours.root)).toEqual([]);
    const spell = createActor('spell', context(true));
    spell.apply({ ...minion, kind: 'spell', side: 'B', tier: 1 });
    expect(flagParts(spell.root)).toEqual([]);
    const bare = createActor('minion', context(false));
    bare.apply({ ...minion, side: 'B', tier: 2 });
    expect(flagParts(bare.root)).toEqual([]);
  });
});

describe('damage splats (gaps.md G12, G11)', () => {
  const minion = all('minion')[0] as Obj;
  const drawn = (root: THREE.Object3D): THREE.Object3D[] => digitMeshes(root).filter(shown);

  it('a divine shield that took the hit shows "−0"', () => {
    const a = createActor('minion', context());
    a.apply({ ...minion, splat: 1, splatValue: 0 });
    expect(drawn(a.root)).toHaveLength(3);
  });

  it("the splat stays when the dying card is gone; the card's own numbers go with it", () => {
    const a = createActor('minion', context());
    a.apply({ ...minion, alpha: 0, splat: 1, splatValue: 3 });
    expect(a.root.visible).toBe(true);
    expect(drawn(a.root)).toHaveLength(1);
    a.apply({ ...minion, alpha: 0, splat: 0, splatValue: 0 });
    expect(a.root.visible).toBe(false);
  });
});

describe("a splat of the scene section: its prefab root and its number's UberText (owner, P4m's 2-cracks.png)", () => {
  // As the section kit cuts `Card_Play_Ally_DamageSplat` / `Card_Play_BG_Hero_DamageSplat`: the star relative to the
  // prefab root, the root where the actor holds it, the text node tilted 14.67° in its plane and stood flat.
  const star: Part = { name: 'Card_Play_Ally_DamageSplat/BloodSplat_mesh', geometry: new THREE.BufferGeometry(),
    matrix: new THREE.Matrix4().makeTranslation(0.063, 0, -0.277), mats: [BANNER], portrait: null, order: 0 };
  const text = new THREE.Matrix4().compose(new THREE.Vector3(0.065, 0.016, -0.181),
    new THREE.Quaternion(0.701323, -0.090252, 0.090252, 0.701323), new THREE.Vector3(1.027, 1.027, 1.027));
  const root = (s: number): THREE.Matrix4 => new THREE.Matrix4().compose(new THREE.Vector3(-0.077, 0.36, 0.26), new THREE.Quaternion(), new THREE.Vector3(s, s, s));
  const label = { at: text, em: 70 * 7.79 * 0.001, box: [1, 1] as const, fit: true, look: STAT_LOOK };
  const withSplats = (hero: boolean): ActorContext => {
    const ctx = context();
    ctx.kit.templates.splat = { parts: [star], anchors: {}, root: root(1), label };
    if (hero) ctx.kit.templates.heroSplat = { parts: [star], anchors: {}, root: root(0.877), label };
    return ctx;
  };
  const sized = new Digits({ ...font(), size: 64 }, new THREE.Texture());
  const numberOf = (a: { root: THREE.Object3D }): THREE.Object3D => {
    const out: THREE.Object3D[] = [];
    a.root.traverse((ob) => {
      const m = (ob as Partial<THREE.Mesh>).material;
      if (m instanceof THREE.ShaderMaterial && m.uniforms.map?.value === sized.texture && !m.depthTest) out.push(ob);
    });
    const n = out[0];
    if (!n) throw new Error('no splat number');
    return n;
  };

  it("the number lies in its UberText's plane, turned and scaled as the node; one em of the font is the label's em", () => {
    const a = createActor('minion', { ...withSplats(false), digits: sized });
    a.apply({ ...(all('minion')[0] as Obj), golden: false, splat: 1, splatValue: 7 });
    const n = numberOf(a);
    expect(n.matrix.equals(text)).toBe(true);
    // Tilted counter-clockwise on the screen: the text's +X leans up towards Unity +Z (the client's 14.67°).
    const right = new THREE.Vector3(1, 0, 0).transformDirection(n.matrix);
    expect(THREE.MathUtils.radToDeg(Math.atan2(right.z, right.x))).toBeCloseTo(14.67, 1);
    const geo = (n as Partial<THREE.Mesh>).geometry as THREE.BufferGeometry;
    geo.computeBoundingBox();
    const box = geo.boundingBox as THREE.Box3;
    // "-7": the glyphs are 70 px high on a 64 px em.
    expect(box.max.y - box.min.y).toBeCloseTo((70 * label.em) / 64, 6);
    // The splat stands at its prefab root, without a lift or a size of ours, and grows about it.
    const grow = n.parent as THREE.Object3D;
    expect(grow.parent?.matrix.equals(root(1))).toBe(true);
    a.apply({ ...(all('minion')[0] as Obj), golden: false, splat: 0.4, splatValue: 7 });
    expect(grow.scale.x).toBeCloseTo(0.4, 6);
  });

  it('a number wider than the box shrinks into it by its advance (m_ResizeToFit)', () => {
    const geo = new THREE.BufferGeometry();
    // "-1000": 5 x 40 px of advance at 0.5453 / 64 an em is 1.70 units wide: fitted to 1.
    sized.layoutEm('-1000', label.em, geo, 1);
    geo.computeBoundingBox();
    const ink = (geo.boundingBox as THREE.Box3).max.x - (geo.boundingBox as THREE.Box3).min.x;
    // The ink of 5 glyphs (44 px wide, the last ends 4 px past its advance) at 1 / 200 units a pixel.
    expect(ink).toBeCloseTo((4 * 40 + 44) / 200, 6);
    sized.layoutEm('-7', label.em, geo, 1);
    geo.computeBoundingBox();
    expect((geo.boundingBox as THREE.Box3).max.y - (geo.boundingBox as THREE.Box3).min.y).toBeCloseTo((70 * label.em) / 64, 6);
  });

  it("a hero draws its own prefab's splat (root scale 0.877), and the minion's in a pack without it", () => {
    const own = createActor('hero', { ...withSplats(true), digits: sized });
    const hero = all('hero')[0] as Obj;
    own.apply({ ...hero, splat: 1, splatValue: 12 });
    expect((numberOf(own).parent?.parent as THREE.Object3D).matrix.equals(root(0.877))).toBe(true);
    const borrowed = createActor('hero', { ...withSplats(false), digits: sized });
    borrowed.apply({ ...hero, splat: 1, splatValue: 12 });
    expect((numberOf(borrowed).parent?.parent as THREE.Object3D).matrix.equals(root(1))).toBe(true);
    expect(templatesOf({ ...hero, splat: 1 })).toEqual(expect.arrayContaining(['heroSplat', 'splat']));
  });
});

describe("the opponent's leaderboard tile in combat (QA Q4)", () => {
  it("the opponent's leaderboard tile has the target ring", () => {
    const tile = all('leader')[0] as Obj;
    const a = createActor('leader', context());
    const rim = (): THREE.Mesh | undefined => {
      let found: THREE.Mesh | undefined;
      a.root.traverse((ob) => {
        if (ob instanceof THREE.Mesh && ob.material instanceof THREE.MeshBasicMaterial && ob.material.color.getHexString() === PALETTE.target.slice(1)) found = ob;
      });
      return found;
    };
    a.apply({ ...tile, opponent: true });
    expect(rim()?.visible).toBe(true);
    a.apply({ ...tile, opponent: false });
    expect(rim()?.visible).toBe(false);
  });
});

/** A 2D context that records what is drawn. */
function recorder(): { g: CanvasRenderingContext2D; calls: [string, unknown[]][] } {
  const calls: [string, unknown[]][] = [];
  const props: Record<string, unknown> = {};
  const g = new Proxy(props, {
    get(t, p: string) {
      if (p in t) return t[p];
      if (p === 'measureText') return (s: string) => ({ width: s.length * 7 });
      return (...args: unknown[]) => { calls.push([p, args]); };
    },
    set(t, p: string, v) {
      t[p] = v;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  return { g, calls };
}

const path = (d: string): Path2D => ({ d }) as unknown as Path2D;
const FRAME = { w: 1600, h: 900 };

describe('the partner mark (QA Q5, review m9)', () => {
  it("draws the player's word above the partner card, inside its width, and the glyph on every partner card", () => {
    const [first, second] = all('minion');
    const one = first as Obj;
    const cards = [{ ...one, partner: true }, { ...(second ?? one), partner: true, x: one.x + 2 }];
    const { g, calls } = recorder();
    drawPartners(g, cards, FRAME, 'Teammate', path);
    const text = calls.filter(([n]) => n === 'fillText');
    expect(text.map(([, a]) => a[0])).toEqual(['Teammate']);
    const [, [, x, y]] = text[0] as [string, [string, number, number]];
    const left = Math.min(...cards.map((o) => outline(o, FRAME.w, FRAME.h)[0]));
    const [l, t, r] = outline(cards.find((o) => outline(o, FRAME.w, FRAME.h)[0] === left) as Obj, FRAME.w, FRAME.h);
    expect(x).toBeGreaterThanOrEqual(l);
    expect(x).toBeLessThan(r);
    expect(y).toBeLessThan(t);
    const glyphs = calls.filter(([n, a]) => n === 'fill' && (a[0] as { d?: string } | undefined)?.d === ICONS.accountMultiple);
    expect(glyphs).toHaveLength(2);
  });
});

describe('step marks (review m10)', () => {
  it('an attack: the sword over the attacker, the crosshairs over the defender, rings along their outlines', () => {
    const [a, b] = all('minion');
    const one = a as Obj;
    const state = { ...steps.snapshot(0), objects: { A: { ...one, key: 'A' }, B: { ...(b ?? one), key: 'B', z: one.z + 3 } } };
    const list: Mark[] = [
      { kind: 'actor', key: 'A' },
      { kind: 'target', key: 'B', attack: true },
      { kind: 'arrow', from: 'A', to: 'B', attack: true },
    ];
    const { g, calls } = recorder();
    drawStepMarks(g, list, 1, state, FRAME, path);
    const icons = calls.filter(([n]) => n === 'fill').map(([, args]) => (args[0] as { d?: string } | undefined)?.d).filter(Boolean);
    expect(icons).toEqual([ICONS.sword, ICONS.crosshairs]);
    const rings = calls.filter(([n]) => n === 'ellipse');
    expect(rings).toHaveLength(2);
    const [l, t, r, bottom] = outline(state.objects.A, FRAME.w, FRAME.h);
    const [, [cx, cy, rx, ry]] = rings[0] as [string, number[]];
    expect(cx).toBeCloseTo((l + r) / 2, 5);
    expect(cy).toBeCloseTo((t + bottom) / 2, 5);
    expect(rx).toBeGreaterThan((r - l) / 2);
    expect(ry).toBeGreaterThan((bottom - t) / 2);
  });
});

describe('the damage plate of the step marks', () => {
  const minion = all('minion')[0] as Obj;
  const state = { ...steps.snapshot(0), objects: { A: { ...minion, key: 'A' } } };
  /** The text, its font size, the plate's left and right edges and its middle, for damage `value` in a frame. */
  function plate(value: number, frame: { w: number; h: number }) {
    const { g, calls } = recorder();
    // As wide as digits are: 0.6 of the font's size each.
    const size = (): number => Number(/(\d+)px/.exec(g.font)?.[1]);
    Object.assign(g, { measureText: (s: string) => ({ width: s.length * 0.6 * size() }) });
    drawStepMarks(g, [{ kind: 'damage', key: 'A', value }], 1, state, frame, path);
    const arcs = calls.filter(([n]) => n === 'arc').map(([, a]) => a as number[]);
    const [text, , y] = calls.find(([n]) => n === 'fillText')?.[1] as [string, number, number];
    const [first = [], second = []] = arcs;
    return { text, size: size(), y, left: (first[0] ?? NaN) - (first[2] ?? NaN), right: (second[0] ?? NaN) + (second[2] ?? NaN), r: first[2] ?? NaN };
  }

  it('is sized by the card: a phone\'s table (849 px of canvas high) reads as a computer\'s', () => {
    for (const frame of [FRAME, { w: 1509, h: 849 }, { w: 3840, h: 2160 }]) {
      const [l, t, r, b] = outline(state.objects.A, frame.w, frame.h);
      const seen = plate(30, frame);
      expect(seen.text).toBe('−30');
      expect(seen.size / (r - l)).toBeGreaterThan(0.35);
      // Over the portrait: under the icon at the card's top, clear of the stats in its lowest third.
      expect(seen.y - seen.r).toBeGreaterThan(t + (b - t) * 0.1);
      expect(seen.y + seen.r).toBeLessThan(b - (b - t) * 0.3);
    }
  });

  it('narrows a long number to the card', () => {
    const [l, , r] = outline(state.objects.A, FRAME.w, FRAME.h);
    for (const value of [2, 200, 2970, 12345]) {
      const seen = plate(value, FRAME);
      expect(seen.right - seen.left).toBeLessThanOrEqual((r - l) * 1.08);
      expect((seen.left + seen.right) / 2).toBeCloseTo((l + r) / 2, 5);
    }
    expect(plate(2970, FRAME).size).toBeLessThan(plate(30, FRAME).size);
  });
});

describe('the P2d actors: leaderboard tile, tavern spell token, tier badge, trinket', () => {
  const def = (shader: string): MatDef => ({ ...BANNER, shader, name: shader });
  const part = (name: string, mats: MatDef[], portrait: number | null = null): Part => ({
    name, geometry: new THREE.BufferGeometry(), matrix: new THREE.Matrix4(), mats, portrait, order: 0,
  });
  const tile = 'PlayerLeaderboardTeamSolo/HistoryTile_Player/PlayerCard 1/RootObject';
  function withTemplates(extra: Partial<Kit['templates']>): ActorContext {
    const ctx = context(true);
    return { ...ctx, kit: { ...ctx.kit, templates: { ...ctx.kit.templates, ...extra } } };
  }
  const leaderCtx = (): ActorContext => withTemplates({
    leaderTile: {
      parts: [
        part(`${tile}/Mesh`, [def('Hero/Diffuse/DiffuseColor'), def('Hero/Unlit/Unlit_Texture')], 1),
        part(`${tile}/XPBar`, [def('Custom/FX/FX_XPBar')]),
        ...['Bacon_Rank1', 'Bacon_Rank2', 'Bacon_Rank3', 'Bacon_Rank4', 'Bacon_Skull', 'Bacon_Swords'].map((n) => part(`${tile}/${n}`, [BANNER])),
      ],
      anchors: { Rank2Text: new THREE.Matrix4(), Rank3Text: new THREE.Matrix4(), Rank4Text: new THREE.Matrix4() },
    },
  });
  const drawn = (root: THREE.Object3D): string[] => {
    const out: string[] = [];
    root.traverse((ob) => { if (ob instanceof THREE.Mesh && ob.name.startsWith(tile) && shown(ob)) out.push(ob.name.slice(tile.length + 1)); });
    return out.sort();
  };
  const leader = (all('leader')[0] as Obj);

  it('a tile: our frame blue and the others red (PlayerLeaderboardSoloTeam), the bar at the health left, the place icon', () => {
    const ours = createActor('leader', leaderCtx());
    ours.apply({ ...leader, ours: true, rank: 1, health: 15, maxHealth: 30, used: false, fighting: false, opponent: false });
    const mesh = (root: THREE.Object3D, name: string): THREE.Mesh => {
      let found: THREE.Mesh | undefined;
      root.traverse((ob) => { if (ob instanceof THREE.Mesh && ob.name === `${tile}/${name}`) found = ob; });
      if (!found) throw new Error(name);
      return found;
    };
    const tint = (root: THREE.Object3D): number[] => {
      const m = mesh(root, 'Mesh').material as THREE.ShaderMaterial[];
      return (m[0]?.uniforms.tint?.value as THREE.Vector4).toArray().slice(0, 3).map((v) => +v.toFixed(3));
    };
    expect(tint(ours.root)).toEqual([0, 0.596, 1]);
    expect(((mesh(ours.root, 'XPBar').material as THREE.ShaderMaterial).uniforms.pct?.value as number)).toBe(0.5);
    expect(drawn(ours.root)).toEqual(['Bacon_Rank1', 'Mesh', 'XPBar']);
    const theirs = createActor('leader', leaderCtx());
    theirs.apply({ ...leader, ours: false, rank: 3, health: 30, maxHealth: 30, fighting: true, opponent: true, used: false });
    expect(tint(theirs.root)).toEqual([0.8, 0.255, 0.255]);
    expect(drawn(theirs.root)).toEqual(['Bacon_Rank3', 'Bacon_Swords', 'Mesh', 'XPBar']);
  });

  it('a dead hero: the skull and no health bar; no icon past the fourth place', () => {
    const dead = createActor('leader', leaderCtx());
    dead.apply({ ...leader, used: true, rank: 0, fighting: false, opponent: false });
    expect(drawn(dead.root)).toEqual(['Bacon_Skull', 'Mesh']);
  });

  it('without the tile in the pack: the flat portrait', () => {
    const flat = createActor('leader', context(true));
    flat.apply(leader);
    let named = 0;
    flat.root.traverse((ob) => { if (ob.name.startsWith(tile)) named++; });
    expect(named).toBe(0);
  });

  const token = 'Card_Play_Bacon_Spell/RootObject';
  const spellCtx = (): ActorContext => withTemplates({
    bobSpell: { parts: [part(`${token}/Card_InPlay_Ability/Mesh`, [BANNER, BANNER], 0)], anchors: {} },
    bobSpellTier: { parts: FLAG.map((p) => ({ ...p, name: p.name.replace('Card_Play_Ally/', `${token}/`) })), anchors: {} },
    spellFrozen: { parts: [part('Card_Play_Bacon_Ability_Frozen/GameObjectContainer/Frozen_mesh', [BANNER])], anchors: {} },
  });

  it("Bob's tavern spell is the client's token with the flag of its tier, iced while the tavern is frozen", () => {
    const spell = all('minion')[0] as Obj;
    const a = createActor('spell', spellCtx());
    a.apply({ ...spell, kind: 'spell', side: 'B', tier: 2, frozen: false });
    expect(flagParts(a.root)).toEqual(['Bacon_TechLevel_Shield', 'Stars/Lv2/Bacon_TechLevel_Star (2)', 'Stars/Lv2/Bacon_TechLevel_Star (3)']);
    const ice = (): boolean => {
      let on = false;
      a.root.traverse((ob) => { if (ob.name.endsWith('/Frozen_mesh') && shown(ob)) on = true; });
      return on;
    };
    expect(ice()).toBe(false);
    a.apply({ ...spell, kind: 'spell', side: 'B', tier: 2, frozen: true });
    expect(ice()).toBe(true);
  });

  it("Bob's tier: BaconTechLevelRibbon with the stars of the tier when the pack has it", () => {
    const badge = FLAG.map((p) => ({ ...p, name: p.name.replace('Card_Play_Ally/TierShield/Root/', 'BaconTechLevelRibbon/Root/Shield/root/') }));
    const bob = createActor('bob', withTemplates({ tierBadge: { parts: badge, anchors: {} } }));
    bob.apply({ ...(all('bob')[0] as Obj), tier: 1 });
    const names: string[] = [];
    bob.root.traverse((ob) => { if (ob instanceof THREE.Mesh && ob.name.startsWith('BaconTechLevelRibbon/') && shown(ob)) names.push(ob.name); });
    expect(names.map((n) => n.slice(n.indexOf('root/') + 5)).sort()).toEqual(['Bacon_TechLevel_Shield', 'Stars/Lv1/Bacon_TechLevel_Star (1)']);
    // The flag of Card_Play_Ally stands in only without the ribbon.
    expect(flagParts(bob.root)).toEqual([]);
  });

  it('a trinket: the medallion with the card portrait in its portrait slot', () => {
    const tex = new THREE.Texture();
    const ctx = { ...withTemplates({ trinket: { parts: [part('Trinket_Medallion_Mesh', [BANNER, def('Custom/Card/Unlit_Portrait')], 1)], anchors: {} } }), art: () => tex };
    const a = createActor('trinket', ctx);
    a.apply({ ...(all('minion')[0] as Obj), kind: 'trinket' });
    let mats: THREE.ShaderMaterial[] = [];
    a.root.traverse((ob) => { if (ob instanceof THREE.Mesh && ob.name === 'Trinket_Medallion_Mesh') mats = ob.material as THREE.ShaderMaterial[]; });
    expect(mats[1]?.uniforms.map?.value).toBe(tex);
  });
});

describe('P4d: coins, the cross-fade, one table of templates', () => {
  it('coins: one per gold of the turn, ten at most, the spent ones 0.44 of a bright one', () => {
    expect(coinLevels(16, 19)).toEqual(Array(10).fill(1));
    expect(coinLevels(0, 6)).toEqual(Array(6).fill(0.44));
    expect(coinLevels(3, 5)).toEqual([1, 1, 1, 0.44, 0.44]);
    expect(coinLevels(0, 0)).toEqual([]);
  });

  it('the cross-fade by the step\'s time: whole at the swap, gone 117 ms later at x1, linearly (13.4 s, 20.03 s; P4n)', () => {
    expect(crossfadeAlpha(-1)).toBe(0);
    expect(crossfadeAlpha(0)).toBe(1);
    expect(crossfadeAlpha(VIDEO.boardFade / 2)).toBeCloseTo(0.5, 6);
    expect(crossfadeAlpha(VIDEO.boardFade)).toBe(0);
    expect([VIDEO.boardSwap, VIDEO.boardFade]).toEqual([17, 117]);
    // The recording's share of the table before: 0.81 at +33, 0.52 at +67, 0.23 at +100 (804 -> 813).
    expect([33, 67, 100].map((t) => +crossfadeAlpha(t - VIDEO.boardSwap).toFixed(2))).toEqual([0.86, 0.57, 0.29]);
  });

  it('every actor asks only for the templates templatesOf names (the set the scene downloads)', () => {
    const asked = new Set<string>();
    const base = context(true);
    const templates = new Proxy({}, { get: (_, name: string) => { asked.add(name); return { parts: [], anchors: {} }; } });
    const ctx: ActorContext = { ...base, kit: { ...base.kit, templates } };
    const objects = Array.from({ length: steps.count }, (_, i) => Object.values(steps.snapshot(i).objects)).flat();
    const looks = objects.flatMap((o) => [o, { ...o, splat: 1, summon: 1, frozen: true, side: 'B' as const, tier: 2, golden: !o.golden }]);
    for (const o of looks) {
      asked.clear();
      createActor(o.kind, ctx).apply(o);
      const allowed = new Set<string>(templatesOf(o));
      for (const name of asked) expect(allowed.has(name), `${o.kind} ${o.key} asked ${name}`).toBe(true);
    }
  });
});

describe('the hero on the table: its armor shield and attack gem, the health gem jumping (P4f)', () => {
  const part = (name: string, at = new THREE.Matrix4()): Part => ({ name, geometry: new THREE.BufferGeometry(), matrix: at, mats: [BANNER], portrait: null, order: 0 });
  const withHero = (): ActorContext => {
    const ctx = context();
    const t = ctx.kit.templates;
    t.hero = { parts: [part('Card_Play_Bacon_Hero/RootObject/HealthObject/Gem_Health', new THREE.Matrix4().makeTranslation(0.55, 0, -0.6))],
      anchors: { HealthUberText: new THREE.Matrix4().makeTranslation(0.55, 0, -0.6), AttackUberText: new THREE.Matrix4().makeTranslation(-0.6, 0, -0.7) } };
    t.armor = { parts: [part('Hero_Armor/Armor/Armor_L_mesh')], anchors: { ArmorText: new THREE.Matrix4().makeTranslation(0.7, 0.4, -0.2) } };
    t.heroAttack = { parts: [part('Card_Play_Bacon_Hero/RootObject/AttackObject/Gem_Attack')], anchors: {} };
    return ctx;
  };
  const named = (root: THREE.Object3D, name: string): THREE.Object3D => {
    let found: THREE.Object3D | undefined;
    root.traverse((ob) => { if (ob.name === name) found = ob; });
    if (!found) throw new Error(name);
    return found;
  };
  const shown = (ob: THREE.Object3D): boolean => {
    for (let p: THREE.Object3D | null = ob; p; p = p.parent) if (!p.visible) return false;
    return true;
  };

  it('the shield with its number while there is armor (owner: "6" without a shield), none without', () => {
    const a = createActor('hero', withHero());
    const hero = all('hero')[0] as Obj;
    a.apply({ ...hero, armor: 6 });
    expect(shown(named(a.root, 'Hero_Armor/Armor/Armor_L_mesh'))).toBe(true);
    expect(digitMeshes(a.root).filter(shown)).toHaveLength(2);
    a.apply({ ...hero, armor: 0 });
    expect(shown(named(a.root, 'Hero_Armor/Armor/Armor_L_mesh'))).toBe(false);
    expect(digitMeshes(a.root).filter(shown)).toHaveLength(1);
  });

  it('the attack gem with its number only while the hero has attack (recording 19.0 s: "3")', () => {
    const a = createActor('hero', withHero());
    const hero = all('hero')[0] as Obj;
    a.apply({ ...hero, attack: 0, armor: 0 });
    expect(shown(named(a.root, 'Card_Play_Bacon_Hero/RootObject/AttackObject/Gem_Attack'))).toBe(false);
    a.apply({ ...hero, attack: 3, armor: 0 });
    expect(shown(named(a.root, 'Card_Play_Bacon_Hero/RootObject/AttackObject/Gem_Attack'))).toBe(true);
    expect(digitMeshes(a.root).filter(shown)).toHaveLength(2);
  });

  it('the health gem and its number grow about the number by hurt (x1.7 at the top)', () => {
    const a = createActor('hero', withHero());
    const gem = named(a.root, 'Card_Play_Bacon_Hero/RootObject/HealthObject/Gem_Health');
    const hero = all('hero')[0] as Obj;
    const size = (): number => new THREE.Vector3().setFromMatrixScale(gem.matrix).x;
    a.apply({ ...hero, hurt: 0 });
    expect(size()).toBeCloseTo(1, 6);
    a.apply({ ...hero, hurt: 1 });
    expect(size()).toBeCloseTo(1 + VIDEO.hurtGrow, 6);
    // About the number's place: the gem's centre (at the number) stays.
    expect(new THREE.Vector3().setFromMatrixPosition(gem.matrix).x).toBeCloseTo(0.55, 6);
    a.apply({ ...hero, hurt: 0 });
    expect(size()).toBeCloseTo(1, 6);
  });

  it('the hero needs its frames, shield and attack gem among its templates', () => {
    expect(templatesOf(all('hero')[0] as Obj)).toEqual(['hero', 'hero:epic', 'hero:legendary', 'armor', 'armorFx', 'heroAttack']);
  });
});

describe('a hit minion: its health gem jumps, its splat grows whole (review P4f m2)', () => {
  const withGem = (): ActorContext => {
    const ctx = context();
    const gem: Part = { name: 'Card_Play_Ally/RootObject/HealthObject/Gem_Health', geometry: new THREE.BufferGeometry(),
      matrix: new THREE.Matrix4().makeTranslation(0.6, 0, -0.7), mats: [BANNER], portrait: null, order: 0 };
    const minion = ctx.kit.templates.minion;
    if (minion) ctx.kit.templates.minion = { ...minion, parts: [gem] };
    return ctx;
  };

  it('the minion\'s health gem and number grow x1.7 about the number at hurt 1', () => {
    const a = createActor('minion', withGem());
    const o = { ...(all('minion')[0] as Obj), golden: false };
    let gem: THREE.Object3D | undefined;
    a.apply({ ...o, hurt: 0 });
    a.root.traverse((ob) => { if (ob.name.endsWith('/HealthObject/Gem_Health')) gem = ob; });
    if (!gem) throw new Error('no gem');
    const size = (): number => new THREE.Vector3().setFromMatrixScale((gem as THREE.Object3D).matrix).x;
    expect(size()).toBeCloseTo(1, 6);
    a.apply({ ...o, hurt: 1 });
    expect(size()).toBeCloseTo(1 + VIDEO.hurtGrow, 6);
    expect(new THREE.Vector3().setFromMatrixPosition(gem.matrix).x).toBeCloseTo(0.6, 6);
  });

  it('a splat at 0.3 is whole and 0.3 of its size; past 1 it is larger', () => {
    const a = createActor('minion', context());
    const o = { ...(all('minion')[0] as Obj), golden: false };
    a.apply({ ...o, splat: 0.3, splatValue: 2 });
    const onTop = (m: THREE.Object3D): THREE.ShaderMaterial | null => {
      const mat: unknown = m instanceof THREE.Mesh ? m.material : null;
      return mat instanceof THREE.ShaderMaterial && !mat.depthTest ? mat : null;
    };
    const number = digitMeshes(a.root).find((m) => onTop(m) !== null);
    if (!number) throw new Error('no splat number');
    expect(onTop(number)?.uniforms.uFade?.value).toBe(1);
    expect(number.parent?.scale.x).toBeCloseTo(0.3, 6);
    a.apply({ ...o, splat: 1.1, splatValue: 2 });
    expect(number.parent?.scale.x).toBeCloseTo(1.1, 6);
  });
});

describe("the attacker's outline frayed by the client's highlight flare (P4i item 6; review P4i m1)", () => {
  const minion = (): Obj => ({ ...(all('minion')[0] as Obj), outline: 1 });
  const ring = (root: THREE.Object3D): THREE.ShaderMaterial | null => {
    let found: THREE.ShaderMaterial | null = null;
    root.traverse((ob) => {
      const m: unknown = ob instanceof THREE.Mesh ? ob.material : null;
      if (m instanceof THREE.ShaderMaterial && 'hasFlare' in m.uniforms) found = m;
    });
    return found;
  };

  it("with the pack's section: HighlightYellow's _FlareTex, repeating; without it a plain band", () => {
    const flare = new THREE.Texture();
    const asked: unknown[] = [];
    const ctx = context();
    ctx.kit.section = { actors: {}, materials: [{ id: 'hy', name: 'HighlightYellow', shader: 'Custom/Selection/Highlight', queue: -1, tex: { _FlareTex: { tex: 'lines', scale: [1, 1], offset: [0, 0] } }, floats: {}, colors: {} }] } as unknown as NonNullable<Kit['section']>;
    ctx.kit.poolTexture = (id) => (id === 'lines' ? { url: 'GenFX_Lines', scale: [1, 1], offset: [0, 0], clamp: [true, true] } : null);
    ctx.tex = (ref) => { asked.push(ref); return flare; };
    const a = createActor('minion', ctx);
    a.apply(minion());
    const mat = ring(a.root);
    expect(mat?.uniforms.hasFlare?.value).toBe(1);
    expect(mat?.uniforms.flare?.value).toBe(flare);
    expect(asked).toContainEqual({ url: 'GenFX_Lines', scale: [1, 1], offset: [0, 0], clamp: [false, false] });
    a.dispose();
    const plain = createActor('minion', context());
    plain.apply(minion());
    expect(ring(plain.root)?.uniforms.hasFlare?.value).toBe(0);
    plain.dispose();
  });
});

describe("the attacker's outline by the pack's highlight state 47, HighlightAutoAttackingInPlay (P2i; P4k item 5)", () => {
  const minion = (): Obj => ({ ...(all('minion')[0] as Obj), outline: 1 });
  const ring = (root: THREE.Object3D): THREE.ShaderMaterial | null => {
    let found: THREE.ShaderMaterial | null = null;
    root.traverse((ob) => {
      const m: unknown = ob instanceof THREE.Mesh ? ob.material : null;
      if (m instanceof THREE.ShaderMaterial && 'hasFlare' in m.uniforms) found = m;
    });
    return found;
  };
  const STATE47 = {
    id: 'auto', name: 'HighlightAutoAttackingInPlay', shader: 'Custom/Selection/Highlight', queue: -1,
    tex: { _FlareTex: { tex: 'lines47', scale: [1, 1], offset: [0, 0] } },
    floats: { _ColorIntensity: 1.6, _Intensity: 1.4, _FlareIntensity: 0.6, _UflareScale: 0.35, _VflareScale: 0.2, _VflareSpeed: 4 },
    colors: { _Colorize: [1, 0.2783, 0.2783, 1], _HiColor: [0.2547, 0, 0.0067, 1] },
  };
  const section = (states: unknown[]): NonNullable<Kit['section']> => ({
    actors: { minion: { behaviours: [{ class: 'HighlightState', path: 'Card_Play_Ally/CardStateMgr/Highlight', fields: { m_HighlightStates: states } }] } },
    materials: [STATE47, { id: 'hy', name: 'HighlightYellow', shader: 'Custom/Selection/Highlight', queue: -1, tex: { _FlareTex: { tex: 'lines', scale: [1, 1], offset: [0, 0] } }, floats: {}, colors: {} }],
  }) as unknown as NonNullable<Kit['section']>;

  it("state 47's material: its flare texture, the band from _HiColor and _Colorize, the tongues, the flare's widths and speed", () => {
    const asked: string[] = [];
    const ctx = context();
    ctx.kit.section = section([{ m_StateType: 3, m_Material: { material: 'hy' } }, { m_StateType: 47, m_Material: { material: 'auto' } }]);
    ctx.kit.poolTexture = (id) => ({ url: id, scale: [1, 1], offset: [0, 0], clamp: [true, true] });
    ctx.tex = (ref) => { asked.push(ref.url); return new THREE.Texture(); };
    expect(attackMaterial(ctx.kit.section)?.name).toBe('HighlightAutoAttackingInPlay');
    const a = createActor('minion', ctx);
    a.apply(minion());
    const u = ring(a.root)?.uniforms;
    expect(asked).toEqual(['lines47']);
    const body = u?.band?.value as THREE.Color;
    // (222, 21, 25) of 255: the core of the recording's band at 858 (R 221-230, G and B 0-28).
    expect([body.r, body.g, body.b].map((v) => Math.round(v * 255))).toEqual([222, 21, 25]);
    const tongue = u?.tongue?.value as THREE.Color;
    expect([tongue.r, tongue.g, tongue.b].map((v) => +v.toFixed(3))).toEqual([0.6, 0.167, 0.167]);
    const uv = u?.flareUv?.value as THREE.Vector3;
    // P4i's widths (the state's are the silhouette's), its speed _VflareSpeed by the client's clock, seconds / 20 (QA P4k Q3).
    expect([uv.x, uv.y, +uv.z.toFixed(3)]).toEqual([0.3, 0.35, 0.2]);
    // The shader reads these uniforms: none is hidden by a local of its name (a local `body` drew the band white).
    const frag = ring(a.root)?.fragmentShader ?? '';
    for (const name of ['band', 'tongue', 'flareUv', 'strength']) {
      expect(frag).toMatch(new RegExp(String.raw`uniform \w+ ${name};`));
      expect(frag, name).not.toMatch(new RegExp(String.raw`(float|vec[234]) ${name}\s*=`));
    }
    a.dispose();
  });

  it("a pack without the table (before P2i): HighlightYellow's flare and the reds of P4i", () => {
    const asked: string[] = [];
    const ctx = context();
    ctx.kit.section = section([{ m_StateType: 3, m_Material: { material: 'hy' } }]);
    ctx.kit.poolTexture = (id) => ({ url: id, scale: [1, 1], offset: [0, 0], clamp: [true, true] });
    ctx.tex = (ref) => { asked.push(ref.url); return new THREE.Texture(); };
    expect(attackMaterial(ctx.kit.section)).toBeNull();
    const a = createActor('minion', ctx);
    a.apply(minion());
    expect(asked).toEqual(['lines']);
    const body = ring(a.root)?.uniforms.band?.value as THREE.Color;
    expect([body.r, body.g, body.b]).toEqual([0.93, 0.03, 0.02]);
    a.dispose();
  });
});

describe("the attacker's outline as the client draws it: Custom/Selection/Highlight on Highlight_Card_Plane (P2j; P4l)", () => {
  const minion = (golden = false): Obj => ({ ...(all('minion')[0] as Obj), outline: 1, golden });
  const STATE47 = {
    id: 'auto', name: 'HighlightAutoAttackingInPlay', shader: 'Custom/Selection/Highlight', queue: -1,
    tex: { _FlareTex: { tex: 'lines47', scale: [1, 1], offset: [0, 0] } },
    floats: { _ColorIntensity: 1.6, _Intensity: 1.4, _FlareIntensity: 0.6, _UflareScale: 0.35, _VflareScale: 0.2, _VflareSpeed: 4, _Seed: 0.0755, _ColorAlphaWeight: 1, _TexCoordTwoWeight: 1 },
    colors: { _Color: [0, 0, 0, 1], _Colorize: [1, 0.2783, 0.2783, 1], _HiColor: [0.2547, 0, 0.0067, 1] },
  };
  const tagged: MatDef = { name: 'card', shader: 'Custom/Card/UnlitTexture', queue: -1, tex: {}, floats: {}, colors: {} };
  const plane = new THREE.Matrix4().compose(new THREE.Vector3(0, 0.17, 0.164), new THREE.Quaternion(0, 1, 0, 0), new THREE.Vector3(3.007, 3.007, 3.007));
  const kitWith = (golden: boolean): ActorContext => {
    const ctx = context();
    ctx.kit.section = { actors: { minion: { behaviours: [{ class: 'HighlightState', path: 'x', fields: { m_HighlightStates: [{ m_StateType: 47, m_Material: { material: 'auto' } }] } }] } }, materials: [STATE47] } as unknown as NonNullable<Kit['section']>;
    ctx.kit.poolTexture = (id) => ({ url: id, scale: [1, 1], offset: [0, 0], clamp: [true, true] });
    const cardPart = (name: string, w: number): Part => ({ name, geometry: new THREE.PlaneGeometry(w, 1.9).rotateX(-Math.PI / 2), matrix: new THREE.Matrix4(), mats: [tagged], portrait: null, order: 1 });
    const planePart = (name: string): Part => ({ name, geometry: new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), matrix: plane, mats: [tagged], portrait: null, order: 7 });
    ctx.kit.templates.minion = { parts: [cardPart('Card_Play_Ally/RootObject/Card_InPlay_Ally/Mesh', 1.4)], anchors: {} };
    ctx.kit.templates.highlight = { parts: [planePart('Card_Play_Ally/CardStateMgr/Highlight/Highlight_Card_Plane')], anchors: {} };
    if (golden) {
      ctx.kit.templates.minionGolden = { parts: [cardPart('Card_Play_Ally_Premium/RootObject/Card_InPlay_Ally/Mesh', 1.6)], anchors: {} };
      ctx.kit.templates.highlightGolden = { parts: [planePart('Card_Play_Ally_Premium/CardStateMgr/Highlight/Highlight_Card_Plane')], anchors: {} };
    }
    return ctx;
  };
  const planeOf = (root: THREE.Object3D): THREE.Mesh | null => {
    let found: THREE.Mesh | null = null;
    root.traverse((ob) => { if (ob instanceof THREE.Mesh && ob.name.endsWith('Highlight_Card_Plane')) found = ob; });
    return found;
  };

  it("state 47's numbers into the program, on the plane's mesh and matrix, its mask the card's silhouette", () => {
    const ctx = kitWith(false);
    const a = createActor('minion', ctx);
    a.apply(minion());
    const mesh = planeOf(a.root);
    if (!mesh) throw new Error('no plane');
    const m = mesh.material as THREE.ShaderMaterial;
    expect(m.fragmentShader).toBe(HIGHLIGHT_FRAG);
    expect(m.vertexShader).toBe(HIGHLIGHT_VERT);
    expect(mesh.geometry).toBe(ctx.kit.templates.highlight?.parts[0]?.geometry);
    expect(mesh.matrix.equals(plane)).toBe(true);
    const u = m.uniforms;
    expect([u.inten?.value, u.flareI?.value, u.uScale?.value, u.vScale?.value, u.vSpeed?.value, u.seed?.value, u.colorI?.value, u.caw?.value, u.uvTwo?.value])
      .toEqual([1.4, 0.6, 0.35, 0.2, 4, 0.0755, 1.6, 1, 1]);
    expect((u.hi?.value as THREE.Vector3).toArray()).toEqual([0.2547, 0, 0.0067]);
    expect((u.col?.value as THREE.Vector3).toArray()).toEqual([0, 0, 0]);
    expect((u.colorize?.value as THREE.Vector4).toArray()).toEqual([1, 0.2783, 0.2783, 1]);
    expect(m.blendSrc).toBe(THREE.SrcAlphaFactor);
    expect(m.blendDst).toBe(THREE.OneMinusSrcAlphaFactor);
    // The mask is made once per template: a second minion shares it.
    const mask = u.mask?.value as THREE.DataTexture;
    expect(mask).toBe(ctx.kit.templates.highlight?.mask);
    expect([mask.image.width, mask.image.height, mask.format]).toEqual([256, 256, THREE.RedFormat]);
    const b = createActor('minion', ctx);
    b.apply(minion());
    expect((planeOf(b.root)?.material as THREE.ShaderMaterial).uniforms.mask?.value).toBe(mask);
    // The track's strength.
    a.apply({ ...minion(), outline: 0.4 });
    expect(u.strength?.value).toBe(0.4);
    a.dispose();
    b.dispose();
  });

  it('a golden minion: the premium actor\'s plane and its own card', () => {
    const ctx = kitWith(true);
    const a = createActor('minion', ctx);
    a.apply(minion(true));
    expect(planeOf(a.root)?.name).toBe('Card_Play_Ally_Premium/CardStateMgr/Highlight/Highlight_Card_Plane');
    expect(ctx.kit.templates.highlightGolden?.mask).toBeDefined();
    expect(ctx.kit.templates.highlight?.mask).toBeUndefined();
    a.dispose();
  });

  it('the formula as P2j read it: m, the flare at (u, m), x, colour and alpha, clamped before our fade', () => {
    expect(HIGHLIGHT_FRAG).toMatch(/float T = time \* 0\.05 \+ seed;/);
    expect(HIGHLIGHT_FRAG).toMatch(/float m = 1\.2 \* inten \* texture2D\(mask, vUv\)\.r;/);
    expect(HIGHLIGHT_FRAG).toMatch(/texture2D\(flare, vec2\(vU \* uScale \+ 0\.05 \* T, m \* vScale \+ vSpeed \* T\)\)\.r/);
    expect(HIGHLIGHT_FRAG).toMatch(/float x = flareI \* 2\.0 \* m \* \(m \+ f \* vW\);/);
    expect(HIGHLIGHT_FRAG).toMatch(/clamp\(vec4\(colorI \* \(hi \* x \* x \+ col \* \(1\.0 - x\)\), x \* \(1\.0 \+ caw \* \(vW - 1\.0\)\)\) \* colorize, 0\.0, 1\.0\)/);
    expect(HIGHLIGHT_FRAG).toMatch(/gl_FragColor = vec4\(o\.rgb, o\.a \* strength \* uFade\);/);
    expect(HIGHLIGHT_VERT).toMatch(/vU = mix\(uv\.x, uv1x\.x, uvTwo\); vW = color4\.r;/);
  });

  it("the warm-up's probe leaves the silhouette for idle time; fillMasks or the first attacker makes it (review P4l m3)", () => {
    const sum = (t: THREE.Texture | undefined): number => ((t as THREE.DataTexture | undefined)?.image.data as Uint8Array | undefined)?.reduce((s, v) => s + v, 0) ?? -1;
    // A probe: the texture is there (the program links), empty, its silhouette pending.
    const ctx = kitWith(false);
    const probe = createActor('minion', { ...ctx, probe: true });
    probe.apply(minion());
    const hl = ctx.kit.templates.highlight;
    expect(sum(hl?.mask)).toBe(0);
    expect(hl?.fill).toBeTypeOf('function');
    const version = hl?.mask?.version ?? 0;
    fillMasks(ctx.kit);
    expect(sum(hl?.mask)).toBeGreaterThan(0);
    expect(hl?.mask?.version).toBeGreaterThan(version);
    expect(hl?.fill).toBeUndefined();
    // The probe's material shares that very texture: filled in place, no new program or texture.
    expect((planeOf(probe.root)?.material as THREE.ShaderMaterial).uniforms.mask?.value).toBe(hl?.mask);
    // An attacker before the idle time makes it at once.
    const early = kitWith(false);
    createActor('minion', { ...early, probe: true }).apply(minion());
    createActor('minion', early).apply(minion());
    expect(sum(early.kit.templates.highlight?.mask)).toBe(sum(hl?.mask));
    expect(early.kit.templates.highlight?.fill).toBeUndefined();
    probe.dispose();
  });

  it("a playable hand card: state 4 of its own prefab on its plane, a mask per shape; none without the plane or the shape", () => {
    const ctx = context();
    const green = { ...STATE47, id: 'green', name: 'GenFX_HighlightGreen' };
    ctx.kit.section = { actors: { 'std.hand.spell': { behaviours: [{ class: 'HighlightState', path: 'x', fields: { m_HighlightStates: [
      { m_StateType: 3, m_Material: { material: 'auto' } }, { m_StateType: 4, m_Material: { material: 'green' } }] } }] } }, materials: [STATE47, green] } as unknown as NonNullable<Kit['section']>;
    const at: Part = { name: 'Card_Hand_Ability/CardStateMgr/Highlight/Highlight_Card_Plane', geometry: new THREE.PlaneGeometry(1, 1), matrix: plane, mats: [tagged], portrait: null, order: 7 };
    const t: Template = { parts: [], anchors: {}, outline: { plane: at, masks: new Map() } };
    const body = new THREE.Group();
    const square = { w: 1, h: 1, opaque: () => true, x: 0, z: 0, width: 1.5, height: 1.5 };
    const make = (c: ActorContext, key: string, shape: typeof square | null, of = t) => handOutline(body, actorFx(), [], c, of, 'std.hand.spell', key, () => shape);
    const mask = (o: ReturnType<typeof make>) => (o?.mesh.material as THREE.ShaderMaterial | undefined)?.uniforms.mask?.value as THREE.DataTexture | undefined;
    const a = make(ctx, 'plain', square);
    expect(a?.strength.value).toBe(1);
    expect(Math.max(...(mask(a)?.image.data as Uint8Array))).toBeGreaterThan(0);
    // The shape is read once per key.
    expect(mask(make(ctx, 'plain', null))).toBe(mask(a));
    expect(mask(make(ctx, 'dragon', square))).not.toBe(mask(a));
    // The warm-up's probe reads nothing.
    expect(mask(make({ ...ctx, probe: true }, 'plain', null))?.image.width).toBe(1);
    expect(make(ctx, 'loading', null)).toBeNull();
    expect(make(ctx, 'plain', square, { parts: [], anchors: {} })).toBeNull();
  });

  it('the minion asks for the plane (review P4l m4: without it the outline falls back to the oval), disposeKit frees the mask', () => {
    expect(templatesOf(minion())).toContain('highlight');
    expect(templatesOf(minion(true))).toContain('highlightGolden');
    const ctx = kitWith(false);
    createActor('minion', ctx).apply(minion());
    const freed = vi.spyOn(ctx.kit.templates.highlight?.mask as THREE.Texture, 'dispose');
    disposeKit(ctx.kit);
    expect(freed).toHaveBeenCalled();
  });

  it('a pack without the plane (before P2j) keeps the oval of P4k', () => {
    const ctx = kitWith(false);
    delete ctx.kit.templates.highlight;
    const a = createActor('minion', ctx);
    a.apply(minion());
    expect(planeOf(a.root)).toBeNull();
    let oval = false;
    a.root.traverse((ob) => { if (ob instanceof THREE.Mesh && ob.material instanceof THREE.ShaderMaterial && 'band' in ob.material.uniforms) oval = true; });
    expect(oval).toBe(true);
    a.dispose();
  });
});

/** A GLSL source without its comments (`// …` to the line's end, `/* … *\/`): a word in a comment is no use (review P4l m5). */
function code(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, ' ');
}

describe("the outlines' programs read every uniform they declare, none hidden by a local (review P4k m3)", () => {
  const shaders = { HIGHLIGHT_FRAG, HIGHLIGHT_VERT, OUTLINE_FRAG };
  for (const [name, src] of Object.entries(shaders)) {
    it(name, () => {
      const uniforms = [...src.matchAll(/uniform \w+ (\w+);/g)].map((m) => m[1] as string);
      const body = code(src.slice(src.indexOf('void main')));
      expect(uniforms.length).toBeGreaterThan(0);
      for (const u of uniforms) {
        expect(body, `${u} declared in main`).not.toMatch(new RegExp(String.raw`\b(float|int|bool|vec[234]|mat[234]|sampler2D)\s+${u}\b`));
        expect(body, `${u} not used`).toMatch(new RegExp(String.raw`\b${u}\b`));
      }
    });
  }

  it("a uniform named only in a comment counts as unused (review P4l m5: the band's solid edge)", () => {
    const src = "uniform float band; void main(){ float a = 1.0; // 1 at the band's solid edge\n /* band */ gl_FragColor = vec4(a); }";
    expect(code(src.slice(src.indexOf('void main')))).not.toMatch(/\bband\b/);
    // The oval's program reads `band` itself, not only in its comment.
    expect(code(OUTLINE_FRAG.slice(OUTLINE_FRAG.indexOf('void main')))).toMatch(/\bband\b/);
  });
});

describe("the sockets' back plates on the combat table (QA P4i Q1, review P4i m1)", () => {
  const plate = (name: string, socket?: 'L' | 'O'): Part => ({
    name, geometry: new THREE.BufferGeometry(), matrix: new THREE.Matrix4(), mats: [BANNER], portrait: null, order: 999,
    decal: socket !== undefined, ...(socket ? { socket } : {}),
  });
  const g = boardGroup([plate('Table'), plate('Board/HeroBackPlate_opponent', 'O'), plate('Board/HeroBackPlate_player', 'L')], context());
  const meshes = g.children.filter((m): m is THREE.Mesh => m instanceof THREE.Mesh);
  const depthWrite = (m: THREE.Mesh): boolean => (m.material as THREE.Material).depthWrite;

  it('a decal writes no depth; each plate knows its socket, the table none', () => {
    expect(meshes.map((m): unknown[] => [m.name, depthWrite(m), m.userData.socket])).toEqual([
      ['Table', true, undefined], ['Board/HeroBackPlate_opponent', false, 'O'], ['Board/HeroBackPlate_player', false, 'L'],
    ]);
  });

  it("only the knocked-out side's plate, only on the combat table", () => {
    expect(plateShown('O', { board: 'combat', crater: '' })).toBe(false);
    expect(plateShown('L', { board: 'combat', crater: '' })).toBe(false);
    expect(plateShown('O', { board: 'combat', crater: 'O' })).toBe(true);
    expect(plateShown('L', { board: 'combat', crater: 'O' })).toBe(false);
    expect(plateShown('L', { board: 'combat', crater: 'L' })).toBe(true);
    expect(plateShown('O', { board: 'tavern', crater: 'O' })).toBe(false);
    expect(plateShown(undefined, { board: 'combat', crater: 'O' })).toBe(false);
  });
});

describe('MSAA by the largest size the canvas can reach (P4g, review m5)', () => {
  it('on at DPR 1 up to 4 Mp; off at DPR 2 and above 4 Mp', () => {
    expect(msaaFor(1527, 858, 1)).toBe(true);
    expect(msaaFor(1920, 1080, 1)).toBe(true);
    expect(msaaFor(2560, 1440, 1)).toBe(true);
    expect(msaaFor(1920, 1080, 1.5)).toBe(false);
    expect(msaaFor(3840, 2160, 1)).toBe(false);
    expect(msaaFor(640, 360, 2)).toBe(false);
    expect(msaaFor(1920, 1080, 3)).toBe(false);
  });

  it('the bounds: DPR 2 is off, 4 Mp is on and one pixel more is off', () => {
    expect(msaaFor(1527, 858, 1)).toBe(true);
    expect(msaaFor(1527, 858, 2)).toBe(false);
    expect(msaaFor(1280, 720, 1.99)).toBe(true);
    expect(msaaFor(1280, 720, 2)).toBe(false);
    expect(msaaFor(2000, 2000, 1)).toBe(true);
    expect(msaaFor(2001, 2000, 1)).toBe(false);
  });

  it("on for a phone's screen at more than DPR 2, on a compact GPU too; a PC at that density is as before", () => {
    expect(msaaFor(393, 852, 3)).toBe(true);
    expect(msaaFor(393, 852, 3, true)).toBe(true);
    expect(msaaFor(412, 915, 2.625, true)).toBe(true);
    expect(msaaFor(375, 667, 2, true)).toBe(false);
    expect(msaaFor(1536, 864, 2.5)).toBe(false);
    expect(msaaFor(1024, 1366, 3)).toBe(false);
  });
});

describe('the board turn: the frame before it, copied (P4g 63e8476, QA P4g Q3)', () => {
  function renderer() {
    const log: string[] = [];
    const r = {
      copyFramebufferToTexture: (_t: unknown, at: THREE.Vector2) => { log.push(`copy ${String(at.x)},${String(at.y)}`); },
      setRenderTarget: (t: unknown) => { log.push(t ? 'target' : 'screen'); },
      clear: () => undefined,
      render: () => { log.push('render'); },
      compile: () => undefined,
    };
    return { r: r as unknown as THREE.WebGLRenderer, log };
  }
  const vp = { x: 8, y: 4, w: 1600, h: 900 };
  const map = (c: Crossfade): unknown => (c as unknown as { material: { map: unknown } }).material.map;
  const frame = (c: Crossfade): unknown => (c as unknown as { frame: unknown }).frame;

  it('a kept frame is the picture of the turn: no second draw of the scene; the overlay draws it while it fades', () => {
    const { r, log } = renderer();
    const c = new Crossfade();
    c.size(800, 450, vp);
    c.keep(r);
    expect(c.kept).toBe(true);
    expect(log).toEqual(['copy 8,4']);
    c.capture(r, new THREE.Scene(), new THREE.PerspectiveCamera());
    expect(log).toEqual(['copy 8,4']);
    expect(map(c)).toBe(frame(c));
    c.overlay(r, 0.5);
    expect(log).toEqual(['copy 8,4', 'render']);
    c.overlay(r, 0);
    c.overlay(r, 0.5);
    expect(log).toEqual(['copy 8,4', 'render']);
  });

  it('a turn with no frame kept before it draws the scene into its texture (the fallback); a resize drops the kept frame', () => {
    const { r, log } = renderer();
    const c = new Crossfade();
    c.size(800, 450, vp);
    c.capture(r, new THREE.Scene(), new THREE.PerspectiveCamera());
    expect(log).toEqual(['target', 'render', 'screen']);
    expect(map(c)).not.toBe(frame(c));
    c.keep(r);
    c.size(960, 540, { x: 0, y: 0, w: 1920, h: 1080 });
    expect(c.kept).toBe(false);
  });

  it('the warm-up draws the overlay once off screen, its texture made first, and puts the target back (P4o)', () => {
    const { r, log } = renderer();
    const off = new THREE.WebGLRenderTarget(16, 16);
    let current: unknown = null;
    Object.assign(r, {
      getRenderTarget: () => current,
      setRenderTarget: (t: unknown) => { current = t; log.push(t === off ? 'off' : t ? 'target' : 'screen'); },
    });
    const c = new Crossfade();
    c.size(800, 450, vp);
    c.warm(r, off);
    expect(log).toEqual(['target', 'off', 'render', 'screen']);
    expect(current).toBeNull();
    // Without a target to draw into: compiled only, as before.
    log.length = 0;
    new Crossfade().warm(r);
    expect(log).toEqual([]);
  });
});

describe('Sharpness: anisotropy from the GPU and 1.5x for a small canvas', () => {
  it('anisotropy is the GPU most, capped at 8, at least 1', async () => {
    const q = await import('../src/render/quality.ts');
    q.setAnisotropy(16);
    expect(q.anisotropy()).toBe(q.ANISOTROPY_WANTED);
    q.setAnisotropy(2);
    expect(q.anisotropy()).toBe(2);
    q.setAnisotropy(0);
    expect(q.anisotropy()).toBe(1);
  });

  it('economical rendering avoids excess samples on small PCs and retains phone detail', async () => {
    const { renderRatio, SUPERSAMPLE_MAX_PIXELS } = await import('../src/render/quality.ts');
    expect(renderRatio(714, 401, 1, true)).toBe(1);
    expect(renderRatio(1200, 675, 1.25, true)).toBe(1.25);
    expect(renderRatio(390, 219, 2, true)).toBe(2);
    expect(renderRatio(1920, 1080, 1, true)).toBe(1);
    for (const [w, h] of [[1920, 1080], [2560, 1440], [3840, 2160]] as const) {
      const ratio = renderRatio(w, h, 2, true);
      expect(Math.round(w * h * ratio * ratio)).toBe(SUPERSAMPLE_MAX_PIXELS);
    }
    expect(msaaFor(1280, 720, 1, true)).toBe(false);
    expect(msaaFor(1280, 720, 1, false)).toBe(true);
  });

  it("a phone's board is drawn at the screen's ratio within the pixel budget, on a compact GPU too", async () => {
    const { renderRatio, SUPERSAMPLE_MAX_PIXELS } = await import('../src/render/quality.ts');
    for (const compact of [false, true]) {
      expect(renderRatio(393, 283, 3, compact)).toBe(3);
      expect(renderRatio(412, 297, 2.625, compact)).toBe(2.625);
      expect(renderRatio(360, 259, 4, compact)).toBe(3);
      const land = renderRatio(610, 343, 3, compact);
      expect(land).toBe(3);
      const full = renderRatio(852, 393, 3, compact);
      expect(full).toBeGreaterThan(2.4);
      expect(852 * 393 * full * full).toBeLessThanOrEqual(SUPERSAMPLE_MAX_PIXELS + 1);
    }
    // A PC's window at 2x and a large one above it keep 2x.
    expect(renderRatio(1130, 635, 2)).toBe(2);
    expect(renderRatio(1130, 635, 3)).toBe(2);
  });

  it('the inline page at 1x is drawn at 1.5x; a full window at 1x stays 1x; 1.5 and 2 keep theirs', async () => {
    const { renderRatio } = await import('../src/render/quality.ts');
    expect(renderRatio(1200, 675, 1)).toBe(1.5);
    expect(renderRatio(1920, 1080, 1)).toBe(1);
    expect(renderRatio(1200, 675, 1.25)).toBe(1.5);
    expect(renderRatio(1920, 1080, 1.5)).toBe(1.5);
    expect(renderRatio(1920, 1080, 3)).toBe(2);
    expect(renderRatio(800, 450, 0)).toBe(1.5);
  });
});

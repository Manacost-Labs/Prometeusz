// What goes on past its event in a Battlegrounds tavern (`tavern-tails.ts`): rows 28, 120, 121 of docs/fidelity.md and the
// hero power that turns back as the next tavern opens.
import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { sceneAt, type Timeline, type Track } from '../src/choreo.ts';
import { LOOK_MAX } from '../src/looks.ts';
import type { Obj } from '../src/model.ts';
import { badgeAt, TILE_POP } from '../src/moves.ts';
import { TileGlow, type Host } from '../src/render/changes.ts';
import { DETAIL_CLIPS, DETAIL_MS } from '../src/render/details.ts';
import { shared } from '../src/render/materials.ts';
import { BadgeSwing } from '../src/render/tier-badge.ts';
import { StepScenes } from '../src/scene.ts';
import type { Clip } from '../src/screens/clips.ts';
import { blank } from '../src/snapshot.ts';
import { synthetic } from './fixtures.ts';
import { packFile } from './pack-data.ts';

const combat = (id: number, hero: string): string[] => [
  `E ${String(id)} O PLAY 0 ${hero} HERO HEALTH=30`, `E ${String(id + 1)} O PLAY 1 BG21_024 MINION ATK=3 HEALTH=4 TECH_LEVEL=2`,
  `M ATTACK 10 ${String(id + 1)}`, `V ${String(id + 1)} DAMAGE 4`, `Y ${String(id + 1)}`, 'f TIE 0 0', `X ${String(id)}`,
];
const HEROES = ['TB_BaconShop_HERO_01', 'BG20_HERO_102', 'BG20_HERO_242'];
/** The hero power used, the tavern upgraded, a combat; then the tile of the next opponent, whose place has changed. */
const replay = synthetic([
  'C HERO - TB_BaconShop_HERO_01,BG20_HERO_102', 'c TB_BaconShop_HERO_01',
  'E 1 L PLAY 0 TB_BaconShop_HERO_01 HERO HEALTH=30', 'E 2 L PLAY 0 TB_BaconShop_HP_001 HERO_POWER COST=1',
  ...HEROES.map((h, i) => `L ${String(i + 1)} ${i === 0 ? 'L' : '-'} ${h} ${String(i + 1)} 30 0 1`),
  'T 1 10', 'V L RESOURCES 10', 'V L PLAYER_TECH_LEVEL 1', 'E 10 L PLAY 1 BG26_146 MINION ATK=3 HEALTH=30 TECH_LEVEL=1',
  'M POWER 2 10', 'V 10 ATK 5',
  'M UPGRADE -', 'V L PLAYER_TECH_LEVEL 2',
  'M TRIGGER 10', 'V 10 ATK 7',
  'F 1 60', ...combat(200, HEROES[1] as string),
  'T 2 90', `L 2 - ${HEROES[1] as string} 3 30 0 1`, `L 3 - ${HEROES[2] as string} 2 30 0 1`, 'M TRIGGER 10', 'V 10 ATK 9',
  'F 2 140', ...combat(300, HEROES[2] as string),
  'T 3 180', 'R 1',
]);
const steps = new StepScenes(replay, undefined, true);
const nth = (kind: string, n = 0): number => replay.steps.map((s, i) => (s.frame.kind === kind ? i : -1)).filter((i) => i >= 0)[n] ?? -1;
const of = (tl: Timeline, key: string, prop: string): Track[] => tl.tracks.filter((t) => t.key === key && t.prop === prop);
const at = (tl: Timeline, key: string, t: number): Obj => sceneAt(tl, t).objects[key] as Obj;

describe("the tier's badge (28)", () => {
  const up = nth('Upgrade');
  const tl = steps.chained(up);

  it('rings from the moment the tier changes, without making the step longer', () => {
    const [tier] = of(tl, 'bob', 'tier');
    const ring = of(tl, 'bob', 'tierTurn').find((t) => t.dur > 0);
    expect(ring).toMatchObject({ start: tier?.start, dur: DETAIL_MS.badge.on, from: 0, to: 1, ease: 'linear' });
    expect(tl.duration).toBeLessThan(DETAIL_MS.badge.on);
    expect(at(tl, 'bob', (tier?.start ?? 0) - 1).tierTurn).toBe(1);
    expect(of(tl, 'bob', 'flash')).toEqual([]);
  });

  it('goes on in the next step from where it was, and stands at rest in the scene of a step', () => {
    const next = steps.chained(up + 1);
    const start = of(tl, 'bob', 'tierTurn').find((t) => t.dur > 0)?.start ?? 0;
    expect(at(next, 'bob', 100).tierTurn).toBeCloseTo((tl.duration + 100 - start) / DETAIL_MS.badge.on);
    expect((steps.timeline(up + 1).prev.objects.bob as Obj).tierTurn).toBe(1);
    expect(LOOK_MAX).toBeGreaterThanOrEqual(DETAIL_MS.badge.on);
  });

  it("is pushed along the table and swings about the shield's own node; at rest it is where it was", () => {
    const group = new THREE.Group();
    group.matrix.makeRotationY(Math.PI).setPosition(1, 2, 3);
    const rest = group.matrix.clone();
    const pivot = new THREE.Matrix4().setPosition(0, 0, 0.5);
    const node = (): THREE.Vector3 => new THREE.Vector3(0, 0, 0.5).applyMatrix4(group.matrix);
    const swing = new BadgeSwing(group, pivot);
    const before = node();
    const ms = 300;
    swing.set(ms / DETAIL_MS.badge.on, 2);
    const { z, turn } = badgeAt(ms);
    expect(Math.abs(turn)).toBeGreaterThan(1);
    const moved = node().sub(before);
    expect(moved.toArray().map((v) => v || 0)).toEqual([expect.closeTo(0), expect.closeTo(0), expect.closeTo(-z / 2)]);
    const [a, b] = [group.matrix, rest].map((m) => new THREE.Quaternion().setFromRotationMatrix(m));
    expect((a as THREE.Quaternion).angleTo(b as THREE.Quaternion)).toBeCloseTo(Math.abs(turn) * Math.PI / 180);
    swing.set(1, 2);
    expect(group.matrix.equals(rest)).toBe(true);
  });
});

describe('the leaderboard', () => {
  it("a tile that changes its place too still slides out in the client's 250 ms, straight (120)", () => {
    const tl = steps.timeline(nth('TurnStart', 1));
    const [x] = of(tl, 'lead:2', 'x');
    expect(of(tl, 'lead:2', 'z')).toHaveLength(1);
    expect(x).toMatchObject({ dur: TILE_POP, ease: 'linear' });
  });

  it('every tile that comes is lit from the moment it is there (121)', () => {
    const tl = steps.timeline(nth('TurnStart'));
    for (const key of ['lead:1', 'lead:2', 'lead:3']) {
      const [alpha] = of(tl, key, 'alpha');
      expect(alpha).toMatchObject({ dur: 0, from: 0, to: 1 });
      expect(of(tl, key, 'revealTurn').find((t) => t.dur > 0)).toMatchObject({ start: alpha?.start, dur: DETAIL_MS.reveal.on, from: 0, to: 1 });
    }
    expect(steps.timeline(nth('TurnStart', 1)).tracks.some((t) => t.prop === 'revealTurn')).toBe(false);
  });

  const key = (t: number, v: number): Clip['curves'][number]['keys'][number] => ({ t, v: [v], in: ['Infinity'], out: ['Infinity'] });
  const CLIP: Clip = {
    name: DETAIL_CLIPS.tileGlow, length: 1.9,
    curves: [{ path: '', prop: 'float', attr: 'material._ColorMul', keys: [key(0, 4), key(1, 2), key(1.9, 0)] }],
  };
  const host = (clip: Clip | undefined): { host: Host; built: THREE.Group[] } => {
    const built: THREE.Group[] = [];
    const build = (): THREE.Group => {
      const group = new THREE.Group();
      group.add(new THREE.Mesh(new THREE.BufferGeometry(), new THREE.ShaderMaterial({ uniforms: { mul: { value: 2 } } })));
      built.push(group);
      return group;
    };
    return { host: { build, clip: () => clip, probe: false, fx: {} } as unknown as Host, built };
  };
  const tile = (revealTurn: number): Obj => ({ ...blank('lead:1', 'leader', [0, 0, 0], 1), revealTurn });
  const mul = (g: THREE.Group | undefined): unknown => ((g?.children[0] as THREE.Mesh).material as THREE.ShaderMaterial).uniforms.mul?.value;
  afterEach(() => { shared.simple.value = 0; });

  it("its light follows the clip's `_ColorMul` and is gone at rest (121)", () => {
    const h = host(CLIP);
    const glow = new TileGlow(h.host);
    glow.draw(tile(1));
    expect(h.built).toHaveLength(0);
    glow.draw(tile(500 / DETAIL_MS.reveal.on));
    expect([h.built[0]?.visible, mul(h.built[0])]).toEqual([true, 4]);
    glow.draw(tile(1200 / DETAIL_MS.reveal.on));
    expect(mul(h.built[0])).toBe(2);
    glow.draw(tile(1));
    expect(h.built[0]?.visible).toBe(false);
  });

  it('there is no light without the clip or on the simple tier (121)', () => {
    const none = host(undefined);
    new TileGlow(none.host).draw(tile(0.5));
    shared.simple.value = 1;
    const simple = host(CLIP);
    new TileGlow(simple.host).draw(tile(0.5));
    expect([...none.built, ...simple.built]).toEqual([]);
  });

  it.skipIf(!packFile('clips.json'))("the light's length is the clip's", () => {
    const { clips } = packFile('clips.json') as { clips: Record<string, { name: string; length: number }> };
    expect((Object.values(clips).find((c) => c.name === DETAIL_CLIPS.tileGlow)?.length ?? 0) * 1000).toBeCloseTo(DETAIL_MS.reveal.on);
  });
});

describe("the hero power's way back", () => {
  it('stays turned over through the combat', () => {
    for (let i = nth('HeroPower'); i < nth('TurnStart', 1); i++) expect((steps.timeline(i).next.objects.c2 as Obj).used).toBe(true);
  });

  it('turns back as the next tavern opens', () => {
    const tl = steps.timeline(nth('TurnStart', 1));
    const [used] = of(tl, 'c2', 'used');
    expect(used).toMatchObject({ from: true, to: false, dur: 0 });
    expect(of(tl, 'c2', 'usedTurn').find((t) => t.dur > 0)).toMatchObject({ start: used?.start, dur: DETAIL_MS.used.off, from: 0, to: 1 });
    expect((tl.next.objects.c2 as Obj).used).toBe(false);
    // A power not used does not turn.
    expect(of(steps.timeline(nth('TurnStart', 2)), 'c2', 'usedTurn')).toEqual([]);
  });
});

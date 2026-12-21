import type { BgStep } from '@hearthpulse/hpr';
import { describe, expect, it } from 'vitest';
import { sceneAt } from '../src/choreo.ts';
import { FRIENDLY_PLAY, HAND, handPlace, LEADERBOARD, OPPOSING_PLAY, project, slotPosition, SLOT_W } from '../src/layout.ts';
import { templatesOf } from '../src/render/needs.ts';
import type { Obj } from '../src/model.ts';
import { fit } from '../src/render/view.ts';
import { StepScenes, neededTemplates } from '../src/scene.ts';
import { snapshot, type CardBook } from '../src/snapshot.ts';
import { fixtureReplay, games, synthetic } from './fixtures.ts';

describe('what stands on the table (AC15)', () => {
  for (const name of games) {
    it(`${name}: exactly the frame's cards, Bob's only in the tavern, the opponent's only in combat`, () => {
      const replay = fixtureReplay(name);
      const steps = new StepScenes(replay);
      replay.steps.forEach(({ frame }, i) => {
        const s = steps.snapshot(i);
        // Both views together must still account for every recorded card. The two friendly rows never mix.
        const both = frame.cards.some(c => c.side === 'P')
          ? { ...steps.snapshot(i, 'L').objects, ...steps.snapshot(i, 'P').objects } : s.objects;
        const cards = Object.values(both).filter((o) => o.id > 0);
        const expected = frame.cards
          .filter((c) => !c.dying)
          .filter((c) => c.side !== 'B' || frame.phase === 'Shop')
          .filter((c) => c.side !== 'O' || frame.phase === 'Combat')
          // The hero choice shows neither our hero and its power nor the leaderboard (recording 0:02).
          .filter((c) => !(frame.choice?.kind === 'HERO' && c.side === 'L' && c.zone === 'PLAY'))
          // A hero the combat's end knocked out: its crater, not the hero, until the table turns (P4h, video 880.183).
          .filter((c) => c.id !== steps.contexts[i]?.knockedOut)
          .map((c) => `c${c.id}`)
          .sort();
        expect(cards.map((o) => o.key).sort(), `${name} step ${i}`).toEqual(expected);
        for (const o of cards) {
          const card = frame.cards.find((c) => c.id === o.id);
          expect(o.cardId).toBe(card?.cardId);
          expect([o.attack, o.health, o.golden, o.taunt, o.shield === 1, o.reborn]).toEqual(
            [card?.attack, card?.health, card?.golden, card?.taunt, card?.divineShield, card?.reborn],
          );
        }
        if (frame.phase === 'Combat') {
          expect(cards.some((o) => o.side === 'B'), `${name} step ${i}`).toBe(false);
          expect(s.objects.bob).toBeUndefined();
          expect(Object.keys(s.objects).some((k) => k.startsWith('btn:'))).toBe(false);
        } else {
          expect(cards.some((o) => o.side === 'O'), `${name} step ${i}`).toBe(false);
        }
        expect(s.objects.bob !== undefined).toBe(frame.phase === 'Shop');
        if (frame.choice?.kind === 'HERO') expect(Object.values(s.objects).some((o) => o.kind === 'leader')).toBe(false);
      });
    });
  }

  it('a dying card is drawn during its death and gone after it', () => {
    const replay = fixtureReplay('battlegrounds-5th');
    const steps = new StepScenes(replay);
    const i = replay.steps.findIndex((s) => s.frame.kind === 'Deaths');
    const dying = replay.steps[i]?.frame.cards.filter((c) => c.dying) ?? [];
    expect(dying.length).toBeGreaterThan(0);
    const tl = steps.timeline(i);
    for (const c of dying) {
      expect(steps.snapshot(i).objects[`c${c.id}`]).toBeUndefined();
      expect(sceneAt(tl, 50).objects[`c${c.id}`]).toBeDefined();
      expect(sceneAt(tl, tl.duration).objects[`c${c.id}`]).toBeUndefined();
    }
  });

  it("Duos: each side owns all its slots, with the mark only on the partner's cards", () => {
    const replay = fixtureReplay('duos-partner');
    const steps = new StepScenes(replay);
    let seen = 0;
    replay.steps.forEach(({ frame }, i) => {
      if (!frame.cards.some(c => c.side === 'P')) return;
      for (const side of ['P', 'L'] as const) {
        const expected = frame.cards.filter(c => c.side === side && c.zone === 'PLAY' && c.type === 'MINION' && !c.dying);
        const row = Object.values(steps.snapshot(i, side).objects)
          .filter(o => o.kind === 'minion' && (o.side === 'L' || o.side === 'P'));
        expect(row.map(o => o.id)).toEqual(expected.map(c => c.id));
        for (const o of row) {
          expect(o.partner).toBe(side === 'P');
          expect(o.z).toBeCloseTo(FRIENDLY_PLAY.center[2]);
          seen++;
        }
      }
    });
    expect(seen).toBeGreaterThan(0);
  });

  it('a frame of the file shows nothing the file does not have: no names, no prices, no ratings', () => {
    const s = new StepScenes(fixtureReplay('battlegrounds-steps')).snapshot(5);
    for (const o of Object.values(s.objects)) {
      expect(Object.keys(o)).not.toContain('name');
      expect(Object.keys(o)).not.toContain('cost');
    }
  });
});

describe('the opponent in combat (QA Q4, review m10)', () => {
  const replay = fixtureReplay('battlegrounds-steps');
  const steps = new StepScenes(replay);

  it('the opponent hero shows no tier (gaps.md B3); its tile outlined and out in its combat; in the tavern the last one outlined, the next one out (QA P4h (a))', () => {
    let seen = 0;
    let shop = 0;
    const leaders = (i: number): Obj[] => Object.values(steps.snapshot(i).objects).filter((o) => o.kind === 'leader');
    const outOf = (i: number): string[] => {
      const all = leaders(i);
      const left = Math.min(...all.map((o) => o.x));
      return all.filter((o) => o.x - left > LEADERBOARD.opponent * 0.9).map((o) => o.cardId);
    };
    const heroOf = (st: BgStep | undefined): string | undefined => st?.frame.cards.find((c) => c.side === 'O' && c.type === 'HERO' && c.zone === 'PLAY')?.cardId;
    replay.steps.forEach(({ frame }, i) => {
      const s = steps.snapshot(i);
      const hero = Object.values(s.objects).find((o) => o.kind === 'hero' && o.side === 'O');
      const marked = Object.values(s.objects).filter((o) => o.kind === 'leader' && o.opponent);
      if (frame.phase === 'Shop') {
        // The coming combat's opponent stands out (recording 9:23), the last one's tile is outlined (20.5, 9:08).
        const next = heroOf(replay.steps.slice(i).find((st) => st.frame.phase === 'Combat'));
        const last = [...replay.steps.slice(0, i)].reverse().find((st) => st.frame.phase === 'Combat' && heroOf(st) !== undefined);
        expect(outOf(i), `step ${i}`).toEqual(next ? [next] : []);
        expect(marked.map((o) => o.cardId), `step ${i}`).toEqual(last ? [heroOf(last)] : []);
        if (next && last && heroOf(last) !== next) shop++;
        return;
      }
      if (frame.phase !== 'Combat' || !hero) {
        expect(marked, `step ${i}`).toEqual([]);
        return;
      }
      const row = frame.leaderboard.find((l) => !l.local && l.heroCardId === hero.cardId);
      if (!row) return;
      expect(hero.tier, `step ${i}`).toBe(0);
      expect(marked.map((o) => o.cardId)).toEqual([hero.cardId]);
      const others = Object.values(s.objects).filter((o) => o.kind === 'leader' && !o.opponent);
      const left = Math.max(...others.map((o) => o.x));
      expect((marked[0] as Obj).x - left, `step ${i}`).toBeGreaterThan(LEADERBOARD.opponent * 0.9);
      seen++;
    });
    expect(seen).toBeGreaterThan(0);
    expect(shop).toBeGreaterThan(0);
  });
});

describe('layout from the client data', () => {
  it('the zones project where the R3D render put them (1600x900)', () => {
    const [fx, fy] = project(FRIENDLY_PLAY.center, 1600, 900);
    expect(fx).toBeCloseTo(797.5, 0);
    expect(fy).toBeCloseTo(493.1, 0);
    const [ox, oy] = project(OPPOSING_PLAY.center, 1600, 900);
    expect(ox).toBeCloseTo(797.5, 0);
    expect(oy).toBeCloseTo(339.3, 0);
  });

  it('seven slots step 115 px, as ZonePlay places them', () => {
    expect(SLOT_W).toBeCloseTo(1.577143, 5);
    const xs = [0, 1, 2, 3, 4, 5, 6].map((i) => Math.round(project(slotPosition(FRIENDLY_PLAY, i, 7), 1600, 900)[0]));
    expect(xs).toEqual([452, 567, 682, 797, 913, 1028, 1143]);
  });
});

describe('the 16:9 frame inside any canvas', () => {
  it('keeps 16:9 and centers it with fields', () => {
    expect(fit(1600, 900)).toEqual({ x: 0, y: 0, w: 1600, h: 900 });
    expect(fit(1000, 1000)).toEqual({ x: 0, y: 218, w: 1000, h: 563 });
    expect(fit(2000, 900)).toEqual({ x: 200, y: 0, w: 1600, h: 900 });
    const narrow = fit(360, 640);
    expect(narrow.w / narrow.h).toBeCloseTo(16 / 9, 1);
  });
});

describe('stat colours from the card data (design.md §Р1)', () => {
  const cards: CardBook = {
    BG26_146: { attack: 2, health: 2, golden: 'BG26_146_G', mechanics: ['DEATHRATTLE'] },
    BG26_146_G: { attack: 4, health: 4, golden: null, mechanics: ['DEATHRATTLE'] },
  };
  const replay = synthetic([
    'E 1 L PLAY 0 TB_BaconShop_HERO_01 HERO HEALTH=30',
    'T 1 10',
    'E 2 L PLAY 1 BG26_146 MINION ATK=3 HEALTH=2 TECH_LEVEL=1',
    'E 3 L PLAY 2 BG26_146 MINION ATK=2 HEALTH=5 DAMAGE=1 TECH_LEVEL=1',
    'E 4 L PLAY 3 BG26_146 MINION ATK=4 HEALTH=4 PREMIUM=1 TECH_LEVEL=1',
    'M BUY 2',
  ]);
  const last = replay.steps[replay.steps.length - 1];
  if (!last) throw new Error('no step');
  const s = snapshot(last.frame, { cards, heroPowerUsed: false });

  it('buffed attack is green, damaged health red over buffed, golden compares with the golden card', () => {
    expect([s.objects.c2?.attackTone, s.objects.c2?.healthTone]).toEqual(['buffed', 'plain']);
    expect([s.objects.c3?.attackTone, s.objects.c3?.healthTone]).toEqual(['plain', 'damaged']);
    expect([s.objects.c4?.attackTone, s.objects.c4?.healthTone]).toEqual(['plain', 'plain']);
    expect(s.objects.c2?.deathrattle).toBe(true);
  });
});

describe('the actors a replay needs (review P2d m6)', () => {
  it('the table set of the frames, the golden frame and keyword spells only when a frame has them; Bob\'s spell token with a spell in his row', () => {
    const steps = fixtureReplay('battlegrounds-steps');
    const want = neededTemplates(steps);
    for (const n of ['minion', 'hero', 'heroPower', 'bob', 'button:refresh', 'tierBadge', 'leaderTile', 'coin', 'splat'] as const) expect(want.has(n)).toBe(true);
    const cards = steps.steps.flatMap((s) => s.frame.cards);
    expect(want.has('minionGolden')).toBe(cards.some((c) => c.zone === 'PLAY' && c.type === 'MINION' && c.golden));
    expect(want.has('shield')).toBe(cards.some((c) => c.zone === 'PLAY' && c.divineShield));
    expect(want.has('bobSpell')).toBe(cards.some((c) => c.side === 'B' && c.zone === 'PLAY' && c.type !== 'MINION' && c.type !== 'HERO' && c.type !== 'HERO_POWER'));
    const tavernOnly = synthetic(['E 1 L PLAY 0 TB_BaconShop_HERO_01 HERO HEALTH=30', 'T 1 10', 'E 3 B PLAY 1 BG28_503 BATTLEGROUND_SPELL TECH_LEVEL=1 FROZEN=1']);
    const t = neededTemplates(tavernOnly);
    expect([...t].filter((n) => ['bobSpell', 'bobSpellTier', 'spellFrozen'].includes(n)).sort()).toEqual(['bobSpell', 'bobSpellTier', 'spellFrozen']);
    expect(t.has('minionGolden')).toBe(false);
    expect(t.has('summonGlow')).toBe(false);
  });
});

describe('P4d: what the snapshot says and where it puts things', () => {
  it('neededTemplates holds every template an object asks for at any moment of any step (sampled every 16 ms)', () => {
    for (const name of games) {
      const replay = fixtureReplay(name);
      const want = neededTemplates(replay);
      const steps = new StepScenes(replay);
      for (let i = 0; i < steps.count; i++) {
        const tl = steps.chained(i);
        for (let t = 0; t <= tl.duration; t += 16) {
          for (const o of Object.values(sceneAt(tl, t).objects)) {
            for (const n of templatesOf(o)) expect(want.has(n), `${name} step ${i} t ${t} ${o.key} ${n}`).toBe(true);
          }
        }
      }
    }
  });

  it('a replay without a combat still gets the glow of a summon (a token played in the tavern)', () => {
    const tavern = synthetic(['E 1 L PLAY 0 TB_BaconShop_HERO_01 HERO HEALTH=30', 'T 1 10', 'E 3 L PLAY 1 BG28_300 MINION ATK=1 HEALTH=1 TECH_LEVEL=1']);
    expect(neededTemplates(tavern).has('summonGlow')).toBe(true);
  });

  it('leaderboard tiles: the place icon of the first four, our tile, the swords of both heroes of a combat, the full health', () => {
    const replay = fixtureReplay('battlegrounds-steps');
    const steps = new StepScenes(replay);
    let combats = 0;
    replay.steps.forEach(({ frame }, i) => {
      for (const o of Object.values(steps.snapshot(i).objects).filter((x) => x.kind === 'leader')) {
        const l = frame.leaderboard.find((x) => `lead:${String(x.slot)}` === o.key);
        expect(o.rank).toBe(l && l.place <= 4 ? l.place : 0);
        expect(o.ours).toBe(l?.local ?? false);
        expect(o.maxHealth).toBeGreaterThanOrEqual(o.health);
        expect(o.fighting).toBe(frame.phase === 'Combat' && (o.ours || o.opponent));
        if (o.fighting && !o.ours) combats++;
      }
    });
    expect(combats).toBeGreaterThan(0);
  });

  it('shows both enemy powers and the public quest reward in combat, with separate positions', () => {
    const replay = synthetic([
      'E 1 L PLAY 0 TB_BaconShop_HERO_01 HERO HEALTH=30', 'T 1 10',
      'F 1 11', 'E 2 O PLAY 0 BG20_HERO_102 HERO HEALTH=30',
      'E 3 O PLAY 0 TB_BaconShop_HP_050 HERO_POWER', 'E 4 O PLAY 0 TB_BaconShop_HP_085t HERO_POWER',
      'E 5 O PLAY 0 BG24_Reward_313 BATTLEGROUND_QUEST_REWARD',
    ]);
    const steps = new StepScenes(replay);
    const combat = steps.snapshot(steps.count - 1).objects;
    expect(combat.c3?.kind).toBe('heroPower');
    expect(combat.c4?.kind).toBe('heroPower');
    expect(combat.c5?.kind).toBe('trinket');
    expect(new Set([combat.c3?.x, combat.c4?.x, combat.c5?.x]).size).toBe(3);
    expect(steps.snapshot(0).objects.c5).toBeUndefined();
  });

  it('uses the tavern tier and golden identity of the offered minion without explicit tags', () => {
    const replay = synthetic([
      'E 1 L PLAY 0 TB_BaconShop_HERO_01 HERO HEALTH=30', 'T 1 10',
      'E 2 B PLAY 1 BG26_146_G MINION ATK=4 HEALTH=4',
    ]);
    const frame = replay.steps.at(-1)?.frame;
    if (!frame) throw new Error('no step');
    const cards = { BG26_146_G: { attack: 4, health: 4, golden: null, normal: 'BG26_146', techLevel: 1, mechanics: [] } };
    expect(snapshot(frame, { cards, heroPowerUsed: false }).objects.c2).toMatchObject({ golden: true, tier: 1, healthTone: 'plain' });
  });

  it('leaves room for a quest reward next to two trinkets', () => {
    const replay = synthetic([
      'E 1 L PLAY 0 TB_BaconShop_HERO_01 HERO HEALTH=30', 'T 1 10',
      'E 60 L PLAY 0 BG36_MagicItem_400 BATTLEGROUND_TRINKET', 'E 61 L PLAY 0 BG36_MagicItem_418 BATTLEGROUND_TRINKET',
      'E 62 L PLAY 0 BG24_Reward_313 BATTLEGROUND_QUEST_REWARD',
    ]);
    const s = new StepScenes(replay).snapshot(replay.steps.length - 1).objects;
    const at = (key: string): number[] => [s[key]?.x, s[key]?.z, s[key]?.scale].map((v) => +(v ?? NaN).toFixed(3));
    expect(at('c60')).toEqual([-9.42, -8.57, 0.68]);
    expect(at('c61')).toEqual([-10.4, -8.57, 0.68]);
    expect(at('c62')).toEqual([-9.42, -7.59, 0.68]);
  });

  it('the hand fan of 1 to 10 cards stays in the frame, under our hero; up to 7 cards clear of the gold plaque (from x 1205 px)', () => {
    // A card render\'s card: 86 % of its 2.0 x 3.03 quad at the hand\'s scale.
    const w = 2.0 * 0.86 * HAND.cardScale;
    const h = 3.03 * 0.8 * HAND.cardScale;
    for (let n = 1; n <= 10; n++) {
      for (let i = 0; i < n; i++) {
        const { pos, rot } = handPlace(i, n);
        const a = (rot * Math.PI) / 180;
        const corners = [[-w / 2, h / 2], [w / 2, h / 2], [w / 2, -h / 2], [-w / 2, -h / 2]].map(([x, z]) => project(
          [pos[0] + (x as number) * Math.cos(a) + (z as number) * Math.sin(a), pos[1], pos[2] - (x as number) * Math.sin(a) + (z as number) * Math.cos(a)], 1920, 1080));
        const xs = corners.map((c) => c[0]);
        const top = Math.min(...corners.map((c) => c[1]));
        // From 8 cards the recording's fan reaches the plaque (its right edge ≈ 1230 px at 6:04 and 13:56).
        expect(Math.max(...xs), `${n} cards, card ${i}`).toBeLessThan(n >= HAND.wide.from ? 1245 : 1205);
        expect(Math.min(...xs), `${n} cards, card ${i}`).toBeGreaterThan(560);
        expect(top, `${n} cards, card ${i}`).toBeGreaterThan(905);
      }
      if (n >= 4) expect(Math.abs(handPlace(0, n).rot)).toBeCloseTo(n >= HAND.wide.from ? HAND.wide.tilt : HAND.tilt, 6);
    }
  });

  it('a fan of 8-10 cards as the recording\'s (6:04, 8:36, 13:56): centers over ≈ 455 px, the outer ones 27° and ≈ 44 px lower (QA P4e Q9)', () => {
    for (const n of [8, 9, 10]) {
      const at = (i: number): number[] => project(handPlace(i, n).pos, 1920, 1080);
      const [l, r, m] = [at(0), at(n - 1), at(Math.floor((n - 1) / 2))] as [number[], number[], number[]];
      expect(Math.abs((r[0] ?? 0) - (l[0] ?? 0) - 455), `${n} cards`).toBeLessThan(19);
      expect(Math.abs((l[1] ?? 0) - (m[1] ?? 0) - 44), `${n} cards`).toBeLessThan(8);
      // The tops lean away from the middle: the left card's to the left (its rotation negative here).
      expect([handPlace(0, n).rot, handPlace(n - 1, n).rot]).toEqual([-27, 27]);
    }
    // Up to seven cards the fan of four (9:00-9:23) stays as it was.
    expect(project(handPlace(6, 7).pos, 1920, 1080)[0] - project(handPlace(0, 7).pos, 1920, 1080)[0]).toBeCloseTo(418, -1);
    expect(handPlace(0, 7).rot).toBe(-HAND.tilt);
  });
});

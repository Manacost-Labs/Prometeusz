// What a play was aimed at (`P n t`, `U n t`, the summary's `playDetails`): the arrow and the ring while the step plays,
// a battlecry's impact after its card landed, the spell's accent on the recorded target, the step's end and the seek.
// Synthetic variants of the synthetic game.
import { readFileSync } from 'node:fs';
import { parseReplay, type CnFrame, type CnReplay } from '@hearthpulse/hpr';
import { describe, expect, it } from 'vitest';
import { sceneAt, type Timeline } from '../src/choreo.ts';
import { AIM_FADE, aimAlpha } from '../src/constructed/aim.ts';
import { CN_MS } from '../src/constructed/choreo.ts';
import type { StandardCards } from '../src/constructed/looks.ts';
import { stdLook } from '../src/constructed/standard.ts';
import { ConstructedScenes } from '../src/constructed/steps.ts';
import { Playback } from '../src/playback.ts';
import { CLIENT } from '../src/timings.ts';

const BASE = readFileSync(new URL('../../hpr/test/fixtures/synthetic-constructed.hpr', import.meta.url), 'utf8');
const CARDS: StandardCards = {
  HERO_08: { type: 'HERO', cardClass: 'MAGE' }, HERO_01: { type: 'HERO', cardClass: 'WARRIOR' },
  CS2_024: { type: 'SPELL', cardClass: 'MAGE', cost: 2 }, CS2_172: { type: 'MINION', cardClass: 'NEUTRAL', cost: 2 },
};

/** The synthetic game with its lines replaced, as a file with `playDetails`. */
function scenes(...changes: readonly (readonly [string, string])[]): ConstructedScenes {
  let text = BASE.replace('"format":"FT_STANDARD"', '"format":"FT_STANDARD","playDetails":true');
  for (const [from, to] of changes) {
    if (!text.includes(`\n${from}\n`)) throw new Error(`no line ${from}`);
    text = text.replace(`\n${from}\n`, `\n${to}\n`);
  }
  const events = text.split('\n').slice(2).filter(l => l !== '' && !/^[NK] /.test(l)).length;
  const r = parseReplay(text.replace(/"events":\d+/, `"events":${String(events)}`));
  if (!r.ok || r.replay.kind !== 'constructed') throw new Error('not a Constructed replay');
  return new ConstructedScenes(r.replay, undefined, stdLook(CARDS));
}

/** When our minion is down on the table. */
const LAND = CN_MS.handOut + CLIENT.spawn;

const stepOf = (replay: CnReplay, test: (f: CnFrame) => boolean): number => {
  const i = replay.steps.findIndex(s => test(s.frame));
  if (i < 0) throw new Error('no such step');
  return i;
};
const played = (s: ConstructedScenes, id: number): number => stepOf(s.replay, f => f.kind === 'Play' && f.actor?.id === id);
const arrow = (tl: Timeline): [string, string] | null => {
  const m = tl.aim?.marks.find(x => x.kind === 'arrow');
  return m?.kind === 'arrow' ? [m.from, m.to] : null;
};
const ring = (tl: Timeline): string | null => {
  const m = tl.aim?.marks.find(x => x.kind === 'target');
  return m?.kind === 'target' ? m.key : null;
};

// Two minions of theirs on the table before our turn 2.
const THEIRS = ['T 2 L 30', 'E 30 O PLAY 1 CS2_172 MINION ATK=3 HEALTH=2\nE 31 O PLAY 2 CS2_172 MINION ATK=3 HEALTH=2\nT 2 L 30'] as const;

describe('the arrow of a targeted play', () => {
  it('our spell: from our hero, who cast it, to the target, gone at the impact', () => {
    const s = scenes();
    const tl = s.timeline(played(s, 3));
    expect(arrow(tl)).toEqual(['c7', 'c9']);
    expect(ring(tl)).toBe('c9');
    expect(tl.aim).toMatchObject({ start: 0, end: tl.impact });
    expect(aimAlpha(tl.aim, AIM_FADE)).toBe(1);
    expect(aimAlpha(tl.aim, AIM_FADE / 2)).toBeCloseTo(0.5);
    expect(aimAlpha(tl.aim, tl.impact as number)).toBe(0);
  });

  it('a hero power: from the hero power; its hit lands when the arrow goes', () => {
    const s = scenes(['V 9 DAMAGE 30', 'V 9 DAMAGE 5'], ['E 9 O GRAVEYARD 0 HERO_01 HERO DAMAGE=30 HEALTH=30', 'V 9 ATK 0']);
    const i = stepOf(s.replay, f => f.kind === 'HeroPower' && f.by === 'L');
    const tl = s.timeline(i);
    expect(arrow(tl)).toEqual(['c8', 'c9']);
    expect(tl.impact).toBe(CN_MS.aim);
    expect(sceneAt(tl, CN_MS.aim - 1).objects.c9?.health).toBe(sceneAt(tl, 0).objects.c9?.health);
    expect(sceneAt(tl, CN_MS.aim).objects.c9?.health).toBe(s.snapshot(i).objects.c9?.health);
  });

  it('a location used on a minion: from the location', () => {
    const s = scenes(THEIRS, ['P 1 -', 'P 1 -\nE 40 L PLAY 2 SC_000 LOCATION HEALTH=3\nB\nU 40 30\nV 30 DAMAGE 1\nV 40 DAMAGE 1']);
    const i = stepOf(s.replay, f => f.kind === 'Use');
    const tl = s.timeline(i);
    expect(arrow(tl)).toEqual(['c40', 'c30']);
    expect(tl.aim).toMatchObject({ start: 0, end: CN_MS.aim });
    expect(sceneAt(tl, CN_MS.aim).objects.c30?.health).toBe(1);
  });

  it('our battlecry: the minion lands, its row has room, then the arrow, then the hit', () => {
    const s = scenes(THEIRS, ['P 1 -', 'P 1 30\nV 30 DAMAGE 1']);
    const tl = s.timeline(played(s, 1));
    expect(arrow(tl)).toEqual(['c1', 'c30']);
    expect(tl.aim).toMatchObject({ start: LAND, end: LAND + CN_MS.aim });
    expect(tl.impact).toBe(LAND + CN_MS.aim);
    expect(sceneAt(tl, LAND).objects.c1?.kind).toBe('minion');
    expect(sceneAt(tl, LAND + 1).objects.c30?.health).toBe(2);
    expect(sceneAt(tl, tl.impact as number).objects.c30?.health).toBe(1);
  });

  it('their battlecry: the minion is down before the arrow ends', () => {
    const s = scenes(THEIRS, ['E 17 O PLAY 0 CS2_106 WEAPON ATK=3 COST=2 HEALTH=2', 'E 17 O PLAY 3 CS2_172 MINION ATK=3 HEALTH=2'],
      ['P 17 -', 'P 17 1'], ['V 17 DAMAGE 1', 'V 17 ATK 3']);
    const tl = s.timeline(played(s, 17));
    const shown = CN_MS.bigCard + CN_MS.shownIn + CN_MS.shownHold;
    expect(arrow(tl)).toEqual(['c17', 'c1']);
    expect(tl.aim?.start).toBe(shown);
    expect(tl.impact).toBe(shown + CLIENT.spawn + CN_MS.aim);
    expect(sceneAt(tl, shown + CLIENT.spawn).objects.c17).toMatchObject({ alpha: 1, lift: 0 });
  });

  it('a spell at its own caster has the ring alone', () => {
    const s = scenes(['P 3 9', 'P 3 7']);
    const i = played(s, 3);
    expect(arrow(s.timeline(i))).toBeNull();
    expect(ring(s.timeline(i))).toBe('c7');
    expect(s.marks(i).filter(m => m.kind !== 'damage')).toEqual([{ kind: 'target', key: 'c7', attack: false }]);
  });

  it('no target, a card back, an attack: no aim and no arrow; the timing stays', () => {
    for (const to of ['-', '6', '14', '999']) {
      const s = scenes(['P 3 9', `P 3 ${to}`]);
      const i = played(s, 3);
      expect(s.timeline(i).aim, to).toBeUndefined();
      expect(s.marks(i).some(m => m.kind === 'arrow' || m.kind === 'target'), to).toBe(false);
    }
    const s = scenes();
    expect(s.timeline(played(s, 1))).toMatchObject({ impact: LAND });
    expect(s.timeline(stepOf(s.replay, f => f.kind === 'HeroPower' && f.by === 'O'))).toMatchObject({ impact: CN_MS.power });
    expect(s.timeline(stepOf(s.replay, f => f.kind === 'Attack')).aim).toBeUndefined();
  });

  it('our step marks on pause: the spell\'s arrow starts at its caster', () => {
    const s = scenes();
    expect(s.marks(played(s, 3))).toContainEqual({ kind: 'arrow', from: 'c7', to: 'c9', attack: false });
  });
});

describe('the accent of a spell with a target', () => {
  it('shows where the target stood at the impact, not where the row closes up', () => {
    // Their left minion dies of it: the right one moves to the middle after the impact.
    const s = scenes(THEIRS, ['E 3 L HAND 3 CS2_024 SPELL COST=2', 'E 3 L HAND 3 CATA_585 SPELL COST=2'],
      ['E 3 L PLAY 0 CS2_024 SPELL COST=2', 'E 3 L PLAY 0 CATA_585 SPELL COST=2'],
      ['E 3 L GRAVEYARD 0 CS2_024 SPELL COST=2', 'E 3 L GRAVEYARD 0 CATA_585 SPELL COST=2'],
      ['P 3 9', 'P 3 31\nE 30 O GRAVEYARD 0 CS2_172 MINION ATK=3 HEALTH=2 DAMAGE=2\nZ 31 1']);
    const i = played(s, 3);
    const tl = s.timeline(i);
    const at = sceneAt(tl, (tl.impact as number) + 50);
    const stood = s.snapshot(i - 1).objects.c31;
    expect(at.objects['cn:effect:torch']).toMatchObject({ x: stood?.x, z: stood?.z });
    expect(s.snapshot(i).objects.c31?.x).not.toBeCloseTo(stood?.x ?? 0);
  });
});

describe('playing, pausing and seeking', () => {
  const variant = (): ConstructedScenes => scenes(THEIRS, ['P 1 -', 'P 1 30\nE 30 O GRAVEYARD 0 CS2_172 MINION ATK=3 HEALTH=2 DAMAGE=2\nZ 31 1']);

  it('every step ends on its snapshot', () => {
    const s = variant();
    for (let i = 0; i < s.count; i++) {
      const tl = s.timeline(i);
      const end = sceneAt(tl, tl.duration);
      const snap = s.snapshot(i);
      expect(Object.keys(end.objects).sort(), String(i)).toEqual(Object.keys(snap.objects).sort());
      for (const [key, o] of Object.entries(snap.objects)) {
        const a = end.objects[key];
        for (const [p, v] of Object.entries(o)) {
          const got = a?.[p as keyof typeof a];
          if (typeof v === 'number') expect(got, `${String(i)} ${key} ${p}`).toBeCloseTo(v, 6);
          else expect(got, `${String(i)} ${key} ${p}`).toEqual(v);
        }
      }
    }
  });

  it('the arrow shows while the step plays, marks off; not on a still step, whichever way it was reached', async () => {
    const s = variant();
    const i = played(s, 1);
    let now = 0;
    const p = new Playback(s, false, () => now);
    const done = p.show(i, true, 1);
    now = LAND + AIM_FADE + 1;
    p.tick(now);
    expect(p.overlay(false)).toMatchObject({ alpha: 1, marks: s.timeline(i).aim?.marks });
    now = s.timeline(i).duration + 1;
    p.tick(now);
    await done;
    p.tick(now + 16);
    expect(p.overlay(false).alpha).toBe(0);
    const played1 = p.state;
    await p.show(s.count - 1, false, 1);
    await p.show(i, false, 1);
    expect(p.state).toEqual(played1);
    expect(p.overlay(false).alpha).toBe(0);
    p.seek(i, LAND + AIM_FADE);
    expect(p.overlay(false).alpha).toBe(1);
    await p.show(i - 1, false, 1);
    expect(p.overlay(false).alpha).toBe(0);
    // Reduced motion shows the snapshot at once: no moment of the step, our marks as set.
    p.setReducedMotion(true);
    await p.show(i, true, 1);
    expect(p.overlay(false).alpha).toBe(0);
    expect(p.overlay(true)).toMatchObject({ alpha: 1, marks: s.marks(i) });
  });
});

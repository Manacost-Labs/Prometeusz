// The Constructed hero's moments on P2l's table: a hero knocked out (ours: the Lose_Impact `hero.death`; the opponent's
// when we win: `std.hero.win`), also on a concession; the Fatigue card going in smoke as the hero's strike lands; a
// quest's progress and completion bursts; the immune hero's bubble. Synthetic variants of the synthetic game.
import { readFileSync } from 'node:fs';
import { parseReplay, type CnReplay } from '@hearthpulse/hpr';
import { describe, expect, it } from 'vitest';
import { sceneAt } from '../src/choreo.ts';
import { CN_MS, FATIGUE_HIT } from '../src/constructed/choreo.ts';
import { cnFxEvents, cnNeededEffects } from '../src/constructed/fx.ts';
import type { StdLook } from '../src/constructed/snapshot.ts';
import { STD_KEYS, stdLook, stdProbes, stdTemplatesOf } from '../src/constructed/standard.ts';
import type { StandardCards } from '../src/constructed/looks.ts';
import { ConstructedScenes } from '../src/constructed/steps.ts';
import { VIDEO } from '../src/timings.ts';

const BASE = readFileSync(new URL('../../hpr/test/fixtures/synthetic-constructed.hpr', import.meta.url), 'utf8');
const CARDS: StandardCards = {
  HERO_08: { type: 'HERO', cardClass: 'MAGE', name: { ru: 'Джайна', en: 'Jaina' } },
  HERO_01: { type: 'HERO', cardClass: 'WARRIOR', name: { ru: 'Гаррош', en: 'Garrosh' } },
  ULD_326: { type: 'SPELL', cardClass: 'PALADIN', rarity: 'LEGENDARY', mechanics: ['QUEST'], name: { ru: 'Квест', en: 'Quest' } },
};
const look: StdLook = stdLook(CARDS);

function constructed(text: string): CnReplay {
  const r = parseReplay(text);
  if (!r.ok || r.replay.kind !== 'constructed') throw new Error('not a Constructed replay');
  return r.replay;
}

function scenes(text: string): { replay: CnReplay; steps: ConstructedScenes } {
  const replay = constructed(text);
  return { replay, steps: new ConstructedScenes(replay, undefined, look) };
}

const fx = (s: { replay: CnReplay; steps: ConstructedScenes }, i: number) => cnFxEvents(s.steps.timeline(i), s.replay.steps[i] as CnReplay['steps'][number], i);

/** The opponent's hero still standing as the game ends (the opponent conceded), or ours (we conceded). */
const STANDING = 'V 9 DAMAGE 30\nE 9 O GRAVEYARD 0 HERO_01 HERO DAMAGE=30 HEALTH=30\n';
const theyConceded = BASE.replace(STANDING, '');
const weConceded = theyConceded.replace('V L PLAYSTATE WON', 'V L PLAYSTATE CONCEDED').replace('R WON', 'R CONCEDED');
/** Our turn starting with an empty deck: the Fatigue card, 1 damage; or 30, our hero knocked out by it. */
const tired = BASE.replace('T 4 L 90\n', 'D L 0\nT 4 L 90\nV 7 DAMAGE 1\n');
const tiredOut = BASE.slice(0, BASE.indexOf('T 4 L 90\n'))
  + 'D L 0\nT 4 L 90\nV 7 DAMAGE 30\nE 7 L GRAVEYARD 0 HERO_08 HERO DAMAGE=30 HEALTH=30\nV L PLAYSTATE LOST\nS FINAL_GAMEOVER\nR LOST\n';

describe('a hero knocked out at the end of a Constructed game', () => {
  it('the opponent\'s, as we win: hidden at the Win spell\'s State 3, its explosion with the portrait, the step until the spell is done', () => {
    const s = scenes(BASE);
    const i = s.replay.steps.findIndex((st) => st.frame.cards.some((c) => c.id === 9 && c.dying));
    expect(i).toBeGreaterThan(0);
    const tl = s.steps.timeline(i);
    const hide = tl.tracks.find((t) => t.key === 'c9' && t.prop === 'alpha' && t.lane === 'crater');
    expect(hide).toBeDefined();
    if (!hide) return;
    const start = (tl.impact ?? 0) + CN_MS.deathAfter;
    expect(hide.start).toBe(start + CN_MS.heroExplode);
    expect(sceneAt(tl, hide.start - 1).objects.c9?.alpha).toBe(1);
    expect(sceneAt(tl, hide.start).objects.c9?.alpha ?? 0).toBe(0);
    // No dissolve: the client's spell breaks the hero, it does not fade.
    expect(tl.tracks.some((t) => t.key === 'c9' && t.prop === 'dissolve')).toBe(false);
    expect(tl.duration).toBeGreaterThanOrEqual(start + CN_MS.heroExploded);
    const ev = fx(s, i).filter((e) => e.key === 'c9');
    expect(ev.map((e) => [e.effect, e.start, e.cardId])).toEqual([['std.hero.win', start, 'HERO_01']]);
    expect(cnNeededEffects(s.replay).has('std.hero.win')).toBe(true);
    // The end screen comes at once in the End step that follows.
    const end = s.steps.timeline(s.replay.steps.length - 1);
    expect(end.tracks.find((t) => t.key === STD_KEYS.end && t.prop === 'alpha')?.start).toBe(0);
  });

  it('the opponent conceded: their hero, still in play in the file, is knocked out in the End step, the screen after it', () => {
    const s = scenes(theyConceded);
    const last = s.replay.steps.length - 1;
    expect(s.replay.steps[last]?.frame.cards.some((c) => c.id === 9 && c.zone === 'PLAY')).toBe(true);
    expect(s.steps.snapshot(last).objects.c9).toBeUndefined();
    expect(s.steps.snapshot(last).objects.c7).toBeDefined();
    const tl = s.steps.timeline(last);
    expect(tl.tracks.find((t) => t.key === 'c9' && t.lane === 'crater')?.start).toBe(CN_MS.heroExplode);
    expect(tl.tracks.find((t) => t.key === STD_KEYS.end && t.prop === 'alpha')?.start).toBe(CN_MS.heroExploded);
    expect(sceneAt(tl, CN_MS.heroExploded - 1).objects[STD_KEYS.end]?.alpha).toBe(0);
    expect(fx(s, last).filter((e) => e.key === 'c9').map((e) => [e.effect, e.start])).toEqual([['std.hero.win', 0]]);
    // Seeking to the step lands on its still: the hero gone, the screen shown.
    expect(sceneAt(tl, tl.duration).objects.c9).toBeUndefined();
    expect(sceneAt(tl, tl.duration).objects[STD_KEYS.end]?.alpha).toBe(1);
  });

  it('we conceded: our hero is knocked out with the Lose_Impact', () => {
    const s = scenes(weConceded);
    const last = s.replay.steps.length - 1;
    expect(s.steps.snapshot(last).objects.c7).toBeUndefined();
    expect(s.steps.snapshot(last).objects.c9).toBeDefined();
    expect(s.steps.snapshot(last).objects[STD_KEYS.end]?.look).toBe('defeat');
    expect(fx(s, last).filter((e) => e.effect.includes('hero')).map((e) => [e.effect, e.key, e.cardId])).toEqual([['hero.death', 'c7', 'HERO_08']]);
  });
});

describe('Fatigue on P2l\'s table', () => {
  it('the card goes at once in its smoke as the damage lands; the hero\'s strike starts 1 s before', () => {
    const s = scenes(tired);
    const i = s.replay.steps.findIndex((st) => st.frame.kind === 'TurnStart' && st.frame.active === 'L' && st.frame.cards.some((c) => c.id === 7 && c.health === 29));
    expect(i).toBeGreaterThan(0);
    const tl = s.steps.timeline(i);
    expect(tl.next.objects[STD_KEYS.fatigue]).toMatchObject({ side: 'L', tier: 1, alpha: 0 });
    const alpha = tl.tracks.filter((t) => t.key === STD_KEYS.fatigue && t.prop === 'alpha');
    expect(alpha.map((t) => [t.start, t.dur, t.to])).toEqual([[0, CN_MS.fatigueIn, 1], [FATIGUE_HIT, 0, 0]]);
    expect(sceneAt(tl, FATIGUE_HIT - 1).objects[STD_KEYS.fatigue]?.alpha).toBe(1);
    expect(sceneAt(tl, FATIGUE_HIT).objects[STD_KEYS.fatigue]?.alpha).toBe(0);
    // The hero's damage at the strike, not at the turn's triggers.
    expect(tl.tracks.find((t) => t.key === 'c7' && t.prop === 'splat')?.start).toBe(FATIGUE_HIT);
    expect(sceneAt(tl, FATIGUE_HIT - 1).objects.c7?.health).toBe(30);
    expect(sceneAt(tl, FATIGUE_HIT).objects.c7?.health).toBe(29);
    const ev = fx(s, i).filter((e) => e.effect.includes('fatigue')).map((e) => [e.effect, e.key, e.start]);
    expect(ev).toEqual([['std.fatigue.death', STD_KEYS.fatigue, FATIGUE_HIT], ['std.hero.fatigue', 'c7', FATIGUE_HIT - CN_MS.fatigueStrike]]);
    expect(cnNeededEffects(s.replay).has('std.fatigue.death')).toBe(true);
    expect(cnNeededEffects(s.replay).has('std.hero.fatigue')).toBe(true);
    expect(cnNeededEffects(scenes(BASE).replay).has('std.hero.fatigue')).toBe(false);
  });

  it('a hero killed by Fatigue is knocked out after the strike', () => {
    const s = scenes(tiredOut);
    const i = s.replay.steps.findIndex((st) => st.frame.cards.some((c) => c.id === 7 && c.dying));
    expect(i).toBeGreaterThan(0);
    const tl = s.steps.timeline(i);
    expect(tl.tracks.find((t) => t.key === 'c7' && t.lane === 'crater')?.start).toBe(FATIGUE_HIT + CN_MS.deathAfter + CN_MS.heroExplode);
    expect(fx(s, i).filter((e) => e.key === 'c7').map((e) => [e.effect, e.start])).toEqual([
      ['hero.death', FATIGUE_HIT + CN_MS.deathAfter], ['std.hero.fatigue', FATIGUE_HIT - CN_MS.fatigueStrike],
    ]);
  });

  it('a hit at a turn\'s start without Fatigue keeps the hero\'s splat time', () => {
    const s = scenes(BASE.replace('T 4 L 90\n', 'T 4 L 90\nV 7 DAMAGE 1\n'));
    const i = s.replay.steps.findIndex((st) => st.frame.kind === 'TurnStart' && st.frame.cards.some((c) => c.id === 7 && c.health === 29));
    const tl = s.steps.timeline(i);
    expect(tl.tracks.find((t) => t.key === 'c7' && t.prop === 'splat')?.start).toBe(CN_MS.turnStart / 2 + VIDEO.heroSplat);
  });
});

describe('a quest\'s bursts', () => {
  const quest = (progress: string): string => BASE
    .replace('E 14 O SECRET 0 - -', 'E 14 O SECRET 0 ULD_326 SPELL COST=1 QUEST_PROGRESS_TOTAL=4')
    .replace('T 3 O 60\n', `T 3 O 60\n${progress}`);

  it('FX_Quest_Trigger as its progress rises, with the x/y; FX_Quest_Complete as it is done', () => {
    const s = scenes(quest('V 14 QUEST_PROGRESS 2\n'));
    const at = s.replay.steps.findIndex((_, i) => s.steps.snapshot(i).objects.c14?.attack === 2);
    expect(at).toBeGreaterThan(0);
    const pop = s.steps.timeline(at).tracks.find((t) => t.key === 'c14' && t.prop === 'splat')?.start;
    const ev = fx(s, at).filter((e) => e.key === 'c14');
    expect(ev.map((e) => [e.effect, e.start])).toEqual([['std.quest.trigger', pop]]);
    expect(cnNeededEffects(s.replay).has('std.quest.trigger')).toBe(true);
    expect(cnNeededEffects(s.replay).has('std.quest.complete')).toBe(true);

    const done = scenes(quest('V 14 QUEST_PROGRESS 4\n'));
    const i = done.replay.steps.findIndex((_, k) => done.steps.snapshot(k).objects.c14?.attack === 4);
    expect(fx(done, i).filter((e) => e.key === 'c14').map((e) => e.effect)).toEqual(['std.quest.trigger', 'std.quest.complete']);
    // Done and gone from its zone in one step (the reward to the hand): its completion only.
    const gone = scenes(quest('V 14 QUEST_PROGRESS 3\n').replace('T 4 L 90\n', 'T 4 L 90\nE 14 O GRAVEYARD 0 ULD_326 SPELL COST=1 QUEST_PROGRESS_TOTAL=4\n'));
    const k = gone.replay.steps.findIndex((_, n) => n > 0 && gone.steps.snapshot(n - 1).objects.c14 !== undefined && gone.steps.snapshot(n).objects.c14 === undefined);
    expect(k).toBeGreaterThan(0);
    expect(fx(gone, k).filter((e) => e.key === 'c14').map((e) => e.effect)).toEqual(['std.quest.complete']);
    // A game without quests downloads neither.
    expect(cnNeededEffects(scenes(BASE).replay).has('std.quest.trigger')).toBe(false);
  });
});

describe('an immune hero', () => {
  it('draws the hero\'s own bubble (heroImmune), only while immune', () => {
    const hero = stdProbes().find((o) => o.kind === 'hero');
    expect(hero).toBeDefined();
    if (!hero) return;
    expect(stdTemplatesOf({ ...hero, immune: true })).toContain('heroImmune');
    expect(stdTemplatesOf({ ...hero, immune: false })).not.toContain('heroImmune');
    const s = scenes(BASE.replace('T 4 L 90\n', 'T 4 L 90\nV 7 IMMUNE 1\n'));
    const i = s.replay.steps.findIndex((st) => st.frame.cards.some((c) => c.id === 7 && c.immune));
    expect(i).toBeGreaterThan(0);
    expect(s.steps.snapshot(i).objects.c7?.immune).toBe(true);
    expect(s.steps.snapshot(i - 1).objects.c7?.immune).toBe(false);
  });
});

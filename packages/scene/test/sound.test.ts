import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import type { BgStep } from '@hearthpulse/hpr';
import { fxEvents } from '../src/fx/track.ts';
import { StepScenes } from '../src/scene.ts';
import { SoundGate, stepCues, type Cue, type StepFacts } from '../src/sound/cues.ts';
import { LATE_S, MAX_SAME, MAX_VOICES, SceneSound, webAudioOut, type AudioOut, type Voice } from '../src/sound/mixer.ts';
import { cueSounds, pickClip, planCues, readSoundIndex, soundsFile, unwarp, type SoundIndex } from '../src/sound/plan.ts';
import { tableCues } from '../src/sound/table.ts';
import { replayOf, synthetic } from './fixtures.ts';

// The scene's sound (docs/scene.md "Sound"): which cues a step plays, what they play from the pack's sounds.json, and
// the rule that only a step played right on from the one before sounds (no burst on a seek or a jump).

const facts = (o: Partial<StepFacts>): StepFacts => ({ mode: 'bg', kind: 'Play', side: 'L', fx: [], ...o });
const events = (cues: readonly Cue[]): string[] => cues.flatMap((c) => ('event' in c ? [`${c.event}@${String(c.at)}`] : []));
const cards = (cues: readonly Cue[]): string[] => cues.flatMap((c) => ('card' in c ? [`${c.card}:${c.kind}@${String(c.at)}`] : []));

describe('stepCues', () => {
  it('plays each effect at its start, and a dying card its death', () => {
    const cues = stepCues(facts({
      kind: 'Deaths',
      fx: [{ effect: 'death', start: 300, key: 'c4', cardId: 'BG_A' }, { effect: 'deathrattle', start: 250, key: 'c4', cardId: 'BG_A' }],
    }));
    expect(events(cues)).toEqual(['deathrattle@250', 'death@300']);
    expect(cards(cues)).toEqual(['BG_A:death@300']);
  });

  it('voices a played card as it lands, else as it is played', () => {
    const actor = { cardId: 'BG_M', key: 'c9', hero: false };
    const lands = stepCues(facts({ actor, fx: [{ effect: 'summon', start: 420, key: 'c9' }, { effect: 'buff', start: 10, key: 'c3' }] }));
    expect(cards(lands)).toEqual(['BG_M:play@420']);
    expect(cards(stepCues(facts({ actor })))).toEqual(['BG_M:play@0']);
  });

  // The portal's two sounds are of its prefab: sounds.json gives them to each of its effects.
  it('sounds the portal once as a card goes in', () => {
    const fx = ['duo.portal.green', 'duo.portal.vacuum'].map((effect) => ({ effect, start: 0, key: 'portal' }));
    expect(events(stepCues(facts({ kind: 'Pass', fx })))).toEqual(['duo.portal.green@0']);
  });

  it('gives an attack its lunge by side and the attacker its voice', () => {
    const actor = { cardId: 'BG_M', key: 'c9', hero: false };
    expect(events(stepCues(facts({ kind: 'Attack', actor })))).toEqual(['attack@0']);
    expect(events(stepCues(facts({ kind: 'Attack', side: 'O', actor })))).toEqual(['attack.opponent@0']);
    expect(events(stepCues(facts({ kind: 'Attack', actor: { ...actor, hero: true } })))).toEqual(['hero.attack@0']);
    expect(cards(stepCues(facts({ kind: 'Attack', actor })))).toEqual(['BG_M:attack@0']);
  });

  it('names the board events of a step kind', () => {
    expect(events(stepCues(facts({ kind: 'TurnStart' })))).toEqual(['turn.start@0']);
    expect(events(stepCues(facts({ kind: 'CombatStart' })))).toEqual(['combat.start@0']);
    expect(events(stepCues(facts({ kind: 'Refresh' })))).toEqual(['refresh@0']);
    expect(events(stepCues(facts({ kind: 'HeroPower' })))).toEqual(['hero.power@0']);
    expect(events(stepCues(facts({ kind: 'Move' })))).toEqual([]);
  });

  it('plays what the table does with the rest, in time order', () => {
    const cues = stepCues(facts({ table: [{ at: 50, event: 'taunt.break' }], fx: [{ effect: 'impact', start: 20, key: 'c1' }] }));
    expect(events(cues)).toEqual(['impact@20', 'taunt.break@50']);
  });

  it('plays an effect’s own run: the ice that breaks, no reborn as its motes fly off, the crystals, the secret that bursts', () => {
    const of = (effect: string, run?: string): string[] => events(stepCues(facts({ mode: 'cn', fx: [{ effect, run, start: 0, key: 'c1' }] })));
    expect(of('reborn')).toEqual(['reborn@0']);
    expect(of('reborn', 'Death')).toEqual([]);
    expect(of('frozen', 'Death')).toEqual(['frozen.break@0']);
    expect(of('poison.bottle')).toEqual(['venomous@0']);
    expect(of('std.mana.spawn')).toEqual(['std.mana.add@0']);
    expect(of('std.mana.spawn', 'temp')).toEqual(['std.mana.temp.add@0']);
    expect(of('std.secret.banner.mage')).toEqual(['std.secret.banner.mage@0', 'std.secret.trigger@0']);
    expect(of('std.secret.banner.wanderer')).toEqual(['std.secret.banner.wanderer@0', 'std.secret.trigger.wanderer@0']);
    expect(of('triple.merge', 'hand')).toEqual(['triple.merge@0']);
  });

  it('hears a refresh once: with its row when that is an effect, else by the step', () => {
    const row = [0, 60].map((start, i) => ({ effect: 'refresh.in', start, key: `c${String(i)}` }));
    expect(events(stepCues(facts({ kind: 'Refresh', fx: row })))).toEqual(['refresh.in@0', 'refresh.in@60']);
    expect(events(stepCues(facts({ kind: 'Refresh' })))).toEqual(['refresh@0']);
  });

  it('launches the hero that ends a combat, but not over its finisher', () => {
    const hit = { effect: 'hero.impact.large', start: 1270, key: 'c2' };
    expect(events(stepCues(facts({ kind: 'CombatEnd', fx: [hit] })))).toEqual(['hero.attack@1000', 'hero.impact.large@1270']);
    expect(events(stepCues(facts({ kind: 'CombatEnd', fx: [hit, { effect: 'finisher.X', start: 0, key: 'c1' }] })))).toEqual(['finisher.X@0', 'hero.impact.large@1270']);
    expect(events(stepCues(facts({ kind: 'CombatEnd' })))).toEqual([]);
  });

  it('plays one sound once within a few ms (the frost on a row)', () => {
    const cues = stepCues(facts({
      kind: 'Freeze',
      fx: [0, 20, 100].map((start, i) => ({ effect: 'frozen', start, key: `c${String(i)}` })),
    }));
    expect(events(cues)).toEqual(['frozen@0', 'frozen@100']);
  });

  it('hears an attack of a replay: the lunge, the impact and the shield that breaks', () => {
    const replay = synthetic([
      'E 1 L PLAY 0 TB_BaconShop_HERO_01 HERO HEALTH=30',
      'T 1 10',
      'F 1 30',
      'E 6 O PLAY 0 BG20_HERO_102 HERO HEALTH=30',
      'E 4 L PLAY 1 BG36_345 MINION ATK=3 HEALTH=3 TECH_LEVEL=1',
      'E 7 O PLAY 1 BGS_119 MINION ATK=1 HEALTH=2 DIVINE_SHIELD=1 TECH_LEVEL=1',
      'M ATTACK 4 7',
      'V 7 DIVINE_SHIELD 0',
      'V 4 DAMAGE 1',
    ]);
    const steps = new StepScenes(replay);
    const i = replay.steps.findIndex((s) => s.frame.kind === 'Attack');
    const step = replay.steps[i] as BgStep;
    const tl = steps.timeline(i);
    const fx = fxEvents(tl, step, i).map((e) => ({ effect: e.effect, start: e.start, key: e.key }));
    const cues = stepCues(facts({ kind: 'Attack', side: 'L', actor: { cardId: 'BG36_345', key: 'c4', hero: false }, fx }));
    const names = events(cues).map((e) => e.split('@')[0]);
    expect(names).toContain('attack');
    expect(names).toContain('impact.small');
    expect(names).toContain('divine.shield.pop');
    expect(cards(cues)).toEqual(['BG36_345:attack@0']);
  });
});

const INDEX = {
  version: 1,
  clips: { a: { file: 'sounds/a.ogg' }, b: { file: 'sounds/b.ogg' }, v: { file: 'sounds/v.ogg' }, r: { file: 'sounds/r.ogg' } },
  events: {
    attack: [{ clips: ['a'], volume: 0.5 }, { clips: ['b'], volume: 1, delay: 0.4 }],
    gone: [{ clips: ['nope'], volume: 1 }],
    pick: [{ clips: ['a', 'b'], weights: [1, 3], volume: 1, pitch: [0.9, 1.1] }],
    bad: [{ clips: 'a' }, 7, { clips: ['a'], volume: 1 }],
  },
  cards: { en: { X: { play: [{ clips: ['v'], volume: 1 }] } }, ru: { X: { play: [{ clips: ['r'], volume: 1 }] }, Y: { death: [] } } },
};

describe('sounds.json', () => {
  const index = readSoundIndex(INDEX);

  it('is named by the manifest, absent in a pack without sounds', () => {
    expect(soundsFile({ sounds: { file: 'sounds.json' } })).toBe('sounds.json');
    expect(soundsFile({ scene: {} })).toBeNull();
    expect(soundsFile(null)).toBeNull();
  });

  it('keeps what is of its form', () => {
    expect(index.events.bad).toEqual([{ clips: ['a'], volume: 1 }]);
    expect(readSoundIndex('nonsense')).toEqual({ clips: {}, events: {}, cards: {}, limits: {} });
  });

  it('gives a card its voice in the language, else in English', () => {
    expect(cueSounds(index, { at: 0, card: 'X', kind: 'play' }, 'ru')[0]?.clips).toEqual(['r']);
    expect(cueSounds(index, { at: 0, card: 'X', kind: 'play' }, 'de')[0]?.clips).toEqual(['v']);
    expect(cueSounds(index, { at: 0, card: 'Z', kind: 'play' }, 'en')).toEqual([]);
  });

  it('picks clips by weight', () => {
    const sound = index.events.pick?.[0];
    if (!sound) throw new Error('no sound');
    expect(pickClip(sound, 0)).toBe('a');
    expect(pickClip(sound, 0.24)).toBe('a');
    expect(pickClip(sound, 0.26)).toBe('b');
    expect(pickClip(sound, 0.999)).toBe('b');
  });

  it('plans at the playback speed and skips what the pack lacks', () => {
    const cues: Cue[] = [{ at: 1000, event: 'attack' }, { at: 0, event: 'gone' }, { at: 0, event: 'unknown' }];
    expect(planCues(index, cues, 'en', 1, () => 0)).toEqual([
      { file: 'sounds/a.ogg', clip: 'a', group: 'a', from: 1, when: 1, gain: 0.5, rate: 1 },
      { file: 'sounds/b.ogg', clip: 'b', group: 'b', from: 1, when: 1.4, gain: 1, rate: 1 },
    ]);
    expect(planCues(index, cues, 'en', 2, () => 0).map((p) => p.when)).toEqual([0.5, 0.7]);
    expect(planCues(index, [{ at: 0, event: 'pick' }], 'en', 1, () => 0.5)[0]?.rate).toBeCloseTo(1);
  });
});

describe('planCues on the client’s data', () => {
  const def = (clip: string, delay = 0): object => ({ clips: [`${clip}.0a1b2c3d`], volume: 1, delay });
  const index = readSoundIndex({
    clips: Object.fromEntries(['drop', 'BG_StarMissile_1', 'glass', 'row', 'cast'].map((c) => [`${c}.0a1b2c3d`, { file: `${c}.ogg` }])),
    events: {
      summon: [def('drop', 0.983)], 'end.round.hero': [def('drop', 1.9), def('glass', 2.4)], refresh: [def('row', 0.3), def('drop', 1.1)],
      'refresh.in': [def('row'), def('drop', 0.8)], 'triple.merge': [def('BG_StarMissile_1', 0.35)], 'divine.shield.pop': [def('glass')],
      'std.hand.summon': [def('cast')], 'std.hand.summon.hero': [def('cast')],
    },
  });
  const times = (f: Partial<StepFacts>, speed = 1): number[] =>
    planCues(index, stepCues(facts(f)), 'en', speed, () => 0).map((p) => Math.round(p.when * 1000));
  const fx = (effect: string, start = 0, key = 'c1'): { effect: string; start: number; key: string } => ({ effect, start, key });

  it('drops a minion as it is drawn landing, not when the slower effect of the client would', () => {
    expect(times({ kind: 'Trigger', fx: [fx('summon', 100)] })).toEqual([583]);
    const actor = { cardId: 'X', key: 'c1', hero: false };
    expect(times({ kind: 'Play', actor, fx: [fx('summon', 350)] })).toEqual([550]);
    expect(times({ mode: 'cn', kind: 'Play', actor, fx: [fx('summon', 420)] })).toEqual([920]);
    expect(times({ kind: 'Trigger', fx: [fx('summon', 100)] }, 2)).toEqual([292]);
    expect(times({ kind: 'Trigger', fx: [{ ...fx('summon'), warp: (t) => t * 4 }] })).toEqual([246]); // the scene's own clock wins
  });

  it('follows the stars’ cut hover, the refreshed row and the shield that breaks 0.6 s in', () => {
    expect(times({ kind: 'CombatEnd', fx: [fx('end.round.hero')] })).toEqual([950, 1450]);
    expect(times({ kind: 'Refresh' })).toEqual([0, 270]);
    expect(times({ kind: 'Refresh', fx: [fx('refresh.in')] })).toEqual([0, 270]);
    expect(times({ kind: 'Attack', fx: [fx('divine.shield.pop', 1000)] })).toEqual([1600]);
  });

  it('keeps the client’s limits and one clip of two events of one moment', () => {
    expect(times({ fx: [fx('divine.shield.pop', 0), fx('divine.shield.pop', 150, 'c2'), fx('divine.shield.pop', 250, 'c3')] })).toEqual([600, 850]);
    expect(times({ fx: [fx('std.hand.summon'), fx('std.hand.summon.hero', 0, 'c2')] })).toEqual([0]);
  });

  it('plays at the pitch the pack names and no other: a pack without it plays the clip as it is', () => {
    const cue: Cue[] = [{ at: 0, event: 'triple.merge' }];
    expect(planCues(index, cue, 'en', 1, () => 0)[0]?.rate).toBe(1);
    const named = readSoundIndex({ clips: { a: { file: 'a.ogg' } }, events: { 'triple.merge': [{ clips: ['a'], volume: 1, pitch: [0.9, 0.9] }] } });
    expect(planCues(named, cue, 'en', 1, () => 0)[0]?.rate).toBe(0.9);
  });

  it('waits as the client’s effect does where the pack names no delay, and does not wait twice where it does', () => {
    const wait = (sound: object): number | undefined => planCues(readSoundIndex({
      clips: { a: { file: 'a.ogg' } }, events: { 'hero.armor.break': [{ clips: ['a'], volume: 1, ...sound }] },
    }), [{ at: 1000, event: 'hero.armor.break' }], 'en', 1, () => 0)[0]?.when;
    expect(wait({})).toBeCloseTo(1.3);
    expect(wait({ delay: 0.1 })).toBeCloseTo(1.1);
  });

  it('finds when a cut clock is there first', () => {
    expect(unwarp((t) => (t < 1 ? t : t + 2), 2)).toBeCloseTo(1);
    expect(unwarp((t) => t + 1, 0.5)).toBe(0);
    expect(unwarp((t) => t / 2, 1)).toBe(1);
  });
});

/** An output on a clock the test moves; every started clip is kept, 1 s long, with the time it was stopped at. */
function fakeOut(): AudioOut & { t: number; started: { file: string; at: number }[]; stops: (number | null)[]; readonly stopped: number; closed: boolean; volume: number; isRunning: boolean; loops: boolean[]; ends: (number | null)[] } {
  const out = {
    t: 0, started: [] as { file: string; at: number }[], stops: [] as (number | null)[], closed: false, volume: -1, isRunning: true, loops: [] as boolean[], ends: [] as (number | null)[],
    get stopped() { return out.stops.filter((x) => x !== null).length; },
    now: () => out.t,
    running: () => out.isRunning,
    load: (file: string) => Promise.resolve(file.includes('missing') ? null : file),
    start(buffer: unknown, at: number, _gain: number, _rate: number, loop = false): Voice {
      const i = out.started.push({ file: buffer as string, at }) - 1;
      out.stops.push(null);
      out.loops.push(loop);
      out.ends.push(null);
      return {
        at, end: loop ? Infinity : at + 1, onEnd: null,
        stop: (when = out.t) => { out.stops[i] = Math.min(out.stops[i] ?? Infinity, when); },
        // Over once the clock is past what it was held to.
        hold: (until) => {
          if (out.stops[i] != null || (out.ends[i] ?? Infinity) <= out.t) return false;
          out.ends[i] = until;
          return true;
        },
      };
    },
    setVolume: (v: number) => { out.volume = v; },
    resume: () => undefined,
    close: () => { out.closed = true; },
  };
  return out;
}

const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

function sound(cues: Record<number, Cue[]>, index: SoundIndex = readSoundIndex(INDEX)): { s: SceneSound; out: ReturnType<typeof fakeOut>; made: () => number } {
  const out = fakeOut();
  let made = 0;
  const s = new SceneSound({
    cuesOf: (i) => cues[i] ?? [],
    durationOf: () => 1000,
    stepCount: 10,
    lang: 'en',
    loadIndex: () => Promise.resolve(index),
    makeOut: () => { made++; return out; },
    random: () => 0,
  });
  return { s, out, made: () => made };
}

describe('SoundGate', () => {
  it('lets through only a step played right on from the one shown before', () => {
    const gate = new SoundGate();
    expect(gate.next(0, false)).toBe(false);
    expect(gate.next(1, true)).toBe(true);
    expect(gate.next(2, true)).toBe(true);
    expect(gate.next(7, false)).toBe(false); // a seek
    expect(gate.next(8, true)).toBe(true); // Play from there
    expect(gate.next(10, true)).toBe(false); // a jump, even a played one
    expect(gate.next(9, true)).toBe(false); // back
    expect(gate.next(10, false)).toBe(false); // the next step, shown still (a held key)
  });
});

describe('SceneSound', () => {
  const attack: Cue[] = [{ at: 0, event: 'attack' }];

  it('starts muted: no output, no sounds.json, nothing plays', async () => {
    const { s, made } = sound({ 1: attack });
    s.shown(0, false, 1);
    s.shown(1, true, 1);
    await flush();
    expect(made()).toBe(0);
  });

  it('plays a played step on the output clock at the speed', async () => {
    const { s, out } = sound({ 1: attack, 2: attack });
    s.setVolume(0.8);
    expect(out.volume).toBe(0.8);
    await flush();
    s.shown(0, false, 1);
    out.t = 10;
    s.shown(1, true, 1);
    await flush();
    expect(out.started).toEqual([{ file: 'sounds/a.ogg', at: 10 }, { file: 'sounds/b.ogg', at: 10.4 }]);
    out.t = 20;
    s.shown(2, true, 2);
    await flush();
    expect(out.started.slice(2)).toEqual([{ file: 'sounds/a.ogg', at: 20 }, { file: 'sounds/b.ogg', at: 20.2 }]);
  });

  it('makes no burst on a seek or a jump: silence, and what sounds stops', async () => {
    const { s, out } = sound({ 1: attack, 5: attack, 6: attack });
    s.setVolume(1);
    await flush();
    s.shown(0, false, 1);
    s.shown(1, true, 1);
    await flush();
    expect(out.started).toHaveLength(2);
    s.shown(5, false, 1); // seek
    await flush();
    expect(out.started).toHaveLength(2);
    expect(out.stopped).toBe(2);
    s.shown(7, true, 1); // a played jump past the next step
    s.shown(3, false, 1);
    s.shown(4, false, 1); // a drag along the timeline, step by step
    await flush();
    expect(out.started).toHaveLength(2);
  });

  it('drops a step’s clips that load after another step was shown', async () => {
    const { s, out } = sound({ 1: attack });
    s.setVolume(1);
    await flush();
    s.shown(0, false, 1);
    s.shown(1, true, 1);
    s.shown(4, false, 1); // before the clips came
    await flush();
    expect(out.started).toEqual([]);
  });

  it('skips a clip that comes too late or does not come', async () => {
    const index = readSoundIndex({ clips: { m: { file: 'sounds/missing.ogg' }, a: { file: 'sounds/a.ogg' } }, events: { x: [{ clips: ['m'], volume: 1 }], attack: [{ clips: ['a'], volume: 1 }] } });
    const { s, out } = sound({ 1: [{ at: 0, event: 'x' }], 2: attack }, index);
    s.setVolume(1);
    await flush();
    s.shown(0, false, 1);
    s.shown(1, true, 1);
    await flush();
    expect(out.started).toEqual([]);
    const load = out.load.bind(out);
    out.load = (file) => load(file).then((b) => { out.t += LATE_S + 0.1; return b; });
    s.shown(2, true, 1);
    await flush();
    expect(out.started).toEqual([]);
  });

  it('lets what the step before began come after it, and drops its events that did not', async () => {
    const { s, out } = sound({ 1: [{ at: 0, event: 'attack' }, { at: 300, event: 'pick' }], 2: [] });
    s.setVolume(1);
    await flush();
    s.shown(0, false, 1);
    s.shown(1, true, 1);
    await flush();
    out.t = 0.2;
    s.shown(2, true, 1);
    // a at 0, a (`pick`) at 0.3 whose event had not come, b at 0.4 of the event at 0.
    expect(out.started.map((x, i) => [x.at, out.stops[i]])).toEqual([[0, null], [0.3, 0.2], [0.4, null]]);
    s.shown(7, false, 1); // a seek silences the tail too
    expect(out.stops).toEqual([0.2, 0.2, 0.2]);
  });

  it('gives the oldest up for the newest: at most so many of one sound, and of all', async () => {
    const names = Array.from({ length: MAX_VOICES + 4 }, (_, k) => `s${String(k)}`);
    const index = readSoundIndex({
      clips: Object.fromEntries(names.map((n) => [n, { file: `${n}.ogg` }])),
      events: Object.fromEntries(names.map((n) => [n, [{ clips: [n], volume: 1 }]])),
    });
    const { s, out } = sound({
      1: Array.from({ length: MAX_SAME + 2 }, (_, k) => ({ at: k * 100, event: 's0' })),
      2: names.map((event, k) => ({ at: k * 10, event })),
    }, index);
    s.setVolume(1);
    await flush();
    s.shown(0, false, 1);
    s.shown(1, true, 1);
    await flush();
    expect(out.stops.map((x) => (x === null ? null : Math.round(x * 10)))).toEqual([3, 4, null, null, null]);
    out.t = 10;
    s.shown(2, true, 1);
    await flush();
    const at = 10;
    const cut = out.stops.slice(5);
    expect(cut.filter((x) => x !== null)).toHaveLength(4);
    expect(cut.slice(0, 4).map((x) => Math.round(((x ?? 0) - at) * 1000))).toEqual([160, 170, 180, 190]);
  });

  it('plays the picks it loaded ahead', async () => {
    const { out } = sound({});
    const load = vi.spyOn(out, 'load');
    let r = 0;
    const s = new SceneSound({
      cuesOf: () => [{ at: 0, event: 'pick' }], durationOf: () => 1000, stepCount: 3, lang: 'en',
      loadIndex: () => Promise.resolve(readSoundIndex(INDEX)), makeOut: () => out, random: () => (r = (r + 0.4) % 1),
    });
    s.setVolume(1);
    await flush();
    s.shown(0, false, 1);
    s.shown(1, true, 1);
    await flush();
    const ahead = load.mock.calls[1]?.[0];
    s.shown(2, true, 1);
    await flush();
    expect(out.started[1]?.file).toBe(ahead);
  });

  it('schedules nothing while the page’s audio waits for a gesture', async () => {
    const { s, out } = sound({ 1: attack, 2: attack });
    s.setVolume(1);
    await flush();
    out.isRunning = false;
    s.shown(0, false, 1);
    s.shown(1, true, 1);
    await flush();
    expect(out.started).toEqual([]);
    out.isRunning = true;
    s.shown(2, true, 1);
    await flush();
    expect(out.started).toHaveLength(2);
  });

  it('goes quiet when muted and lets go of the output when disposed', async () => {
    const { s, out } = sound({ 1: attack, 2: attack });
    s.setVolume(1);
    await flush();
    s.shown(0, false, 1);
    s.setVolume(0);
    s.shown(1, true, 1);
    await flush();
    expect(out.started).toEqual([]);
    expect(out.volume).toBe(0);
    s.dispose();
    expect(out.closed).toBe(true);
  });
});

describe('a card that goes into the Duos portal', () => {
  // The pack's event as the pipeline writes it: its waits run from the start of the card's flight.
  const clips = { t: { file: 'sounds/treasure.ogg' }, f: { file: 'sounds/floaty.ogg' } };
  const enter = [{ clips: ['t'], volume: 0.6, pitch: [1.18, 1.18], delay: 0.06 }, { clips: ['f'], volume: 0.2, pitch: [1.42, 1.42], delay: 0.2 }];
  const PASS = 3;

  function duos(events: Record<string, unknown>): { s: SceneSound; out: ReturnType<typeof fakeOut>; loads: string[] } {
    const steps = new StepScenes(replayOf(readFileSync(new URL('../../hpr/test/fixtures/synthetic-duos.hpr', import.meta.url), 'utf8')));
    steps.showDuos({ teams: false, portal: true });
    const cues = Object.fromEntries(steps.replay.steps.map((step, i) => [i, tableCues({ tl: steps.timeline(i), step, mode: 'bg' })]));
    const { s, out } = sound(cues, readSoundIndex({ clips, events }));
    const loads: string[] = [];
    out.load = (file) => { loads.push(file); return Promise.resolve(file); };
    return { s, out, loads };
  }

  it('is heard once, on the waits of the pack from the start of its flight', async () => {
    const { s, out } = duos({ 'duo.hand.enter': enter });
    s.setVolume(1);
    await flush();
    s.shown(PASS - 1, false, 1);
    out.t = 10;
    s.shown(PASS, true, 1);
    await flush();
    expect(out.started).toEqual([{ file: 'sounds/treasure.ogg', at: 10.06 }, { file: 'sounds/floaty.ogg', at: 10.2 }]);
    out.t = 12;
    s.shown(PASS + 1, true, 1);
    await flush();
    expect(out.started).toHaveLength(2);
  });

  it('is not heard on a seek', async () => {
    const { s, out } = duos({ 'duo.hand.enter': enter });
    s.setVolume(1);
    await flush();
    for (const i of [0, PASS, PASS - 1, PASS, PASS + 1]) s.shown(i, false, 1);
    s.shown(PASS, true, 1); // back, even played
    await flush();
    expect(out.started).toEqual([]);
  });

  it('is silence in a pack without the event, and nothing is asked for', async () => {
    const { s, out, loads } = duos({});
    s.setVolume(1);
    await flush();
    s.shown(PASS - 1, false, 1);
    s.shown(PASS, true, 1);
    await flush();
    expect([out.started, loads]).toEqual([[], []]);
  });
});

describe('what a step holds (the rope)', () => {
  const index = readSoundIndex({
    clips: { fuse: { file: 'fuse.ogg' }, music: { file: 'music.ogg' } },
    events: { fuse: [{ clips: ['fuse'], volume: 1 }], music: [{ clips: ['music'], volume: 1 }] },
  });
  const lit: Cue[] = [{ at: 850, event: 'fuse', hold: 'loop' }, { at: 850, event: 'music', hold: 'start' }];
  const burns: Cue[] = [{ at: 0, event: 'fuse', hold: 'loop' }, { at: 0, event: 'music', hold: 'on' }];
  const play = async (cues: Record<number, Cue[]>): Promise<ReturnType<typeof sound> & { step: (i: number, t: number, played?: boolean, speed?: number) => Promise<void> }> => {
    const made = sound(cues, index);
    made.s.setVolume(1);
    await flush();
    made.s.shown(0, false, 1);
    return { ...made, step: async (i, t, played = true, speed = 1) => { made.out.t = t; made.s.shown(i, played, speed); await flush(); } };
  };
  const files = (out: ReturnType<typeof fakeOut>): string[] => out.started.map((x) => `${x.file}@${String(x.at)}`);

  it('lights once and burns through the steps under it, round and round, until one does not name it', async () => {
    const { out, step } = await play({ 1: lit, 2: burns, 3: burns, 4: [] });
    await step(1, 0);
    expect(files(out)).toEqual(['fuse.ogg@0.85', 'music.ogg@0.85']);
    expect(out.loops).toEqual([true, false]);
    await step(2, 1);
    await step(3, 2);
    expect(out.started).toHaveLength(2);
    expect(out.ends).toEqual([3.25, 3.25]);
    expect(out.stopped).toBe(0);
    await step(4, 3);
    expect(out.stops).toEqual([3, 3]);
  });

  it('has an end of its own past the step, sooner at twice the speed: a pause leaves no fuse burning', async () => {
    const { out, step } = await play({ 1: burns, 2: burns, 3: burns });
    await step(1, 0, true, 2);
    expect(out.ends).toEqual([0.75]);
    // Played on after a pause: the fuse begins anew, the music (not lit here) does not.
    await step(2, 10);
    expect(files(out)).toEqual(['fuse.ogg@0', 'fuse.ogg@10']);
  });

  it('stops with a seek and with the volume, and never begins when the clip comes after its end', async () => {
    const { s, out, step } = await play({ 1: lit, 2: burns, 6: burns });
    await step(1, 0);
    await step(5, 0.9, false);
    expect(out.stops).toEqual([0.9, 0.9]);
    await step(6, 2);
    expect(files(out)[2]).toBe('fuse.ogg@2');
    s.setVolume(0);
    expect(out.stops[2]).toBe(2);
    const late = await play({ 1: burns });
    const load = late.out.load.bind(late.out);
    late.out.load = (file) => load(file).then((b) => { late.out.t += 5; return b; });
    await late.step(1, 0);
    expect(late.out.started).toEqual([]);
  });

  it('is silence in a pack without the rope', async () => {
    const { s, out } = sound({ 1: lit, 2: burns });
    s.setVolume(1);
    await flush();
    s.shown(0, false, 1);
    s.shown(1, true, 1);
    s.shown(2, true, 1);
    await flush();
    expect(out.started).toEqual([]);
  });
});

describe('the client’s playback limits', () => {
  const index = (share: number, limit = 1): SoundIndex => readSoundIndex({
    clips: { a: { file: 'a.ogg' }, b: { file: 'b.ogg' } },
    events: { a: [{ clips: ['a'], volume: 1 }], b: [{ clips: ['b'], volume: 1 }] },
    limits: [{ limit, clips: { a: share, b: share } }, { limit: 0, clips: { a: 1 } }, 'bad'],
  });
  const stops = async (i: SoundIndex): Promise<(number | null)[]> => {
    const { s, out } = sound({ 1: [{ at: 0, event: 'a' }, { at: 100, event: 'b' }, { at: 300, event: 'b' }] }, i);
    s.setVolume(1);
    await flush();
    s.shown(0, false, 1);
    s.shown(1, true, 1);
    await flush();
    return out.stops;
  };

  it('does not start a clip while as many of its group are within their share of their length (1 s here)', async () => {
    expect(await stops(index(0.2))).toEqual([null, 0, null]); // the one at 0.1 never starts, the one at 0.3 does
    expect(await stops(index(1))).toEqual([null, 0, 0]);
    expect(await stops(index(1, 2))).toEqual([null, null, 0]);
    expect(await stops(readSoundIndex({ ...INDEX, events: { a: [{ clips: ['a'], volume: 1 }], b: [{ clips: ['b'], volume: 1 }] } }))).toEqual([null, null, null]);
  });
});

describe('webAudioOut', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it("a gesture resumes audio that waits for one or that iOS interrupted; not audio that runs or is closed", () => {
    let state = 'suspended';
    const resume = vi.fn(() => Promise.resolve());
    const node = (): object => ({ gain: {}, connect: (to: unknown) => to });
    vi.stubGlobal('AudioContext', class {
      get state(): string { return state; }
      readonly destination = {};
      createGain(): unknown { return node(); }
      createWaveShaper(): unknown { return node(); }
      createConstantSource(): unknown { return { ...node(), offset: {}, start: () => undefined }; }
      createDynamicsCompressor(): unknown { return { ...node(), threshold: {}, knee: {}, ratio: {}, attack: {}, release: {} }; }
      resume = resume;
    });
    const out = webAudioOut(() => null, () => Promise.resolve(new ArrayBuffer(0)));
    const asked = ['suspended', 'interrupted', 'running', 'closed'].map((now) => {
      state = now;
      resume.mockClear();
      out?.resume();
      return resume.mock.calls.length;
    });
    expect(asked).toEqual([1, 1, 0, 0]);
  });
});

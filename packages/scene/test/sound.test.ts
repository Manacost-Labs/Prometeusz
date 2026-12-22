import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BgStep } from '@hearthpulse/hpr';
import { fxEvents } from '../src/fx/track.ts';
import { StepScenes } from '../src/scene.ts';
import { SoundGate, stepCues, type Cue, type StepFacts } from '../src/sound/cues.ts';
import { LATE_S, MAX_VOICES, SceneSound, webAudioOut, type AudioOut, type Voice } from '../src/sound/mixer.ts';
import { cueSounds, pickClip, planCues, readSoundIndex, soundsFile, type SoundIndex } from '../src/sound/plan.ts';
import { synthetic } from './fixtures.ts';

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
    expect(events(stepCues(facts({ mode: 'cn', kind: 'TurnStart', side: 'L' })))).toEqual(['std.turn.start@0', 'std.mana@0']);
    expect(events(stepCues(facts({ mode: 'cn', kind: 'TurnStart', side: 'O' })))).toEqual([]);
    expect(events(stepCues(facts({ mode: 'cn', kind: 'End' })))).toEqual(['std.turn.end@0']);
    expect(events(stepCues(facts({ kind: 'Move' })))).toEqual([]);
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
    expect(readSoundIndex('nonsense')).toEqual({ clips: {}, events: {}, cards: {} });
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
      { file: 'sounds/a.ogg', when: 1, gain: 0.5, rate: 1 },
      { file: 'sounds/b.ogg', when: 1.4, gain: 1, rate: 1 },
    ]);
    expect(planCues(index, cues, 'en', 2, () => 0).map((p) => p.when)).toEqual([0.5, 0.7]);
    expect(planCues(index, [{ at: 0, event: 'pick' }], 'en', 1, () => 0.5)[0]?.rate).toBeCloseTo(1);
  });
});

/** An output on a clock the test moves; every started clip is kept. */
function fakeOut(): AudioOut & { t: number; started: { file: string; at: number }[]; stopped: number; closed: boolean; volume: number; isRunning: boolean } {
  const out = {
    t: 0, started: [] as { file: string; at: number }[], stopped: 0, closed: false, volume: -1, isRunning: true,
    now: () => out.t,
    running: () => out.isRunning,
    load: (file: string) => Promise.resolve(file.includes('missing') ? null : file),
    start(buffer: unknown, at: number): Voice {
      out.started.push({ file: buffer as string, at });
      return { at, onEnd: null, stop: () => { out.stopped++; } };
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

  it('schedules nothing while the page’s audio waits for a gesture, and caps the voices', async () => {
    const many: Cue[] = Array.from({ length: MAX_VOICES + 5 }, (_, k) => ({ at: k * 100, event: 'attack' }));
    const { s, out } = sound({ 1: attack, 2: many });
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
    expect(out.started).toHaveLength(MAX_VOICES);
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

describe('webAudioOut', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it("a gesture resumes audio that waits for one or that iOS interrupted; not audio that runs or is closed", () => {
    let state = 'suspended';
    const resume = vi.fn(() => Promise.resolve());
    vi.stubGlobal('AudioContext', class {
      get state(): string { return state; }
      readonly destination = {};
      createGain(): unknown { return { connect: () => undefined }; }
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

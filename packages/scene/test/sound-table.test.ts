import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseReplay, type CnStep } from '@hearthpulse/hpr';
import type { Timeline, Track } from '../src/choreo.ts';
import { stdLook } from '../src/constructed/standard.ts';
import { ConstructedScenes } from '../src/constructed/steps.ts';
import type { Obj, SceneState } from '../src/model.ts';
import { StepScenes } from '../src/scene.ts';
import { emptyState } from '../src/snapshot.ts';
import type { Cue } from '../src/sound/cues.ts';
import { tableCues } from '../src/sound/table.ts';
import { game } from './cn-game.ts';
import { fixtureReplay, games, replayOf, synthetic } from './fixtures.ts';
import { IDS, locksFile } from './locks-game.ts';

// What the table does in a step and is heard (`sound/table.ts`): each sound at the start of the track that draws it.

const said = (cues: readonly Cue[]): string[] => cues.flatMap((c) => ('event' in c ? [`${c.event}@${String(Math.round(c.at))}${c.hold ? `:${c.hold}` : ''}`] : []));

/** A step that changes one object from `was` to `is`, with the tracks of the change. */
function change(kind: Obj['kind'], was: Partial<Obj> | null, is: Partial<Obj> | null, tracks: readonly Partial<Track>[] = [], step = 'Trigger', mode: 'bg' | 'cn' = 'cn'): string[] {
  const obj = (o: Partial<Obj>): Obj => ({ key: 'c1', kind, health: 3, armor: 0, shield: 0, ...o }) as Obj;
  const state = (o: Partial<Obj> | null): SceneState => ({ ...emptyState(), board: 'standard', objects: o ? { [o.key ?? 'c1']: obj(o) } : {} });
  const tl = {
    kind: 'Trigger', prev: state(was), next: state(is), impact: null, duration: 1000, carry: [],
    tracks: tracks.map((t) => ({ key: 'c1', start: 0, dur: 0, from: 0, to: 1, ease: 'linear', lane: 'look', ...t })),
  } as unknown as Timeline;
  return said(tableCues({ tl, step: { frame: { kind: step, turn: 3 }, changes: [] } as unknown as CnStep, mode }));
}

describe('a look that changes', () => {
  it('is heard as its own animation starts: the taunt’s shield, the bubble, the stealth, the silence', () => {
    const at = (prop: Track['prop']): Partial<Track>[] => [{ prop, start: 0, dur: 0, from: 1, to: 1 }, { prop, start: 420, dur: 900 }];
    expect(change('minion', { taunt: true }, { taunt: false }, at('tauntTurn'))).toEqual(['taunt.break@420']);
    expect(change('minion', { taunt: false }, { taunt: true }, at('tauntTurn'))).toEqual([]); // its effect has the sound
    expect(change('minion', {}, { shield: 1 }, at('shieldTurn'))).toEqual(['divine.shield.gain@420']);
    expect(change('minion', { stealth: false }, { stealth: true }, at('stealthTurn'))).toEqual(['stealth.gain@420']);
    expect(change('minion', { silenced: false }, { silenced: true }, at('silenceTurn'))).toEqual(['std.silence@420']);
    expect(change('minion', { dormant: true }, { dormant: false }, at('dormantTurn'))).toEqual(['std.dormant.break@420']);
    expect(change('minion', { enraged: false }, { enraged: true }, [{ prop: 'enraged', start: 300 }])).toEqual(['std.enrage@300']);
  });

  it('is not heard on a minion that dies of the step, nor where a table is laid out anew', () => {
    expect(change('minion', { taunt: true }, { taunt: false, health: 0 })).toEqual([]);
    expect(change('minion', { taunt: true }, { taunt: false }, [], 'CombatStart', 'bg')).toEqual([]);
  });

  it('hears a hero’s armor come, hold and go, and its ice break', () => {
    expect(change('hero', { armor: 0 }, { armor: 5 }, [{ prop: 'armorTurn', start: 200, dur: 1150 }])).toEqual(['hero.armor.gain@200']);
    expect(change('hero', { armor: 5 }, { armor: 2 }, [{ prop: 'armor', start: 653, from: 5, to: 2 }])).toEqual(['hero.armor.hit@653']);
    expect(change('hero', { armor: 5 }, { armor: 0 }, [{ prop: 'armorTurn', start: 653, dur: 1133 }])).toEqual(['hero.armor.break@653']);
    expect(change('hero', { armor: 5 }, { armor: 7 })).toEqual([]);
    expect(change('hero', { armor: 5, frozen: true }, { armor: 5, frozen: false }, [{ prop: 'frozen', start: 90, from: true, to: false }])).toEqual(['std.hero.frozen.break@90']);
  });

  it('hears a battlecry as its glow goes out, a weapon’s doors by the way they move', () => {
    const glow: Partial<Track>[] = [{ prop: 'battlecry', start: 800, dur: 300 }, { prop: 'battlecry', start: 1383, dur: 500, from: 1, to: 0 }];
    expect(change('minion', null, {}, glow, 'Play')).toEqual(['std.battlecry@1383']);
    expect(change('weapon', { sheath: 0 }, { sheath: 1 }, [{ prop: 'sheath', dur: 500 }])).toEqual(['std.weapon.sheathe@0']);
    expect(change('weapon', { sheath: 1 }, { sheath: 0 }, [{ prop: 'sheath', dur: 500, from: 1, to: 0 }])).toEqual(['std.weapon.unsheathe@0']);
  });

  it('hears a quest and a sigil come, and the sigil as it goes', () => {
    const shows: Partial<Track>[] = [{ prop: 'alpha', start: 0, from: 0, to: 0 }, { prop: 'alpha', start: 420, dur: 200 }];
    expect(change('secret', null, { look: 'std:quest' }, shows)).toEqual(['std.quest.start@420']);
    expect(change('secret', null, { look: 'std:sigil' }, shows)).toEqual(['std.sigil.play@420']);
    expect(change('secret', { look: 'std:sigil' }, null, [{ prop: 'alpha', start: 100, from: 1, to: 0 }])).toEqual(['std.sigil.trigger@100']);
    expect(change('secret', null, { look: 'std:quest' }, shows, 'Start')).toEqual([]);
  });
});

describe('the standard table', () => {
  it('shuts a location’s doors, sets them ajar, opens them; a secret is born by its class', () => {
    const r = parseReplay(locksFile(true));
    if (!r.ok || r.replay.kind !== 'constructed') throw new Error('not a Constructed replay');
    const s = new ConstructedScenes(r.replay, undefined, stdLook({ EX1_295: { type: 'SPELL', cardClass: 'MAGE', mechanics: ['SECRET'] } }));
    const at = (i: number): string[] => said(tableCues({ tl: s.timeline(i), step: s.replay.steps[i] as CnStep, mode: 'cn' })).filter((e) => /location|secret/.test(e));
    const doors = (i: number): number => Math.round(s.timeline(i).tracks.find((t) => t.key === `c${String(IDS.location)}` && t.prop === 'sheath')?.start ?? -1);
    expect(at(2)).toHaveLength(1);
    expect(at(2)[0]).toMatch(/^std\.secret\.play\.mage@/);
    expect(at(4)).toEqual([`std.location.close@${String(doors(4))}`]);
    expect(at(8)).toEqual(['std.location.half@0']);
    expect(at(9)).toEqual([`std.location.open@${String(doors(9))}`]);
  });

  const TURN = ['S MAIN_READY', 'V L RESOURCES 3', 'B', 'U 2 -', 'V L RESOURCES_USED 2'];

  it('spends our crystals as they are paid and fills them as our turn comes; the button turns at every turn', () => {
    const g = game([...TURN, 'T 2 O 30', 'V O RESOURCES 3', 'T 3 L 60', 'V L RESOURCES_USED 0', 'V L RESOURCES 4', 'B', 'U 2 -', 'V L RESOURCES_USED 2']);
    const at = (kind: string, n: number): string[] => {
      const { i, tl } = g.at(kind, n);
      return said(tableCues({ tl, step: g.replay.steps[i] as CnStep, before: g.replay.steps[i - 1], mode: 'cn' }));
    };
    const power = at('HeroPower', 0);
    expect(new Set(power)).toEqual(new Set(['std.mana.spend@0']));
    const turns = g.replay.steps.map((s, i) => ({ s, i })).filter(({ s }) => s.frame.kind === 'TurnStart');
    const theirs = turns.findIndex(({ s }) => s.frame.active === 'O');
    expect(at('TurnStart', theirs)).toEqual(['std.turn.end@0']);
    const ours = at('TurnStart', theirs + 1);
    expect(new Set(ours)).toEqual(new Set(['std.turn.end@0', 'std.turn.start@0', 'std.mana@0']));
  });

  it('lights the rope as the step it lit in ends, burns it under the next ones, bursts it as the time is up', () => {
    const g = game([...TURN, 'r 55 75', 'B', 'U 1 -', 'r 62 75', 'B', 'U 1 -', 'r 75 75', 'T 2 O 80', 'S MAIN_READY', 'B', 'U 4 -', 'r 60 75', 'T 3 L 90']);
    const rope = g.replay.steps.map((step, i) => said(tableCues({ tl: g.s.timeline(i), step, before: g.replay.steps[i - 1], mode: 'cn' })).filter((e) => e.startsWith('turn.timer')));
    const lit = rope.findIndex((r) => r.length > 0);
    const at = String(g.s.timeline(lit).duration - 150);
    expect(rope[lit]).toEqual([`turn.timer.start@${at}`, `turn.timer.fuse.loop@${at}:loop`, `turn.timer.stinger@${at}:start`]);
    const burns = ['turn.timer.fuse.loop@0:loop', 'turn.timer.stinger@0:on'];
    expect(rope.slice(lit + 1, lit + 4)).toEqual([burns, burns, ['turn.timer.end@0']]);
    // The opponent's turn ended with time left: no burst.
    expect(rope.at(-2)).toEqual([]);
  });

  it('lights the rope with a turn no longer than itself', () => {
    const g = game([...TURN, 'T 2 O 80', 'S MAIN_READY', 'r 0 15', 'r 6 75', 'B', 'U 4 -', 'B', 'U 4 -']);
    const rope = g.replay.steps.map((step, i) => said(tableCues({ tl: g.s.timeline(i), step, before: g.replay.steps[i - 1], mode: 'cn' })).filter((e) => e.startsWith('turn.timer')));
    const turn = g.replay.steps.findIndex((s) => s.frame.kind === 'TurnStart' && s.frame.turn === 2);
    expect(rope[turn]).toEqual(['turn.timer.start@0', 'turn.timer.fuse.loop@0:loop', 'turn.timer.stinger@0:start']);
    // The first move gives the full time back: the rope is out.
    expect(rope.slice(turn + 1).flat()).toEqual([]);
  });

  it('ends with the screen of the result and its loop', () => {
    const g = game(['S MAIN_READY', 'B', 'U 2 -']);
    const { i, tl } = g.at('End');
    const cues = said(tableCues({ tl, step: g.replay.steps[i] as CnStep, mode: 'cn' }));
    expect(cues.map((c) => c.split('@')[0])).toEqual(expect.arrayContaining(['std.victory.screen', 'std.victory.loop']));
  });
});

describe('Battlegrounds', () => {
  const bg = (steps: StepScenes, i: number): string[] => said(tableCues({ tl: steps.timeline(i), step: steps.replay.steps[i] as never, mode: 'bg' }));

  it('confirms the hero, which falls into its socket', () => {
    const steps = new StepScenes(synthetic([
      'C HERO - BG22_HERO_305,TB_BaconShop_HERO_01', 'c TB_BaconShop_HERO_01', 'E 1 L PLAY 0 TB_BaconShop_HERO_01 HERO HEALTH=30', 'T 1 10',
    ]));
    expect(bg(steps, 1)).toEqual(expect.arrayContaining(['button.confirm.press@0', 'hero.choice.socket@0']));
  });

  it('hears a card go into the Duos portal as it starts to move, one the file does not name not at all', () => {
    const steps = new StepScenes(replayOf(readFileSync(new URL('../../hpr/test/fixtures/synthetic-duos.hpr', import.meta.url), 'utf8')));
    const enters = (): string[] => steps.replay.steps.flatMap((s, i) => bg(steps, i).filter((e) => e.startsWith('duo.hand.enter')).map((e) => `${String(i)} ${s.frame.kind} ${e}`));
    // A pack without the portal: the card flies to the partner's badge, and this is not its sound.
    expect(enters()).toEqual([]);
    steps.showDuos({ teams: false, portal: true });
    expect(enters()).toEqual(['3 Pass duo.hand.enter@0']);
    const tl = steps.timeline(3);
    const late = { ...tl, tracks: tl.tracks.map((tr) => ({ ...tr, start: tr.start + 250 })) };
    expect(said(tableCues({ tl: late, step: steps.replay.steps[3] as never, mode: 'bg' }))).toContain('duo.hand.enter@250');
  });

  it.each(games)('every sound of %s comes within its step, the rope never', (name) => {
    const steps = new StepScenes(fixtureReplay(name));
    for (let i = 1; i < steps.count; i++) {
      for (const cue of tableCues({ tl: steps.timeline(i), step: steps.replay.steps[i] as never, before: steps.replay.steps[i - 1], mode: 'bg' })) {
        expect(cue.at).toBeGreaterThanOrEqual(0);
        expect(cue.at).toBeLessThanOrEqual(steps.duration(i));
        expect('event' in cue && cue.event).not.toMatch(/^turn\.timer/);
      }
    }
  });
});

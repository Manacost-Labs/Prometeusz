import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { decodeHpr, type BgCard, type DuosSide } from '@hearthpulse/hpr';
import { describe, expect, it } from 'vitest';
import { sceneAt } from '../src/choreo.ts';
import { cardAt } from '../src/hit.ts';
import { FRIENDLY_PLAY, project, slotPosition } from '../src/layout.ts';
import type { SceneState } from '../src/model.ts';
import { Playback } from '../src/playback.ts';
import { StepScenes, neededTemplates } from '../src/scene.ts';
import { endRoundLead, KIND_MS, PAUSE, VIDEO } from '../src/timings.ts';
import { fxEvents } from '../src/fx/track.ts';
import { DETAIL_MS } from '../src/render/details.ts';
import { portalAt as portalLook } from '../src/render/duo-portal.ts';
import { portalStanding } from '../src/tile-standing.ts';
import { replayOf } from './fixtures.ts';

const game = replayOf(readFileSync(new URL('../../hpr/test/fixtures/synthetic-duos.hpr', import.meta.url), 'utf8'));
const friendly = (s: SceneState) => Object.values(s.objects).filter(o => o.kind === 'minion' && (o.side === 'P' || o.side === 'L'));
const row = (s: SceneState) => friendly(s).map(o => o.id);

function checkRow(view: SceneState, side: DuosSide, expected: readonly BgCard[]): void {
  const cards = friendly(view);
  expect(cards.map(o => o.id)).toEqual(expected.map(c => c.id));
  cards.forEach((card, i) => {
    const slot = slotPosition(FRIENDLY_PLAY, i, cards.length);
    expect([card.x, card.y, card.z]).toEqual(slot);
    expect(card.side).toBe(side);
    for (const w of [320, 1600]) {
      const h = w * 9 / 16;
      const [x, y] = project(slot, w, h);
      const hit = cardAt(Object.values(view.objects), x, y, { x: 0, y: 0, w, h, ratio: 1 }, id => id);
      expect([hit?.side, hit?.cardId]).toEqual([side, expected[i]?.cardId]);
    }
  });
}

describe('Duos scene', () => {
  it('inspects an absent local row in its recorded tavern without putting it into the fight', async () => {
    const events = ['T 2 10', 'E 6 L PLAY 1 BG26_146 MINION ATK=3 HEALTH=5', 'E 3 B PLAY 1 BGS_004 MINION',
      'F 2 30', 'X 3', 'X 6', 'E 11 P PLAY 1 BGS_039 MINION', 'E 9 O PLAY 1 BGS_119 MINION',
      'M TRIGGER 11', 'M ATTACK 6 9', 'E 6 L PLAY 1 BG26_146 MINION ATK=8 HEALTH=2', 'X 11'];
    const replay = replayOf(['HPR5', JSON.stringify({ kind: 'battlegrounds', events: events.length }), ...events].join('\n'));
    const steps = new StepScenes(replay);
    const playback = new Playback(steps, false, () => 0);
    await playback.show(2, false, 1, 'L');
    expect(playback.state).toBe(steps.snapshot(0));
    expect(playback.state.objects.c6?.attack).toBe(3);
    expect(playback.state.objects.c3?.side).toBe('B');
    expect(playback.state.objects.c9).toBeUndefined();
    await playback.show(2, false, 1);
    expect(row(playback.state)).toEqual([11]);
    expect(playback.state.objects.c9?.side).toBe('O');
    expect(steps.timeline(3).prev.board).toBe('combat');
    expect(steps.timeline(3).prev.objects.c3).toBeUndefined();
    expect(row(steps.timeline(3).prev)).toEqual([11]);
    expect(steps.timeline(3).tracks.some(t => t.key === 'c6' && t.lane === 'summon')).toBe(false);
    expect(steps.snapshot(3).objects.c6?.attack).toBe(8);
    await playback.show(2, false, 1, 'L');
    expect(playback.state).toBe(steps.snapshot(0));
  });

  it('distinguishes a team handoff in a Deaths step from the actual last death on a board', () => {
    const events = ['F 2 3', 'E 11 P PLAY 1 BGS_039 MINION', 'E 9 O PLAY 1 BGS_119 MINION',
      'M DEATHS -', 'Y 9', 'X 11', 'E 6 L PLAY 1 BG26_146 MINION', 'F 3 6', 'X 6',
      'E 12 P PLAY 1 BGS_039 MINION', 'M DEATHS -', 'Y 12'];
    const steps = new StepScenes(replayOf(['HPR5', JSON.stringify({ kind: 'battlegrounds', events: events.length }), ...events].join('\n')));
    const swap = steps.timeline(1);
    expect(swap.tracks.some(t => t.key === 'c6' && t.lane === 'summon')).toBe(false);
    expect(swap.tracks.some(t => t.key === 'c9' && t.lane === 'death')).toBe(true);
    expect(swap.tracks.some(t => t.key === 'c11' && t.lane === 'death')).toBe(false);
    expect(steps.timeline(3).tracks.some(t => t.key === 'c12' && t.lane === 'death')).toBe(true);
    expect(row(steps.snapshot(3))).toEqual([]);
  });

  it('switches for attackers, defenders and triggers, while retaining the local hero and the same opponent', () => {
    const steps = new StepScenes(game);
    expect(row(steps.snapshot(6))).toEqual([10, 11]);
    expect(row(steps.snapshot(9))).toEqual([6, 7]);
    expect(row(steps.snapshot(10))).toEqual([10, 11]);
    expect(row(steps.snapshot(14))).toEqual([6, 7]);
    expect(row(steps.snapshot(14, 'P'))).toEqual([6, 7]);
    const before = steps.snapshot(9);
    const other = steps.snapshot(9, 'P');
    expect(row(other)).toEqual([10, 11]);
    expect(other.objects.c1).toEqual(before.objects.c1);
    expect(other.objects.c12).toEqual(before.objects.c12);
    expect(other.objects.c11?.health).toBe(2);
    expect(steps.snapshot(9)).toBe(before);
    const [x, y] = project(slotPosition(FRIENDLY_PLAY, 1, 2), 1600, 900);
    const box = { x: 0, y: 0, w: 1600, h: 900, ratio: 1 };
    expect(cardAt(Object.values(other.objects), x, y, box, id => id)).toMatchObject({ side: 'P', cardId: 'BGS_039' });
    expect(cardAt(Object.values(before.objects), x, y, box, id => id)).toMatchObject({ side: 'L', cardId: 'BGS_061' });
  });

  it('keeps the previous health of the new defender until impact and never animates two friendly rows together', () => {
    const steps = new StepScenes(game);
    const tl = steps.chained(9);
    expect(row(tl.prev)).toEqual([6, 7]);
    expect(tl.impact).not.toBeNull();
    expect(sceneAt(tl, (tl.impact ?? 0) - 1).objects.c6?.health).toBe(6);
    expect(sceneAt(tl, (tl.impact ?? 0) + 1).objects.c6?.health).toBe(4);
    expect(tl.tracks.some(tr => tr.key === 'c6' && tr.prop === 'splatValue')).toBe(true);
    for (let i = 0; i < steps.count; i++) {
      const step = steps.chained(i);
      for (const t of [0, VIDEO.boardSwap - 1, VIDEO.boardSwap, 120, step.duration / 2, step.duration]) {
        const shown = friendly(sceneAt(step, t)).filter(o => o.alpha > 0);
        expect(new Set(shown.map(o => o.side)).size, `step ${i} at ${t}`).toBeLessThanOrEqual(1);
      }
      expect(sceneAt(step, step.duration), `step ${i}`).toEqual(steps.snapshot(i));
    }
  });

  it('waits for the partner row to send stars to the team hero before a winning hit', () => {
    const step = game.steps[13];
    if (!step) throw new Error('missing combat end');
    const tl = new StepScenes(game).timeline(13);
    const bare = new StepScenes(game, undefined, false).timeline(13);
    const stars = fxEvents(tl, step, 13).filter(e => e.effect === 'end.round.hero');
    expect(stars.map(e => e.key)).toEqual(['c10', 'c11']);
    expect(stars.map(e => e.start)).toEqual([0, VIDEO.starsStagger]);
    expect(tl.impact).toBe(Number(bare.impact) + endRoundLead(2));
  });

  it('flies the exact outgoing and incoming cards in opposite directions and leaves no object on a seek', () => {
    const steps = new StepScenes(game);
    for (const [index, kind, key] of [[3, 'Pass', 'c3'], [4, 'Receive', 'c7']] as const) {
      const tl = steps.timeline(index);
      expect(tl.kind).toBe(kind);
      expect(tl.duration).toBe(KIND_MS[kind] + PAUSE);
      const a = sceneAt(tl, 100).objects[key];
      const b = sceneAt(tl, KIND_MS[kind] - 100).objects[key];
      if (!a || !b) throw new Error('transfer missing');
      expect(a.kind).toBe('hand');
      expect(a.cardId).toBe(game.steps[index]?.frame.actor?.cardId);
      expect(a.x < b.x).toBe(kind === 'Pass');
      expect(a.alpha > b.alpha).toBe(kind === 'Pass');
      const mid = sceneAt(tl, KIND_MS[kind] / 2).objects[key];
      if (!mid) throw new Error('missing flying card');
      const [x, y] = project([mid.x, mid.y, mid.z], 1280, 720);
      expect(x).toBeGreaterThan(960);
      expect(y).toBeGreaterThan(480);
      expect(sceneAt(tl, tl.duration)).toEqual(steps.snapshot(index));
    }
    expect(steps.snapshot(3).objects.c3).toBeUndefined();
    expect(steps.snapshot(4).objects.c7?.kind).toBe('hand');
    for (const index of [15, 16]) expect(steps.timeline(index).tracks.some(t => t.key.startsWith('c'))).toBe(false);
  });

  it('goes through the portal of a pack that has it, as the client moves a card into it', () => {
    const steps = new StepScenes(game);
    steps.showDuos({ teams: false, portal: true });
    const pass = steps.timeline(3);
    expect(pass.duration).toBe(DETAIL_MS.pass.card + PAUSE);
    const from = pass.prev.objects.c3, portal = pass.prev.objects.portal;
    if (!from || !portal) throw new Error('missing');
    // Straight there and down to nothing in a second, `EaseOutQuad`: three quarters of it at half the time.
    const mid = sceneAt(pass, 500).objects.c3;
    expect(mid?.x).toBeCloseTo(from.x + (portal.x - from.x) * 0.75);
    expect(mid?.z).toBeCloseTo(from.z + (portal.z - from.z) * 0.75);
    expect(mid?.scale).toBeCloseTo(from.scale * 0.25);
    expect(sceneAt(pass, 1001).objects.c3?.alpha ?? 0).toBe(0);
    expect(sceneAt(pass, 700).objects.portal?.passTurn).toBeCloseTo(0.5);
    expect(sceneAt(pass, pass.duration)).toMatchObject({ objects: { portal: { x: portal.x } } });
    // The partner's card comes out of it, from nothing.
    const got = steps.timeline(4);
    const born = sceneAt(got, 1).objects.c7, card = got.next.objects.c7;
    if (!born || !card) throw new Error('missing');
    expect(born.scale).toBeLessThan(0.01);
    expect(Math.abs(born.x - portal.x)).toBeLessThan(0.1);
    expect(sceneAt(got, got.duration).objects.c7).toEqual(card);
    const step = (i: number): string[] => {
      const s = game.steps[i];
      return s ? fxEvents(steps.timeline(i), s, i).map((e) => e.effect).filter((e) => e.startsWith('duo.')) : [];
    };
    expect([step(3), step(4), step(5)]).toEqual([['duo.portal.green', 'duo.portal.vacuum'], ['duo.hand.arrive'], []]);
    // A move with no card known shows nothing.
    for (const i of [15, 16]) expect([step(i), steps.timeline(i).tracks.filter((t) => t.prop === 'passTurn')]).toEqual([[], []]);
    // It is green while the card goes in, blue at rest and after a seek.
    expect(portalLook(0.5, 1).green).toBe(1);
    expect(portalLook(0.4, 1).scale).toBeCloseTo(1.1);
    expect(portalLook(1.4, 1)).toEqual({ green: 0, scale: 1 });
    expect(steps.snapshot(3).objects.portal?.passTurn).toBe(1);
  });

  it('has its portal in the tavern alone, with the motes round it but while a card goes in, and none without the pack’s', () => {
    const steps = new StepScenes(game);
    expect(steps.snapshot(3).objects.portal).toBeUndefined();
    steps.showDuos({ teams: false, portal: true });
    const motes = portalStanding(game.steps, steps.contexts);
    game.steps.forEach(({ frame }, i) => {
      const there = steps.snapshot(i).objects.portal !== undefined;
      expect([i, there]).toEqual([i, frame.phase === 'Shop' && frame.choice?.kind !== 'HERO']);
      expect([i, motes.some((m) => m.from <= i && (m.to === null || m.to > i))]).toEqual([i, there && frame.kind !== 'Pass']);
    });
    expect(neededTemplates(game)).toContain('duoPortal');
  });

  it('receives an already golden card without a second triple animation', () => {
    const replay = replayOf(['HPR5', JSON.stringify({ kind: 'battlegrounds', summary: { mode: 'Duos' }, events: 3 }),
      'T 2 10', 'M RECEIVE 7', 'E 7 L HAND 1 BG31_330_G MINION PREMIUM=1'].join('\n'));
    const steps = new StepScenes(replay);
    const step = replay.steps[1];
    if (!step) throw new Error('missing transfer');
    const tl = steps.timeline(1);
    expect(sceneAt(tl, 250).objects.c7?.golden).toBe(true);
    expect(fxEvents(tl, step, 1).some(e => e.effect.startsWith('triple.'))).toBe(false);
  });

  it('interrupts a running hit, inspects the other board silently, seeks back and restores the default', async () => {
    const steps = new StepScenes(game);
    const playback = new Playback(steps, false, () => 0);
    const pending = playback.show(9, true, 1);
    playback.tick(70);
    await playback.show(9, false, 1, 'P');
    await pending;
    expect(playback.animating).toBe(false);
    expect(playback.marks).toEqual([]);
    expect(row(playback.state)).toEqual([10, 11]);
    await playback.show(14, false, 1);
    expect(playback.state.board).toBe('tavern');
    expect(row(playback.state)).toEqual([6, 7]);
    await playback.show(9, false, 1);
    expect(playback.state).toBe(steps.snapshot(9));
    expect(row(playback.state)).toEqual([6, 7]);
    expect(playback.marks).toContainEqual({ kind: 'target', key: 'c6', attack: true });
    playback.setReducedMotion(true);
    await playback.show(7, true, 4);
    expect(playback.state).toBe(steps.snapshot(7));
    expect(row(playback.state)).toEqual([10, 11]);
  });

  it('centres seven minions on either board and loads templates needed only by the inactive side', () => {
    const events = ['F 1 4'];
    for (let i = 1; i <= 7; i++) {
      events.push(`E ${i} L PLAY ${i} BG26_146 MINION PREMIUM=1 TAUNT=1 DIVINE_SHIELD=1`,
        `E ${i + 10} P PLAY ${i} BG25_011 MINION REBORN=1`);
    }
    const replay = replayOf(['HPR5', JSON.stringify({ kind: 'battlegrounds', events: events.length }), ...events].join('\n'));
    const templates = neededTemplates(replay);
    for (const name of ['minion', 'reborn', 'minionGolden', 'tauntGolden', 'shield'] as const) expect(templates.has(name)).toBe(true);
    const steps = new StepScenes(replay);
    for (const side of ['P', 'L'] as const) {
      const cards = steps.duos?.[0]?.[side] ?? [];
      expect(cards).toHaveLength(7);
      checkRow(steps.snapshot(0, side), side, cards);
    }
  });
});

// Optional local Companion exports. Keep names and files out of the report and repository.
const recorded = process.env.HP_DUOS_DIR;
if (recorded) {
  const files = readdirSync(recorded).filter(name => /\.hpr(?:\.gz)?$/i.test(name)).sort();
  for (const [index, name] of files.entries()) {
    it(`projects and picks each visible slot on both boards of local Duos replay ${index + 1}`, async () => {
      const steps = new StepScenes(replayOf(await decodeHpr(readFileSync(join(recorded, name)))));
      expect(steps.duos).not.toBeNull();
      steps.duos?.forEach((boards, i) => {
        if (!boards) return;
        const current = steps.snapshot(i);
        checkRow(steps.snapshot(i, 'P'), 'P', boards.P);
        const local = steps.snapshot(i, 'L');
        if (boards.beforeCombat) expect(local).toBe(steps.snapshot(boards.beforeCombat.step));
        checkRow(local, 'L', boards.beforeCombat?.cards ?? boards.L);
        expect(steps.snapshot(i)).toBe(current);
        expect(row(current)).toEqual(boards[boards.focus].map(c => c.id));
      });
    });
  }
}

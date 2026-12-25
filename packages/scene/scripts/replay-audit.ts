// Every step of every replay in a folder, without a browser: its still scene, its animation, effects and sounds are
// worked out as the player does, and what cannot be right is written down.
//   node scripts/replay-audit.ts <folder with .hpr copies> [--json] [--kind=overlap,count] [--file=20261225]
// HP_ASSETS_DIR: the pack root (its cards.json, standard/cards.json, history column); without it the cards are not looked up.
// The replays are the owner's games: they and their names of players stay outside git and out of what this prints
// (a file's name, a step, a card id).
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { isConstructed, parseReplay, type AnyReplay, type BgChange, type BgStep, type CnChange, type CnStep } from '@hearthpulse/hpr';
import { sceneAt, type Timeline } from '../src/choreo.ts';
import { cnFxEvents } from '../src/constructed/fx.ts';
import { readHistoryLayout } from '../src/constructed/history-data.ts';
import type { HistoryLayout } from '../src/constructed/history.ts';
import type { StandardCards } from '../src/constructed/looks.ts';
import type { StdLook } from '../src/constructed/snapshot.ts';
import { stdLook } from '../src/constructed/standard.ts';
import { ConstructedScenes } from '../src/constructed/steps.ts';
import { fxEvents } from '../src/fx/track.ts';
import { hierarchy } from '../src/render/section.ts';
import type { Obj, SceneState } from '../src/model.ts';
import type { SecScene } from '../src/render/section.ts';
import { StepScenes } from '../src/scene.ts';
import type { CardBook } from '../src/snapshot.ts';
import { tableCues } from '../src/sound/table.ts';

export type Kind =
  | 'throw' // a step could not be built
  | 'end' // the animation does not end on the still scene
  | 'nan' // a number of the scene is not finite
  | 'overlap' // two cards in one place
  | 'row' // more minions or hand cards than the game allows
  | 'dead' // a minion without health stands past its combat
  | 'stuck' // a card the frame does not have is drawn
  | 'missing' // a card of the frame is not drawn
  | 'count' // a number differs from the tags of the file
  | 'card' // a card the pack does not know
  | 'jump' // a card changes its place at once as the step begins
  | 'empty' // a step that shows nothing
  | 'long'; // a step much longer than its kind takes

export interface Finding { readonly kind: Kind; readonly step: number; readonly what: string }

export interface Looks {
  cards?: CardBook | undefined;
  std?: StdLook | undefined;
  history?: HistoryLayout | null | undefined;
  /** The pack knows the card (its data or its portrait). */
  known?: ((cardId: string) => boolean) | undefined;
}

/** A step longer than this (ms at x1) is worth a look. */
const LONG_MS = 8000;
/** Two roots nearer than this (world units) are one place. */
const NEAR = 0.12;
const SAMPLE_MS = 100;
/** Things that stand on the table each in a place of its own. */
const PLACED = new Set(['minion', 'spell', 'hero', 'heroPower', 'hand', 'trinket', 'leader', 'weapon', 'location', 'secret', 'deck']);

type Change = BgChange | CnChange;

/** The cards' tags by the file's own lines, folded apart from the frames. */
class Tags {
  private readonly cards = new Map<number, Record<string, number>>();
  apply(changes: readonly Change[]): void {
    for (const c of changes) {
      if (c.kind === 'show') this.cards.set(c.id, { ...c.tags });
      else if (c.kind === 'tag') {
        const tags = this.cards.get(c.id);
        if (tags) tags[c.tag] = c.value;
      } else if (c.kind === 'leave') this.cards.delete(c.id);
    }
  }

  get(id: number): Readonly<Record<string, number>> | undefined {
    return this.cards.get(id);
  }
}

function broken(s: SceneState): string | null {
  for (const p of ['gold', 'maxGold', 'tier', 'place', 'glow'] as const) if (!Number.isFinite(s[p])) return p;
  for (const o of Object.values(s.objects)) {
    for (const [p, v] of Object.entries(o)) if (typeof v === 'number' && !Number.isFinite(v)) return `${o.key} ${p}`;
  }
  return null;
}

const named = (o: Obj): string => `${o.kind} ${o.key} ${o.cardId}`;

function differs(a: SceneState, b: SceneState): string | null {
  const keys = new Set([...Object.keys(a.objects), ...Object.keys(b.objects)]);
  for (const key of keys) {
    const x = a.objects[key], y = b.objects[key];
    if (!x || !y) return `${key} only ${x ? 'in the animation' : 'in the still scene'}`;
    for (const p of Object.keys(y) as (keyof Obj)[]) {
      const u = x[p], v = y[p];
      if (typeof u === 'number' && typeof v === 'number' ? Math.abs(u - v) > 1e-6 : typeof v !== 'object' && u !== v) return `${named(y)} ${p}: ${JSON.stringify(u)} for ${JSON.stringify(v)}`;
    }
  }
  for (const p of ['phase', 'board', 'gold', 'maxGold', 'tier', 'place', 'glow', 'crater'] as const) if (a[p] !== b[p]) return `${p}: ${String(a[p])} for ${String(b[p])}`;
  return null;
}

/** What is wrong with the still scene of a step; `held`: the hero drawn as it was before or after the file's line (`FrameContext.held`). */
function still(s: SceneState, frame: BgStep['frame'] | CnStep['frame'], tags: Tags, looks: Looks, held: number | undefined, say: (kind: Kind, what: string) => void): void {
  const bad = broken(s);
  if (bad) say('nan', `still: ${bad}`);
  const list = Object.values(s.objects);
  const placed = list.filter((o) => PLACED.has(o.kind) && o.alpha > 0);
  placed.forEach((a, i) => {
    for (const c of placed.slice(i + 1)) {
      if (Math.hypot(a.x - c.x, a.z - c.z) < NEAR && a.team === c.team) say('overlap', `${named(a)} and ${named(c)}`);
    }
  });
  const cards = new Map(frame.cards.map((c) => [c.id, c]));
  const rows = new Map<string, number>();
  for (const o of list) {
    if (o.kind === 'minion' || o.kind === 'hand' || o.kind === 'location') rows.set(`${o.kind === 'hand' ? 'hand' : 'row'} ${String(o.side)}`, (rows.get(`${o.kind === 'hand' ? 'hand' : 'row'} ${String(o.side)}`) ?? 0) + 1);
    if (o.cardId && looks.known && !looks.known(o.cardId)) say('card', `${o.kind} ${o.cardId}`);
    if (o.id <= 0 || o.kind === 'choice') continue;
    const card = cards.get(o.id);
    if (o.id === held) continue;
    if (!card) {
      say('stuck', named(o));
      continue;
    }
    // In a fight a hit minion stands without health until its `Y` comes.
    if (o.kind === 'minion' && o.health <= 0 && s.phase !== 'Combat' && s.board !== 'standard') say('dead', `${named(o)} health ${String(o.health)}`);
    const t = tags.get(o.id);
    if (!t || card.cardId === '' || (o.kind !== 'minion' && o.kind !== 'hero')) continue;
    const health = (t.HEALTH ?? 0) - (t.DAMAGE ?? 0);
    if (o.health !== health) say('count', `${named(o)} health ${String(o.health)}, by the tags ${String(health)}`);
    if (o.attack !== (t.ATK ?? 0)) say('count', `${named(o)} attack ${String(o.attack)}, by the tags ${String(t.ATK ?? 0)}`);
    if (o.armor !== (t.ARMOR ?? 0)) say('count', `${named(o)} armor ${String(o.armor)}, by the tags ${String(t.ARMOR ?? 0)}`);
  }
  for (const [row, n] of rows) if (n > (row.startsWith('hand') ? 10 : 7)) say('row', `${row}: ${String(n)}`);
  // The end screen covers the tavern a conceded game stops in; a Duos table shows one of the two rows.
  if (s.phase === 'End' || frame.cards.some((c) => (c.side as string) === 'P')) return;
  for (const c of frame.cards) {
    if (c.dying || c.zone !== 'PLAY' || c.type !== 'MINION' || s.objects[`c${String(c.id)}`]) continue;
    say('missing', `minion c${String(c.id)} ${c.cardId} side ${c.side} position ${String(c.position)}`);
  }
}

/** Something of the step can be seen: a track that changes a value, an effect. */
function shows(tl: Timeline): boolean {
  return tl.tracks.some((t) => t.from !== t.to || t.dur > 0) || tl.strike !== undefined || (tl.stars?.length ?? 0) > 0;
}

function moving(tl: Timeline, say: (kind: Kind, what: string) => void): void {
  let into: SceneState | undefined;
  for (let t = 0; t < tl.duration; t += SAMPLE_MS) {
    into = sceneAt(tl, t, into);
    const bad = broken(into);
    if (bad) {
      say('nan', `at ${String(t)} ms: ${bad}`);
      break;
    }
  }
  // By the recording a refreshed row and a sold minion go in one frame (docs/fidelity.md).
  if (tl.prev.board !== tl.next.board || tl.kind === 'Refresh' || tl.kind === 'Sell') return;
  const first = sceneAt(tl, 0);
  for (const [key, a] of Object.entries(tl.prev.objects)) {
    const z = first.objects[key];
    if (!z) {
      // A hero knocked out by the attack before the combat's end is behind its crater already.
      if (a.alpha > 0 && !(tl.kind === 'CombatEnd' && a.kind === 'hero')) say('jump', `${named(a)} is gone at once`);
    } else if (a.alpha > 0 && z.alpha > 0 && Math.hypot(a.x - z.x, a.z - z.z) > 0.3) say('jump', `${named(a)} by ${Math.hypot(a.x - z.x, a.z - z.z).toFixed(2)}`);
  }
}

/** Every step of a replay, what is wrong with it. */
export function auditReplay(replay: AnyReplay, looks: Looks = {}): Finding[] {
  const out: Finding[] = [];
  const cn = isConstructed(replay);
  const scenes = cn ? new ConstructedScenes(replay, looks.cards, looks.std, looks.history) : new StepScenes(replay, looks.cards);
  const tags = new Tags();
  for (let i = 0; i < scenes.count; i++) {
    const say = (kind: Kind, what: string): void => {
      out.push({ kind, step: i, what: `${replay.steps[i]?.frame.kind ?? ''}: ${what}` });
    };
    const step = replay.steps[i] as BgStep | CnStep;
    tags.apply(step.changes);
    try {
      const snap = scenes.snapshot(i);
      still(snap, step.frame, tags, looks, scenes instanceof StepScenes ? scenes.contexts[i]?.held?.id : undefined, say);
      const tl = scenes.timeline(i);
      for (const [how, line] of [['', tl], ['played on, ', scenes.chained(i)]] as const) {
        const off = differs(sceneAt(line, line.duration), snap);
        if (off) say('end', how + off);
      }
      moving(tl, say);
      const events = scenes instanceof StepScenes
        ? fxEvents(tl, step as BgStep, i) : cnFxEvents(tl, step as CnStep, i, replay.steps[i - 1] as CnStep | undefined);
      if (events.some((e) => !Number.isFinite(e.start))) say('nan', 'an effect starts at no time');
      tableCues({ tl, step, before: replay.steps[i - 1], mode: cn ? 'cn' : 'bg' });
      scenes.marks(i);
      // Nobody strikes after a tie or a second time after the hero's own attack; a file may not say what was passed.
      const quiet = step.frame.kind === 'CombatEnd' || (step.frame.actor === undefined && ['Pass', 'Receive'].includes(step.frame.kind));
      if (!shows(tl) && events.length === 0 && !quiet) say('empty', `${String(Math.round(tl.duration))} ms`);
      if (!Number.isFinite(tl.duration) || tl.duration > LONG_MS) say('long', `${String(Math.round(tl.duration))} ms`);
    } catch (e) {
      say('throw', e instanceof Error ? (e.stack ?? e.message).split('\n').slice(0, 3).join(' | ') : String(e));
    }
  }
  return out;
}

export function readReplay(bytes: Uint8Array): AnyReplay | string {
  const r = parseReplay((bytes[0] === 0x1f ? gunzipSync(bytes) : Buffer.from(bytes)).toString('utf8'));
  return r.ok ? r.replay : r.error;
}

function packLooks(root: string | undefined): Looks {
  if (!root || !existsSync(join(root, 'current.json'))) return {};
  const json = (...path: string[]): unknown => JSON.parse(readFileSync(join(root, ...path), 'utf8'));
  const { build } = json('current.json') as { build: string };
  const cards = json(build, 'cards.json') as CardBook;
  const standard = json(build, 'standard', 'cards.json') as StandardCards;
  const { scene } = json(build, 'manifest.json') as { scene: { file: string; layout?: { file: string } } };
  const history = scene.layout ? readHistoryLayout(json(build, scene.file) as SecScene, json(build, scene.layout.file), { hierarchy }) : null;
  return { cards, std: stdLook(standard), history, known: (id) => id in cards || id in standard };
}

function main(args: readonly string[]): void {
  const flags = new Map(args.filter((a) => a.startsWith('--')).map((a) => a.slice(2).split('=', 2) as [string, string | undefined]));
  const dir = args.find((a) => !a.startsWith('--'));
  if (!dir) throw new Error('replay-audit: a folder with .hpr files is needed');
  const looks = packLooks(process.env.HP_ASSETS_DIR);
  const kinds = flags.get('kind')?.split(',');
  const all: (Finding & { file: string })[] = [];
  let steps = 0;
  const files = readdirSync(dir).filter((n) => n.endsWith('.hpr') && n.includes(flags.get('file') ?? '')).sort();
  for (const file of files) {
    const replay = readReplay(readFileSync(join(dir, file)));
    if (typeof replay === 'string') {
      all.push({ file, kind: 'throw', step: -1, what: replay });
      continue;
    }
    steps += replay.steps.length;
    for (const f of auditReplay(replay, looks)) if (!kinds || kinds.includes(f.kind)) all.push({ file, ...f });
  }
  if (flags.has('json')) {
    console.log(JSON.stringify(all));
    return;
  }
  const counts = new Map<string, number>();
  for (const f of all) {
    counts.set(f.kind, (counts.get(f.kind) ?? 0) + 1);
    console.log(`${f.file.slice(0, 14)} ${String(f.step)} ${f.kind} ${f.what}`);
  }
  console.log(`${String(files.length)} replays, ${String(steps)} steps: ${[...counts].map(([k, n]) => `${k} ${String(n)}`).join(', ') || 'nothing found'}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));

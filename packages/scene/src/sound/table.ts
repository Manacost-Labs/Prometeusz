// The sounds of what the table itself does in a step (docs/sound-fidelity.md): a look that comes or goes, the crystals,
// the doors of a weapon and a location, a hero's armor, the end screens, the rope. Each comes at the moment its own
// track of the step's timeline starts it; the client's waits inside an effect are the sound's delay (`plan.ts` `DELAY`).
// Pure, as `cues.ts`.
import { isCoin, type BgStep, type CnStep } from '@hearthpulse/hpr';
import { sceneAt, type Timeline, type Track } from '../choreo.ts';
import { CN_MS } from '../constructed/choreo.ts';
import { AJAR } from '../constructed/locks.ts';
import { crystalOf, rackOf, unpackRack } from '../constructed/objects.ts';
import { ropeLights, ropeLit, ropeRanOut } from '../constructed/rope.ts';
import { STD_KEYS } from '../constructed/standard.ts';
import type { Obj } from '../model.ts';
import { KEYS, placeOf, roleOf } from '../screens/objects.ts';
import type { Cue } from './cues.ts';

export interface TableStep {
  readonly tl: Timeline;
  readonly step: BgStep | CnStep;
  /** The step before: whether its turn ran out under the rope. */
  readonly before?: BgStep | CnStep | undefined;
  readonly mode: 'bg' | 'cn';
}

/** Steps that lay a table out anew: what differs from the table before is no change of a minion's look. */
const LAID: ReadonlySet<string> = new Set(['Start', 'Mulligan', 'TurnStart', 'CombatStart']);
/** The hero falls into its socket this long into the socket's sound (`actor:hero.choice`, WaitingOnTheSide's wait, ms). */
const SOCKET_WAIT = 1500;

type Prop = Track['prop'];

/** The tracks of one step, asked by object and field. */
class Moments {
  readonly out: Cue[] = [];
  private readonly byProp = new Map<string, Track[]>();

  constructor(tracks: readonly Track[]) {
    for (const tr of tracks) {
      const id = `${tr.key}|${tr.prop}`;
      const list = this.byProp.get(id);
      if (list) list.push(tr);
      else this.byProp.set(id, [tr]);
    }
    for (const list of this.byProp.values()) list.sort((a, b) => a.start - b.start);
  }

  of(key: string, prop: Prop): readonly Track[] {
    return this.byProp.get(`${key}|${prop}`) ?? [];
  }

  /** When a field of the object switches; one without a track switches with the step. */
  at(key: string, prop: Prop): number {
    return Math.max(0, this.of(key, prop)[0]?.start ?? 0);
  }

  /** When the change `turn` of a look starts playing, else when its `field` switches. */
  turn(key: string, turn: Prop, field: Prop): number {
    return Math.max(0, this.of(key, turn).find((tr) => tr.dur > 0 && Number(tr.from) < Number(tr.to))?.start ?? this.at(key, field));
  }

  /** When an object first shows: its first track that is more opaque at its end. */
  shows(key: string): number {
    return Math.max(0, this.of(key, 'alpha').find((tr) => Number(tr.to) > 0)?.start ?? 0);
  }

  play(at: number, event: string): void {
    this.out.push({ at, event });
  }
}

/** A minion's looks as they come and go where it stands. */
function minionLooks(m: Moments, a: Obj, z: Obj): void {
  const key = z.key;
  if (a.taunt && !z.taunt) m.play(m.turn(key, 'tauntTurn', 'taunt'), 'taunt.break');
  if (a.shield === 0 && z.shield > 0) m.play(m.turn(key, 'shieldTurn', 'shield'), 'divine.shield.gain');
  if (!a.stealth && z.stealth) m.play(m.turn(key, 'stealthTurn', 'stealth'), 'stealth.gain');
  if (!a.silenced && z.silenced) m.play(m.turn(key, 'silenceTurn', 'silenced'), 'std.silence');
  if (a.dormant && !z.dormant) m.play(m.turn(key, 'dormantTurn', 'dormant'), 'std.dormant.break');
  if (!a.enraged && z.enraged) m.play(m.at(key, 'enraged'), 'std.enrage');
}

/** A hero's armor: the first of it, a loss that leaves some, the last of it; its ice as it breaks. */
function heroLooks(m: Moments, a: Obj, z: Obj): void {
  const key = z.key;
  if (a.armor === 0 && z.armor > 0) m.play(m.turn(key, 'armorTurn', 'armor'), 'hero.armor.gain');
  else if (a.armor > 0 && z.armor === 0) m.play(m.turn(key, 'armorTurn', 'armor'), 'hero.armor.break');
  else if (z.armor < a.armor) m.play(m.at(key, 'armor'), 'hero.armor.hit');
  if (a.frozen && !z.frozen) m.play(m.at(key, 'frozen'), 'std.hero.frozen.break');
}

/** The doors over a weapon or a location (`Obj.sheath`: 1 shut); a location's open in two moves, each with its sound. */
function doors(m: Moments, o: Obj): void {
  for (const tr of m.of(o.key, 'sheath')) {
    const from = Number(tr.from), to = Number(tr.to);
    if (from === to) continue;
    const start = Math.max(0, tr.start);
    if (o.kind === 'weapon') m.play(start, to > from ? 'std.weapon.sheathe' : 'std.weapon.unsheathe');
    else if (o.kind === 'location') {
      if (to > from) m.play(start, 'std.location.close');
      else {
        if (from > AJAR + 1e-6) m.play(start, 'std.location.half');
        if (to < AJAR - 1e-6) m.play(start + tr.dur * Math.max(0, (from - AJAR) / (from - to)), 'std.location.open');
      }
    }
  }
}

/** What comes to the hero's zone of secrets: a secret by its class, a quest, a sigil. */
function zoneArrives(m: Moments, z: Obj): void {
  const look = z.look ?? '';
  if (look.startsWith('std:secret:')) {
    const born = m.of(z.key, 'summon').find((tr) => tr.dur > 0 && tr.to === 0);
    m.play(born?.start ?? 0, `std.secret.play.${look.slice('std:secret:'.length)}`);
    return;
  }
  // Ours lands as its card turns into it, the opponent's shows.
  const at = m.of(z.key, 'kind')[0]?.start ?? m.shows(z.key);
  if (look === 'std:quest') m.play(at, 'std.quest.start');
  if (look === 'std:sigil') m.play(at, 'std.sigil.play');
}

/** Our crystals (the opponent's are a number): spent and filled again, as the rack's change starts. */
function crystals(m: Moments, tl: Timeline): void {
  const key = STD_KEYS.mana('L');
  const temp = Number(tl.next.objects[key]?.look ?? 0) || 0;
  for (const tr of m.of(key, 'rank')) {
    if (Number(tr.to) === 0) continue;
    const now = sceneAt(tl, tr.start).objects[key];
    if (!now) continue;
    const was = unpackRack(Number(tr.to)), is = rackOf(now);
    for (let i = 0; i < 10; i++) {
      const x = crystalOf(was, temp, i), y = crystalOf(is, temp, i);
      if (!x.on || !y.on || x.spent === y.spent) continue;
      m.play(tr.start, y.spent ? (y.kind === 'temp' ? 'std.mana.temp.spend' : 'std.mana.spend') : 'std.mana');
    }
  }
}

/** The turn passes: the button turns over (`FX_EndTurnFlip`, both ways), our turn's alert, our crystals fill. */
function turnStarts(m: Moments, tl: Timeline, ours: boolean): void {
  const over = tl.prev.objects[STD_KEYS.endTurn], button = tl.next.objects[STD_KEYS.endTurn];
  if (button && over?.used !== button.used) m.play(m.at(STD_KEYS.endTurn, 'used'), 'std.turn.end');
  // The stand-in table of a pack without the client's one has neither the button nor the rack.
  if (!button) m.play(CN_MS.turnStart / 2, 'std.turn.end');
  if (!ours) return;
  m.play(0, 'std.turn.start');
  if (tl.next.board !== 'standard') m.play(CN_MS.turnStart / 2, 'std.mana');
}

/** The end screens, the choices' banners and buttons, by the tracks they come in and go by. */
function screens(m: Moments, tl: Timeline): void {
  const { prev, next } = tl;
  for (const [key, z] of Object.entries(next.objects)) {
    if (key in prev.objects) continue;
    const role = roleOf(key);
    if (role === 'chide') m.play(m.shows(key), 'button.appear');
    if (role === 'place') {
      const { piece, placement } = placeOf(key);
      if (piece !== 'frame') continue;
      const at = m.shows(key);
      m.play(at, 'place.screen');
      m.play(at, 'place.screen.loop');
      if (placement !== 'lost') m.play(at, `place.${placement}`);
    }
    if (key === STD_KEYS.end) {
      const won = z.look === 'victory' ? 'victory' : 'defeat';
      m.play(m.shows(key), `std.${won}.screen`);
      m.play(m.shows(key), `std.${won}.loop`);
    }
  }
  for (const key of Object.keys(prev.objects)) {
    if (key in next.objects) continue;
    const role = roleOf(key);
    if (role === 'chide') m.play(m.at(key, 'alpha'), 'button.press');
    if (role === 'confirm') m.play(m.at(key, 'alpha'), 'button.confirm.press');
  }
  // The picked hero falls into its socket out of the choice's dark.
  if (KEYS.dim in prev.objects && !(KEYS.dim in next.objects)) {
    const hero = Object.values(next.objects).find((o) => o.kind === 'hero' && o.side === 'L' && !(o.key in prev.objects));
    const falls = hero ? m.of(hero.key, 'tilt')[0]?.start : undefined;
    if (falls !== undefined) m.play(Math.max(0, falls - SOCKET_WAIT), 'hero.choice.socket');
  }
}

/**
 * The rope (docs/hpr.md `rope`), at the moments it is drawn at (`constructed/rope.ts`): it lights as the step before the
 * next action has played, or with a turn no longer than itself, and burns through the steps begun under it: the fuse goes
 * round, the music plays on from the lighting only (a game entered in the middle of it has the fuse alone). A turn that ran
 * out ends with the button's burst.
 */
function rope(m: Moments, t: TableStep): void {
  const cn = t.step as CnStep;
  const lights = ropeLights(cn);
  if (lights) {
    const at = lights === 'start' ? 0 : ropeLit(t.tl.duration);
    m.play(at, 'turn.timer.start');
    m.out.push({ at, event: 'turn.timer.fuse.loop', hold: 'loop' }, { at, event: 'turn.timer.stinger', hold: 'start' });
  } else if (cn.frame.rope) {
    m.out.push({ at: 0, event: 'turn.timer.fuse.loop', hold: 'loop' }, { at: 0, event: 'turn.timer.stinger', hold: 'on' });
  }
  if (ropeRanOut(cn, t.before as CnStep | undefined)) m.play(0, 'turn.timer.end');
}

/** The cues of what the table does in a step. */
export function tableCues(t: TableStep): Cue[] {
  const { tl, step, mode } = t;
  const { prev, next } = tl;
  const kind: string = step.frame.kind;
  const m = new Moments(tl.tracks);
  const laid = LAID.has(kind);
  const opens = kind === 'Start' || kind === 'Mulligan';
  for (const [key, z] of Object.entries(next.objects)) {
    const a = prev.objects[key];
    if (a?.kind === 'minion' && z.kind === 'minion' && !laid && z.health > 0) minionLooks(m, a, z);
    if (a?.kind === 'hero' && z.kind === 'hero' && !opens && z.health > 0) heroLooks(m, a, z);
    if ((z.kind === 'weapon' || z.kind === 'location') && a?.kind === z.kind) doors(m, z);
    if (z.kind === 'secret' && a?.kind !== 'secret' && !opens) zoneArrives(m, z);
    // The glow of a battlecry goes out as the minion cries.
    if (z.kind === 'minion') for (const tr of m.of(key, 'battlecry')) if (tr.dur > 0 && Number(tr.to) < Number(tr.from)) m.play(tr.start, 'std.battlecry');
  }
  screens(m, tl);
  if (mode === 'bg') {
    const a = prev.objects.bob, z = next.objects.bob;
    if (a && z && z.tier > a.tier) m.play(m.turn('bob', 'tierTurn', 'tier'), 'tavern.upgrade');
    if (kind === 'Receive' && step.frame.actor) {
      const key = `c${String(step.frame.actor.id)}`;
      if (next.objects[key]?.kind === 'hand' && !(key in prev.objects)) m.play(m.shows(key), 'duo.hand.arrive');
    }
    // Ours goes into the portal: the event's own waits run from the start of its flight (`duos.ts`).
    if (kind === 'Pass' && step.frame.actor && (prev.objects.portal ?? next.objects.portal)) {
      const [flight] = m.of(`c${String(step.frame.actor.id)}`, 'x');
      if (flight) m.play(flight.start, 'duo.hand.enter');
    }
    return m.out;
  }
  for (const [key, a] of Object.entries(prev.objects)) {
    if (a.kind === 'secret' && a.look === 'std:sigil' && !(key in next.objects)) m.play(m.at(key, 'alpha'), 'std.sigil.trigger');
  }
  crystals(m, tl);
  for (const tr of m.of(STD_KEYS.fatigue, 'alpha')) if (Number(tr.to) > Number(tr.from)) m.play(tr.start, 'std.fatigue.card');
  if (kind === 'TurnStart') turnStarts(m, tl, (step as CnStep).frame.active === 'L');
  // The Coin comes to the second player once the mulligan is over.
  if (kind === 'Mulligan' || (kind === 'TurnStart' && step.frame.turn <= 1)) {
    const coin = Object.values(next.objects).find((o) => o.kind === 'hand' && o.side === 'L' && isCoin(o.cardId) && !(o.key in prev.objects));
    if (coin) m.play(m.shows(coin.key), 'mulligan.coin.card');
  }
  // A lifesteal is heard with its star; one that has none (a spell's, a hero's) as what it heals is.
  if (!tl.stars?.some((s) => s.effect === 'std.lifesteal' || s.effect === 'std.weapon.lifesteal')
    && (step as CnStep).changes.some((c) => c.kind === 'trigger' && c.keyword === 'LIFESTEAL') && tl.tracks.some((tr) => healed(tr))) {
    m.play(Math.min(...tl.tracks.filter(healed).map((tr) => tr.start)), 'std.lifesteal');
  }
  rope(m, t);
  return m.out;
}

/** A track of a health that rises (`constructed/fx.ts` draws its green number by it). */
const healed = (tr: Track): boolean => tr.lane === 'impact' && tr.prop === 'health' && Number(tr.to) > Number(tr.from);

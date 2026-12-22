// Whether we have nothing left to do in our turn: the end turn button is green then. The client asks its server's options,
// which the file does not have; this counts them from the table (допущение: a spell without a target, a card's own
// condition or a titan's power are not known here, so the button may stay yellow a little longer than in the game).
import type { CnCard, CnStep } from '@hearthpulse/hpr';
import { manaOf } from './mana.ts';
import type { StdLook } from './snapshot.ts';

/** What the options need that the frame does not say. */
export interface IdleState {
  std: StdLook;
  powerUsed: boolean;
  /** The locations that cannot be used now. */
  cooling: ReadonlySet<number>;
  /** Our temporary crystals. */
  temp: number;
}

/** A row's places. */
const ROW = 7;

/** Counts our side's attacks of the turn; `step` in the file's order. */
export class IdleFold {
  private readonly attacks = new Map<number, number>();

  /** After the step: our turn and no card to play, trade or forge, no hero power, no attack, no location. */
  step({ frame }: CnStep, s: IdleState): boolean {
    if (frame.kind === 'TurnStart') this.attacks.clear();
    if (frame.kind === 'Attack' && frame.by === 'L' && frame.actor) this.attacks.set(frame.actor.id, (this.attacks.get(frame.actor.id) ?? 0) + 1);
    if (frame.active !== 'L' || frame.mulligan || frame.kind === 'End') return false;
    const ours = frame.cards.filter((c) => c.side === 'L' && !c.dying);
    const play = ours.filter((c) => c.zone === 'PLAY');
    const theirs = frame.cards.some((c) => c.side === 'O' && c.zone === 'PLAY' && !c.dying && c.type === 'MINION' && !c.dormant && !c.immune && !c.stealth);
    const mana = manaOf(frame.players.L, s.temp).available;
    const has = (c: CnCard, name: string): boolean => c.cardId !== '' && !c.silenced && (s.std.card(c.cardId)?.mechanics?.includes(name) ?? false);
    const crowded = play.filter((c) => c.type === 'MINION' || c.type === 'LOCATION').length >= ROW;
    for (const c of ours) {
      if (c.zone === 'HAND') {
        if (c.cost <= mana && !(crowded && (c.type === 'MINION' || c.type === 'LOCATION'))) return false;
        if (mana >= 1 && has(c, 'TRADEABLE') && frame.players.L.deck > 0) return false;
        if (mana >= 2 && has(c, 'FORGE')) return false;
      } else if (c.zone === 'PLAY') {
        if (c.type === 'HERO_POWER' && !s.powerUsed && c.cost <= mana) return false;
        if (c.type === 'LOCATION' && !s.cooling.has(c.id)) return false;
        if (this.attacker(c, play, frame.playerTurn, theirs, has)) return false;
      }
    }
    return true;
  }

  private attacker(c: CnCard, play: readonly CnCard[], turn: number, targets: boolean, has: (c: CnCard, name: string) => boolean): boolean {
    if (c.type !== 'MINION' && c.type !== 'HERO') return false;
    // The hero hits with its weapon's attack too.
    const attack = c.attack + (c.type === 'HERO' ? play.find((w) => w.type === 'WEAPON')?.attack ?? 0 : 0);
    if (attack <= 0 || c.frozen || c.dormant || (this.attacks.get(c.id) ?? 0) >= (c.windfury ? 2 : 1)) return false;
    if (c.type === 'HERO') return true;
    if (c.asleep || has(c, 'CANT_ATTACK')) return false;
    // One that came this turn waits, a rushing one has only minions to hit.
    return c.entered !== turn || has(c, 'CHARGE') || (has(c, 'RUSH') && targets);
  }
}

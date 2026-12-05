// A long Battlegrounds replay for the parse benchmark (AC14) and the player's playback trace: the first round of a
// fixture (its tavern, its combat and the clean-up after it) played again and again under new replay ids, on a
// table as full as a late game's (seven minions of ours, three cards in hand, a full lobby, seven opponent minions).
//
// Write one to a file: node packages/hpr/test/gen-long.ts [fixture.web.hpr] [steps] > long.web.hpr
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** Replay ids that stay the same in every round: our hero, hero power and the minion that fights. */
const kept = new Set([1, 2, 6]);

/** Lines that are steps (a frame each). */
const stepLines = new Set(['T', 'F', 'f', 'M', 'C', 'R']);

export function longReplay(fixture: string, minSteps = 3000): string {
  const [, headerLine = '', ...rest] = fixture.split('\n');
  const header = JSON.parse(headerLine) as { events: number; summary?: unknown };
  const lines = rest.filter(l => l.length > 0).slice(0, header.events);
  const tavern = lines.findIndex(l => l.startsWith('T '));
  const nextTavern = lines.findIndex((l, i) => i > tavern && l.startsWith('T '));
  if (tavern < 0 || nextTavern < 0) throw new Error('the fixture needs two taverns');
  const round = lines.slice(tavern, nextTavern);
  const perRound = round.filter(l => stepLines.has(l.split(' ')[0] ?? '')).length;
  const rounds = Math.ceil(minSteps / perRound);
  if (rounds > 999) throw new Error('a turn is at most 999');

  const bought = round.filter(l => l.startsWith('E ') && l.split(' ')[2] === 'L').map(l => Number(l.split(' ')[1]))
    .filter(id => !kept.has(id));
  const events = [...lines.slice(0, tavern), ...table()];
  for (let r = 0; r < rounds; r++) {
    const shift = 1000 + r * 100;
    for (const line of round) {
      events.push(renumber(line, shift, r + 1));
      if (line.startsWith('F ')) events.push(...opponents(shift));
    }

    // Our cards the round showed (the bought one) and the opponent's extra minions leave view before the next tavern.
    for (const id of bought) events.push(`X ${String(id + shift)}`);
    for (let i = 0; i < 5; i++) events.push(`X ${String(shift + 50 + i)}`);
  }

  events.push('R 1');
  const head = JSON.stringify({ kind: 'battlegrounds', summary: header.summary, truncated: false, events: events.length });
  return `HPR4\n${head}\n${events.join('\n')}\n`;
}

/** The rest of a late game's table: six more minions of ours, three cards in hand, the rest of the lobby. */
function table(): string[] {
  const minions = [2, 3, 4, 5, 6, 7].map(pos => `E ${String(100 + pos)} L PLAY ${String(pos)} BGS_039 MINION ATK=${String(pos * 3)} HEALTH=${String(pos * 4)} TAUNT=1 TECH_LEVEL=3`);
  const hand = [1, 2, 3].map(i => `E ${String(110 + i)} L HAND 0 BG21_001 MINION ATK=3 HEALTH=3 TECH_LEVEL=2`);
  const lobby = [2, 3, 5, 6, 7, 8].map(slot => `L ${String(slot)} - BG20_HERO_102 ${String(slot)} 30 0 3`);
  return [...minions, ...hand, ...lobby];
}

/** Five more minions for the combat opponent, beside the fixture's two. */
function opponents(shift: number): string[] {
  return [0, 1, 2, 3, 4].map(i => `E ${String(shift + 50 + i)} O PLAY ${String(3 + i)} BGS_061 MINION ATK=5 HEALTH=7 DIVINE_SHIELD=1`);
}

/** The line with every replay id but the kept ones moved by `shift`, and the turn and seconds of round `turn`. */
function renumber(line: string, shift: number, turn: number): string {
  const t = line.split(' ');
  const id = (i: number): void => {
    const n = Number(t[i]);
    if (Number.isInteger(n) && n > 0 && !kept.has(n)) t[i] = String(n + shift);
  };
  switch (t[0]) {
    case 'T':
    case 'F':
      t[1] = String(turn);
      t[2] = String(turn * 30);
      break;
    case 'M':
      id(2);
      id(3);
      break;
    case 'E':
    case 'X':
    case 'Y':
    case 'Z':
      id(1);
      break;
    case 'V':
      if (t[1] !== 'L') id(1);
      break;
  }

  return t.join(' ');
}

if (import.meta.main) {
  const fixture = process.argv[2] ?? fileURLToPath(new URL('./fixtures/battlegrounds-5th.web.hpr', import.meta.url));
  process.stdout.write(longReplay(readFileSync(fixture, 'utf8'), Number(process.argv[3] ?? 3000)));
}

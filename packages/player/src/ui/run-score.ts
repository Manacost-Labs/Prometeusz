import type { ArenaScore } from '@hearthpulse/hpr';
import type { Texts } from '../i18n/index.ts';
import './run-score.css';

/** The run's score for a screen reader: "Счёт серии: было 5–1, стало 6–1". */
export function runScoreSpoken(score: ArenaScore, t: Texts): string {
  return t.t('Player.Arena.Spoken', score.winsBefore, score.lossesBefore, score.winsAfter, score.lossesAfter);
}

/**
 * An Arena run's score under the sign of the victory and defeat screens: wins and losses, the one this game changed as
 * before → after. A layer over the whole frame: its sizes go by the frame's height, as the scene's do. The step's
 * spoken text says the same, so the layer itself is hidden from screen readers.
 */
export function runScore(doc: Document, score: ArenaScore, won: boolean, t: Texts): HTMLElement {
  const layer = doc.createElement('div');
  layer.className = 'hp-run';
  layer.dataset['won'] = String(won);
  layer.setAttribute('aria-hidden', 'true');
  const plate = doc.createElement('div');
  plate.className = 'hp-run__plate';
  const span = (name: string, text: string): HTMLElement => {
    const el = doc.createElement('span');
    el.className = `hp-run__${name}`;
    el.textContent = text;
    return el;
  };
  const count = (kind: 'wins' | 'losses', label: string, before: number, after: number): HTMLElement => {
    const cell = doc.createElement('div');
    cell.className = 'hp-run__count';
    cell.dataset['kind'] = kind;
    cell.dataset['changed'] = String(before !== after);
    const value = doc.createElement('div');
    value.className = 'hp-run__value';
    if (before !== after) value.append(span('before', String(before)), span('arrow', '→'));
    value.append(span('after', String(after)));
    cell.append(span('label', label), value);
    return cell;
  };
  plate.append(
    count('wins', t.t('Player.Arena.Wins'), score.winsBefore, score.winsAfter),
    count('losses', t.t('Player.Arena.Losses'), score.lossesBefore, score.lossesAfter),
  );
  layer.append(plate);
  return layer;
}

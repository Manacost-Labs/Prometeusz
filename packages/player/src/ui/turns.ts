import type { Texts } from '../i18n/index.ts';
import { icon, mdiClose, mdiHeart, mdiSwordCross } from './icons.ts';
import { kindOf, resultKey, type Elimination, type Segment, type Turn } from './segments.ts';

// The list of turns (P4p): each turn's tavern and combat as buttons, the combat's result, opponent and our health after
// it, the heroes out that turn; a pick goes to the segment's first step. Like the chapters of a video player.

export class TurnList {
  readonly element: HTMLElement;
  readonly title: HTMLElement;
  private readonly items: { segment: Segment; button: HTMLButtonElement }[] = [];
  private current = -1;

  constructor(doc: Document, turns: readonly Turn[], eliminations: readonly Elimination[], t: Texts, id: string,
    pick: (step: number) => void, close?: () => void) {
    const root = doc.createElement('div');
    root.className = 'hp-popover hp-turns';
    root.hidden = true;
    root.id = id;
    root.setAttribute('role', 'dialog');
    const head = doc.createElement('div');
    head.className = 'hp-popover__head';
    this.title = doc.createElement('h2');
    this.title.className = 'hp-popover__title';
    this.title.tabIndex = -1;
    this.title.id = `${id}-title`;
    this.title.textContent = t.t('Player.Turns.Title');
    root.setAttribute('aria-labelledby', this.title.id);
    head.append(this.title);
    if (close) {
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = 'hp-popover__close';
      btn.setAttribute('aria-label', t.t('Player.Help.Close'));
      btn.title = t.t('Player.Help.Close');
      btn.append(icon(doc, mdiClose, 18));
      btn.addEventListener('click', close);
      head.append(btn);
    }

    const list = doc.createElement('ol');
    list.className = 'hp-turns__list';
    for (const turn of turns) {
      const row = doc.createElement('li');
      row.className = `hp-turns__row hp-turns__row--${turn.kind}`;
      const label = doc.createElement('span');
      label.className = 'hp-turns__num';
      label.textContent = turn.kind === 'turn' ? t.t('Player.Turns.Turn', turn.turn) : '';
      row.append(label);
      for (const segment of turn.segments) {
        const button = this.item(doc, segment, t);
        button.addEventListener('click', () => { pick(segment.first); });
        row.append(button);
        this.items.push({ segment, button });
      }

      const out = eliminations.filter(e => e.step >= turn.first && e.step <= turn.last).flatMap(e => e.heroes);
      if (out.length > 0) {
        const note = doc.createElement('span');
        note.className = 'hp-turns__out';
        note.textContent = t.t('Player.Turns.Eliminated', out.join(', '));
        row.append(note);
      }

      list.append(row);
    }

    // ↑/↓ walk the list; ←/→ stay the player's step keys.
    list.addEventListener('keydown', e => {
      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
      const at = this.items.findIndex(i => i.button === e.target);
      const next = this.items[at + (e.key === 'ArrowUp' ? -1 : 1)];
      if (at < 0 || !next) return;
      e.preventDefault();
      next.button.focus();
    });

    root.append(head, list);
    this.element = root;
  }

  /** The current segment's item is marked (`aria-current`) and kept in view while the list is open. */
  setStep(step: number): void {
    const at = this.items.findIndex(i => step >= i.segment.first && step <= i.segment.last);
    if (at === this.current) return;
    this.items[this.current]?.button.removeAttribute('aria-current');
    this.items[at]?.button.setAttribute('aria-current', 'step');
    this.current = at;
    if (!this.element.hidden) this.items[at]?.button.scrollIntoView({ block: 'nearest' });
  }

  /** On open: the current item in view and focused. */
  focusCurrent(): void {
    const item = this.items[this.current] ?? this.items[0];
    item?.button.scrollIntoView({ block: 'center' });
    item?.button.focus({ preventScroll: true });
  }

  private item(doc: Document, segment: Segment, t: Texts): HTMLButtonElement {
    const b = doc.createElement('button');
    b.type = 'button';
    b.className = `hp-turns__item hp-turns__item--${kindOf(segment)}`;
    b.title = segment.tooltip;
    const text = (className: string, value: string): HTMLElement => {
      const span = doc.createElement('span');
      span.className = className;
      span.textContent = value;
      return span;
    };

    switch (segment.phase) {
      case 'Start':
        b.append(text('hp-turns__name', t.t('Player.Phase.Start')));
        break;
      case 'Mulligan':
        b.append(text('hp-turns__name', t.t('Player.Phase.Mulligan')));
        break;
      case 'Turn': {
        // Constructed (P4r): whose turn and what was played in it.
        const who = t.t(segment.side === 'O' ? 'Player.Cn.Theirs' : 'Player.Cn.Yours');
        const played = segment.played ?? [];
        b.append(text('hp-turns__result', who),
          text('hp-turns__opponent', played.length > 0 ? played.join(', ') : t.t('Player.Cn.NothingPlayed')));
        b.setAttribute('aria-label', segment.tooltip);
        break;
      }
      case 'End':
        b.append(text('hp-turns__name', segment.place === undefined
          ? t.t('Player.Where.CnEnd', t.t(resultKey(segment.result))) : t.t('Player.Where.End', t.place(segment.place))));
        break;
      case 'Shop':
        b.append(text('hp-turns__name', t.t('Player.Turns.Shop', segment.tier ?? 1)));
        b.setAttribute('aria-label', segment.tooltip);
        break;
      case 'Combat': {
        const result = segment.result === 'WIN' ? 'Match.Action.Won' : segment.result === 'LOSS' ? 'Match.Action.Lost'
          : segment.result === 'TIE' ? 'Match.Action.Tied' : 'Player.Phase.Combat';
        b.append(icon(doc, mdiSwordCross, 14, 'hp-turns__glyph'), text('hp-turns__result', t.t(result)),
          text('hp-turns__opponent', segment.opponent ?? t.t('Match.Opponent')));
        let label = segment.tooltip;
        if (segment.health) {
          const { health, armor } = segment.health;
          const hp = text('hp-turns__health', armor > 0 ? `${health} +${armor}` : String(health));
          hp.prepend(icon(doc, mdiHeart, 12, 'hp-turns__heart'));
          b.append(hp);
          label += `. ${armor > 0 ? t.t('Player.Turns.HealthArmor', health, armor) : t.t('Player.Turns.Health', health)}`;
        }

        b.setAttribute('aria-label', label);
        break;
      }
    }

    return b;
  }
}

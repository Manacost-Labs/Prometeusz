import type { Texts } from '../i18n/index.ts';
import type { Caption } from './caption.ts';
import { icon, mdiFlagCheckered, mdiSkull, mdiSwordCross } from './icons.ts';
import { kindOf, type Elimination, type Segment } from './segments.ts';

// The timeline (design.md §П2): spans by step count, combats by result, a position line; click or drag to go to a
// step. A `role="slider"` row, so the keyboard reaches it too. Under the spans a skull at each step where the
// leaderboard shows a hero out (P4p); the hover tip names them. The tip previews the step under the pointer, and
// under the finger while a drag scrubs: its span and the step's action.

/** A press that moves farther than this is a drag (scrubbing), not a click. */
const DRAG_PX = 4;
/** The pointer this close to a skull names its heroes. */
const OUT_PX = 8;

export interface TimelineEvents {
  /** Dragging: show this step as it stands, playback held. */
  scrub(step: number): void;
  /** Released or clicked: go to this step; `dragged` when it ends a drag. */
  commit(step: number, dragged: boolean): void;
}

export class TimelineBar {
  readonly element: HTMLElement;
  private readonly spans: { segment: Segment; element: HTMLElement; label?: HTMLElement; glyph?: SVGSVGElement }[] = [];
  private readonly played: HTMLElement;
  private readonly position: HTMLElement;
  private readonly hover: HTMLElement;
  private readonly tip: HTMLElement;
  private readonly tipTitle: HTMLElement;
  private readonly tipText: HTMLElement;
  private readonly caption: ((step: number) => Caption | undefined) | undefined;
  private current = -1;
  private value: [now: string, text: string] = ['1', ''];
  private press: { x: number; dragging: boolean; step: number } | undefined;
  private readonly segments: readonly Segment[];
  private readonly eliminations: readonly Elimination[];
  private readonly count: number;
  private readonly events: TimelineEvents;
  private readonly t: Texts;

  constructor(doc: Document, segments: readonly Segment[], eliminations: readonly Elimination[], count: number, t: Texts,
    events: TimelineEvents, caption?: (step: number) => Caption | undefined) {
    this.caption = caption;
    this.segments = segments;
    this.eliminations = eliminations;
    this.t = t;
    this.count = count;
    this.events = events;
    const root = doc.createElement('div');
    root.className = 'hp-timeline';
    root.tabIndex = 0;
    root.setAttribute('role', 'slider');
    root.setAttribute('aria-label', t.t('Player.Control.Timeline'));
    root.setAttribute('aria-valuemin', '1');
    root.setAttribute('aria-valuemax', String(count));
    root.setAttribute('aria-orientation', 'horizontal');

    const track = doc.createElement('div');
    track.className = 'hp-timeline__track';
    for (const segment of segments) {
      const span = doc.createElement('div');
      span.className = `hp-seg hp-seg--${kindOf(segment)}`;
      span.style.left = `${(segment.first / count) * 100}%`;
      span.style.width = `${((segment.last - segment.first + 1) / count) * 100}%`;
      const entry: (typeof this.spans)[number] = { segment, element: span };
      if (segment.phase === 'Shop' || segment.phase === 'Turn') {
        const label = doc.createElement('span');
        label.className = 'hp-seg__label';
        label.textContent = segment.label;
        span.append(label);
        entry.label = label;
      } else if (segment.phase === 'Combat' || segment.phase === 'End') {
        const glyph = icon(doc, segment.phase === 'Combat' ? mdiSwordCross : mdiFlagCheckered, 12, 'hp-seg__glyph');
        span.append(glyph);
        entry.glyph = glyph;
      }

      track.append(span);
      this.spans.push(entry);
    }

    for (const out of eliminations) {
      const mark = icon(doc, mdiSkull, 12, 'hp-timeline__out');
      mark.style.left = `${((out.step + 0.5) / count) * 100}%`;
      track.append(mark);
    }

    this.hover = doc.createElement('div');
    this.hover.className = 'hp-timeline__hover';
    this.hover.hidden = true;
    this.played = doc.createElement('div');
    this.played.className = 'hp-timeline__played';
    this.position = doc.createElement('div');
    this.position.className = 'hp-timeline__position';
    this.tip = doc.createElement('div');
    this.tip.className = 'hp-tip';
    this.tip.hidden = true;
    this.tip.setAttribute('aria-hidden', 'true');
    this.tipTitle = doc.createElement('span');
    this.tipTitle.className = 'hp-tip__title';
    this.tipText = doc.createElement('span');
    this.tipText.className = 'hp-tip__text';
    this.tip.append(this.tipTitle, this.tipText);
    root.append(this.played, track, this.hover, this.position, this.tip);
    this.element = root;

    root.addEventListener('pointerdown', this.onDown);
    root.addEventListener('pointermove', this.onMove);
    root.addEventListener('pointerup', this.onUp);
    root.addEventListener('pointercancel', this.onCancel);
    root.addEventListener('pointerleave', this.hideHover);
    root.addEventListener('blur', this.tellValue);
  }

  /**
   * The step shown: the position line, the current span and the slider's value. A screen reader reads each new value of
   * the slider it stands on: while the replay plays that one keeps its value, and has the step's again on pause.
   */
  setStep(step: number, valueText: string, playing = false): void {
    const at = (step + 0.5) / this.count;
    this.position.style.left = `${at * 100}%`;
    this.played.style.transform = `scaleX(${at})`;
    this.value = [String(step + 1), valueText];
    if (!playing || this.element.ownerDocument.activeElement !== this.element) this.tellValue();
    const span = this.spans.findIndex(s => step >= s.segment.first && step <= s.segment.last);
    if (span !== this.current) {
      this.spans[this.current]?.element.classList.remove('hp-seg--current');
      this.spans[span]?.element.classList.add('hp-seg--current');
      this.current = span;
    }
  }

  private readonly tellValue = (): void => {
    // The same value set again is news to a screen reader.
    for (const [name, value] of [['aria-valuenow', this.value[0]], ['aria-valuetext', this.value[1]]] as const) {
      if (this.element.getAttribute(name) !== value) this.element.setAttribute(name, value);
    }
  };

  /** Turn numbers and glyphs only where their span has room (design.md §П2). */
  layout(width: number): void {
    for (const { segment, label, glyph } of this.spans) {
      const px = ((segment.last - segment.first + 1) / this.count) * width - 2;
      if (label) label.hidden = px < 18;
      if (glyph) glyph.style.display = px < 16 ? 'none' : '';
    }
  }

  private stepAt(clientX: number): number {
    const box = this.element.getBoundingClientRect();
    const ratio = box.width > 0 ? (clientX - box.left) / box.width : 0;
    return Math.min(this.count - 1, Math.max(0, Math.floor(ratio * this.count)));
  }

  private readonly onDown = (e: PointerEvent): void => {
    if (e.button !== 0) return;
    this.element.setPointerCapture(e.pointerId);
    this.press = { x: e.clientX, dragging: false, step: this.stepAt(e.clientX) };
    this.hideHover();
    this.element.dataset['pressed'] = 'true';
  };

  private readonly onMove = (e: PointerEvent): void => {
    const step = this.stepAt(e.clientX);
    const press = this.press;
    if (press) {
      if (!press.dragging) {
        if (Math.abs(e.clientX - press.x) <= DRAG_PX) return;
        press.dragging = true;
        press.step = step;
        this.events.scrub(step);
      } else if (step !== press.step) {
        press.step = step;
        this.events.scrub(step);
      }

      // The finger covers the bar: the tip above it says where the drag is.
      this.showHover(e.clientX, step);
      return;
    }

    if (e.pointerType === 'mouse') this.showHover(e.clientX, step);
  };

  private readonly onUp = (e: PointerEvent): void => {
    const press = this.press;
    if (!press) return;
    this.press = undefined;
    delete this.element.dataset['pressed'];
    if (e.pointerType !== 'mouse') this.hideHover();
    this.events.commit(this.stepAt(e.clientX), press.dragging);
  };

  private readonly onCancel = (): void => {
    const press = this.press;
    this.press = undefined;
    delete this.element.dataset['pressed'];
    this.hideHover();
    if (press?.dragging) this.events.commit(press.step, true);
  };

  private showHover(clientX: number, step: number): void {
    const box = this.element.getBoundingClientRect();
    const x = clientX - box.left;
    this.hover.hidden = false;
    this.hover.style.left = `${x}px`;
    const segment = this.segments.find(s => step >= s.first && step <= s.last);
    if (!segment) return;
    // A skull within a few pixels of the pointer adds who went out there.
    const out = this.eliminations
      .filter(e => Math.abs(((e.step + 0.5) / this.count) * box.width - x) <= OUT_PX)
      .flatMap(e => e.heroes);
    this.tipTitle.textContent = out.length > 0
      ? `${segment.tooltip} · ${this.t.t('Player.Timeline.Eliminated', out.join(', '))}`
      : segment.tooltip;
    // The step itself: its number and what happens in it.
    const caption = this.caption?.(step);
    const position = this.t.t('Player.PositionNoTurn', step + 1, this.count);
    const action = caption?.action ?? '';
    this.tipText.textContent = action ? `${position} · ${action}` : position;
    this.tip.hidden = false;
    const half = this.tip.offsetWidth / 2;
    this.tip.style.left = `${Math.min(Math.max(x, half), Math.max(half, box.width - half))}px`;
  }

  private readonly hideHover = (): void => {
    this.hover.hidden = true;
    this.tip.hidden = true;
  };
}

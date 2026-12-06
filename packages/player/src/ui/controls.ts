import type { TextKey, Texts } from '../i18n/index.ts';
import { cycle, SPEEDS, type Speed } from '../player/speed.ts';
import type { Caption } from './caption.ts';
import {
  icon, mdiCrosshairs, mdiKeyboardOutline, mdiPause, mdiPlay, mdiReplay, mdiSkipNext, mdiSkipPrevious, mdiStepBackward,
  mdiStepForward,
} from './icons.ts';
import type { Segment } from './segments.ts';
import { TimelineBar, type TimelineEvents } from './timeline-bar.ts';

// The panel under the board (design.md §Р3, §Э2, §П2): timeline, transport, speed, caption, position, step marks,
// keyboard shortcuts. Tab order is the order on screen; the grid places the pieces per layout mode.

export type LayoutMode = 'wide' | 'compact' | 'narrow';

export interface PanelActions extends TimelineEvents {
  toggle(): void;
  back(): void;
  forward(): void;
  segmentBack(): void;
  segmentForward(): void;
  speed(speed: Speed): void;
  marks(on: boolean): void;
}

export interface PanelView {
  step: number;
  count: number;
  playing: boolean;
  atEnd: boolean;
  speed: Speed;
  marks: boolean;
  caption: Caption;
  /** The timeline's `aria-valuetext`. */
  valueText: string;
  mode: LayoutMode;
}

export class Panel {
  readonly element: HTMLElement;
  readonly timeline: TimelineBar;
  private readonly play: HTMLButtonElement;
  private readonly playGlyph: HTMLElement;
  private playIcon = '';
  private readonly backs: HTMLButtonElement[];
  private readonly forwards: HTMLButtonElement[];
  private readonly speeds: HTMLButtonElement[];
  private readonly speedCycle: HTMLButtonElement;
  private readonly marksButton: HTMLButtonElement;
  private readonly helpButton: HTMLButtonElement;
  private readonly help: HTMLElement;
  private readonly helpTitle: HTMLElement;
  private readonly caption: HTMLElement;
  private readonly position: HTMLElement;
  private view: PanelView | undefined;
  private readonly doc: Document;
  private readonly t: Texts;

  constructor(doc: Document, segments: readonly Segment[], count: number, t: Texts, actions: PanelActions) {
    this.doc = doc;
    this.t = t;
    const panel = doc.createElement('div');
    panel.className = 'hp-panel';
    this.timeline = new TimelineBar(doc, segments, count, t, actions);

    const transport = doc.createElement('div');
    transport.className = 'hp-transport';
    const segmentBack = this.button('hp-round', mdiSkipPrevious, 24, 'Player.Control.SegmentBack', 'Player.Control.SegmentBackTip',
      'Control+ArrowLeft PageUp', () => { actions.segmentBack(); });
    const stepBack = this.button('hp-round', mdiStepBackward, 24, 'Player.Control.StepBack', 'Player.Control.StepBackTip',
      'ArrowLeft', () => { actions.back(); });
    this.play = this.button('hp-round hp-play', mdiPlay, 28, 'Player.Control.Play', 'Player.Control.PlayTip', 'Space',
      () => { actions.toggle(); });
    this.playGlyph = this.play.firstElementChild as HTMLElement;
    this.playIcon = mdiPlay;
    const stepForward = this.button('hp-round', mdiStepForward, 24, 'Player.Control.StepForward', 'Player.Control.StepForwardTip',
      'ArrowRight', () => { actions.forward(); });
    const segmentForward = this.button('hp-round', mdiSkipNext, 24, 'Player.Control.SegmentForward',
      'Player.Control.SegmentForwardTip', 'Control+ArrowRight PageDown', () => { actions.segmentForward(); });
    transport.append(segmentBack, stepBack, this.play, stepForward, segmentForward);
    this.backs = [segmentBack, stepBack];
    this.forwards = [stepForward, segmentForward];

    const speed = doc.createElement('div');
    speed.className = 'hp-speed';
    speed.setAttribute('role', 'group');
    speed.setAttribute('aria-label', t.t('Player.Control.Speed'));
    speed.title = t.t('Player.Control.SpeedTip');
    this.speeds = SPEEDS.map(s => {
      const b = this.textButton('hp-round hp-speed__option', t.t('Player.Control.SpeedValue', s), () => { actions.speed(s); });
      b.setAttribute('aria-keyshortcuts', '+ -');
      speed.append(b);
      return b;
    });
    this.speedCycle = this.textButton('hp-round hp-speed-cycle', '', () => {
      if (this.view) actions.speed(cycle(this.view.speed));
    });
    this.speedCycle.title = t.t('Player.Control.SpeedTip');

    this.caption = doc.createElement('p');
    this.caption.className = 'hp-caption';
    this.position = doc.createElement('span');
    this.position.className = 'hp-position';

    this.marksButton = this.button('hp-round hp-marks', mdiCrosshairs, 24, 'Player.Control.Marks', 'Player.Control.MarksTip', '',
      () => { if (this.view) actions.marks(!this.view.marks); });
    this.helpButton = this.button('hp-round hp-help-button', mdiKeyboardOutline, 24, 'Player.Control.Help', 'Player.Control.Help', '',
      () => { if (this.helpOpen) this.closeHelp(); else this.openHelp(); });
    this.helpButton.setAttribute('aria-expanded', 'false');

    this.help = doc.createElement('div');
    this.help.className = 'hp-popover';
    this.help.hidden = true;
    this.help.setAttribute('role', 'dialog');
    this.help.id = `hp-help-${Math.random().toString(36).slice(2)}`;
    this.helpButton.setAttribute('aria-controls', this.help.id);
    this.helpTitle = doc.createElement('h2');
    this.helpTitle.className = 'hp-popover__title';
    this.helpTitle.tabIndex = -1;
    this.helpTitle.id = `${this.help.id}-title`;
    this.helpTitle.textContent = t.t('Player.Help.Title');
    this.help.setAttribute('aria-labelledby', this.helpTitle.id);
    const list = doc.createElement('ul');
    list.className = 'hp-popover__keys';
    for (const key of ['Player.Help.Space', 'Player.Help.Step', 'Player.Help.Segment', 'Player.Help.Ends', 'Player.Help.Speed',
      'Player.Help.Esc'] as const) {
      const item = doc.createElement('li');
      item.textContent = t.t(key);
      list.append(item);
    }

    const legend = doc.createElement('p');
    legend.className = 'hp-popover__text';
    legend.textContent = t.t('Player.Help.Timeline');
    const preview = doc.createElement('p');
    preview.className = 'hp-popover__text';
    preview.textContent = t.t('Player.Help.Preview');
    const close = this.textButton('hp-button', t.t('Player.Help.Close'), () => { this.closeHelp(); });
    this.help.append(this.helpTitle, list, legend, preview, close);

    panel.append(this.timeline.element, transport, speed, this.speedCycle, this.caption, this.position, this.marksButton,
      this.helpButton, this.help);
    this.element = panel;
    doc.addEventListener('pointerdown', this.onOutside, true);
  }

  get helpOpen(): boolean {
    return !this.help.hidden;
  }

  openHelp(): void {
    this.help.hidden = false;
    this.helpButton.setAttribute('aria-expanded', 'true');
    this.helpTitle.focus();
  }

  closeHelp(): void {
    if (this.help.hidden) return;
    this.help.hidden = true;
    this.helpButton.setAttribute('aria-expanded', 'false');
    this.helpButton.focus();
  }

  update(view: PanelView): void {
    this.view = view;
    this.timeline.setStep(view.step, view.valueText);
    const narrow = view.mode === 'narrow';
    this.caption.textContent = narrow ? view.caption.narrowLine : view.caption.line;
    this.caption.title = view.caption.line;
    this.position.textContent = narrow ? view.caption.positionShort : view.caption.position;

    const [playKey, tipKey, path]: [TextKey, TextKey, string] = view.playing
      ? ['Player.Control.Pause', 'Player.Control.PauseTip', mdiPause]
      : view.atEnd ? ['Player.Control.Restart', 'Player.Control.RestartTip', mdiReplay]
        : ['Player.Control.Play', 'Player.Control.PlayTip', mdiPlay];
    this.play.setAttribute('aria-label', this.t.t(playKey));
    this.play.title = this.t.t(tipKey);
    if (path !== this.playIcon) {
      this.playIcon = path;
      this.playGlyph.querySelector('path')?.setAttribute('d', path);
      // The glyph swaps with a short grow-in; CSS drops it under reduced motion.
      this.playGlyph.classList.remove('hp-swap');
      void this.playGlyph.getBoundingClientRect();
      this.playGlyph.classList.add('hp-swap');
    }

    for (const b of this.backs) setUnavailable(b, view.step <= 0);
    for (const b of this.forwards) setUnavailable(b, view.step >= view.count - 1);
    this.speeds.forEach((b, i) => { b.setAttribute('aria-pressed', String(SPEEDS[i] === view.speed)); });
    this.speedCycle.textContent = this.t.t('Player.Control.SpeedValue', view.speed);
    this.speedCycle.setAttribute('aria-label', this.t.t('Player.Control.SpeedCycle', view.speed));
    this.marksButton.setAttribute('aria-pressed', String(view.marks));
  }

  dispose(): void {
    this.doc.removeEventListener('pointerdown', this.onOutside, true);
  }

  private readonly onOutside = (e: PointerEvent): void => {
    const target = e.target as Node | null;
    if (this.helpOpen && target && !this.help.contains(target) && !this.helpButton.contains(target)) {
      this.help.hidden = true;
      this.helpButton.setAttribute('aria-expanded', 'false');
    }
  };

  private button(className: string, path: string, size: number, name: TextKey, tip: TextKey, keys: string,
    run: () => void): HTMLButtonElement {
    const b = this.doc.createElement('button');
    b.type = 'button';
    b.className = className;
    b.append(icon(this.doc, path, size));
    b.setAttribute('aria-label', this.t.t(name));
    b.title = this.t.t(tip);
    if (keys) b.setAttribute('aria-keyshortcuts', keys);
    b.addEventListener('click', () => { if (b.getAttribute('aria-disabled') !== 'true') run(); });
    return b;
  }

  private textButton(className: string, text: string, run: () => void): HTMLButtonElement {
    const b = this.doc.createElement('button');
    b.type = 'button';
    b.className = className;
    b.textContent = text;
    b.addEventListener('click', run);
    return b;
  }
}

/** Unavailable, not disabled: a disabled button drops focus to the page when it turns unavailable under it. */
function setUnavailable(b: HTMLButtonElement, unavailable: boolean): void {
  if (unavailable) b.setAttribute('aria-disabled', 'true');
  else b.removeAttribute('aria-disabled');
}

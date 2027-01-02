import type { TextKey, Texts } from '../i18n/index.ts';
import type { ReplayAppearance } from '@hearthpulse/scene';
import { cycle, SPEEDS, type Speed } from '../player/speed.ts';
import type { PanelSettings } from '../shell/settings.ts';
import type { Caption } from './caption.ts';
import {
  icon, mdiChevronDown, mdiChevronLeft, mdiChevronRight, mdiClose, mdiCrosshairs, mdiFullscreen, mdiFullscreenExit,
  mdiHelpCircleOutline, mdiKeyboardOutline, mdiPause, mdiPlay, mdiReplay, mdiSkipNext, mdiSkipPrevious, mdiStepBackward, mdiStepForward,
  mdiVolumeHigh, mdiVolumeOff,
} from './icons.ts';
import { isTouch } from './pointer.ts';
import type { Elimination, Segment, Turn } from './segments.ts';
import { SettingsMenu } from './settings-menu.ts';
import { TimelineBar, type TimelineEvents } from './timeline-bar.ts';
import { TurnList } from './turns.ts';
import './a11y.css';

// The panel under the board (design.md §Р3, §Э2, §П2; P4p): timeline, transport, speed, the turn navigator
// (‹ «Ход 4 · Бой · соперник: …» › — the middle opens the list of turns), the step's action, position, step marks,
// the sound (when the pack has it), keyboard shortcuts, full screen. Tab order is the order on screen (`arrange`); the grid places the pieces per layout mode.

export type LayoutMode = 'wide' | 'compact' | 'narrow';

export interface PanelActions extends TimelineEvents {
  toggle(): void;
  back(): void;
  forward(): void;
  segmentBack(): void;
  segmentForward(): void;
  turnBack(): void;
  turnForward(): void;
  speed(speed: Speed): void;
  marks(on: boolean): void;
  /** The sound's toggle or volume (0..1) changed; muted, the volume is kept for later. */
  sound(muted: boolean, volume: number): void;
  fullscreen(): void;
  /** A pick of the list of turns: the first step of that tavern or combat. */
  seek(step: number): void;
}

export interface PanelSetup {
  appearance?: ReplayAppearance;
  segments: readonly Segment[];
  turns: readonly Turn[];
  eliminations: readonly Elimination[];
  count: number;
  /** The page lets the player go full screen (an iframe needs `allow="fullscreen"`). */
  canFullscreen: boolean;
  /** A Constructed game (P4r): the help and the tips speak of turns, not taverns and combats. */
  constructed?: boolean;
  /** The pack has sounds: the panel shows the sound's toggle and volume. */
  sound?: boolean;
  /**
   * The app's embed: the transport is turn, step, play, step, turn (the turn's arrows leave the navigator); the
   * tavern/combat jumps stay on Ctrl+←/→ and PgUp/PgDn.
   */
  embed?: boolean;
  /**
   * The viewer's settings and what the page allows (the gear); absent: the gear holds only the table's look. In the
   * app's embed the gear shows only with a table's look, as the palette it replaced did.
   */
  settings?: PanelSettings;
  /** True when `auto` quality automatically enabled low-quality rendering (e.g. SwiftShader). */
  autoLowQuality?: () => boolean;
  /** A step's caption, for the timeline's preview of the step under the pointer or the finger. */
  caption?: (step: number) => Caption | undefined;
}

/** The texts of the panel that name taverns and combats, and their Constructed words (P4r). */
const CONSTRUCTED_KEYS: Partial<Record<TextKey, TextKey>> = {
  'Player.Help.Segment': 'Player.Help.SegmentCn',
  'Player.Help.Timeline': 'Player.Help.TimelineCn',
  'Player.Help.TimelineTouch': 'Player.Help.TimelineTouchCn',
  'Player.Control.SegmentBackTip': 'Player.Control.SegmentBackTipCn',
  'Player.Control.SegmentForwardTip': 'Player.Control.SegmentForwardTipCn',
  'Player.Control.TurnsTip': 'Player.Control.TurnsTipCn',
};

/** The panel's texts: a Constructed game's own words where it has them. */
function panelTexts(base: Texts, constructed: boolean): Texts {
  return constructed ? { ...base, t: (key, ...args) => base.t(CONSTRUCTED_KEYS[key] ?? key, ...args) } : base;
}

export interface PanelView {
  step: number;
  count: number;
  playing: boolean;
  atEnd: boolean;
  speed: Speed;
  marks: boolean;
  /** The sound: muted (off on the first visit) and its volume 0..1. */
  muted: boolean;
  volume: number;
  caption: Caption;
  /** The step's sentence for the timeline, with the board shown before it and a combat's result after it. */
  valueText: string;
  mode: LayoutMode;
  /** "Ход 4 · Бой · соперник: …" and, for the narrow layout, "Ход 4 · Бой". */
  where: string;
  whereShort: string;
  /** "Ход 4": what the app's embed shows when its line has almost no room (`.hp-where__tiny`). */
  whereTiny?: string;
  fullscreen: boolean;
}

/** The shortcuts list: chords (keys joined by +) and what they do. `Space` is the one key name translated. */
const HELP: readonly [chords: readonly (readonly string[])[], text: TextKey][] = [
  [[['Space']], 'Player.Help.Toggle'],
  [[['←'], ['→']], 'Player.Help.Step'],
  [[['Shift', '←'], ['Shift', '→'], ['↑'], ['↓']], 'Player.Help.Turn'],
  [[['Ctrl', '←'], ['Ctrl', '→'], ['PgUp'], ['PgDn']], 'Player.Help.Segment'],
  [[['Home'], ['End']], 'Player.Help.Ends'],
  [[['1'], ['2'], ['4']], 'Player.Help.SpeedSet'],
  [[['+'], ['−']], 'Player.Help.Speed'],
  [[['F']], 'Player.Help.Fullscreen'],
  [[['?']], 'Player.Help.Help'],
  [[['Esc']], 'Player.Help.Esc'],
];

/** The help of a touch screen: the panel's buttons (glyph and name, or the speed's text), which have no tooltip there. */
const TOUCH_HELP: readonly [buttons: readonly (readonly [glyph: string, name: TextKey])[], text: TextKey][] = [
  [[[mdiPlay, 'Player.Control.Play']], 'Player.Help.Toggle'],
  [[[mdiStepBackward, 'Player.Control.StepBack'], [mdiStepForward, 'Player.Control.StepForward']], 'Player.Help.Step'],
  [[[mdiSkipPrevious, 'Player.Control.SegmentBack'], [mdiSkipNext, 'Player.Control.SegmentForward']], 'Player.Help.Segment'],
  [[['', 'Player.Control.Speed']], 'Player.Help.SpeedSet'],
  [[[mdiCrosshairs, 'Player.Control.Marks']], 'Player.Help.Marks'],
  [[[mdiFullscreen, 'Player.Control.Fullscreen']], 'Player.Help.Fullscreen'],
];

/** The board's height (CSS px) under which a list over it shows a line or two: it opens over the window instead. */
const MIN_ROOM = 160;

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
  private readonly where: HTMLButtonElement;
  private readonly whereText: HTMLElement;
  private readonly whereTiny: HTMLElement;
  private readonly wherePhase: HTMLElement;
  private readonly marksButton: HTMLButtonElement;
  private readonly soundButton: HTMLButtonElement;
  private readonly volume: HTMLInputElement;
  private soundIcon = '';
  private readonly helpButton: HTMLButtonElement;
  private readonly appearance?: SettingsMenu;
  private readonly fullscreenButton: HTMLButtonElement;
  private fullscreenOn = false;
  private readonly help: HTMLElement;
  private helpOpener: HTMLElement;
  private readonly helpTitle: HTMLElement;
  private readonly turns: TurnList;
  private readonly caption: HTMLElement;
  /** The whole action over the board, for a step whose line under it is cut short (`checkCaption`). */
  private readonly full: HTMLElement;
  private captionFrame = 0;
  private readonly position: HTMLElement;
  private view: PanelView | undefined;
  private readonly doc: Document;
  private readonly t: Texts;
  /** A finger is the main pointer: the help names the buttons, not the keys and the mouse. The app's embed is a desktop. */
  private readonly touch: boolean;
  private readonly canFullscreen: boolean;
  private readonly resized: ResizeObserver | undefined;
  /** The panel's groups, whose order follows the layout (`arrange`). */
  private readonly parts: Record<'timeline' | 'transport' | 'speed' | 'info' | 'tools', HTMLElement>;

  constructor(doc: Document, setup: PanelSetup, base: Texts, actions: PanelActions) {
    const t = panelTexts(base, setup.constructed === true);
    this.doc = doc;
    this.t = t;
    const embed = setup.embed === true;
    this.touch = !embed && isTouch(doc);
    this.canFullscreen = setup.canFullscreen;
    const panel = doc.createElement('div');
    panel.className = 'hp-panel';
    panel.dataset['fullscreen'] = setup.canFullscreen ? 'able' : 'none';
    this.timeline = new TimelineBar(doc, setup.segments, setup.eliminations, setup.count, t, actions, setup.caption);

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

    const speed = doc.createElement('div');
    speed.className = 'hp-speed';
    speed.setAttribute('role', 'group');
    speed.setAttribute('aria-label', t.t('Player.Control.Speed'));
    speed.title = t.t('Player.Control.SpeedTip');
    this.speeds = SPEEDS.map(s => {
      const b = this.textButton('hp-round hp-speed__option', t.t('Player.Control.SpeedValue', s), () => { actions.speed(s); });
      b.setAttribute('aria-label', t.t('Player.Control.SpeedCycle', s));
      b.setAttribute('aria-keyshortcuts', `${s} + -`);
      speed.append(b);
      return b;
    });
    this.speedCycle = this.textButton('hp-round hp-speed-cycle', '', () => {
      if (this.view) actions.speed(cycle(this.view.speed));
    });
    this.speedCycle.title = t.t('Player.Control.SpeedTip');

    // The turn navigator — ‹ previous turn, the line of where the step is (opens the list), › next turn — and the
    // step's action after it, one row that shrinks the action first.
    const info = doc.createElement('div');
    info.className = 'hp-info';
    const turnBack = this.button(embed ? 'hp-round hp-turn-jump' : 'hp-round hp-turn-back',
      embed ? mdiSkipPrevious : mdiChevronLeft, 24, 'Player.Control.TurnBack',
      'Player.Control.TurnBackTip', 'Shift+ArrowLeft ArrowUp', () => { actions.turnBack(); });
    const turnForward = this.button(embed ? 'hp-round hp-turn-jump' : 'hp-round hp-turn-forward',
      embed ? mdiSkipNext : mdiChevronRight, 24, 'Player.Control.TurnForward',
      'Player.Control.TurnForwardTip', 'Shift+ArrowRight ArrowDown', () => { actions.turnForward(); });
    if (embed) transport.append(turnBack, stepBack, this.play, stepForward, turnForward);
    else transport.append(segmentBack, stepBack, this.play, stepForward, segmentForward);
    this.where = doc.createElement('button');
    this.where.type = 'button';
    this.where.className = 'hp-where';
    this.where.title = t.t('Player.Control.TurnsTip');
    this.where.setAttribute('aria-haspopup', 'dialog');
    this.where.setAttribute('aria-expanded', 'false');
    this.whereText = doc.createElement('span');
    this.whereText.className = 'hp-where__text';
    this.wherePhase = doc.createElement('span');
    this.wherePhase.className = 'hp-where__phase';
    this.wherePhase.setAttribute('aria-hidden', 'true');
    // The embed's narrow line shows this instead (a container query of `.hp-info`); hidden from a reader, who
    // hears the full line.
    this.whereTiny = doc.createElement('span');
    this.whereTiny.className = 'hp-where__tiny';
    this.whereTiny.setAttribute('aria-hidden', 'true');
    this.where.append(this.whereText, this.wherePhase, this.whereTiny, icon(doc, mdiChevronDown, 18, 'hp-where__caret'));
    this.where.addEventListener('click', () => { if (this.turnsOpen) this.closePopover(); else this.openTurns(); });
    this.backs = [segmentBack, stepBack, turnBack];
    this.forwards = [stepForward, segmentForward, turnForward];

    this.caption = doc.createElement('p');
    this.caption.className = 'hp-caption';
    this.caption.addEventListener('click', () => { this.toggleFull(); });
    this.caption.addEventListener('keydown', e => {
      if (e.key === 'Enter') this.toggleFull();
    });
    if (embed) info.append(this.where, this.caption);
    else info.append(turnBack, this.where, turnForward, this.caption);
    this.position = doc.createElement('span');
    this.position.className = 'hp-position';

    const tools = doc.createElement('div');
    tools.className = 'hp-tools';
    this.marksButton = this.button('hp-round hp-marks', mdiCrosshairs, 24, 'Player.Control.Marks', 'Player.Control.MarksTip', '',
      () => { if (this.view) actions.marks(!this.view.marks); });
    this.helpButton = this.button('hp-round hp-help-button', mdiKeyboardOutline, 24, 'Player.Control.Help', 'Player.Control.HelpTip',
      '?', () => { this.toggleHelp(this.touch); });
    if (this.touch) {
      this.helpButton.replaceChildren(icon(doc, mdiHelpCircleOutline, 24));
      this.helpButton.setAttribute('aria-label', t.t('Player.Help.TitleTouch'));
      this.helpButton.title = t.t('Player.Help.TitleTouch');
    }
    this.helpButton.setAttribute('aria-expanded', 'false');
    this.helpButton.setAttribute('aria-haspopup', 'dialog');
    this.helpOpener = this.helpButton;
    this.fullscreenButton = this.button('hp-round hp-fullscreen', mdiFullscreen, 24, 'Player.Control.Fullscreen',
      'Player.Control.FullscreenTip', 'F', () => { actions.fullscreen(); });
    this.fullscreenButton.hidden = !setup.canFullscreen;
    // The sound: a toggle (muted on the first visit) and its volume; only with a pack that has sounds.
    this.soundButton = this.button('hp-round hp-sound', mdiVolumeOff, 24, 'Player.Control.Sound', 'Player.Control.SoundTip', '',
      () => { if (this.view) actions.sound(!this.view.muted, this.view.volume); });
    this.soundIcon = mdiVolumeOff;
    this.volume = doc.createElement('input');
    this.volume.type = 'range';
    this.volume.className = 'hp-volume';
    this.volume.min = '0';
    this.volume.max = '1';
    this.volume.step = '0.05';
    this.volume.setAttribute('aria-label', t.t('Player.Control.Volume'));
    this.volume.title = t.t('Player.Control.Volume');
    this.volume.addEventListener('input', () => {
      const v = Number(this.volume.value);
      // The volume at 0 mutes; moved up from there, the sound comes on at it.
      if (v <= 0) actions.sound(true, this.view?.volume ?? 0);
      else actions.sound(false, v);
    });
    this.soundButton.hidden = setup.sound !== true;
    this.volume.hidden = setup.sound !== true;
    panel.dataset['sound'] = setup.sound === true ? 'on' : 'none';
    tools.append(this.marksButton, this.soundButton, this.volume, this.helpButton, this.fullscreenButton);

    const id = `hp-${Math.random().toString(36).slice(2)}`;
    // The app's bar keeps the buttons it had: the gear stands where the palette did (a table with looks), never
    // beside a constructed game's line of the turn, which needs that room.
    if (setup.appearance || (setup.settings && setup.embed !== true)) {
      const picker = new SettingsMenu(doc, id + '-appearance', t, setup.appearance, setup.settings, () => {
        if (picker.open) this.closePopover();
        else {
          this.hidePopovers();
          this.fit(picker.element);
          picker.show(true);
        }
      }, setup.autoLowQuality, setup.embed === true ? undefined : () => { this.toggleHelp(this.touch, picker.button); });
      this.appearance = picker;
      panel.dataset['appearance'] = 'on';
      tools.insertBefore(picker.button, this.helpButton);
    }
    this.help = doc.createElement('div');
    this.help.className = 'hp-popover hp-help';
    this.help.hidden = true;
    this.help.setAttribute('role', 'dialog');
    this.help.id = `${id}-help`;
    this.helpButton.setAttribute('aria-controls', this.help.id);
    const helpHead = doc.createElement('div');
    helpHead.className = 'hp-popover__head';
    this.helpTitle = doc.createElement('h2');
    this.helpTitle.className = 'hp-popover__title';
    this.helpTitle.tabIndex = -1;
    this.helpTitle.id = `${this.help.id}-title`;
    this.help.setAttribute('aria-labelledby', this.helpTitle.id);
    const helpCloseX = doc.createElement('button');
    helpCloseX.type = 'button';
    helpCloseX.className = 'hp-popover__close';
    helpCloseX.setAttribute('aria-label', t.t('Player.Help.Close'));
    helpCloseX.title = t.t('Player.Help.Close');
    helpCloseX.append(icon(doc, mdiClose, 18));
    helpCloseX.addEventListener('click', () => { this.closePopover(); });
    helpHead.append(this.helpTitle, helpCloseX);
    this.help.append(helpHead);
    this.fillHelp(this.touch);

    this.turns = new TurnList(doc, setup.turns, setup.eliminations, t, `${id}-turns`, step => {
      this.closePopover();
      actions.seek(step);
    }, () => { this.closePopover(); });
    this.where.setAttribute('aria-controls', this.turns.element.id);

    this.full = doc.createElement('p');
    this.full.className = 'hp-popover hp-caption-full';
    this.full.id = `${id}-caption`;
    this.full.hidden = true;
    // The line itself holds the same words for a screen reader.
    this.full.setAttribute('aria-hidden', 'true');

    panel.append(this.timeline.element, transport, speed, this.speedCycle, info, this.position, tools,
      ...(this.appearance ? [this.appearance.element] : []), this.help, this.turns.element, this.full);
    this.element = panel;
    this.parts = { timeline: this.timeline.element, transport, speed, info, tools };
    this.resized = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(() => {
      this.arrange();
      this.checkCaption();
    });
    this.resized?.observe(panel);
    this.resized?.observe(this.caption);
    panel.addEventListener('keydown', this.onTab);
    doc.addEventListener('pointerdown', this.onOutside, true);
  }

  get popoverOpen(): boolean {
    return !this.help.hidden || this.turnsOpen || !this.full.hidden || this.appearance?.open === true;
  }

  private get turnsOpen(): boolean {
    return !this.turns.element.hidden;
  }

  /** The help opens or closes: by the `?` key with the shortcuts (there is a keyboard), by a tap with the buttons. */
  toggleHelp(touch = false, opener = this.helpButton): void {
    if (!this.help.hidden) {
      this.closePopover();
      return;
    }

    this.hidePopovers();
    this.fillHelp(touch);
    this.helpOpener = opener;
    this.help.hidden = false;
    this.fit(this.help);
    this.helpButton.setAttribute('aria-expanded', 'true');
    this.helpTitle.focus();
  }

  openTurns(): void {
    this.hidePopovers();
    this.turns.element.hidden = false;
    this.place(this.turns.element, this.where);
    this.where.setAttribute('aria-expanded', 'true');
    this.turns.focusCurrent();
  }

  /**
   * Tab goes through the panel as it is laid out: where the line of the turn stands over the transport (on a phone with
   * the gear and the sound beside it), they come first. The rows are the grid's business (CSS), so they are measured.
   */
  private arrange(): void {
    const { timeline, transport, speed, info, tools } = this.parts;
    const play = this.play.getBoundingClientRect().top;
    const above = (el: HTMLElement): boolean => el.offsetParent !== null && el.getBoundingClientRect().bottom <= play;
    const gear = this.appearance ? [this.appearance.button] : [];
    const first: HTMLElement[] = above(this.where) ? [info, ...[...gear, this.soundButton].filter(above)] : [];
    const rest = [this.marksButton, this.soundButton, this.volume, ...gear, this.helpButton, this.fullscreenButton];
    const focused = this.doc.activeElement;
    order(this.element, [timeline, ...first, transport, speed, this.speedCycle, ...(first.length > 0 ? [] : [info]), this.position, tools]);
    order(tools, rest.filter(b => !first.includes(b)));
    // A node that moved lost the focus it had.
    if (focused !== this.doc.activeElement && focused instanceof HTMLElement && this.element.contains(focused)) focused.focus({ preventScroll: true });
  }

  /** Tab stays in an open dialog of the panel, from its last control to its first; Esc and × lead out. */
  private readonly onTab = (e: KeyboardEvent): void => {
    if (e.key !== 'Tab' || !(e.target instanceof Element)) return;
    const dialog = e.target.closest('.hp-popover[role="dialog"]');
    if (!dialog) return;
    const stops = [...dialog.querySelectorAll<HTMLElement>('button, select, input')].filter(el => el.offsetParent !== null);
    const at = stops.findIndex(el => el === e.target);
    const next = e.shiftKey ? (at <= 0 ? stops.at(-1) : undefined) : at === stops.length - 1 ? stops[0] : undefined;
    if (!next) return;
    e.preventDefault();
    next.focus();
  };

  /** An open popover over what opened it, inside the panel and its safe-area margins; as wide as its text asks (CSS). */
  private place(popover: HTMLElement, opener: HTMLElement): void {
    this.fit(popover);
    const panel = this.element.getBoundingClientRect();
    const style = this.doc.defaultView?.getComputedStyle(this.element);
    const leftEdge = Math.max(8, Number.parseFloat(style?.paddingLeft ?? '8') || 8);
    const rightEdge = Math.max(8, Number.parseFloat(style?.paddingRight ?? '8') || 8);
    const left = opener.getBoundingClientRect().left - panel.left;
    popover.style.left = `${Math.max(leftEdge, Math.min(left, panel.width - popover.offsetWidth - rightEdge))}px`;
  }

  /** Over a board with no room for a list (a small window, a page at 400 %) an open popover takes the whole window. */
  private fit(popover: HTMLElement): void {
    const room = Number.parseFloat(this.doc.defaultView?.getComputedStyle(popover).getPropertyValue('--hp-room') ?? '');
    popover.classList.toggle('hp-popover--over', room < MIN_ROOM);
  }

  /** The whole action over the board, or away again. */
  private toggleFull(): void {
    if (!this.full.hidden) {
      this.closePopover();
      return;
    }

    if (!this.caption.hasAttribute('role')) return;
    this.hidePopovers();
    this.full.hidden = false;
    this.place(this.full, this.caption);
    this.caption.setAttribute('aria-expanded', 'true');
  }

  /**
   * An action longer than its line is a button that shows it whole, for a finger and the keyboard as the tooltip does for
   * a mouse; one that fits is plain text and no stop of Tab. Measured in the frame that draws the step.
   */
  private checkCaption(): void {
    const win = this.doc.defaultView;
    if (!win || this.captionFrame !== 0) return;
    this.captionFrame = win.requestAnimationFrame(() => {
      this.captionFrame = 0;
      const line = this.caption;
      const cut = line.scrollHeight > line.clientHeight + 1 || line.scrollWidth > line.clientWidth + 1;
      if (cut === line.hasAttribute('role')) return;
      if (cut) {
        line.setAttribute('role', 'button');
        line.setAttribute('aria-expanded', 'false');
        line.setAttribute('aria-controls', this.full.id);
        line.tabIndex = 0;
      } else {
        if (!this.full.hidden) this.hidePopovers();
        for (const name of ['role', 'aria-expanded', 'aria-controls', 'tabindex']) line.removeAttribute(name);
      }
    });
  }

  /** Esc, Close, a pick: the open list goes, focus back on its button. */
  closePopover(): void {
    if (!this.help.hidden) {
      this.hidePopovers();
      // The button that opened it; the gear where the layout hides the help's own.
      if (this.helpOpener.offsetParent !== null) this.helpOpener.focus();
      else this.appearance?.button.focus();
    } else if (this.turnsOpen) {
      this.hidePopovers();
      this.where.focus();
    } else if (!this.full.hidden) {
      this.hidePopovers();
      this.caption.focus();
    } else if (this.appearance?.open) {
      this.hidePopovers();
      this.appearance.button.focus();
    }
  }

  update(view: PanelView): void {
    this.view = view;
    // Where the step is, without the action: the live region says that one.
    this.timeline.setStep(view.step, view.valueText.replace(view.caption.spoken, () => view.caption.place), view.playing);
    this.turns.setStep(view.step);
    this.appearance?.setStep(view.step);
    const narrow = view.mode === 'narrow';
    const where = view.mode === 'wide' ? view.where : view.whereShort;
    if (this.whereText.textContent !== where) this.whereText.textContent = where;
    if (this.wherePhase.textContent !== view.whereShort) this.wherePhase.textContent = view.whereShort;
    this.where.classList.toggle('hp-where--opponent', view.whereShort !== where);
    // A compact line may be visually hidden. Keep the full turn and phase available to screen readers.
    const label = `${view.where} — ${this.t.t('Player.Control.Turns')}`;
    if (this.where.getAttribute('aria-label') !== label) this.where.setAttribute('aria-label', label);
    this.where.title = `${view.where} — ${this.t.t('Player.Control.TurnsTip')}`;
    const tiny = view.whereTiny ?? view.whereShort;
    if (this.whereTiny.textContent !== tiny) this.whereTiny.textContent = tiny;
    const action = narrow ? view.caption.actionNarrow : view.caption.action;
    if (this.caption.textContent !== action) {
      this.caption.textContent = action;
      this.full.textContent = action;
      this.checkCaption();
    }
    this.caption.title = view.caption.actionNarrow;
    this.position.textContent = narrow ? view.caption.positionShort : view.caption.stepPosition;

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
    const [soundTip, soundGlyph]: [TextKey, string] = view.muted
      ? ['Player.Control.SoundTip', mdiVolumeOff] : ['Player.Control.MuteTip', mdiVolumeHigh];
    this.soundButton.setAttribute('aria-pressed', String(!view.muted));
    this.soundButton.title = this.t.t(soundTip);
    if (soundGlyph !== this.soundIcon) {
      this.soundIcon = soundGlyph;
      this.soundButton.querySelector('path')?.setAttribute('d', soundGlyph);
    }
    const level = String(view.muted ? 0 : view.volume);
    if (this.volume.value !== level) this.volume.value = level;
    this.volume.style.setProperty('--hp-level', `${Number(level) * 100}%`);
    this.volume.setAttribute('aria-valuetext', `${Math.round((view.muted ? 0 : view.volume) * 100)}%`);
    if (view.fullscreen !== this.fullscreenOn) {
      this.fullscreenOn = view.fullscreen;
      const [name, tip, glyph]: [TextKey, TextKey, string] = view.fullscreen
        ? ['Player.Control.FullscreenExit', 'Player.Control.FullscreenExitTip', mdiFullscreenExit]
        : ['Player.Control.Fullscreen', 'Player.Control.FullscreenTip', mdiFullscreen];
      this.fullscreenButton.setAttribute('aria-label', this.t.t(name));
      this.fullscreenButton.title = this.t.t(tip);
      this.fullscreenButton.querySelector('path')?.setAttribute('d', glyph);
    }
  }

  dispose(): void {
    this.resized?.disconnect();
    if (this.captionFrame !== 0) this.doc.defaultView?.cancelAnimationFrame(this.captionFrame);
    this.doc.removeEventListener('pointerdown', this.onOutside, true);
  }

  private hidePopovers(): void {
    this.appearance?.show(false);
    this.help.hidden = true;
    this.helpButton.setAttribute('aria-expanded', 'false');
    this.turns.element.hidden = true;
    this.where.setAttribute('aria-expanded', 'false');
    this.full.hidden = true;
    if (this.caption.hasAttribute('role')) this.caption.setAttribute('aria-expanded', 'false');
  }

  private readonly onOutside = (e: PointerEvent): void => {
    const target = e.target as Node | null;
    if (!target) return;
    const inside = (popover: HTMLElement, opener: HTMLElement): boolean => popover.contains(target) || opener.contains(target);
    if ((this.appearance?.open && !inside(this.appearance.element, this.appearance.button))
      || (!this.help.hidden && !inside(this.help, this.helpButton))
      || (!this.full.hidden && !inside(this.full, this.caption))
      || (this.turnsOpen && !inside(this.turns.element, this.where))) this.hidePopovers();
  };

  /** The help under its head: the panel's buttons for a finger, the keys and the mouse otherwise; the timeline's legend. */
  private fillHelp(touch: boolean): void {
    const t = this.t;
    const line = (className: string, text: TextKey): HTMLElement => {
      const p = this.doc.createElement('p');
      p.className = `hp-popover__text ${className}`;
      p.textContent = t.t(text);
      return p;
    };
    this.helpTitle.textContent = t.t(touch ? 'Player.Help.TitleTouch' : 'Player.Help.Title');
    this.help.classList.toggle('hp-help--touch', touch);
    const close = this.textButton('hp-button hp-help__close', t.t('Player.Help.Close'), () => { this.closePopover(); });
    while (this.help.childElementCount > 1) this.help.lastElementChild?.remove();
    if (touch) this.help.append(this.buttonsList(), line('hp-help__legend', 'Player.Help.TimelineTouch'), close);
    else this.help.append(this.keysList(), line('hp-help__legend', 'Player.Help.Timeline'), line('hp-help__preview', 'Player.Help.Preview'), close);
  }

  /** The panel's buttons as a list: the glyphs as they are on the panel, what they do. */
  private buttonsList(): HTMLElement {
    const list = this.doc.createElement('dl');
    list.className = 'hp-keys hp-keys--buttons';
    for (const [buttons, text] of TOUCH_HELP) {
      if (text === 'Player.Help.Fullscreen' && !this.canFullscreen) continue;
      const row = this.doc.createElement('div');
      row.className = 'hp-keys__row';
      const glyphs = this.doc.createElement('dt');
      for (const [glyph, name] of buttons) {
        const one = this.doc.createElement('span');
        one.className = 'hp-keys__glyph';
        one.setAttribute('role', 'img');
        one.setAttribute('aria-label', this.t.t(name));
        one.append(glyph === '' ? this.t.t('Player.Control.SpeedValue', 1) : icon(this.doc, glyph, 22));
        glyphs.append(one);
      }
      const what = this.doc.createElement('dd');
      what.textContent = this.t.t(text);
      row.append(glyphs, what);
      list.append(row);
    }

    return list;
  }

  /** The shortcuts as a list of keys: `<kbd>` caps, what each does. */
  private keysList(): HTMLElement {
    const list = this.doc.createElement('dl');
    list.className = 'hp-keys';
    for (const [chords, text] of HELP) {
      const row = this.doc.createElement('div');
      row.className = 'hp-keys__row';
      const keys = this.doc.createElement('dt');
      chords.forEach((chord, i) => {
        if (i > 0) keys.append(' ');
        // A chord never breaks across lines.
        const together = this.doc.createElement('span');
        together.className = 'hp-chord';
        chord.forEach((key, j) => {
          if (j > 0) together.append('+');
          const cap = this.doc.createElement('kbd');
          cap.textContent = key === 'Space' ? this.t.t('Player.Key.Space') : key;
          together.append(cap);
        });
        keys.append(together);
      });
      const what = this.doc.createElement('dd');
      what.textContent = this.t.t(text);
      row.append(keys, what);
      list.append(row);
    }

    return list;
  }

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

/** Puts `children` first in `parent`, in this order; one already in its place is not touched. */
function order(parent: HTMLElement, children: readonly HTMLElement[]): void {
  children.forEach((child, i) => {
    const there = parent.children[i];
    if (there !== child) parent.insertBefore(child, there ?? null);
  });
}

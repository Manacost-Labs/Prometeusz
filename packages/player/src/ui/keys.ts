// The keyboard of the player (AC12, design.md §П2): one key, one command, the same as the buttons.

export type Command = 'toggle' | 'back' | 'forward' | 'segment-back' | 'segment-forward' | 'first' | 'last' | 'faster'
  | 'slower' | 'close-help';

export interface KeyInput {
  key: string;
  code?: string;
  ctrlKey: boolean;
  altKey: boolean;
  metaKey: boolean;
}

/**
 * The command of a key, or null for a key the player leaves alone: anything with Alt or Meta, and Ctrl with anything
 * but ←/→ (browser and system shortcuts stay theirs).
 */
export function commandOf(e: KeyInput): Command | null {
  if (e.altKey || e.metaKey) return null;
  if (e.ctrlKey) {
    if (e.key === 'ArrowLeft') return 'segment-back';
    if (e.key === 'ArrowRight') return 'segment-forward';
    return null;
  }

  // Numpad + and − give key '+' and '-' with NumLock on; their codes keep them when it is off.
  if (e.code === 'NumpadAdd') return 'faster';
  if (e.code === 'NumpadSubtract') return 'slower';
  switch (e.key) {
    case ' ':
    case 'Spacebar': return 'toggle';
    case 'ArrowLeft': return 'back';
    case 'ArrowRight': return 'forward';
    case 'PageUp': return 'segment-back';
    case 'PageDown': return 'segment-forward';
    case 'Home': return 'first';
    case 'End': return 'last';
    case '+':
    case '=': return 'faster';
    case '-':
    case '_': return 'slower';
    case 'Escape': return 'close-help';
    default: return null;
  }
}

/** A field that takes typing: keys there are text, not commands. */
export function isTextField(target: unknown): boolean {
  if (typeof target !== 'object' || target === null) return false;
  const element = target as { tagName?: unknown; type?: unknown; isContentEditable?: unknown };
  if (element.isContentEditable === true) return true;
  switch (element.tagName) {
    case 'TEXTAREA':
    case 'SELECT': return true;
    case 'INPUT':
      return !['button', 'checkbox', 'radio', 'range', 'reset', 'submit', 'file', 'image', 'color']
        .includes(String(element.type).toLowerCase());
    default: return false;
  }
}

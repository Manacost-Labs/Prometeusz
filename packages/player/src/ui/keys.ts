// The keyboard of the player (AC12, design.md §П2): one key, one command, the same as the buttons.

export type Command = 'toggle' | 'back' | 'forward' | 'segment-back' | 'segment-forward' | 'turn-back' | 'turn-forward'
  | 'first' | 'last' | 'faster' | 'slower' | 'speed-1' | 'speed-2' | 'speed-4' | 'fullscreen' | 'help' | 'close-help';

export interface KeyInput {
  key: string;
  code?: string;
  ctrlKey: boolean;
  altKey: boolean;
  metaKey: boolean;
  shiftKey?: boolean;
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

  if (e.shiftKey === true) {
    if (e.key === 'ArrowLeft') return 'turn-back';
    if (e.key === 'ArrowRight') return 'turn-forward';
  }

  // Numpad + and − give key '+' and '-' with NumLock on; their codes keep them when it is off.
  if (e.code === 'NumpadAdd') return 'faster';
  if (e.code === 'NumpadSubtract') return 'slower';
  // ? on the US layout is Shift with the key of '/', which the Russian layout gives as ','.
  if (e.shiftKey === true && e.code === 'Slash') return 'help';
  switch (e.key) {
    case ' ':
    case 'Spacebar': return 'toggle';
    case 'ArrowLeft': return 'back';
    case 'ArrowRight': return 'forward';
    case 'ArrowUp': return 'turn-back';
    case 'ArrowDown': return 'turn-forward';
    case 'PageUp': return 'segment-back';
    case 'PageDown': return 'segment-forward';
    case 'Home': return 'first';
    case 'End': return 'last';
    case '+':
    case '=': return 'faster';
    case '-':
    case '_': return 'slower';
    case '1': return 'speed-1';
    case '2': return 'speed-2';
    case '4': return 'speed-4';
    // F on the Russian layout is А.
    case 'f':
    case 'F':
    case 'а':
    case 'А': return 'fullscreen';
    case '?': return 'help';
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

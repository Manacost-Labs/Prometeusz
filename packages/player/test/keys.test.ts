// AC12: a key gives the command its button gives (design.md §П2), and keys the player must leave alone stay alone.
import { describe, expect, it } from 'vitest';
import { commandOf, isTextField, type KeyInput } from '../src/ui/keys.ts';

const key = (k: string, more: Partial<KeyInput> = {}): KeyInput =>
  ({ key: k, ctrlKey: false, altKey: false, metaKey: false, ...more });

describe('each key gives one command', () => {
  it.each([
    [' ', 'toggle'],
    ['Spacebar', 'toggle'],
    ['ArrowLeft', 'back'],
    ['ArrowRight', 'forward'],
    ['PageUp', 'segment-back'],
    ['PageDown', 'segment-forward'],
    ['Home', 'first'],
    ['End', 'last'],
    ['+', 'faster'],
    ['=', 'faster'],
    ['-', 'slower'],
    ['_', 'slower'],
    ['Escape', 'close-help'],
    ['1', 'speed-1'],
    ['2', 'speed-2'],
    ['4', 'speed-4'],
    ['f', 'fullscreen'],
    ['F', 'fullscreen'],
    ['а', 'fullscreen'],
    ['?', 'help'],
  ])('%j → %s', (k, command) => {
    expect(commandOf(key(k))).toBe(command);
  });

  it('Ctrl+← and Ctrl+→ move by segment', () => {
    expect(commandOf(key('ArrowLeft', { ctrlKey: true }))).toBe('segment-back');
    expect(commandOf(key('ArrowRight', { ctrlKey: true }))).toBe('segment-forward');
  });

  it('Shift+← and Shift+→ move by turn; Shift leaves the other keys as they are', () => {
    expect(commandOf(key('ArrowLeft', { shiftKey: true }))).toBe('turn-back');
    expect(commandOf(key('ArrowRight', { shiftKey: true }))).toBe('turn-forward');
    expect(commandOf(key('+', { shiftKey: true }))).toBe('faster');
    expect(commandOf(key('F', { shiftKey: true }))).toBe('fullscreen');
    expect(commandOf(key('End', { shiftKey: true }))).toBe('last');
  });

  it('↑ and ↓ move by turn too', () => {
    expect(commandOf(key('ArrowUp'))).toBe('turn-back');
    expect(commandOf(key('ArrowDown'))).toBe('turn-forward');
  });

  it('? by its key on any layout: Shift with the key of / (the Russian layout gives ",")', () => {
    expect(commandOf(key(',', { shiftKey: true, code: 'Slash' }))).toBe('help');
    expect(commandOf(key('.', { code: 'Slash' }))).toBeNull();
  });

  it('3 and the digits after 4 are no speed', () => {
    for (const k of ['3', '5', '0']) expect(commandOf(key(k)), k).toBeNull();
  });

  it('numpad + and − change the speed with NumLock off too', () => {
    expect(commandOf(key('Add', { code: 'NumpadAdd' }))).toBe('faster');
    expect(commandOf(key('Subtract', { code: 'NumpadSubtract' }))).toBe('slower');
    expect(commandOf(key('+', { code: 'NumpadAdd' }))).toBe('faster');
  });
});

describe('keys the player leaves to the browser and the system', () => {
  it('anything with Alt or Meta', () => {
    expect(commandOf(key('ArrowLeft', { altKey: true }))).toBeNull();
    expect(commandOf(key(' ', { metaKey: true }))).toBeNull();
    expect(commandOf(key('ArrowRight', { ctrlKey: true, altKey: true }))).toBeNull();
  });

  it('Ctrl with anything but ←/→', () => {
    for (const k of [' ', 'Home', 'End', '+', '-', '=', 'PageUp', 'r', 'f', '1', '?']) {
      expect(commandOf(key(k, { ctrlKey: true })), k).toBeNull();
    }
  });

  it('keys without a command', () => {
    for (const k of ['Enter', 'Backspace', 'Tab', 'a', 'F5']) {
      expect(commandOf(key(k)), k).toBeNull();
    }
  });
});

describe('typing fields keep their keys', () => {
  it.each([
    [{ tagName: 'INPUT', type: 'text' }, true],
    [{ tagName: 'INPUT', type: 'search' }, true],
    [{ tagName: 'INPUT', type: 'number' }, true],
    [{ tagName: 'TEXTAREA' }, true],
    [{ tagName: 'SELECT' }, true],
    [{ tagName: 'DIV', isContentEditable: true }, true],
    [{ tagName: 'INPUT', type: 'file' }, false],
    [{ tagName: 'INPUT', type: 'checkbox' }, false],
    [{ tagName: 'BUTTON' }, false],
    [{ tagName: 'DIV' }, false],
    [null, false],
  ])('%j → %s', (target, typing) => {
    expect(isTextField(target)).toBe(typing);
  });
});

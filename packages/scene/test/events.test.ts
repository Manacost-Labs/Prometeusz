import { describe, expect, it, vi } from 'vitest';
import { SceneEvents } from '../src/events.ts';

const microtask = (): Promise<void> => Promise.resolve();

describe('scene events: a pack-error before the first subscriber (review m14)', () => {
  it('goes to the first pack-error subscriber once, after a microtask; the second does not get it', async () => {
    const events = new SceneEvents();
    events.emit('pack-error', 'x');
    const first = vi.fn();
    const second = vi.fn();
    events.on('pack-error', first);
    events.on('pack-error', second);
    expect(first).not.toHaveBeenCalled();
    await microtask();
    expect(first).toHaveBeenCalledTimes(1);
    expect(first).toHaveBeenCalledWith('x');
    expect(second).not.toHaveBeenCalled();
  });

  it('is kept only when nobody listens, and only the first one; other events are not kept', async () => {
    const events = new SceneEvents();
    const heard = vi.fn();
    const off = events.on('pack-error', heard);
    events.emit('pack-error', 'a');
    expect(heard).toHaveBeenCalledWith('a');
    off();
    events.emit('pack-error', 'b');
    events.emit('pack-error', 'c');
    events.emit('missing-art', 'BG_1');
    const late = vi.fn();
    const art = vi.fn();
    events.on('missing-art', art);
    events.on('pack-error', late);
    await microtask();
    expect(late.mock.calls).toEqual([['b']]);
    expect(art).not.toHaveBeenCalled();
  });

  it('a subscriber gone before the microtask does not get it; clear() forgets it', async () => {
    const events = new SceneEvents();
    events.emit('pack-error', 'x');
    const gone = vi.fn();
    events.on('pack-error', gone)();
    await microtask();
    expect(gone).not.toHaveBeenCalled();
    events.emit('pack-error', 'y');
    events.clear();
    const after = vi.fn();
    events.on('pack-error', after);
    await microtask();
    expect(after).not.toHaveBeenCalled();
  });
});

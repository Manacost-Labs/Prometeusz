import { describe, expect, it, vi } from 'vitest';
import { supportsWebGL2 } from '../src/scene.ts';

describe('WebGL 2 preflight', () => {
  function documentWith(getContext: (name: string) => unknown): Document {
    return { createElement: () => ({ getContext }) } as unknown as Document;
  }

  it('rejects WebGL 1 alone without allocating it', () => {
    const context = vi.fn((name: string) => name === 'webgl' ? {} : null);
    expect(supportsWebGL2(documentWith(context))).toBe(false);
    expect(context.mock.calls).toEqual([['webgl2']]);
  });

  it('releases a single probe per document and retries temporary failures', () => {
    const loseContext = vi.fn();
    const context = vi.fn().mockReturnValueOnce(null).mockReturnValue({ getExtension: () => ({ loseContext }) });
    const doc = documentWith(context);
    expect(supportsWebGL2(doc)).toBe(false);
    expect(supportsWebGL2(doc)).toBe(true);
    expect(supportsWebGL2(doc)).toBe(true);
    expect(context).toHaveBeenCalledTimes(2);
    expect(loseContext).toHaveBeenCalledTimes(1);
    expect(supportsWebGL2(documentWith(context))).toBe(true);
    expect(loseContext).toHaveBeenCalledTimes(2);
  });

  it('handles a browser that blocks context creation', () => {
    expect(supportsWebGL2(documentWith(() => { throw new Error('blocked'); }))).toBe(false);
  });
});

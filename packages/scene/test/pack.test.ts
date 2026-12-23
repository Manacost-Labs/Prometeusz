import { describe, expect, it } from 'vitest';
import { inPack, PackError, readPack, wordsUrl } from '../src/pack.ts';
import { meshGeometry } from '../src/render/buffers.ts';
import { sectionKit, type SecScene } from '../src/render/section.ts';

const BASE = 'http://localhost/replay-assets/b/';
const PAGE = 'http://localhost/';

describe('every file of the manifest lies inside the pack (review m2)', () => {
  it('a plain path resolves under the pack', () => {
    expect(inPack('ui/gold.png', BASE)).toBe(`${BASE}ui/gold.png`);
    expect(inPack('scene/a/../b.json', BASE)).toBe(`${BASE}scene/b.json`);
  });

  it('no way out: parent folders, root paths, other hosts, backslashes, encoded dots and separators', () => {
    for (const file of [
      '../secret.png', 'ui/../../secret.png', '/abs.png', 'https://example.org/x.png', '//example.org/x.png',
      'ui\\..\\..\\x.png', '%2e%2e/x.png', 'ui%2F..%2F..%2Fx.png', 'ui%5c.cache%5cx', 'javascript:alert(1)',
    ]) {
      expect(() => inPack(file, BASE), file).toThrow(PackError);
    }
  });

  it('readPack refuses a manifest pointing out of the pack', () => {
    const bad: unknown[] = [
      { images: { 'gold.coin': { file: '../../gold.png' } } },
      { scene: { file: '../scene.json' } },
      { scene: { file: 'scene/scene.json', fsm: { file: 'https://example.org/fsm.json' } } },
      { cards: '../../cards.json' },
      { art: { pattern: 'https://example.org/{cardId}.webp' } },
      { art: { pattern: 'art/fixed.webp' } },
      { fonts: { numbers: { file: '/fonts/n.fnt', page: { file: 'fonts/n.png' } } } },
      { renders: { pattern: 'https://example.org/{lang}/{cardId}.webp' } },
      { renders: { pattern: '../renders/{lang}/{cardId}.webp' } },
      { renders: { pattern: 'renders/ru/{cardId}.webp' } },
    ];
    for (const manifest of bad) expect(() => readPack(BASE, manifest, PAGE), JSON.stringify(manifest)).toThrow(PackError);
    expect(() => readPack(BASE, { images: { 'gold.coin': { file: 'ui/gold.png' } }, cards: 'cards.json' }, PAGE)).not.toThrow();
  });

  it('readPack reads a language\'s own digits atlas (the ruRU client draws stats in another font)', () => {
    const fonts = {
      numbers: { file: 'fonts/numbers.fnt', page: { file: 'fonts/numbers.png' } },
      'numbers.ru': { file: 'fonts/numbers.ru.fnt', page: { file: 'fonts/numbers.ru.png' }, lang: 'ru' },
    };
    const pack = readPack(BASE, { fonts }, PAGE);
    expect(pack.numbers?.fnt).toBe(`${BASE}fonts/numbers.fnt`);
    expect(pack.numbersByLang.ru?.png).toBe(`${BASE}fonts/numbers.ru.png`);
    expect(pack.numbersByLang.en).toBeUndefined();
    expect(pack.numbers?.outline).toBeUndefined();
    const apart = (o: object) => readPack(BASE, { fonts: { numbers: { ...fonts.numbers, outline: o } } }, PAGE).numbers;
    const outline = { file: 'fonts/numbers.outline.fnt', page: { file: 'fonts/numbers.outline.png' }, spread: 9 };
    expect(apart(outline)?.outline).toEqual({ fnt: `${BASE}fonts/numbers.outline.fnt`, png: `${BASE}fonts/numbers.outline.png`, spread: 9 });
    // Without what it needs the older atlas is drawn.
    for (const o of [{ ...outline, spread: 0 }, { spread: 9 }]) expect(apart(o)).toEqual({ fnt: `${BASE}fonts/numbers.fnt`, png: `${BASE}fonts/numbers.png` });
    expect(() => readPack(BASE, { fonts: { 'numbers.ru': { file: '../n.fnt', page: { file: 'n.png' } } } }, PAGE)).toThrow(PackError);
  });

  it('readPack reads the hand cards\' words (P2w): pattern and each type\'s layout, a broken one left out', () => {
    const kind = {
      name: { shape: [0, 0, 400, 60], fill: [0, 60, 400, 60], box: [1.9, 0.3], colour: [1, 1, 1, 1], outline: [0, 0, 0, 1] },
      text: { shape: [0, 120, 380, 190], box: [1.95, 0.87], colour: [0.12, 0.09, 0.06, 1] },
      size: [400, 310],
    };
    const words = { pattern: 'standard/words/{lang}/{cardId}.webp', layout: { ru: { MINION: kind, SPELL: { ...kind, size: [100, 100] } } } };
    const pack = readPack(BASE, { standard: { words } }, PAGE);
    expect(pack.words?.layout.ru?.MINION?.text.shape).toEqual([0, 120, 380, 190]);
    expect(pack.words?.layout.ru?.SPELL).toBeUndefined();
    expect(pack.words?.layout.en).toBeUndefined();
    const w = pack.words ?? { pattern: '', layout: {} };
    expect(wordsUrl(w, pack.base, 'CS2_029', 'ru')).toBe(`${BASE}standard/words/ru/CS2_029.webp`);
    expect(wordsUrl(w, pack.base, '../x', 'ru')).toBeNull();
    expect(readPack(BASE, {}, PAGE).words).toBeNull();
    expect(() => readPack(BASE, { standard: { words: { pattern: '../w/{lang}/{cardId}.webp' } } }, PAGE)).toThrow(PackError);
    expect(() => readPack(BASE, { standard: { words: { pattern: 'w/{cardId}.webp' } } }, PAGE)).toThrow(PackError);
  });

  it('readPack reads the renders section: pattern and the cards each language lacks (P2c)', () => {
    const pack = readPack(BASE, { renders: { pattern: 'renders/{lang}/{cardId}.webp', missing: { ru: ['BG_A', 3], en: [] }, cdnPlaceholder: ['BG_A', null] } }, PAGE);
    expect(pack.renders?.pattern).toBe('renders/{lang}/{cardId}.webp');
    expect([...(pack.renders?.missing.ru ?? [])]).toEqual(['BG_A']);
    expect(pack.renders?.missing.en.size).toBe(0);
    expect([...(pack.renders?.cdnPlaceholder ?? [])]).toEqual(['BG_A']);
    expect(readPack(BASE, {}, PAGE).renders).toBeNull();
  });

  it('the scene section cannot send the loader out of the pack', async () => {
    const scene: SecScene = {
      boards: { tavern: { transforms: [], nodes: [{ path: 'm', mesh: 'tri', materials: [], transform: 0, visible: true }] } as never, combat: { transforms: [], nodes: [] } as never },
      actors: {}, spells: {},
      meshes: [{ id: 'tri', vcount: 3, sub: [[36, 3]], pos: [0, 3], file: '../../outside.bin' }],
      materials: [], textures: [],
    } as unknown as SecScene;
    const asked: string[] = [];
    await expect(sectionKit(scene, null, BASE, (url) => { asked.push(url); return Promise.resolve(new ArrayBuffer(48)); })).rejects.toBeInstanceOf(PackError);
    expect(asked).toEqual([]);
  });
});

describe('mesh bytes are checked before a geometry is made (review m3)', () => {
  const buffer = (): ArrayBuffer => {
    const buf = new ArrayBuffer(48);
    new Float32Array(buf, 0, 9).set([0, 0, 0, 1, 0, 0, 0, 0, 1]);
    new Uint32Array(buf, 36, 3).set([0, 1, 2]);
    return buf;
  };
  const mesh = { id: 'tri', vcount: 3, sub: [[36, 3]] as [number, number][], pos: [0, 3] as [number, number] };

  it('a whole mesh reads', () => {
    expect(meshGeometry(mesh, buffer()).getIndex()?.count).toBe(3);
  });

  it('ranges past the buffer, wrong widths and indices past the vertices fail', () => {
    expect(() => meshGeometry({ ...mesh, vcount: 5 }, buffer())).toThrow(PackError);
    expect(() => meshGeometry({ ...mesh, sub: [[36, 4]] }, buffer())).toThrow(PackError);
    expect(() => meshGeometry({ ...mesh, sub: [[38, 2]] }, buffer())).toThrow(PackError);
    expect(() => meshGeometry({ ...mesh, pos: [0, 2] }, buffer())).toThrow(/components/);
    expect(() => meshGeometry({ ...mesh, uv0: [40, 2] }, buffer())).toThrow(PackError);
    const far = buffer();
    new Uint32Array(far, 36, 3).set([0, 1, 7]);
    expect(() => meshGeometry(mesh, far)).toThrow(/index 7 past 3/);
  });
});

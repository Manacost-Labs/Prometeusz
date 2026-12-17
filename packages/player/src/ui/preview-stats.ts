import { formatStat, RENDER_GEMS, type BmFont, type CardStats, type RenderGem, type StatArt } from '../scene/index.ts';

// A buffed or damaged minion's preview (owner 17.12: "когда у заклинаний повышаются характеристики"): the render prints
// the card's base stats, so the pack's gems with the live numbers are laid over the printed ones, as the game's card
// shows them. Only over a render of the HearthstoneJSON `bgs` shape (512 x 776, the pack's): the CDN's and the
// Manacost API's renders have their gems elsewhere, and are shown as they are.

/** Tints of the scene's stat digits (`PALETTE.statBuffed`, `statDamaged`). */
const TINT: Readonly<Record<CardStats['attackTone'], string | null>> = { plain: null, buffed: '#38f424', damaged: '#ff5a4c' };
/** Widest a number may be, px of the render: about two printed digits (the scene's `HAND_GEM_FIT`). */
const FIT = 82;

/** A picture of the `bgs` renders' proportions (512 x 776, within 1.5 %): the gems are where `RENDER_GEMS` says. */
export function hasRenderGems(width: number, height: number): boolean {
  const [w, h] = RENDER_GEMS.size;
  return width > 0 && height > 0 && Math.abs(height / width / (h / w) - 1) < 0.015;
}

/** What is laid over the render: a gem and its number for each stat not as printed. */
export function statMarks(stats: CardStats, lang: 'ru' | 'en'): { gem: 'attack' | 'health'; at: RenderGem; text: string; tint: string; digit: number }[] {
  const look = stats.golden ? RENDER_GEMS.golden : RENDER_GEMS.plain;
  const marks: { gem: 'attack' | 'health'; at: RenderGem; text: string; tint: string; digit: number }[] = [];
  const attack = TINT[stats.attackTone];
  const health = TINT[stats.healthTone];
  if (attack) marks.push({ gem: 'attack', at: look.attack, text: formatStat(stats.attack, lang), tint: attack, digit: look.digit });
  if (health) marks.push({ gem: 'health', at: look.health, text: formatStat(stats.health, lang), tint: health, digit: look.digit });
  return marks;
}

/** The ink box of `text` in the atlas's pixels: its glyphs, their left edges from the pen's start, the ink's extent. */
function layout(font: BmFont, text: string): { glyphs: { g: NonNullable<ReturnType<BmFont['glyphs']['get']>>; x: number }[]; left: number; right: number; top: number; bottom: number } {
  const glyphs: { g: NonNullable<ReturnType<BmFont['glyphs']['get']>>; x: number }[] = [];
  let pen = 0;
  let left = Infinity;
  let right = -Infinity;
  let top = Infinity;
  let bottom = -Infinity;
  for (const ch of text) {
    const g = font.glyphs.get(ch);
    if (!g) continue;
    glyphs.push({ g, x: pen + g.xo });
    left = Math.min(left, pen + g.xo);
    right = Math.max(right, pen + g.xo + g.w);
    top = Math.min(top, g.yo);
    bottom = Math.max(bottom, g.yo + g.h);
    pen += g.adv;
  }
  return { glyphs, left, right, top, bottom };
}

/**
 * Paints the marks on `canvas`, sized as the render (`RENDER_GEMS.size`): each gem picture, then its number in the
 * scene's digits, tinted, centred on the printed number's place. A gem picture that is not there leaves its number out.
 */
export function paintStats(canvas: HTMLCanvasElement, marks: ReturnType<typeof statMarks>, art: StatArt,
  gems: { attack: CanvasImageSource | null; health: CanvasImageSource | null }): void {
  const [w, h] = RENDER_GEMS.size;
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext('2d');
  if (!g) return;
  g.clearRect(0, 0, w, h);
  const { font, image } = art.digits;
  for (const m of marks) {
    const gem = gems[m.gem];
    if (!gem) continue;
    g.drawImage(gem, m.at.x - m.at.w / 2, m.at.y - m.at.h / 2, m.at.w, m.at.h);
    const ink = layout(font, m.text);
    if (ink.glyphs.length === 0) continue;
    const em = font.size && font.size > 0 ? font.size : font.lineHeight;
    // A digit as tall as the printed one (the atlas's "5" is 51 px of its 64 px em), narrowed to FIT.
    const k = Math.min((m.digit * 64) / 51 / em, FIT / (ink.right - ink.left));
    const iw = Math.ceil((ink.right - ink.left) * k);
    const ih = Math.ceil((ink.bottom - ink.top) * k);
    if (iw <= 0 || ih <= 0) continue;
    // The glyphs once (two glyphs drawn with `destination-in` would each clear the other), then tinted: the atlas is
    // white with a dark outline, multiplied by the tint with its alpha kept (the scene's shader does t.rgb * color).
    const glyphs = document.createElement('canvas');
    glyphs.width = iw;
    glyphs.height = ih;
    const gg = glyphs.getContext('2d');
    const word = document.createElement('canvas');
    word.width = iw;
    word.height = ih;
    const wg = word.getContext('2d');
    if (!gg || !wg) continue;
    for (const { g: gl, x } of ink.glyphs) {
      gg.drawImage(image, gl.x, gl.y, gl.w, gl.h, (x - ink.left) * k, (gl.yo - ink.top) * k, gl.w * k, gl.h * k);
    }
    wg.drawImage(glyphs, 0, 0);
    wg.globalCompositeOperation = 'multiply';
    wg.fillStyle = m.tint;
    wg.fillRect(0, 0, iw, ih);
    wg.globalCompositeOperation = 'destination-in';
    wg.drawImage(glyphs, 0, 0);
    g.drawImage(word, m.at.nx - iw / 2, m.at.ny - ih / 2);
  }
}

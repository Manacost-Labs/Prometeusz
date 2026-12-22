// Our step marks and the Duos partner mark (design.md §П3) drawn with Canvas 2D in frame pixels. Rings follow each
// object's outline on screen (the footprint `cardAt` uses); icons are Material Design Icons paths.
import { outline } from '../hit.ts';
import type { Mark } from '../marks.ts';
import type { Obj, SceneState } from '../model.ts';
import { ICONS, PALETTE } from '../palette.ts';

export interface Frame { w: number; h: number }

/** The center and radii of an object's outline in frame pixels. */
function oval(o: Obj, f: Frame): { cx: number; cy: number; rx: number; ry: number; top: number; left: number } {
  const [l, t, r, b] = outline(o, f.w, f.h);
  return { cx: (l + r) / 2, cy: (t + b) / 2, rx: (r - l) / 2, ry: (b - t) / 2, top: t, left: l };
}

/** A 24x24 icon path centered at (x, y), `size` px. */
function icon(g: CanvasRenderingContext2D, path: (d: string) => Path2D, d: string, x: number, y: number, size: number): void {
  g.save();
  g.translate(x - size / 2, y - size / 2);
  g.scale(size / 24, size / 24);
  g.fill(path(d));
  g.restore();
}

function disc(g: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  g.fillStyle = PALETTE.shade;
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.fill();
}

/** The partner mark: a disc with a ring and the two-people glyph at the top left of each partner card, the word above the first one. */
export function drawPartners(
  g: CanvasRenderingContext2D, cards: readonly Obj[], f: Frame, word: string, path: (d: string) => Path2D,
): void {
  const k = f.h / 900;
  let first: ReturnType<typeof oval> | null = null;
  for (const o of cards) {
    const e = oval(o, f);
    if (!first || e.left < first.left) first = e;
    const x = e.left + 12 * k;
    const y = e.top + 12 * k;
    disc(g, x, y, 12 * k);
    g.lineWidth = 2 * k;
    g.strokeStyle = PALETTE.partner;
    g.stroke();
    g.fillStyle = PALETTE.sceneText;
    icon(g, path, ICONS.accountMultiple, x, y, 16 * k);
  }
  if (!first) return;
  g.font = `600 ${Math.round(12 * k)}px system-ui, "Segoe UI", Roboto, Arial, sans-serif`;
  const w = g.measureText(word).width + 16 * k;
  // Above the partner card, from its left edge: on it, not on our neighbour (QA Q5).
  const lx = first.left;
  const ly = first.top - 28 * k;
  g.fillStyle = PALETTE.shade;
  g.fillRect(lx, ly, w, 24 * k);
  g.fillStyle = PALETTE.sceneText;
  g.textAlign = 'left';
  g.textBaseline = 'middle';
  g.fillText(word, lx + 8 * k, ly + 12 * k);
}

/** The damage plate's own colours: white on it is 8.1:1, and the light rim parts it from any art, a red one too. */
const PLATE = { fill: '#a01212', rim: '#ffe2c4', text: '#ffffff' } as const;

/**
 * The damage dealt to a card: white digits on a red plate with a light rim, in the upper half of the card, over its
 * portrait and clear of the stats. Its size is the card's, not the frame's, so a phone's small table keeps it readable;
 * a long number narrows to the card and never reaches a neighbour.
 */
function damage(g: CanvasRenderingContext2D, e: ReturnType<typeof oval>, text: string): void {
  const font = (px: number): string => `800 ${Math.round(px)}px system-ui, "Segoe UI", Roboto, Arial, sans-serif`;
  const most = Math.min(e.rx * 0.8, e.ry * 0.62);
  const room = e.rx * 2.05;
  g.font = font(most);
  const size = Math.min(most, (most * (room - most * 0.5)) / (g.measureText(text).width || 1));
  g.font = font(size);
  const w = Math.max(g.measureText(text).width + size * 0.5, size * 1.24);
  const r = size * 0.62;
  const y = e.cy - e.ry * 0.16;
  g.beginPath();
  g.arc(e.cx - w / 2 + r, y, r, Math.PI / 2, Math.PI * 1.5);
  g.arc(e.cx + w / 2 - r, y, r, Math.PI * 1.5, Math.PI / 2);
  g.closePath();
  g.fillStyle = PLATE.fill;
  g.fill();
  g.lineWidth = Math.max(1.5, size * 0.09);
  g.strokeStyle = PLATE.rim;
  g.stroke();
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = PLATE.text;
  g.fillText(text, e.cx, y + size * 0.04);
}

/** The step's marks at `alpha`: arrow, rings, the sword and crosshairs icons, damage badges. */
export function drawStepMarks(
  g: CanvasRenderingContext2D, list: readonly Mark[], alpha: number, state: SceneState, f: Frame, path: (d: string) => Path2D,
): void {
  const k = f.h / 900;
  const of = (key: string): ReturnType<typeof oval> | null => {
    const o = state.objects[key];
    return o ? oval(o, f) : null;
  };
  g.globalAlpha = alpha;
  g.lineCap = 'round';
  for (const m of list) {
    if (m.kind !== 'arrow') continue;
    const a = of(m.from);
    const b = of(m.to);
    if (!a || !b) continue;
    const dx = b.cx - a.cx;
    const dy = b.cy - a.cy;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len;
    const uy = dy / len;
    const ra = Math.min(a.rx, a.ry);
    const rb = Math.min(b.rx, b.ry) + 6 * k;
    const x0 = a.cx + ux * ra, y0 = a.cy + uy * ra, x1 = b.cx - ux * rb, y1 = b.cy - uy * rb;
    g.strokeStyle = m.attack ? PALETTE.target : PALETTE.acting;
    g.fillStyle = g.strokeStyle;
    g.shadowColor = PALETTE.shade;
    g.shadowBlur = 6 * k;
    g.lineWidth = 6 * k;
    g.setLineDash(m.attack ? [] : [14 * k, 10 * k]);
    g.beginPath();
    g.moveTo(x0, y0);
    g.lineTo(x1 - ux * 12 * k, y1 - uy * 12 * k);
    g.stroke();
    g.setLineDash([]);
    g.beginPath();
    g.moveTo(x1, y1);
    g.lineTo(x1 - ux * 20 * k - uy * 12 * k, y1 - uy * 20 * k + ux * 12 * k);
    g.lineTo(x1 - ux * 20 * k + uy * 12 * k, y1 - uy * 20 * k - ux * 12 * k);
    g.closePath();
    g.fill();
    g.shadowBlur = 0;
  }
  const attack = list.some((m) => m.kind === 'target' && m.attack);
  for (const m of list) {
    if (m.kind === 'actor' || m.kind === 'target') {
      const e = of(m.key);
      if (!e) continue;
      const hit = m.kind === 'target' && m.attack;
      g.lineWidth = 4 * k;
      g.strokeStyle = hit ? PALETTE.target : PALETTE.acting;
      g.setLineDash(m.kind === 'target' && !m.attack ? [10 * k, 8 * k] : []);
      g.beginPath();
      g.ellipse(e.cx, e.cy, e.rx + 3 * k, e.ry + 3 * k, 0, 0, Math.PI * 2);
      g.stroke();
      g.setLineDash([]);
      // In an attack: crosshairs on the defender, a sword on the attacker, at the top of the outline.
      if (attack) {
        disc(g, e.cx, e.top, 17 * k);
        g.fillStyle = hit ? PALETTE.target : PALETTE.acting;
        icon(g, path, hit ? ICONS.crosshairs : ICONS.sword, e.cx, e.top, 28 * k);
      }
    } else if (m.kind === 'damage') {
      const e = of(m.key);
      if (!e) continue;
      damage(g, e, `−${m.value}`);
    }
  }
  g.globalAlpha = 1;
}

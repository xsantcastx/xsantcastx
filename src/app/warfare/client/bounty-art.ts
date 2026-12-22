/**
 * bounty-art.ts — how a bounty looks: the wanted poster (one drawing, used on Haven's board and in the Locker) and
 * the marks on the map. The poster is the Forge's own layout (scripts/warfare-forge/textures/wanted_placeholder.jpg)
 * on the Locker's war paper, with the soldier's own face in the frame.
 */
import { paperUrl } from './grime';
import type { Wanted } from './bounty-view';

export const POSTER_W = 384, POSTER_H = 510;
const INK = '#241811', SERIF = 'Georgia, "Times New Roman", serif';

let paper: Promise<HTMLImageElement> | null = null;
const loadPaper = () => (paper ??= new Promise((done, fail) => {
  const img = new Image();
  img.onload = () => done(img);
  img.onerror = fail;
  img.src = paperUrl();
}));

type Say = (key: string, vars?: Record<string, string | number>) => string;

/** One line of capitals, as wide as it may be. */
function line(g: CanvasRenderingContext2D, s: string, y: number, size: number, max: number, color = INK): void {
  do g.font = `900 ${size}px ${SERIF}`; while (g.measureText(s).width > max && --size > 10);
  g.fillStyle = color;
  g.fillText(s, POSTER_W / 2, y);
}

/** Draw the poster of `who`; `face` is their mugshot (scene3d.ts), or null while their model loads. */
export async function drawPoster(cv: HTMLCanvasElement, who: Wanted, face: HTMLCanvasElement | null, t: Say): Promise<void> {
  const sheet = await loadPaper();
  cv.width = POSTER_W; cv.height = POSTER_H;
  const g = cv.getContext('2d')!;
  g.drawImage(sheet, 0, 0, POSTER_W, POSTER_H);
  g.textAlign = 'center'; g.textBaseline = 'alphabetic';
  line(g, t('warfare.bounty.poster.wanted'), 88, 84, POSTER_W - 36);
  line(g, who.name.toUpperCase(), 128, 34, POSTER_W - 60);
  g.fillStyle = INK; g.fillRect(72, 142, 240, 240);
  g.fillStyle = '#8f7a56'; g.fillRect(80, 150, 224, 224);
  if (face) {
    g.save();
    g.globalCompositeOperation = 'multiply';
    g.drawImage(face, 80, 150, 224, 224);
    g.restore();
  }
  line(g, t('warfare.bounty.poster.reward'), 418, 28, POSTER_W - 60);
  line(g, t('warfare.shop.price', { n: who.pay.toLocaleString() }).toUpperCase(), 464, 42, POSTER_W - 44);
  g.fillRect(46, 480, POSTER_W - 92, 3);
  if (who.gun) stamp(g, t('warfare.paper.wanted').toUpperCase());
  // Old edges.
  const v = g.createRadialGradient(POSTER_W / 2, POSTER_H / 2, 170, POSTER_W / 2, POSTER_H / 2, 330);
  v.addColorStop(0, 'rgba(70,44,18,0)'); v.addColorStop(1, 'rgba(60,34,14,0.55)');
  g.fillStyle = v; g.fillRect(0, 0, POSTER_W, POSTER_H);
}

/** The red rubber stamp of the Most Wanted, across a corner of the picture. */
function stamp(g: CanvasRenderingContext2D, s: string): void {
  g.save();
  g.globalCompositeOperation = 'multiply';
  g.translate(POSTER_W / 2 + 34, 344); g.rotate(-0.22);
  g.font = '900 34px "Courier New", monospace';
  const w = Math.min(300, g.measureText(s).width) + 26;
  g.strokeStyle = g.fillStyle = 'rgba(176,24,18,0.92)';
  g.lineWidth = 5; g.strokeRect(-w / 2, -28, w, 52);
  g.lineWidth = 1.5; g.strokeRect(-w / 2 + 7, -21, w - 14, 38);
  g.fillText(s, 0, 9, 300);
  g.restore();
}

/** A colour of its own for every kind of mark, shared by the map, the arrow and the name tag. */
export const MARK_COLOR = { gun: '232, 62, 44', poster: '236, 150, 70', head: '240, 206, 110' } as const;
export type MarkKind = keyof typeof MARK_COLOR;
export interface MapMark { x: number; y: number; kind: MarkKind; pay: number; /** The one you are hunting, or carrying to. */ on: boolean }

/** A mark at (x, y) on a map: a skull for the Most Wanted, a poster for a price, a sack for a head on its way. Dearer is bigger. */
export function drawMark(g: CanvasRenderingContext2D, x: number, y: number, m: MapMark): void {
  const r = 5 + Math.min(4, Math.log10(Math.max(1, m.pay / 100)) * 3);
  g.save();
  g.translate(x, y);
  g.lineJoin = 'round';
  g.fillStyle = `rgb(${MARK_COLOR[m.kind]})`; g.strokeStyle = '#000'; g.lineWidth = 2.5;
  if (m.on) {
    g.save();
    g.strokeStyle = '#fff'; g.lineWidth = 1.5;
    g.beginPath(); g.arc(0, 0, r + 5, 0, Math.PI * 2); g.stroke();
    g.restore();
  }
  if (m.kind === 'gun') skull(g, r);
  else if (m.kind === 'poster') {
    g.beginPath(); g.rect(-r * 0.75, -r, r * 1.5, r * 2); g.stroke(); g.fill();
    g.fillStyle = '#1c0f08';
    g.fillRect(-r * 0.4, -r * 0.7, r * 0.8, r * 0.75);
    g.fillRect(-r * 0.5, r * 0.35, r, r * 0.25);
  } else {
    g.beginPath();
    g.moveTo(-r * 0.35, -r); g.lineTo(r * 0.35, -r); g.lineTo(r * 0.2, -r * 0.45);
    g.quadraticCurveTo(r * 1.25, r * 0.2, r * 0.6, r); g.lineTo(-r * 0.6, r); g.quadraticCurveTo(-r * 1.25, r * 0.2, -r * 0.2, -r * 0.45);
    g.closePath(); g.stroke(); g.fill();
    g.fillStyle = '#7a120c'; g.beginPath(); g.arc(0, r * 0.45, r * 0.42, 0, Math.PI * 2); g.fill();
  }
  g.restore();
}

function skull(g: CanvasRenderingContext2D, r: number): void {
  g.beginPath();
  g.arc(0, -r * 0.2, r * 0.9, Math.PI * 0.85, Math.PI * 0.15);
  g.lineTo(r * 0.5, r * 0.45); g.lineTo(r * 0.5, r); g.lineTo(-r * 0.5, r); g.lineTo(-r * 0.5, r * 0.45);
  g.closePath(); g.stroke(); g.fill();
  g.fillStyle = '#160605';
  for (const k of [-1, 1]) { g.beginPath(); g.arc(k * r * 0.36, -r * 0.1, r * 0.25, 0, Math.PI * 2); g.fill(); }
  g.fillRect(-r * 0.08, r * 0.5, r * 0.16, r * 0.5);
}

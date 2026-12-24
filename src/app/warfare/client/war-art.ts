/**
 * war-art.ts — how the war for the city looks on paper and cloth: a banner (one drawing, on the poles, the map and in
 * the Locker), the flags on the map, and the sheet on Haven's wall with today's best.
 */
import { type FameView } from '../sim/fame';
import type { Champion } from '../sim/season';
import { ownsPoint } from './war-view';
import { bannerDef, TERRITORIES } from '../sim/territory';
import type { Hold } from '../sim/battle';
import type { BattlePlan, Side } from '../sim/battle-map';
import { MAP_PX } from '../sim/rules';
import type { World } from '../sim/world';
import { paperUrl } from './grime';
import { BANNER_MARKS } from './icons';

type Say = (key: string, vars?: Record<string, string | number>) => string;

/** Yours and your party's, an enemy's, and nobody's: the same three everywhere. */
export const SIDE_COLOR = { mine: '#5fd4c4', foe: '#d8452f', none: '#9a8c78' } as const;

/** A hanging war banner filling the box: cloth with a swallow tail, a stitched edge, its mark, and wear. */
export function drawBanner(g: CanvasRenderingContext2D, id: string, x: number, y: number, w: number, h: number): void {
  const b = bannerDef(id), tail = h * 0.16;
  const cloth = new Path2D();
  cloth.moveTo(x, y); cloth.lineTo(x + w, y); cloth.lineTo(x + w, y + h); cloth.lineTo(x + w / 2, y + h - tail); cloth.lineTo(x, y + h); cloth.closePath();
  g.save();
  g.fillStyle = b.cloth; g.fill(cloth);
  g.clip(cloth);
  // Folds: soft light and dark down the cloth.
  const fold = g.createLinearGradient(x, 0, x + w, 0);
  [0.28, -0.12, 0.22, -0.14, 0.3].forEach((v, i) => fold.addColorStop(i / 4, v > 0 ? `rgba(0,0,0,${v})` : `rgba(255,240,210,${-v})`));
  g.fillStyle = fold; g.fillRect(x, y, w, h);
  g.strokeStyle = b.mark; g.globalAlpha = 0.75; g.lineWidth = Math.max(1, w * 0.045);
  const e = w * 0.075;
  g.beginPath(); g.moveTo(x + e, y); g.lineTo(x + e, y + h - e * 1.6); g.lineTo(x + w / 2, y + h - tail - e * 1.2); g.lineTo(x + w - e, y + h - e * 1.6); g.lineTo(x + w - e, y); g.stroke();
  g.globalAlpha = 1;
  const s = w * 0.66;
  g.translate(x + (w - s) / 2, y + (h - tail - s) / 2);
  g.scale(s / 24, s / 24);
  g.fillStyle = b.mark; g.fill(new Path2D(BANNER_MARKS[b.id]));
  g.restore();
}

/** The Locker's picture of a banner. */
export function paintBanner(cv: HTMLCanvasElement, id: string): void {
  cv.width = 88; cv.height = 128;
  drawBanner(cv.getContext('2d')!, id, 4, 2, 80, 124);
}

/** Every point on the round map: its banner in a ring of whose it is, bare when nobody's. */
export function drawPoints(g: CanvasRenderingContext2D, world: World, me: string, k: number): void {
  world.territory.holds.forEach((h, i) => {
    const d = TERRITORIES[i], x = d.x * k, y = d.y * k, side = !h.by ? 'none' : ownsPoint(world, i, me) ? 'mine' : 'foe';
    const r = Math.max(8, MAP_PX * k * 0.036);
    g.fillStyle = 'rgba(8,6,5,0.8)'; g.strokeStyle = SIDE_COLOR[side]; g.lineWidth = 2;
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); g.stroke();
    if (h.by) drawBanner(g, h.banner, x - r * 0.48, y - r * 0.7, r * 0.96, r * 1.45);
  });
}

/** The sides' colours on the round map, and an open street's. */
const BASE_INK: Readonly<Record<Side, string>> = { humans: '#7fb2ff', hive: '#d257e8', robots: '#9aa3a0' };

/** Under everything on a zone battle's round map: the three homes, the zones between them and the streets that join them. */
export function drawBattle(g: CanvasRenderingContext2D, { zones, bases, round }: BattlePlan, k: number, size: number, holds?: readonly Hold[]): void {
  const wash = () => g.fillRect(round.x * k - size / 2, round.y * k - size / 2, size, size);
  g.fillStyle = '#17130f'; wash();
  const at = new Map<string, { x: number; y: number }>([...zones.map(z => [z.id, z] as const), ...bases.map(b => [b.side, b] as const)]);
  for (const b of bases) {
    const glow = g.createRadialGradient(b.x * k, b.y * k, 0, b.x * k, b.y * k, size * 0.42);
    glow.addColorStop(0, BASE_INK[b.side] + '55'); glow.addColorStop(1, BASE_INK[b.side] + '00');
    g.fillStyle = glow; wash();
  }
  g.strokeStyle = 'rgba(176,138,74,0.4)'; g.lineWidth = 1.5;
  for (const from of [...zones, ...bases]) for (const to of from.links) { const b = at.get(to)!; g.beginPath(); g.moveTo(from.x * k, from.y * k); g.lineTo(b.x * k, b.y * k); g.stroke(); }
  const disc = (x: number, y: number, r: number, ink: string) => { g.fillStyle = 'rgba(8,6,5,0.8)'; g.strokeStyle = ink; g.lineWidth = 2; g.beginPath(); g.arc(x * k, y * k, Math.max(4, r * k), 0, Math.PI * 2); g.fill(); g.stroke(); };
  for (const z of zones) {
    const h = holds?.find(q => q.id === z.id), blink = h?.by && performance.now() % 700 < 350;
    disc(z.x, z.y, z.radius * 1.5, h?.owner ? BASE_INK[h.owner] : '#b08a4a');
    const ink = blink ? h!.by : h?.owner;
    if (ink) { g.fillStyle = BASE_INK[ink] + 'cc'; g.beginPath(); g.arc(z.x * k, z.y * k, Math.max(4, z.radius * 1.5 * k) - 1, 0, Math.PI * 2); g.fill(); }
  }
  for (const b of bases) { disc(b.x, b.y, b.radius, BASE_INK[b.side]); g.fillStyle = BASE_INK[b.side]; g.beginPath(); g.arc(b.x * k, b.y * k, Math.max(2, b.radius * k * 0.4), 0, Math.PI * 2); g.fill(); }
}

export const SHEET_W = 640, SHEET_H = 480;
const INK = '#241811', FACE = 'Cinzel, Georgia, "Times New Roman", serif', BODY = 'Alegreya, Georgia, "Times New Roman", serif';

let paper: Promise<HTMLImageElement> | null = null;
const loadPaper = () => (paper ??= new Promise((done, fail) => {
  const img = new Image();
  img.onload = () => done(img);
  img.onerror = fail;
  img.src = paperUrl();
}));

/** The brass plate on the statue's plinth: the last season's champion, or that nobody has been one yet. */
export function drawPlate(cv: HTMLCanvasElement, c: Champion | undefined, t: Say): void {
  const g = cv.getContext('2d')!, W = cv.width, H = cv.height;
  const brass = g.createLinearGradient(0, 0, 0, H);
  brass.addColorStop(0, '#a88544'); brass.addColorStop(0.5, '#7d5f2a'); brass.addColorStop(1, '#5b431b');
  g.fillStyle = brass; g.fillRect(0, 0, W, H);
  g.strokeStyle = '#2a1d0a'; g.lineWidth = 6; g.strokeRect(9, 9, W - 18, H - 18);
  g.fillStyle = '#1c1206'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = `800 ${c ? 38 : 54}px ${FACE}`;
  g.fillText(c ? t('warfare.season.plate', { n: c.n }) : t('warfare.season.noChampion'), W / 2, c ? 50 : H / 2, W - 50);
  if (c) { g.font = `900 62px ${FACE}`; g.fillText(c.top[0].name, W / 2, 108, W - 50); }
}

/** The sheet on Haven's wall: today's first five, big enough to read from the fire. */
export async function drawLeaders(cv: HTMLCanvasElement, v: FameView, t: Say): Promise<void> {
  const sheet = await loadPaper();
  const g = cv.getContext('2d')!;
  g.drawImage(sheet, 0, 0, SHEET_W, SHEET_H);
  g.fillStyle = INK; g.textBaseline = 'alphabetic';
  g.textAlign = 'center';
  g.font = `900 62px ${FACE}`;
  g.fillText(t('warfare.fame.sheet').toUpperCase(), SHEET_W / 2, 84, SHEET_W - 60);
  g.fillRect(40, 104, SHEET_W - 80, 4);
  v.top.slice(0, 5).forEach(([place, , name, kills], i) => {
    const y = 168 + i * 66;
    g.font = `800 46px ${BODY}`;
    g.textAlign = 'left'; g.fillText(`${place}`, 48, y); g.fillText(name, 104, y, 390);
    g.textAlign = 'right'; g.fillText(kills.toLocaleString(), SHEET_W - 48, y);
  });
  if (!v.top.length) { g.font = `700 40px ${BODY}`; g.fillText(t('warfare.fame.nobody'), SHEET_W / 2, 250, SHEET_W - 80); }
}

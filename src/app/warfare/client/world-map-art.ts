/**
 * world-map-art.ts — the ground of the World page (world-map.component.ts), in ink on war paper: Ashfall's streets round
 * Haven, the raid district's wall east, the fence the dead come to south, the trenches north, open land and your palisade
 * west. It is drawn round the places' cards, wherever the screen's shape has put them.
 */
import { rng } from '../sim/map';
import type { Place } from '../sim/places';

export interface Box { x: number; y: number; w: number; h: number }
export type Spots = Readonly<Record<Place | 'ashfall', Box>>;

const INK = '58,38,20', RED = '150,28,16';

export function paintWorld(cv: HTMLCanvasElement, w: number, h: number, at: Spots, to: Place | null): void {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
  const g = cv.getContext('2d')!, r = rng(7), mid = (b: Box) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });
  const line = (pts: readonly (readonly [number, number])[], color: string, width: number, dash: number[] = []) => {
    g.strokeStyle = color; g.lineWidth = width; g.setLineDash(dash); g.beginPath();
    pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke(); g.setLineDash([]);
  };
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.lineJoin = 'round'; g.lineCap = 'round';
  const { base, raid, battle, siege, war } = at;
  // The town: between the four roads' ends.
  const L = base.x + base.w * 0.82, R = raid.x + raid.w * 0.12, T = battle.y + battle.h * 0.8, B = siege.y + siege.h * 0.2;
  const c = mid(war);

  // West, open land: hills, pines, and the palisade round your base.
  for (let i = 0; i < w / 14; i++) {
    const x = r() * L * 0.95, y = r() * h, s = 7 + r() * 8;
    if (r() < 0.4) { g.strokeStyle = `rgba(${INK},0.4)`; g.lineWidth = 1.2; g.beginPath(); g.arc(x, y, s, Math.PI * 1.1, Math.PI * 1.9); g.stroke(); continue; }
    g.fillStyle = `rgba(${INK},0.32)`; g.beginPath(); g.moveTo(x, y - s); g.lineTo(x + s * 0.45, y); g.lineTo(x - s * 0.45, y); g.closePath(); g.fill();
  }
  const pale = { x: base.x - 6, y: base.y - 6, w: base.w + 12, h: base.h + 12 };
  for (let x = pale.x; x <= pale.x + pale.w; x += 7) for (const y of [pale.y, pale.y + pale.h]) line([[x, y - 4], [x, y + 4]], `rgba(${INK},0.7)`, 3);
  for (let y = pale.y; y <= pale.y + pale.h; y += 7) for (const x of [pale.x, pale.x + pale.w]) line([[x, y - 3], [x, y + 3]], `rgba(${INK},0.7)`, 3);

  // North, the front: churned earth, shell holes and two lines of trench.
  const mud = g.createLinearGradient(0, 0, 0, T);
  mud.addColorStop(0, `rgba(${INK},0.3)`); mud.addColorStop(1, `rgba(${INK},0)`);
  g.fillStyle = mud; g.fillRect(0, 0, w, T);
  for (let i = 0; i < w / 22; i++) {
    const x = r() * w, y = r() * T, s = 3 + r() * 6;
    g.fillStyle = `rgba(${INK},0.3)`; g.beginPath(); g.ellipse(x, y, s, s * 0.5, 0, 0, Math.PI * 2); g.fill();
  }
  for (const y of [T * 0.38, T * 0.8]) {
    const zig: [number, number][] = [];
    for (let x = -10, i = 0; x < w + 20; x += 16, i++) zig.push([x, y + (i % 4 < 2 ? 0 : 7)]);
    line(zig, `rgba(${INK},0.6)`, 4); line(zig, 'rgba(214,190,142,0.7)', 1.2, [5, 4]);
  }

  // Ashfall: its blocks, more of them broken the further out they stand.
  const step = Math.max(17, Math.min(26, w / 34));
  for (let y = T + 6; y < B - step * 0.6; y += step) for (let x = L + 4; x < R - step * 0.6; x += step) {
    const far = Math.hypot((x - c.x) / (R - L), (y - c.y) / (B - T)) * 2, s = step * 0.7;
    if (r() < far * 0.25) continue;
    g.fillStyle = `rgba(${INK},${0.55 - far * 0.12})`;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + s, y);
    if (r() < 0.45) { g.lineTo(x + s, y + s * 0.4); g.lineTo(x + s * 0.55, y + s * 0.6); } else g.lineTo(x + s, y + s);
    g.lineTo(x + s * (0.3 + r() * 0.4), y + s); g.lineTo(x, y + s); g.closePath(); g.fill();
  }

  // South: night over the fields, and the fence they come to.
  const night = g.createLinearGradient(0, B - 10, 0, h);
  night.addColorStop(0, 'rgba(20,24,30,0)'); night.addColorStop(1, 'rgba(20,24,30,0.7)');
  g.fillStyle = night; g.fillRect(0, B - 10, w, h - B + 10);
  for (let i = 0; i < w / 30; i++) {
    const x = r() * w, y = B + 14 + r() * (h - B - 16), s = 4 + r() * 3;
    g.fillStyle = `rgba(${INK},0.75)`; g.beginPath(); g.arc(x, y - s, s * 0.6, Math.PI, 0); g.lineTo(x + s * 0.6, y); g.lineTo(x - s * 0.6, y); g.closePath(); g.fill();
  }
  for (const y of [B - 5, B + 1]) line([[0, y], [w, y]], `rgba(${INK},0.75)`, 1.2);
  for (let x = 5; x < w; x += 13) line([[x, B - 11], [x, B + 5]], `rgba(${INK},0.9)`, 2.6);

  // East: the wall right round the district, with its towers.
  const wall = { x: raid.x - 9, y: Math.max(4, raid.y - 11), r: w - 4, b: Math.min(h - 4, raid.y + raid.h + 11) };
  g.fillStyle = `rgba(${RED},0.1)`; g.fillRect(wall.x, wall.y, wall.r - wall.x, wall.b - wall.y);
  const ring: [number, number][] = [[wall.x, wall.y], [wall.r, wall.y], [wall.r, wall.b], [wall.x, wall.b], [wall.x, wall.y]];
  line(ring, `rgba(${INK},0.9)`, 7); line(ring, 'rgba(196,170,120,0.8)', 2, [6, 5]);
  for (const [x, y] of ring) { g.fillStyle = `rgb(${INK})`; g.fillRect(x - 6, y - 6, 12, 12); }

  // The four roads out of Haven; the one you are following in red.
  for (const [id, box] of [['battle', battle], ['raid', raid], ['siege', siege], ['base', base]] as const) {
    const p = mid(box), on = id === to, road: [number, number][] = [[c.x, c.y], [(c.x * 2 + p.x) / 3 + (id === 'battle' ? 8 : id === 'siege' ? -8 : 0), (c.y * 2 + p.y) / 3], [p.x, p.y]];
    line(road, 'rgba(208,184,136,0.95)', 11); line(road, `rgba(${on ? RED : INK},${on ? 1 : 0.7})`, on ? 4 : 2, on ? [9, 7] : [6, 6]);
  }
}

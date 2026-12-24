/**
 * light-map.ts: every lamp, fire and sign in Ashfall, baked once into a map of the city seen from above.
 *
 * A picture with two hundred real lights in it would cost two hundred lights in every pixel. Lights that never move do
 * not need that: seen from above the whole city is flat, so their light can be worked out once, walls and all, and every
 * surface then reads it with two texture samples. The second map holds the direction the light comes from (as a baked
 * directional lightmap does), so cobbles still catch it on one side and wet stone still glints.
 */
import { DataTexture, DataUtils, HalfFloatType, LinearFilter, RGBAFormat } from 'three';
import { Tile, tileAt, type WarMap } from '../../sim/map';

/** Map pixels per tile. */
const PER = 6;
const RAYS = 256;

export interface Glow {
  /** Tiles; `h` is how high it hangs. */
  x: number; y: number; h: number;
  /** 0xrrggbb, brightness, and how far it reaches (tiles). */
  color: number; power: number; reach: number;
  /** Fire flickers and burns by day; a lamp is steady and goes out with the dawn. */
  fire?: boolean;
}

export interface LightMap { color: DataTexture; dir: DataTexture }

/** Where walls stand, `PER` a tile: as thin as they are drawn, so both faces of one get their own light. */
function plan(map: WarMap): Uint8Array {
  const n = map.size, w = n * PER, solid = new Uint8Array(w * w);
  const wall = (x: number, y: number) => { const t = tileAt(map, x, y); return t === Tile.Wall || t === Tile.Window || t === Tile.Door; };
  const mid = PER / 2;
  for (let ty = 0; ty < n; ty++) for (let tx = 0; tx < n; tx++) {
    if (tileAt(map, tx, ty) !== Tile.Wall) continue;
    const e = wall(tx + 1, ty), q = wall(tx - 1, ty), s = wall(tx, ty + 1), u = wall(tx, ty - 1);
    for (let py = 0; py < PER; py++) for (let px = 0; px < PER; px++) {
      const cx = Math.abs(px + 0.5 - mid) <= 1, cy = Math.abs(py + 0.5 - mid) <= 1;
      if ((cx && cy) || (cy && ((e && px >= mid) || (q && px < mid))) || (cx && ((s && py >= mid) || (u && py < mid)))) solid[(ty * PER + py) * w + tx * PER + px] = 1;
    }
  }
  return solid;
}

const linear = (v: number) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };

export function bakeLight(map: WarMap, glows: readonly Glow[]): LightMap {
  const w = map.size * PER, solid = plan(map);
  const rgb = new Float32Array(w * w * 4), dir = new Float32Array(w * w * 4); // rgb + the lamps' share; direction + weight
  const far = new Float32Array(RAYS);
  for (const g of glows) {
    const cx = g.x * PER, cy = g.y * PER, reach = g.reach * PER, h = g.h * PER;
    // How far each ray gets (and a little into the wall that stops it, so its foot is lit).
    for (let i = 0; i < RAYS; i++) {
      const dx = Math.cos((i / RAYS) * Math.PI * 2), dy = Math.sin((i / RAYS) * Math.PI * 2);
      let d = 0;
      // A lamp hung on a wall starts outside it.
      for (; d < reach; d += 0.7) { const x = Math.floor(cx + dx * d), y = Math.floor(cy + dy * d); if (x < 0 || y < 0 || x >= w || y >= w || (d > 2 && solid[y * w + x])) break; }
      far[i] = d + 0.8;
    }
    const col = [linear(g.color >> 16), linear((g.color >> 8) & 255), linear(g.color & 255)];
    const lum = 0.3 * col[0] + 0.59 * col[1] + 0.11 * col[2];
    for (let y = Math.max(0, Math.floor(cy - reach)); y < Math.min(w, cy + reach); y++) for (let x = Math.max(0, Math.floor(cx - reach)); x < Math.min(w, cx + reach); x++) {
      const dx = x + 0.5 - cx, dy = y + 0.5 - cy, d = Math.hypot(dx, dy);
      if (d >= reach) continue;
      const turn = ((Math.atan2(dy, dx) / (Math.PI * 2) + 1) % 1) * RAYS, a = Math.floor(turn), f = turn - a;
      const edge = far[a % RAYS] * (1 - f) + far[(a + 1) % RAYS] * f;
      const seen = Math.min(1, Math.max(0, (edge - d) / 1.6 + 0.5));
      if (!seen) continue;
      const q = d / reach, win = (1 - q * q) ** 2, r3 = Math.hypot(d, h), k = (g.power * seen * win) / (1 + (d / (PER * 1.6)) ** 2);
      const i = (y * w + x) * 4;
      rgb[i] += col[0] * k; rgb[i + 1] += col[1] * k; rgb[i + 2] += col[2] * k;
      const weight = lum * k;
      if (!g.fire) rgb[i + 3] += weight;
      dir[i] -= (dx / r3) * weight; dir[i + 1] += (h / r3) * weight; dir[i + 2] -= (dy / r3) * weight; dir[i + 3] += weight;
    }
  }
  // Corners darken where walls close round them: how much wall stands near, widened out from the plan.
  const shade = new Float32Array(w * w);
  for (let i = 0; i < shade.length; i++) shade[i] = solid[i];
  for (const r of [2, 3]) { spread(shade, w, r, 1); spread(shade, w, r, w); }
  const half = new Uint16Array(w * w * 4), bytes = new Uint8Array(w * w * 4);
  for (let i = 0; i < w * w * 4; i += 4) {
    const s = dir[i + 3] || 1, soft = 1 / (1 + s / 11); // where lamps crowd together it levels off, never white
    for (let k = 0; k < 3; k++) { half[i + k] = DataUtils.toHalfFloat(rgb[i + k] * soft); bytes[i + k] = Math.round((dir[i + 3] ? dir[i + k] / s : k === 1 ? 1 : 0) * 127 + 128); }
    half[i + 3] = DataUtils.toHalfFloat(rgb[i + 3] / s);
    bytes[i + 3] = Math.round(255 * Math.min(1, shade[i / 4] * 1.9));
  }
  const tex = (t: DataTexture) => { t.minFilter = t.magFilter = LinearFilter; t.needsUpdate = true; return t; };
  return { color: tex(new DataTexture(half, w, w, RGBAFormat, HalfFloatType)), dir: tex(new DataTexture(bytes, w, w)) };
}

/** A box blur of radius r along rows (step 1) or columns (step w). */
function spread(a: Float32Array, w: number, r: number, step: number): void {
  const line = new Float32Array(w), other = step === 1 ? w : 1;
  for (let j = 0; j < w; j++) {
    const from = j * other;
    for (let i = 0; i < w; i++) line[i] = a[from + i * step];
    let sum = 0;
    for (let i = -r; i <= r; i++) sum += line[Math.max(0, i)];
    for (let i = 0; i < w; i++) {
      a[from + i * step] = sum / (2 * r + 1);
      sum += line[Math.min(w - 1, i + r + 1)] - line[Math.max(0, i - r)];
    }
  }
}

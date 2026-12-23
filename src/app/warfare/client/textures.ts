/**
 * textures.ts — Warfare's surfaces, painted in code: cobbles, cracked flagstone, broken planks, ash
 * and dirt, rubble, brick and mortar, and the decals laid over them (blood, puddles, scorch, ash).
 * Dark gothic ruined city (owner, 2026-12-18: a Diablo 2 Resurrected kind of look, our own art).
 * Nothing here is imported or copied; every texture is a small seeded painting.
 *
 * Ground textures are seamless and cover FLOOR_SPAN tiles each, sampled in world space by the
 * renderer, so there is no per-tile seam; large-scale tone variation comes from vertex colours there.
 */
import { CanvasTexture, LinearMipmapLinearFilter, RepeatWrapping, SRGBColorSpace, type Texture } from 'three';
import { Tile } from '../sim/map';

/** Tiles covered by one repeat of a ground texture. */
export const FLOOR_SPAN = 4;
const FS = 512;

type G = CanvasRenderingContext2D;
type R = () => number;

function rand(seed: number): R {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function paint(seed: number, size: number, draw: (g: G, r: R, size: number) => void, repeat = true): Texture {
  const c = document.createElement('canvas');
  c.width = size; c.height = size;
  draw(c.getContext('2d')!, rand(seed), size);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = RepeatWrapping;
  t.minFilter = LinearMipmapLinearFilter;
  t.anisotropy = 4;
  return t;
}

const sd = (r: R) => Math.floor(r() * 4294967296);
const pick = <T>(r: R, a: T[]): T => a[Math.floor(r() * a.length)];

/** Draw `fn` at (x, y) and again across any edge it overlaps, so the texture tiles seamlessly. */
function wrap(size: number, x: number, y: number, reach: number, fn: (x: number, y: number) => void): void {
  for (const ox of [-size, 0, size]) for (const oy of [-size, 0, size]) {
    const px = x + ox, py = y + oy;
    if (px + reach < 0 || py + reach < 0 || px - reach > size || py - reach > size) continue;
    fn(px, py);
  }
}

/** Soft painted blotches: the low-frequency tone that makes a surface look hand-painted. */
function blotches(g: G, r: R, size: number, colors: string[], n: number, rMin: number, rMax: number): void {
  for (let i = 0; i < n; i++) {
    const rad = rMin + r() * (rMax - rMin);
    const col = pick(r, colors);
    wrap(size, r() * size, r() * size, rad, (x, y) => {
      const gr = g.createRadialGradient(x, y, 0, x, y, rad);
      gr.addColorStop(0, col);
      gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr;
      g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    });
  }
}

function speckle(g: G, r: R, size: number, colors: string[], n: number, max = 2.5): void {
  for (let i = 0; i < n; i++) {
    g.fillStyle = pick(r, colors);
    const s = 0.8 + r() * max;
    g.fillRect(r() * size, r() * size, s, s);
  }
}

/** A crack: a jittery dark line with a faint lit lip on one side. */
function crack(g: G, r: R, size: number, x: number, y: number, len: number, width = 1.4): void {
  const pts: [number, number][] = [[x, y]];
  let a = r() * Math.PI * 2;
  for (let i = 0; i < len; i++) {
    a += (r() - 0.5) * 1.1;
    const [px, py] = pts[pts.length - 1];
    pts.push([px + Math.cos(a) * 6, py + Math.sin(a) * 6]);
    if (r() < 0.12) crack(g, r, size, px, py, Math.floor(len / 3), width * 0.6); // branch
  }
  wrap(size, 0, 0, size, (ox, oy) => {
    const line = (dx: number, dy: number, style: string, w: number) => {
      g.strokeStyle = style; g.lineWidth = w; g.lineJoin = 'round'; g.lineCap = 'round';
      g.beginPath();
      pts.forEach(([px, py], i) => (i ? g.lineTo(px + ox + dx, py + oy + dy) : g.moveTo(px + ox + dx, py + oy + dy)));
      g.stroke();
    };
    line(1, 1, 'rgba(255,240,210,0.06)', width);
    line(0, 0, 'rgba(5,3,2,0.75)', width);
  });
}

/** An irregular rounded stone (cobble or rubble chunk) with a painted bevel: lit top-left, dark bottom-right. */
function stone(g: G, seed: number, x: number, y: number, rx: number, ry: number, tone: string, rot = 0, square = 2): void {
  const r = rand(seed);
  const pts: [number, number][] = [];
  const n = square > 2 ? 12 : 7 + Math.floor(r() * 3);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + rot;
    const k = 0.84 + r() * 0.2;
    const c = Math.cos(a), sn = Math.sin(a);
    const q = Math.pow(Math.pow(Math.abs(c), square) + Math.pow(Math.abs(sn), square), -1 / square); // squircle: 2 round, 4+ boxy
    pts.push([c * q * rx * k, sn * q * ry * k]);
  }
  const path = (dx: number, dy: number, s: number) => {
    g.beginPath();
    pts.forEach(([px, py], i) => (i ? g.lineTo(x + dx + px * s, y + dy + py * s) : g.moveTo(x + dx + px * s, y + dy + py * s)));
    g.closePath();
  };
  g.fillStyle = 'rgba(0,0,0,0.55)'; path(1.8, 2.2, 1); g.fill(); // cast shadow
  g.fillStyle = tone; path(0, 0, 1); g.fill();
  g.fillStyle = 'rgba(255,236,200,0.10)'; path(-rx * 0.18, -ry * 0.2, 0.7); g.fill(); // lit face
  g.fillStyle = 'rgba(0,0,0,0.18)'; path(rx * 0.2, ry * 0.22, 0.6); g.fill(); // shaded face
}

// ── Ground ───────────────────────────────────────────────────────────────────

function dirt(g: G, r: R, s: number): void {
  g.fillStyle = '#2a241d'; g.fillRect(0, 0, s, s);
  blotches(g, r, s, ['rgba(60,50,38,0.55)', 'rgba(20,16,12,0.6)', 'rgba(70,64,58,0.35)', 'rgba(48,40,30,0.5)'], 90, 20, 70);
  blotches(g, r, s, ['rgba(120,116,110,0.16)'], 18, 30, 80); // ash drift
  speckle(g, r, s, ['#3b3228', '#1a1510', '#4a4239', '#2f2820', '#5a5248'], 2600, 2.2);
  for (let i = 0; i < 55; i++) { // pebbles
    const k = sd(r), px = r() * s, py = r() * s, rx = 2 + r() * 3, ry = 1.6 + r() * 2.4, tone = pick(r, ['#4a4239', '#3d362e', '#57504a']);
    wrap(s, px, py, 6, (x, y) => stone(g, k, x, y, rx, ry, tone));
  }
  for (let i = 0; i < 40; i++) { // dead grass tufts
    const x = r() * s, y = r() * s;
    g.strokeStyle = pick(r, ['rgba(88,84,48,0.7)', 'rgba(64,62,36,0.7)', 'rgba(104,92,58,0.6)']); g.lineWidth = 1;
    for (let k = 0; k < 5; k++) { g.beginPath(); g.moveTo(x, y); g.lineTo(x + (r() - 0.5) * 8, y - 3 - r() * 6); g.stroke(); }
  }
  for (let i = 0; i < 4; i++) crack(g, r, s, r() * s, r() * s, 8 + Math.floor(r() * 8), 1.2);
}

function cobbles(g: G, r: R, s: number): void {
  g.fillStyle = '#17130f'; g.fillRect(0, 0, s, s);
  blotches(g, r, s, ['rgba(44,36,26,0.7)', 'rgba(10,8,6,0.6)'], 50, 10, 30); // mud in the joints
  // Setts laid in uneven courses: each course its own height, each stone its own width and tilt.
  let y = 0;
  while (y < s) {
    let ch = 26 + r() * 14;
    if (s - y - ch < 24) ch = s - y;
    let x = r() * 20;
    const x0 = x;
    while (x < x0 + s) {
      const w = Math.min(22 + r() * 22, x0 + s - x);
      if (r() > 0.03) { // now and then one is missing
        const tone = pick(r, ['#3d3a35', '#47423b', '#35312c', '#504a42', '#2f2c29', '#433c34', '#3a3530']);
        const k = sd(r), rot = (r() - 0.5) * 0.12, cx = x + w / 2, cy = y + ch / 2, rx = w * 0.46, ry = ch * 0.44;
        wrap(s, cx, cy, Math.max(w, ch), (px, py) => stone(g, k, px, py, rx, ry, tone, rot, 4));
      }
      x += w;
    }
    y += ch;
  }
  blotches(g, r, s, ['rgba(0,0,0,0.4)', 'rgba(30,24,18,0.45)', 'rgba(90,86,80,0.14)', 'rgba(60,40,20,0.25)'], 80, 25, 95); // grime and wear
  speckle(g, r, s, ['rgba(0,0,0,0.4)', 'rgba(255,240,220,0.05)'], 1600, 2);
  for (let i = 0; i < 8; i++) crack(g, r, s, r() * s, r() * s, 6 + Math.floor(r() * 10));
}

function flagstone(g: G, r: R, s: number): void {
  g.fillStyle = '#121010'; g.fillRect(0, 0, s, s);
  const rowH = s / 6;
  for (let row = 0; row < 6; row++) {
    let x = r() * 40;
    const y0 = row * rowH;
    const start = x;
    while (x < start + s) {
      const w = 50 + r() * 60;
      const w2 = Math.min(w, start + s - x);
      const tone = pick(r, ['#4a4741', '#54504a', '#433f3a', '#5c5850', '#3c3934', '#4f4a42']);
      const chip = r() < 0.3, cw = 7 + r() * 8, ch = 6 + r() * 8;
      wrap(s, x + w2 / 2, y0 + rowH / 2, Math.max(w2, rowH), (cx, cy) => {
        const lx = cx - w2 / 2 + 2, ly = cy - rowH / 2 + 2, ww = w2 - 4, hh = rowH - 4;
        g.fillStyle = tone; g.fillRect(lx, ly, ww, hh);
        g.fillStyle = 'rgba(255,240,215,0.09)'; g.fillRect(lx, ly, ww, 2.5); g.fillRect(lx, ly, 2.5, hh); // lit edges
        g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(lx, ly + hh - 3, ww, 3); g.fillRect(lx + ww - 3, ly, 3, hh); // shaded edges
        if (chip) { g.fillStyle = '#121010'; g.beginPath(); g.moveTo(lx, ly); g.lineTo(lx + cw, ly); g.lineTo(lx, ly + ch); g.fill(); } // chipped corner
      });
      x += w2;
    }
  }
  blotches(g, r, s, ['rgba(0,0,0,0.4)', 'rgba(40,30,22,0.45)', 'rgba(120,115,105,0.12)', 'rgba(20,14,10,0.5)'], 90, 20, 85);
  speckle(g, r, s, ['rgba(0,0,0,0.35)', 'rgba(255,240,220,0.05)', 'rgba(70,60,48,0.5)'], 2200, 2.2);
  for (let i = 0; i < 12; i++) crack(g, r, s, r() * s, r() * s, 6 + Math.floor(r() * 14));
  for (let i = 0; i < 30; i++) { // moss in the joints
    const x = r() * s, y = Math.round(r() * 6) * rowH;
    g.fillStyle = pick(r, ['rgba(62,74,38,0.55)', 'rgba(48,60,30,0.55)']);
    g.fillRect(x, y - 2, 6 + r() * 14, 3 + r() * 2);
  }
}

function planks(g: G, r: R, s: number): void {
  g.fillStyle = '#0d0a08'; g.fillRect(0, 0, s, s);
  const h = s / 16;
  for (let row = 0; row < 16; row++) {
    let x = r() * 120;
    const start = x;
    while (x < start + s) {
      const w = 90 + r() * 120;
      const tone = pick(r, ['#3a2a1d', '#33251a', '#412f20', '#2d2117', '#463423']);
      const missing = r() < 0.06, k = sd(r);
      wrap(s, x + w / 2, row * h + h / 2, w, (cx, cy) => {
        const r = rand(k);
        const lx = cx - w / 2 + 1, ly = cy - h / 2 + 1;
        if (missing) return;
        g.fillStyle = tone; g.fillRect(lx, ly, w - 2, h - 2);
        g.strokeStyle = 'rgba(0,0,0,0.25)'; g.lineWidth = 1; // grain
        for (let k = 0; k < 3; k++) { const gy = ly + 3 + r() * (h - 8); g.beginPath(); g.moveTo(lx, gy); g.bezierCurveTo(lx + w * 0.3, gy + (r() - 0.5) * 4, lx + w * 0.6, gy + (r() - 0.5) * 4, lx + w - 2, gy); g.stroke(); }
        g.fillStyle = 'rgba(255,230,190,0.06)'; g.fillRect(lx, ly, w - 2, 1.5);
        g.fillStyle = '#16110c'; g.fillRect(lx + 4, cy - 1, 2, 2); g.fillRect(lx + w - 8, cy - 1, 2, 2); // nails
      });
      x += w;
    }
  }
  blotches(g, r, s, ['rgba(70,66,60,0.3)', 'rgba(0,0,0,0.45)', 'rgba(50,40,30,0.4)'], 70, 25, 90); // dust and soot
  speckle(g, r, s, ['rgba(0,0,0,0.3)', 'rgba(140,130,120,0.1)'], 1500, 2);
}

function rubble(g: G, r: R, s: number): void {
  dirt(g, r, s);
  blotches(g, r, s, ['rgba(0,0,0,0.4)'], 30, 20, 60);
  for (let i = 0; i < 170; i++) {
    const x = r() * s, y = r() * s, big = r() < 0.2;
    const rx = big ? 10 + r() * 12 : 3 + r() * 7, ry = rx * (0.5 + r() * 0.4);
    const tone = pick(r, ['#5a3a2c', '#6a4433', '#4d4740', '#5e5850', '#3d3832', '#71513f', '#6e6a62']);
    const k = sd(r), rot = r() * 3;
    wrap(s, x, y, rx, (px, py) => stone(g, k, px, py, rx, ry, tone, rot));
  }
  for (let i = 0; i < 8; i++) { // snapped rebar
    const x = r() * s, y = r() * s, a = r() * Math.PI;
    g.strokeStyle = 'rgba(70,40,25,0.9)'; g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * 18, y + Math.sin(a) * 18); g.stroke();
  }
  speckle(g, r, s, ['rgba(150,140,130,0.15)', 'rgba(0,0,0,0.3)'], 1200, 2);
}

/** Seamless ground textures by tile kind (walls and crates sit on interior planks). */
export function floorTextures(): Map<number, Texture> {
  const m = new Map<number, Texture>();
  m.set(Tile.Ground, paint(10, FS, dirt));
  m.set(Tile.Road, paint(20, FS, cobbles));
  m.set(Tile.Floor, paint(30, FS, planks));
  m.set(Tile.Plaza, paint(40, FS, flagstone));
  m.set(Tile.Rubble, paint(50, FS, rubble));
  m.set(Tile.Wall, m.get(Tile.Floor)!);
  m.set(Tile.Crate, m.get(Tile.Floor)!);
  m.set(Tile.Door, m.get(Tile.Floor)!);
  m.set(Tile.Window, m.get(Tile.Floor)!);
  m.set(Tile.Furniture, m.get(Tile.Floor)!);
  return m;
}

// ── Walls and props ──────────────────────────────────────────────────────────

/** Broken brick and mortar: soot rising from the foot, plaster patches, missing bricks, cracks. */
export function brickTexture(): Texture {
  return paint(70, 256, (g, r, s) => {
    g.fillStyle = '#1c1814'; g.fillRect(0, 0, s, s); // mortar
    speckle(g, r, s, ['#2a241e', '#151210'], 600, 2);
    const rows = 12, h = s / rows, bw = s / 4;
    for (let y = 0; y < rows; y++) {
      const off = (y % 2) * (bw / 2);
      for (let x = -1; x < 5; x++) {
        if (r() < 0.05) continue; // knocked out
        const tone = pick(r, ['#5a3e30', '#4e382c', '#64453a', '#46342a', '#563c2f', '#3f2f26']);
        const lx = x * bw + off + 1.5, ly = y * h + 1.5, w = bw - 3, hh = h - 3;
        g.fillStyle = tone; g.fillRect(lx, ly, w, hh);
        g.fillStyle = 'rgba(255,220,180,0.08)'; g.fillRect(lx, ly, w, 1.5);
        g.fillStyle = 'rgba(0,0,0,0.3)'; g.fillRect(lx, ly + hh - 2, w, 2);
        if (r() < 0.25) { g.fillStyle = 'rgba(0,0,0,0.45)'; g.fillRect(lx + r() * w * 0.7, ly, 3 + r() * 8, hh); } // chip
      }
    }
    blotches(g, r, s, ['rgba(150,140,120,0.35)', 'rgba(120,112,98,0.3)'], 6, 18, 40); // plaster left on
    blotches(g, r, s, ['rgba(0,0,0,0.35)', 'rgba(40,30,20,0.3)'], 40, 15, 50);
    blotches(g, r, s, ['rgba(54,70,34,0.4)'], 8, 8, 22); // moss
    for (let i = 0; i < 5; i++) crack(g, r, s, r() * s, r() * s, 10 + Math.floor(r() * 10), 1.6);
    // Soot and damp from the ground up.
    const soot = g.createLinearGradient(0, s, 0, s * 0.35);
    soot.addColorStop(0, 'rgba(6,4,3,0.85)');
    soot.addColorStop(1, 'rgba(6,4,3,0)');
    g.fillStyle = soot; g.fillRect(0, 0, s, s);
    // Fire-blackened streaks from the top.
    for (let i = 0; i < 6; i++) {
      const x = r() * s, w = 10 + r() * 30;
      const gr = g.createLinearGradient(0, 0, 0, s * (0.3 + r() * 0.4));
      gr.addColorStop(0, 'rgba(0,0,0,0.55)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr; g.fillRect(x, 0, w, s);
    }
  });
}

/** The broken tops of walls: jagged brick ends, ash and grit. */
export function stoneTopTexture(): Texture {
  return paint(71, 128, (g, r, s) => {
    g.fillStyle = '#2b241e'; g.fillRect(0, 0, s, s);
    for (let i = 0; i < 40; i++) stone(g, sd(r), r() * s, r() * s, 6 + r() * 10, 4 + r() * 6, pick(r, ['#5a3e30', '#4e382c', '#4a4540', '#3a332c']), r() * 3);
    blotches(g, r, s, ['rgba(130,125,118,0.25)', 'rgba(0,0,0,0.3)'], 14, 10, 30);
    speckle(g, r, s, ['rgba(0,0,0,0.4)', 'rgba(200,190,170,0.08)'], 500, 2);
  });
}

/** A military supply crate: weathered planks, iron corners, a stencilled mark. */
export function woodTexture(): Texture {
  return paint(80, 128, (g, r, s) => {
    g.fillStyle = '#211710'; g.fillRect(0, 0, s, s);
    for (let y = 0; y < s; y += 16) {
      g.fillStyle = pick(r, ['#4a3a24', '#52422a', '#413220', '#4d3b26']);
      g.fillRect(0, y + 1, s, 14);
      g.strokeStyle = 'rgba(0,0,0,0.3)'; g.lineWidth = 1;
      for (let k = 0; k < 2; k++) { const gy = y + 4 + r() * 8; g.beginPath(); g.moveTo(0, gy); g.lineTo(s, gy + (r() - 0.5) * 3); g.stroke(); }
    }
    g.fillStyle = '#2a2622'; g.fillRect(0, 0, s, 8); g.fillRect(0, s - 8, s, 8); g.fillRect(0, 0, 8, s); g.fillRect(s - 8, 0, 8, s); // iron frame
    g.fillStyle = '#6a6458'; for (const [x, y] of [[4, 4], [s - 4, 4], [4, s - 4], [s - 4, s - 4]]) g.fillRect(x - 1.5, y - 1.5, 3, 3);
    g.fillStyle = 'rgba(200,190,150,0.28)'; g.font = 'bold 22px monospace'; g.fillText('M-7', 38, 72); // stencil
    blotches(g, r, s, ['rgba(0,0,0,0.45)', 'rgba(60,50,40,0.3)'], 16, 10, 30);
    speckle(g, r, s, ['rgba(0,0,0,0.35)'], 400, 2);
  });
}

// ── Decals ───────────────────────────────────────────────────────────────────

/** Splatter: a pool, flung drops and a smear, in dried-dark and fresh red. Transparent background. */
export function bloodTexture(seed = 90): Texture {
  return paint(seed, 128, (g, r, s) => {
    const c = s / 2;
    const tone = (a: number) => `rgba(${70 + Math.floor(r() * 40)},${6 + Math.floor(r() * 8)},${6 + Math.floor(r() * 6)},${a})`;
    for (let i = 0; i < 9; i++) { g.fillStyle = tone(0.75); g.beginPath(); g.ellipse(c + (r() - 0.5) * 30, c + (r() - 0.5) * 30, 8 + r() * 16, 6 + r() * 12, r() * 3, 0, Math.PI * 2); g.fill(); }
    for (let i = 0; i < 40; i++) {
      const a = r() * Math.PI * 2, d = 20 + r() * 40, rad = 1 + r() * 3.5;
      g.fillStyle = tone(0.85); g.beginPath(); g.arc(c + Math.cos(a) * d, c + Math.sin(a) * d, rad, 0, Math.PI * 2); g.fill();
    }
    g.fillStyle = 'rgba(20,0,0,0.4)'; g.beginPath(); g.ellipse(c, c, 14, 10, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = 'rgba(255,160,150,0.12)'; g.beginPath(); g.ellipse(c - 6, c - 5, 6, 3, 0.4, 0, Math.PI * 2); g.fill(); // wet glint
  }, false);
}

/** Puddle: dark water with a soft rim; the material's low roughness catches torch light. */
export function puddleTexture(): Texture {
  return paint(91, 128, (g, r, s) => {
    const c = s / 2;
    for (let i = 0; i < 6; i++) {
      const gr = g.createRadialGradient(c + (r() - 0.5) * 30, c + (r() - 0.5) * 20, 4, c, c, 30 + r() * 25);
      gr.addColorStop(0, 'rgba(14,16,20,0.95)'); gr.addColorStop(0.7, 'rgba(14,16,20,0.8)'); gr.addColorStop(1, 'rgba(14,16,20,0)');
      g.fillStyle = gr; g.fillRect(0, 0, s, s);
    }
    g.strokeStyle = 'rgba(150,170,200,0.12)'; g.lineWidth = 1.5;
    g.beginPath(); g.ellipse(c - 6, c - 4, 24, 12, 0.2, Math.PI * 1.1, Math.PI * 1.7); g.stroke();
  }, false);
}

/** Scorch: a burnt star of soot with an ash heart. */
export function scorchTexture(): Texture {
  return paint(92, 128, (g, r, s) => {
    const c = s / 2;
    for (let i = 0; i < 24; i++) {
      const a = r() * Math.PI * 2, d = 20 + r() * 40;
      g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 3 + r() * 6; g.lineCap = 'round';
      g.beginPath(); g.moveTo(c, c); g.lineTo(c + Math.cos(a) * d, c + Math.sin(a) * d); g.stroke();
    }
    const gr = g.createRadialGradient(c, c, 0, c, c, 50);
    gr.addColorStop(0, 'rgba(0,0,0,0.9)'); gr.addColorStop(0.6, 'rgba(0,0,0,0.6)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(0, 0, s, s);
    speckle(g, r, s / 2, ['rgba(150,145,140,0.35)'], 120, 2); // ash in the centre quarter
  }, false);
}

/** Ash drift: a pale grey patch with soft edges. */
export function ashTexture(): Texture {
  return paint(93, 128, (g, r, s) => {
    blotches(g, r, s, ['rgba(130,126,120,0.35)', 'rgba(100,96,92,0.3)'], 14, 12, 34);
    const mask = g.createRadialGradient(s / 2, s / 2, s * 0.2, s / 2, s / 2, s / 2);
    mask.addColorStop(0, 'rgba(0,0,0,1)'); mask.addColorStop(1, 'rgba(0,0,0,0)');
    g.globalCompositeOperation = 'destination-in'; g.fillStyle = mask; g.fillRect(0, 0, s, s);
    g.globalCompositeOperation = 'source-over';
  }, false);
}

/** A soft round glow for fire, lamps and embers. */
export function glowTexture(): Texture {
  return paint(0, 64, (g) => {
    const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, 'rgba(255,230,170,1)');
    r.addColorStop(0.25, 'rgba(255,150,50,0.75)');
    r.addColorStop(1, 'rgba(255,80,0,0)');
    g.fillStyle = r;
    g.fillRect(0, 0, 64, 64);
  }, false);
}

/** A soft flake for drifting ash. */
export function flakeTexture(): Texture {
  return paint(0, 32, (g) => {
    const r = g.createRadialGradient(16, 16, 0, 16, 16, 16);
    r.addColorStop(0, 'rgba(255,255,255,1)');
    r.addColorStop(0.4, 'rgba(255,255,255,0.5)');
    r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r; g.fillRect(0, 0, 32, 32);
  }, false);
}

/** One billow of smoke: lumps lit from above, frayed at the edge. */
export function puffTexture(): Texture {
  return paint(97, 128, (g, r) => {
    for (let i = 0; i < 46; i++) {
      const a = r() * Math.PI * 2, d = Math.sqrt(r()) * 38, x = 64 + Math.cos(a) * d, y = 64 + Math.sin(a) * d, size = 12 + r() * 14;
      const tone = Math.round(120 + 110 * (1 - y / 128) + (r() - 0.5) * 50);
      const blob = g.createRadialGradient(x, y, 0, x, y, size);
      blob.addColorStop(0, `rgba(${tone},${tone},${tone},0.5)`);
      blob.addColorStop(1, `rgba(${tone},${tone},${tone},0)`);
      g.fillStyle = blob; g.fillRect(0, 0, 128, 128);
    }
  }, false);
}

/** Low-lying fog: big soft wisps, seamless, scrolled slowly by the renderer. */
export function fogTexture(): Texture {
  return paint(94, 256, (g, r, s) => {
    blotches(g, r, s, ['rgba(150,160,180,0.22)', 'rgba(120,130,150,0.18)', 'rgba(170,175,190,0.14)'], 40, 30, 90);
  });
}

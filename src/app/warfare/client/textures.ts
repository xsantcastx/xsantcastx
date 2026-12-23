/**
 * textures.ts — what Warfare paints in code: the stand-in walls and crates, and the decals and sprites (blood, scorch,
 * ash, glows, smoke, fog). Ground and wall surfaces are scans now (world/surfaces.ts).
 * Nothing here is imported or copied; every texture is a small seeded painting.
 */
import { CanvasTexture, LinearMipmapLinearFilter, RepeatWrapping, SRGBColorSpace, type Texture } from 'three';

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

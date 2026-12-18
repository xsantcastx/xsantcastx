/**
 * bag-art.ts — the painted look of the Bag screen, after the owner-approved mock-up
 * (warfare-inventory-v3.png, source lighting-test/ui4.html): cracked stone behind, a rusted iron
 * band with rivets round the edge, thorned corners, a stone title plaque with iron horns, and every
 * slot a dark leather well. All original, painted in code once (seeded) and handed to CSS as data URLs.
 *
 * The frame is a 9-slice image (CSS border-image), so it fits any panel size without stretching rivets.
 */
import { cornerUrl } from './grime';

type Mat = 'stone' | 'iron' | 'leather';
let mats: Record<Mat, HTMLCanvasElement> | null = null;

function noise(seed: number) {
  let sd = seed;
  const rnd = () => { sd = (sd * 16807) % 2147483647; return sd / 2147483647; };
  const P = new Uint8Array(512);
  for (let i = 0; i < 256; i++) P[i] = i;
  for (let i = 255; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [P[i], P[j]] = [P[j], P[i]]; }
  for (let i = 0; i < 256; i++) P[i + 256] = P[i];
  const G = new Float32Array(256);
  for (let i = 0; i < 256; i++) G[i] = rnd();
  const vn = (x: number, y: number) => {
    const xi = Math.floor(x) & 255, yi = Math.floor(y) & 255, xf = x - Math.floor(x), yf = y - Math.floor(y);
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    const a = G[P[P[xi] + yi]], b = G[P[P[xi + 1] + yi]], c = G[P[P[xi] + yi + 1]], d = G[P[P[xi + 1] + yi + 1]];
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
  const fbm = (x: number, y: number, o = 5) => { let s = 0, a = 0.5, f = 1; for (let i = 0; i < o; i++) { s += a * vn(x * f, y * f); a *= 0.5; f *= 2.03; } return s; };
  return { rnd, fbm };
}

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d')!];
}

function materials(): Record<Mat, HTMLCanvasElement> {
  if (mats) return mats;
  const { rnd, fbm } = noise(3);
  const make = (kind: Mat, n = 256): HTMLCanvasElement => {
    const [c, g] = canvas(n, n);
    const im = g.createImageData(n, n);
    const d = im.data;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      let r: number, gg: number, b: number;
      if (kind === 'stone') {
        const v = 22 + fbm(x / 60, y / 60) * 34 + fbm(x / 9, y / 9, 3) * 16;
        r = v * 1.05; gg = v * 0.97; b = v * 0.88;
      } else if (kind === 'iron') {
        const f = fbm(x / 40, y / 40), st = fbm(x / 3, y / 90, 2), rust = fbm(x / 28 + 50, y / 28, 4);
        const v = 30 + f * 34 + st * 14;
        const k = Math.max(0, (rust - 0.5) * 3.5);
        r = v * (1 - k) + (96 + f * 44) * k; gg = v * 0.96 * (1 - k) + (44 + f * 16) * k; b = v * 0.9 * (1 - k) + 18 * k;
      } else {
        const v = 12 + fbm(x / 24, y / 24) * 17 + fbm(x / 2.5, y / 2.5, 2) * 8;
        r = v * 1.25; gg = v; b = v * 0.8;
      }
      const i = (y * n + x) * 4;
      d[i] = r; d[i + 1] = gg; d[i + 2] = b; d[i + 3] = 255;
    }
    g.putImageData(im, 0, 0);
    if (kind === 'stone') {
      // Cracks.
      g.strokeStyle = 'rgba(0,0,0,0.6)';
      for (let k = 0; k < 14; k++) {
        g.lineWidth = 0.6 + rnd() * 1.2;
        g.beginPath();
        let x = rnd() * n, y = rnd() * n;
        g.moveTo(x, y);
        for (let s = 0; s < 7; s++) { x += (rnd() - 0.5) * 40; y += (rnd() - 0.5) * 40; g.lineTo(x, y); }
        g.stroke();
      }
    }
    return c;
  };
  mats = { stone: make('stone'), iron: make('iron'), leather: make('leather') };
  return mats;
}

function rivet(g: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  const gr = g.createRadialGradient(x - r * 0.35, y - r * 0.35, 0, x, y, r);
  gr.addColorStop(0, '#b09a78'); gr.addColorStop(0.5, '#4a3a2a'); gr.addColorStop(1, '#0a0806');
  g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
}

const cache = new Map<string, string>();
const once = (k: string, f: () => string) => cache.get(k) ?? (cache.set(k, f()), cache.get(k)!);

export const stoneUrl = () => once('stone', () => materials().stone.toDataURL('image/jpeg', 0.86));
export const leatherUrl = () => once('leather', () => materials().leather.toDataURL('image/jpeg', 0.86));

/** The 9-slice iron band: 96 px square, 30 px border, rivets along the edge (border-image-slice 30). */
export const FRAME_SLICE = 30;
export const frameUrl = () => once('frame', () => {
  const n = 96, t = FRAME_SLICE;
  const [c, g] = canvas(n, n);
  const band = new Path2D();
  band.rect(0, 0, n, n); band.rect(t, t, n - 2 * t, n - 2 * t);
  g.fillStyle = g.createPattern(materials().iron, 'repeat')!;
  g.fill(band, 'evenodd');
  // Bevel: light on the outer top-left, dark on the inner edge.
  g.strokeStyle = 'rgba(255,225,180,0.22)'; g.lineWidth = 2; g.strokeRect(1, 1, n - 2, n - 2);
  g.strokeStyle = 'rgba(0,0,0,0.9)'; g.lineWidth = 2; g.strokeRect(t - 1, t - 1, n - 2 * t + 2, n - 2 * t + 2);
  g.strokeStyle = 'rgba(255,225,180,0.12)'; g.lineWidth = 1; g.strokeRect(t - 4, t - 4, n - 2 * t + 8, n - 2 * t + 8);
  g.strokeStyle = '#000'; g.lineWidth = 1.5; g.strokeRect(0.75, 0.75, n - 1.5, n - 1.5);
  for (const p of [8, 48, 88]) { rivet(g, p, 10, 3.8); rivet(g, p, n - 10, 3.8); rivet(g, 10, p, 3.8); rivet(g, n - 10, p, 3.8); }
  return c.toDataURL('image/png');
});

/** The title plaque: stone slab with bevelled ends and two iron horns curling up (520 x 120). */
export const plaqueUrl = () => once('plaque', () => {
  const W = 520, H = 120, cx = W / 2, y0 = 44;
  const [c, g] = canvas(W, H);
  const pl = new Path2D();
  pl.moveTo(cx - 150, y0 + 14); pl.lineTo(cx - 128, y0); pl.lineTo(cx + 128, y0); pl.lineTo(cx + 150, y0 + 14);
  pl.lineTo(cx + 128, y0 + 56); pl.lineTo(cx - 128, y0 + 56); pl.closePath();
  const hn = new Path2D();
  for (const s of [-1, 1]) {
    hn.moveTo(cx + s * 146, y0 + 18);
    hn.quadraticCurveTo(cx + s * 200, y0 + 2, cx + s * 214, y0 - 40);
    hn.quadraticCurveTo(cx + s * 178, y0 - 6, cx + s * 128, y0 + 4);
    hn.closePath();
  }
  const m = materials();
  g.save(); g.shadowColor = '#000'; g.shadowBlur = 12;
  g.fillStyle = g.createPattern(m.iron, 'repeat')!; g.fill(hn);
  g.fillStyle = g.createPattern(m.stone, 'repeat')!; g.fill(pl);
  g.restore();
  g.save(); g.clip(pl);
  const v = g.createRadialGradient(cx, y0 + 28, 20, cx, y0 + 28, 160);
  v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,0.75)');
  g.fillStyle = v; g.fillRect(0, 0, W, H);
  g.restore();
  g.strokeStyle = 'rgba(255,225,180,0.25)'; g.lineWidth = 1.5; g.stroke(pl); g.stroke(hn);
  g.strokeStyle = 'rgba(0,0,0,0.9)'; g.lineWidth = 1; g.stroke(hn);
  rivet(g, cx - 120, y0 + 28, 4.5); rivet(g, cx + 120, y0 + 28, 4.5);
  return c.toDataURL('image/png');
});

/** CSS custom properties the Bag's styles read. */
export function bagArtVars(): Record<string, string> {
  return {
    '--wf-b-stone': `url(${stoneUrl()})`,
    '--wf-b-leather': `url(${leatherUrl()})`,
    '--wf-b-frame': `url(${frameUrl()})`,
    '--wf-b-plaque': `url(${plaqueUrl()})`,
    '--wf-b-corner': `url(${cornerUrl()})`,
  };
}

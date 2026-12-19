/**
 * bag-art.ts — the painted look of the inventory screen, after the owner's Diablo II: Resurrected
 * reference: a heavy carved grey-stone frame with a sunk interlace channel and corner blocks, dark
 * cracked slate behind the slots, carved stone tablets for the title and the Scrap count, and every
 * slot a dark leather well. All original, painted in code once (seeded) and handed to CSS as data URLs.
 *
 * The frame is a 9-slice image (CSS border-image), so it fits any panel size without stretching.
 */
type Mat = 'stone' | 'leather' | 'carved';
let mats: Record<Mat, HTMLCanvasElement> | null = null;

/**
 * The stone grain is a real photo scan, not noise: Poly Haven "Rock Wall 02" by Rob Tuytel (CC0),
 * greyscaled, sharpened and normalised to mean 128 (src/assets/warfare/ui/stone.webp, 512 px, tiles).
 * Each material re-levels it. If it fails to load, the painted noise below is used instead.
 */
const STONE_PHOTO = '/assets/warfare/ui/stone.webp';
let photo: HTMLImageElement | null = null;
let photoLoad: Promise<void> | null = null;
export function loadStonePhoto(): Promise<void> {
  return (photoLoad ??= new Promise<void>(res => {
    const im = new Image();
    im.onload = () => { photo = im; res(); };
    im.onerror = () => res();
    im.src = STONE_PHOTO;
  }));
}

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
    if (photo && kind !== 'leather') n = photo.width;
    const [c, g] = canvas(n, n);
    let src: Uint8ClampedArray | null = null;
    if (photo && kind !== 'leather') { g.drawImage(photo, 0, 0, n, n); src = g.getImageData(0, 0, n, n).data; }
    const im = g.createImageData(n, n);
    const d = im.data;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      let r: number, gg: number, b: number;
      const p = src ? src[(y * n + x) * 4] : -1;
      if (p >= 0) {
        // Scanned rock, re-levelled: the slate floor dark and gritty, the frame stone lighter.
        const v = kind === 'stone' ? Math.max(0, p * 0.64 - 28) : 26 + p * 0.66;
        r = v; gg = v * 0.99; b = v * 0.97;
      } else if (kind === 'stone') {
        // The cracked slate behind the slots (D2R's inventory floor): dark, cold grey.
        const big = fbm(x / 70, y / 70), mid = fbm(x / 14, y / 14, 3), grit = fbm(x / 2.2, y / 2.2, 2);
        const v = 8 + Math.pow(big, 1.6) * 90 + mid * 26 + grit * 12;
        r = v; gg = v * 0.99; b = v * 0.98;
      } else if (kind === 'carved') {
        // D2R's frame stone: cool grey, fine grit, soft mottling.
        const v = 58 + fbm(x / 50, y / 50) * 46 + fbm(x / 6, y / 6, 3) * 22 + fbm(x / 1.6, y / 1.6, 2) * 10;
        r = v * 0.98; gg = v * 0.98; b = v * 0.96;
      } else {
        const v = 12 + fbm(x / 24, y / 24) * 17 + fbm(x / 2.5, y / 2.5, 2) * 8;
        r = v * 1.25; gg = v; b = v * 0.8;
      }
      const i = (y * n + x) * 4;
      d[i] = r; d[i + 1] = gg; d[i + 2] = b; d[i + 3] = 255;
    }
    g.putImageData(im, 0, 0);
    if (kind === 'stone' && !src) {
      // Cracks.
      g.strokeStyle = 'rgba(0,0,0,0.6)';
      for (let k = 0; k < 22; k++) {
        g.lineWidth = 0.6 + rnd() * 1.6;
        g.beginPath();
        let x = rnd() * n, y = rnd() * n;
        g.moveTo(x, y);
        for (let s = 0; s < 7; s++) { x += (rnd() - 0.5) * 40; y += (rnd() - 0.5) * 40; g.lineTo(x, y); }
        g.stroke();
      }
    }
    return c;
  };
  mats = { stone: make('stone'), leather: make('leather'), carved: make('carved') };
  return mats;
}

const cache = new Map<string, string>();
const once = (k: string, f: () => string) => cache.get(k) ?? (cache.set(k, f()), cache.get(k)!);

export const stoneUrl = () => once('stone', () => materials().stone.toDataURL('image/jpeg', 0.9));
export const leatherUrl = () => once('leather', () => materials().leather.toDataURL('image/jpeg', 0.86));

/** Bevel a path: light on the top-left, dark on the bottom-right (carved stone edge). */
function bevel(g: CanvasRenderingContext2D, p: Path2D, w: number, light = 0.28, dark = 0.75): void {
  g.save(); g.clip(p);
  g.lineWidth = w * 2;
  g.translate(-w * 0.6, -w * 0.6); g.strokeStyle = `rgba(0,0,0,${dark})`; g.stroke(p);
  g.translate(w * 1.2, w * 1.2); g.strokeStyle = `rgba(235,230,220,${light})`; g.stroke(p);
  g.restore();
}

/** An engraved line: dark cut with a light lip under it. */
function engrave(g: CanvasRenderingContext2D, draw: () => void, w = 1.6): void {
  g.save(); g.lineCap = 'round'; g.lineJoin = 'round';
  g.translate(0.8, 0.8); g.strokeStyle = 'rgba(230,226,215,0.22)'; g.lineWidth = w; g.beginPath(); draw(); g.stroke();
  g.translate(-0.8, -0.8); g.strokeStyle = 'rgba(0,0,0,0.85)'; g.lineWidth = w; g.beginPath(); draw(); g.stroke();
  g.restore();
}

/**
 * The 9-slice carved stone border (D2R's inventory frame): a heavy bevelled grey stone band with a sunk
 * channel carrying a gothic interlace (two scrolls crossing every 32 px, so the repeat is seamless), and
 * a carved quatrefoil block in each corner. 160 px square, 44 px border (border-image-slice 44).
 */
export const FRAME_SLICE = 44;
export const frameUrl = () => once('frame', () => {
  const n = 160, t = FRAME_SLICE;
  const [c, g] = canvas(n, n);
  const band = new Path2D();
  band.rect(0, 0, n, n); band.rect(t, t, n - 2 * t, n - 2 * t);
  g.fillStyle = g.createPattern(materials().carved, 'repeat')!;
  g.fill(band, 'evenodd');
  // Outer and inner bevels.
  const outer = new Path2D(); outer.rect(0, 0, n, n);
  const inner = new Path2D(); inner.rect(t, t, n - 2 * t, n - 2 * t);
  bevel(g, outer, 4, 0.35, 0.8);
  g.save(); g.strokeStyle = 'rgba(0,0,0,0.95)'; g.lineWidth = 3; g.strokeRect(t - 1.5, t - 1.5, n - 2 * t + 3, n - 2 * t + 3);
  g.strokeStyle = 'rgba(220,214,200,0.25)'; g.lineWidth = 1.5; g.strokeRect(t - 5, t - 5, n - 2 * t + 10, n - 2 * t + 10); g.restore();
  // The sunk channel round the middle of the band.
  const m = 9, cw = t - 2 * m;
  const chan = new Path2D(); chan.rect(m, m, n - 2 * m, n - 2 * m); chan.rect(m + cw, m + cw, n - 2 * (m + cw), n - 2 * (m + cw));
  g.save(); g.fillStyle = 'rgba(0,0,0,0.28)'; g.fill(chan, 'evenodd'); g.restore();
  g.save(); g.strokeStyle = 'rgba(0,0,0,0.8)'; g.lineWidth = 1.5; g.strokeRect(m, m, n - 2 * m, n - 2 * m);
  g.strokeStyle = 'rgba(230,226,215,0.2)'; g.strokeRect(m + cw, m + cw, n - 2 * (m + cw), n - 2 * (m + cw)); g.restore();
  // Interlace along each side: two sine scrolls crossing, period 32 (the edge middle is 160 - 88 = 72… we
  // tile from the corner so each side's middle slice repeats cleanly with border-image 'round').
  const mid = t / 2, amp = cw * 0.32, per = 24;
  const run = (horiz: boolean, at: number) => {
    for (const ph of [0, Math.PI]) engrave(g, () => {
      for (let s2 = t; s2 <= n - t; s2 += 1) {
        const off = Math.sin(((s2 - t) / per) * Math.PI * 2 + ph) * amp;
        const [x, y] = horiz ? [s2, at + off] : [at + off, s2];
        s2 === t ? g.moveTo(x, y) : g.lineTo(x, y);
      }
    }, 1.8);
    // A pellet in each loop.
    for (let s2 = t + per / 4; s2 < n - t; s2 += per / 2) {
      const [x, y] = horiz ? [s2, at] : [at, s2];
      g.fillStyle = 'rgba(0,0,0,0.55)'; g.beginPath(); g.arc(x + 0.6, y + 0.6, 1.6, 0, Math.PI * 2); g.fill();
    }
  };
  run(true, mid); run(true, n - mid); run(false, mid); run(false, n - mid);
  // Corner blocks: a raised square with a carved quatrefoil.
  for (const [cx, cy] of [[mid, mid], [n - mid, mid], [mid, n - mid], [n - mid, n - mid]] as const) {
    const sq = new Path2D(); sq.rect(cx - cw / 2 - 3, cy - cw / 2 - 3, cw + 6, cw + 6);
    g.fillStyle = g.createPattern(materials().carved, 'repeat')!; g.fill(sq); bevel(g, sq, 2.5, 0.4, 0.85);
    const r = cw * 0.2;
    engrave(g, () => { for (const [dx, dy] of [[0, -r], [r, 0], [0, r], [-r, 0]]) { g.moveTo(cx + dx + r * 0.9, cy + dy); g.arc(cx + dx, cy + dy, r * 0.9, 0, Math.PI * 2); } }, 1.6);
    g.fillStyle = 'rgba(0,0,0,0.7)'; g.beginPath(); g.arc(cx, cy, 2.2, 0, Math.PI * 2); g.fill();
  }
  return c.toDataURL('image/png');
});

/** A carved stone tablet (title and Scrap plaques): bevelled grey stone with a sunk, engraved inner border. */
function tablet(W: number, H: number, cut: number): string {
  const [c, g] = canvas(W, H);
  const p = new Path2D();
  p.moveTo(cut, 0); p.lineTo(W - cut, 0); p.lineTo(W, H / 2); p.lineTo(W - cut, H); p.lineTo(cut, H); p.lineTo(0, H / 2); p.closePath();
  g.save(); g.shadowColor = 'rgba(0,0,0,0.9)'; g.shadowBlur = 8;
  g.fillStyle = g.createPattern(materials().carved, 'repeat')!; g.fill(p); g.restore();
  bevel(g, p, 3, 0.35, 0.85);
  const q = new Path2D();
  const k = 7;
  q.moveTo(cut + k * 0.6, k); q.lineTo(W - cut - k * 0.6, k); q.lineTo(W - k * 1.2, H / 2); q.lineTo(W - cut - k * 0.6, H - k); q.lineTo(cut + k * 0.6, H - k); q.lineTo(k * 1.2, H / 2); q.closePath();
  g.save(); g.clip(q);
  const v = g.createLinearGradient(0, 0, 0, H); v.addColorStop(0, 'rgba(0,0,0,0.52)'); v.addColorStop(1, 'rgba(0,0,0,0.36)');
  // Calm the scan's blotches under the lettering: an even, worn face.
  g.fillStyle = 'rgba(46,46,48,0.6)'; g.fillRect(0, 0, W, H);
  g.fillStyle = v; g.fillRect(0, 0, W, H); g.restore();
  g.strokeStyle = 'rgba(0,0,0,0.9)'; g.lineWidth = 1.5; g.stroke(q);
  g.save(); g.translate(1, 1); g.strokeStyle = 'rgba(230,226,215,0.18)'; g.stroke(q); g.restore();
  return c.toDataURL('image/png');
}
export const plaqueUrl = () => once('plaque', () => tablet(360, 58, 26));
export const goldUrl = () => once('gold', () => tablet(240, 46, 18));

/**
 * The gothic side pillar D2R stands against the inventory frame: a carved stone column with a pointed,
 * crocketed cap, a fluted shaft banded every 80 px (so the middle repeats seamlessly) and a stepped plinth.
 * 64 x 300, 9-slice vertically: cap 70, shaft 160, plinth 70 (border-image-slice 70 0).
 */
export const PILLAR_CAP = 70;
export const pillarUrl = () => once('pillar', () => {
  const W = 64, H = 300, C = PILLAR_CAP, cx = W / 2;
  const [c, g] = canvas(W, H);
  const stone = g.createPattern(materials().carved, 'repeat')!;
  // Near-black wrought iron: the grain darkened under a cold gradient, lit only along its edges.
  const iron = g.createLinearGradient(0, 0, W, 0);
  iron.addColorStop(0, 'rgba(4,4,6,0.9)'); iron.addColorStop(0.35, 'rgba(26,26,30,0.7)'); iron.addColorStop(0.6, 'rgba(14,14,17,0.78)'); iron.addColorStop(1, 'rgba(2,2,3,0.94)');
  const fill = (p: Path2D, w = 3) => {
    g.save(); g.shadowColor = 'rgba(0,0,0,0.95)'; g.shadowBlur = 6; g.fillStyle = stone; g.fill(p); g.restore();
    g.save(); g.clip(p); g.fillStyle = iron; g.fillRect(0, 0, W, H); g.restore();
    bevel(g, p, w, 0.3, 0.95);
  };
  // Shaft (the repeating middle): full height so the cap and plinth sit over it.
  const shaft = new Path2D(); shaft.rect(10, C - 6, W - 20, H - 2 * C + 12); fill(shaft, 2.5);
  // Gothic tracery: twin lancet arches with a trefoil over them in each 80 px bay.
  for (const y0 of [C, C + 80]) engrave(g, () => {
    for (const x0 of [cx - 11, cx + 1]) { g.moveTo(x0, y0 + 74); g.lineTo(x0, y0 + 40); g.quadraticCurveTo(x0, y0 + 30, x0 + 5, y0 + 26); g.quadraticCurveTo(x0 + 10, y0 + 30, x0 + 10, y0 + 40); g.lineTo(x0 + 10, y0 + 74); }
    for (const [dx, dy] of [[0, -5], [-4.5, 2], [4.5, 2]]) { g.moveTo(cx + dx + 4, y0 + 15 + dy); g.arc(cx + dx, y0 + 15 + dy, 4, 0, Math.PI * 2); }
  }, 1.4);
  for (const y of [C, C + 80, H - C]) {
    const band = new Path2D(); band.rect(6, y - 7, W - 12, 14); fill(band, 2);
    engrave(g, () => { g.moveTo(10, y); g.lineTo(W - 10, y); }, 1.2);
  }
  // Cap: pointed gothic arch with a finial and side crockets.
  const cap = new Path2D();
  cap.moveTo(4, C - 4); cap.lineTo(4, 40); cap.quadraticCurveTo(6, 18, cx, 6); cap.quadraticCurveTo(W - 6, 18, W - 4, 40); cap.lineTo(W - 4, C - 4); cap.closePath();
  fill(cap, 3);
  engrave(g, () => { g.moveTo(14, C - 10); g.lineTo(14, 44); g.quadraticCurveTo(16, 28, cx, 18); g.quadraticCurveTo(W - 16, 28, W - 14, 44); g.lineTo(W - 14, C - 10); }, 1.8);
  engrave(g, () => { g.moveTo(cx + 6, 46); g.arc(cx, 46, 6, 0, Math.PI * 2); }, 1.6);
  const fin = new Path2D(); fin.moveTo(cx, 0); fin.lineTo(cx + 5, 9); fin.lineTo(cx, 13); fin.lineTo(cx - 5, 9); fin.closePath(); fill(fin, 1.5);
  // Plinth: two steps.
  const pl1 = new Path2D(); pl1.rect(6, H - C + 8, W - 12, 26); fill(pl1, 2.5);
  const pl2 = new Path2D(); pl2.rect(2, H - C + 34, W - 4, C - 38); fill(pl2, 3);
  engrave(g, () => { g.moveTo(cx + 7, H - C + 21); g.arc(cx, H - C + 21, 7, 0, Math.PI * 2); }, 1.6);
  return c.toDataURL('image/png');
});

/** CSS custom properties the Bag's styles read. */
export function bagArtVars(): Record<string, string> {
  return {
    '--wf-b-stone': `url(${stoneUrl()})`,
    '--wf-b-leather': `url(${leatherUrl()})`,
    '--wf-b-frame': `url(${frameUrl()})`,
    '--wf-b-plaque': `url(${plaqueUrl()})`,
    '--wf-b-gold': `url(${goldUrl()})`,
    '--wf-b-pillar': `url(${pillarUrl()})`,
  };
}

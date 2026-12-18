/**
 * grime.ts — the painted dirt of the Warfare UI (owner, 2026-12-18), all original and made in code:
 *
 * - Wear: the UI gets dirtier and rustier the longer you stay alive (five levels, the top one after ten
 *   days of one life) and is clean again when you die. Rust blooms, grime, scratches and dried blood.
 * - War paper: the gun record is a dusty, bloodied sheet of paper (mock-up warfare-war-record.png). The
 *   grain and torn edge use the SVG feTurbulence + feDisplacementMap pattern (Codrops, "SVG Filter Effects:
 *   Creating Texture with feTurbulence", 2019): see #wf-paper in warfare.component.html.
 * - Rot: bitten, the screen edges turn green and grow veins (mock-up warfare-infected-hud.png).
 * - Iron: the Locker's plates are rusted iron with thorned corners (mock-up warfare-hud-v4.png).
 *
 * Every texture is painted once (seeded, so it looks the same every visit) and kept. No DOM reads per frame.
 */
import { ironTexture } from './hud-dom';

/** Seconds of one life at which each wear level starts: 10 min, 1 h, 6 h, 2 days, 10 days. */
export const WEAR_AT_S = [600, 3600, 6 * 3600, 2 * 86400, 10 * 86400] as const;
export const WEAR_MAX = WEAR_AT_S.length;

/** 0 = fresh recruit … 5 = ten days alive. */
export function wearLevel(aliveS: number): number {
  let n = 0;
  for (const at of WEAR_AT_S) if (aliveS >= at) n++;
  return n;
}

function rng(seed: number): () => number {
  let s = (seed * 16807 + 11) % 2147483647 || 1;
  return () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
}

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d')!];
}

/** A dried blood splat: a ragged blob, satellite drops and (sometimes) runs downward. */
function splat(g: CanvasRenderingContext2D, r: () => number, x: number, y: number, size: number, alpha: number, drips: boolean): void {
  g.save();
  g.globalAlpha = alpha;
  const col = `rgb(${70 + r() * 40 | 0},${4 + r() * 8 | 0},${6 + r() * 6 | 0})`;
  g.fillStyle = col;
  g.beginPath();
  const n = 22;
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2;
    const rr = size * (0.7 + r() * 0.35) * (i % 4 === 0 ? 1.15 : 1);
    i ? g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr) : g.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  g.closePath();
  g.fill();
  for (let i = 0; i < 9; i++) {
    const a = r() * Math.PI * 2, d = size * (1.2 + r() * 1.6);
    g.beginPath(); g.arc(x + Math.cos(a) * d, y + Math.sin(a) * d, size * (0.05 + r() * 0.14), 0, Math.PI * 2); g.fill();
  }
  if (drips) {
    for (let i = 0; i < 3; i++) {
      const dx = x + (r() - 0.5) * size, len = size * (1.5 + r() * 4), w = size * (0.08 + r() * 0.1);
      g.fillRect(dx - w / 2, y, w, len);
      g.beginPath(); g.arc(dx, y + len, w * 0.9, 0, Math.PI * 2); g.fill();
    }
  }
  g.restore();
}

/**
 * Paint wear marks for `level` (0..5) over a w×h area. Each level adds to the last, so a surface never
 * looks cleaner one level up. `seed` keeps each surface's marks its own and the same every time.
 */
export function paintWear(g: CanvasRenderingContext2D, w: number, h: number, level: number, seed: number): void {
  if (level <= 0) return;
  const area = (w * h) / 40000;
  const r = rng(seed);
  // Rust blooms and grime first, then scratches, then blood on top.
  for (let i = 0; i < Math.round(area * level * 1.2); i++) {
    const x = r() * w, y = r() * h, s = (10 + r() * 34) * Math.min(w, h) / 220;
    const rust = r() < 0.6;
    const gr = g.createRadialGradient(x, y, 0, x, y, s);
    gr.addColorStop(0, rust ? 'rgba(120,52,18,0.55)' : 'rgba(18,14,8,0.6)');
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr;
    g.fillRect(x - s, y - s, s * 2, s * 2);
  }
  if (level >= 2) {
    g.lineCap = 'round';
    for (let i = 0; i < Math.round(area * (level - 1) * 3); i++) {
      const x = r() * w, y = r() * h, a = r() * Math.PI, len = 6 + r() * 26;
      g.strokeStyle = `rgba(220,200,170,${0.12 + r() * 0.18})`;
      g.lineWidth = 0.6 + r() * 0.8;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len); g.stroke();
    }
  }
  if (level >= 3) {
    for (let i = 0; i < Math.max(1, Math.round(area * (level - 2) * 0.8)); i++) {
      splat(g, r, r() * w, r() * h * 0.8, (5 + r() * 12) * Math.min(w, h) / 220, 0.55 + r() * 0.3, level >= 4 && r() < 0.6);
    }
  }
}

const wearCache = new Map<string, string>();

/** A transparent tile of wear marks for CSS (`background-image`) at this level, or '' when clean. */
export function wearUrl(level: number, w = 640, h = 480, seed = 41): string {
  if (level <= 0) return '';
  const key = `${level}:${w}:${h}:${seed}`;
  let u = wearCache.get(key);
  if (!u) {
    const [c, g] = canvas(w, h);
    paintWear(g, w, h, level, seed);
    u = c.toDataURL('image/png');
    wearCache.set(key, u);
  }
  return u;
}

// ── War paper ───────────────────────────────────────────────────────────────────────────────────

let paper: string | null = null;

/** Aged paper: warm base, mottled stains, foxing spots, a few old blood flecks. */
export function paperUrl(): string {
  if (paper) return paper;
  const n = 512;
  const [c, g] = canvas(n, n);
  const r = rng(23);
  g.fillStyle = '#c9b48c';
  g.fillRect(0, 0, n, n);
  for (let i = 0; i < 260; i++) {
    const x = r() * n, y = r() * n, s = 8 + r() * 46;
    const gr = g.createRadialGradient(x, y, 0, x, y, s);
    const dark = r() < 0.7;
    gr.addColorStop(0, dark ? `rgba(90,66,36,${0.08 + r() * 0.16})` : `rgba(235,220,185,${0.1 + r() * 0.15})`);
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr;
    g.fillRect(x - s, y - s, s * 2, s * 2);
  }
  for (let i = 0; i < 900; i++) {
    g.fillStyle = `rgba(60,40,20,${r() * 0.18})`;
    g.fillRect(r() * n, r() * n, 1 + r() * 2, 1 + r() * 2);
  }
  paper = c.toDataURL('image/jpeg', 0.86);
  return paper;
}

/** Blood on the record: a big splat in two corners and a smear, on a transparent sheet. */
export function paperBloodUrl(): string {
  return wearCache.get('paperBlood') ?? (() => {
    const [c, g] = canvas(600, 760);
    const r = rng(77);
    splat(g, r, 572, 34, 26, 0.85, false);
    splat(g, r, 70, 690, 36, 0.85, false);
    for (let i = 0; i < 5; i++) {
      g.save();
      g.globalAlpha = 0.5;
      g.fillStyle = '#6a1a12';
      g.translate(500 - i * 14, 430 + i * 28);
      g.rotate(-0.7);
      g.beginPath(); g.ellipse(0, 0, 9, 22, 0, 0, Math.PI * 2); g.fill();
      g.restore();
    }
    const u = c.toDataURL('image/png');
    wearCache.set('paperBlood', u);
    return u;
  })();
}

// ── Iron plates and thorned corners ───────────────────────────────────────────────────────────

let iron: string | null = null;
let corner: string | null = null;

export function ironUrl(): string {
  return (iron ??= ironTexture().toDataURL('image/jpeg', 0.85));
}

/** One thorned iron corner bracket (top-left; CSS mirrors it for the others). */
export function cornerUrl(): string {
  if (corner) return corner;
  const n = 96;
  const [c, g] = canvas(n, n);
  const pat = g.createPattern(ironTexture(), 'repeat')!;
  const bracket = new Path2D();
  bracket.moveTo(4, 4); bracket.lineTo(80, 4); bracket.lineTo(70, 16); bracket.lineTo(16, 16); bracket.lineTo(16, 70); bracket.lineTo(4, 80); bracket.closePath();
  // Thorns off the bracket.
  const thorns = new Path2D();
  for (const [x, y, dx, dy] of [[30, 16, 4, 16], [52, 16, -2, 14], [16, 32, 16, 4], [16, 54, 14, -2], [8, 8, -6, -6]] as const) {
    thorns.moveTo(x - 4, y); thorns.lineTo(x + dx, y + dy); thorns.lineTo(x + 4, y); thorns.closePath();
    if (dx < 0 && dy < 0) { thorns.moveTo(x, y - 4); thorns.lineTo(x + dx, y + dy); thorns.lineTo(x - 4, y); thorns.closePath(); }
  }
  g.save(); g.shadowColor = '#000'; g.shadowBlur = 6; g.fillStyle = pat; g.fill(bracket); g.fill(thorns); g.restore();
  g.strokeStyle = 'rgba(255,225,180,0.25)'; g.lineWidth = 1; g.stroke(bracket);
  g.strokeStyle = 'rgba(0,0,0,0.9)'; g.lineWidth = 1.5; g.stroke(thorns);
  for (const [x, y] of [[10, 10], [60, 10], [10, 60]] as const) {
    const gr = g.createRadialGradient(x - 1, y - 1, 0, x, y, 3.5);
    gr.addColorStop(0, '#a08a6a'); gr.addColorStop(0.5, '#4a3a2a'); gr.addColorStop(1, '#0a0806');
    g.fillStyle = gr; g.beginPath(); g.arc(x, y, 3.5, 0, Math.PI * 2); g.fill();
  }
  corner = c.toDataURL('image/png');
  return corner;
}

// ── Rot: the infected screen ───────────────────────────────────────────────────────────────────

/**
 * Green rot creeping in from the screen edges with branching veins and a few spores, painted once
 * per screen size into its own canvas (the HUD shows or hides it; CSS makes it pulse).
 */
export function paintRot(c: HTMLCanvasElement, w: number, h: number): void {
  c.width = w; c.height = h;
  const g = c.getContext('2d')!;
  const r = rng(9);
  const v = g.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.25, w / 2, h / 2, Math.max(w, h) * 0.72);
  v.addColorStop(0, 'rgba(30,70,10,0)');
  v.addColorStop(0.55, 'rgba(30,80,12,0.16)');
  v.addColorStop(1, 'rgba(14,44,6,0.8)');
  g.fillStyle = v;
  g.fillRect(0, 0, w, h);
  const vein = (x: number, y: number, a: number, len: number, width: number, depth: number): void => {
    g.lineWidth = width;
    g.beginPath(); g.moveTo(x, y);
    let px = x, py = y;
    const steps = 6 + (r() * 6 | 0);
    for (let i = 0; i < steps; i++) {
      a += (r() - 0.5) * 0.9;
      px += Math.cos(a) * len / steps; py += Math.sin(a) * len / steps;
      g.lineTo(px, py);
      if (depth > 0 && r() < 0.35) { g.stroke(); vein(px, py, a + (r() < 0.5 ? 0.8 : -0.8), len * 0.5, width * 0.6, depth - 1); g.lineWidth = width; g.beginPath(); g.moveTo(px, py); }
    }
    g.stroke();
  };
  const s = Math.min(w, h);
  const edge = (n: number, at: (t: number) => [number, number, number]) => {
    for (let i = 0; i < n; i++) {
      const [x, y, a] = at(r());
      g.strokeStyle = `rgba(${150 + r() * 60 | 0},${190 + r() * 50 | 0},${70 + r() * 30 | 0},${0.35 + r() * 0.3})`;
      g.shadowColor = 'rgba(120,220,40,0.6)'; g.shadowBlur = 4;
      vein(x, y, a, s * (0.12 + r() * 0.18), 1.4 + r() * 1.6, 2);
    }
  };
  edge(7, t => [t * w, 0, Math.PI / 2]);
  edge(7, t => [t * w, h, -Math.PI / 2]);
  edge(5, t => [0, t * h, 0]);
  edge(5, t => [w, t * h, Math.PI]);
  g.shadowBlur = 0;
  for (let i = 0; i < 26; i++) {
    const edgeBias = r() < 0.5;
    const x = edgeBias ? (r() < 0.5 ? r() * w * 0.18 : w - r() * w * 0.18) : r() * w;
    const y = edgeBias ? r() * h : (r() < 0.5 ? r() * h * 0.18 : h - r() * h * 0.18);
    const gr = g.createRadialGradient(x, y, 0, x, y, 5 + r() * 5);
    gr.addColorStop(0, 'rgba(170,255,90,0.8)'); gr.addColorStop(1, 'rgba(90,200,40,0)');
    g.fillStyle = gr; g.fillRect(x - 12, y - 12, 24, 24);
  }
}

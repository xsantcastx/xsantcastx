/**
 * hud-dom.ts — the Warfare HUD: as little as possible (owner, 2026-12-18).
 *
 * Two caged orbs, health bottom-left and armour bottom-right, painted on their own small canvases in
 * the look of the approved mock-up (warfare-hud-v4: a rusted, spiked iron cage round a glass orb of
 * liquid with a wavy surface). The cage is painted once into an offscreen bitmap; only the liquid is
 * redrawn, about twenty times a second while it moves. One notice chip at the top centre, with a 2 s
 * line under it when you or your party kill someone. Ammo is drawn by game.ts next to the crosshair.
 *
 * The map is an item: no minimap in play. It shows only when the soldier carries a compass and has
 * pressed M (game.ts `hasCompass`, false until compasses exist). Nothing here reads layout per frame.
 */
import { drawBattle, drawPoints } from './war-art';
import { sideIn } from '../sim/battle';
import { KING } from '../sim/king';
import { melted, MELTDOWN } from '../sim/meltdown';
import { activeOutpost, HAVEN_RADIUS, MAP_PX, OUTPOST_RADIUS, OUTPOSTS, TILE } from '../sim/rules';
import type { Soldier, World } from '../sim/world';
import { drawMark, type MapMark } from './bounty-art';
import { paintRot, paintWear } from './grime';

export type ChipTone = 'info' | 'warn' | 'alert';

export interface HudFrame {
  chip: { text: string; tone: ChipTone } | null;
  /** You or a party member killed someone: shown under the chip for 2 s. */
  killLine: { text: string; alpha: number } | null;
  hp: number;
  hpMax: number;
  /** Playing a zombie: the health orb turns green. */
  risen: boolean;
  /** Bitten: the screen rots green and this countdown banner shows (client/grime.ts). */
  infected: { title: string; sub: string; loud: boolean } | null;
  /** UI wear, 0 (fresh) … 5 (ten days alive): rust, grime, scratches and blood on the orb cages. */
  wear: number;
  /** Your level and how far to the next, 0 to 1 (sim/skills.ts): a gold ring round the health orb. Null for a zombie. */
  rank: { n: number; k: number } | null;
  armour: number;
  armourMax: number;
  /** The creature you are (sim/forms.ts): its health is a ring of its own colour over the health orb. Null as a soldier. */
  beast: { hp: number; max: number } | null;
  /** The minimap, only with a compass and M pressed. */
  map: boolean;
  /** Your party (not you): teal on the map wherever they are (client/social.ts). */
  mates?: readonly { id: string; x: number; y: number }[];
  /** Prices on heads, on everyone's map (client/bounty-view.ts). */
  marks?: readonly MapMark[];
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, parent?: HTMLElement): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = cls;
  parent?.appendChild(e);
  return e;
}

// ── Painted materials (seeded value noise, made once) ───────────────────────────────────────────

type Mat = 'iron' | 'stone' | 'blood';
let mats: Record<Mat, HTMLCanvasElement> | null = null;

function materials(): Record<Mat, HTMLCanvasElement> {
  if (mats) return mats;
  let sd = 3;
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
  const make = (kind: Mat, n = 224): HTMLCanvasElement => {
    const c = document.createElement('canvas');
    c.width = c.height = n;
    const g = c.getContext('2d')!;
    const im = g.createImageData(n, n);
    const d = im.data;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      let r: number, gg: number, b: number;
      if (kind === 'stone') {
        const v = 22 + fbm(x / 60, y / 60) * 34 + fbm(x / 9, y / 9, 3) * 16;
        r = v * 1.05; gg = v * 0.97; b = v * 0.88;
      } else if (kind === 'iron') {
        const f = fbm(x / 40, y / 40), st = fbm(x / 3, y / 90, 2), rust = fbm(x / 28 + 50, y / 28, 4);
        const v = 26 + f * 30 + st * 14;
        const k = Math.max(0, (rust - 0.52) * 4);
        r = v * (1 - k) + (88 + f * 40) * k; gg = v * 0.96 * (1 - k) + (40 + f * 16) * k; b = v * 0.92 * (1 - k) + 18 * k;
      } else {
        const f = fbm(x / 20, y / 20);
        r = 60 + f * 120; gg = 4 + f * 10; b = 6 + f * 8;
      }
      const i = (y * n + x) * 4;
      d[i] = r; d[i + 1] = gg; d[i + 2] = b; d[i + 3] = 255;
    }
    g.putImageData(im, 0, 0);
    if (kind === 'stone') {
      g.strokeStyle = 'rgba(0,0,0,.6)';
      for (let k = 0; k < 14; k++) {
        g.lineWidth = 0.6 + rnd() * 1.2;
        g.beginPath();
        let x = rnd() * n, y = rnd() * n;
        g.moveTo(x, y);
        for (let s = 0; s < 8; s++) { x += (rnd() - 0.5) * 40; y += (rnd() - 0.5) * 40; g.lineTo(x, y); }
        g.stroke();
      }
    }
    return c;
  };
  mats = { iron: make('iron'), stone: make('stone'), blood: make('blood') };
  return mats;
}

/** The rusted iron the cages are made of, for the Locker's plates (client/grime.ts). */
export function ironTexture(): HTMLCanvasElement {
  return materials().iron;
}

// ── The orb gauge ───────────────────────────────────────────────────────────────────────────────

/** Design space: a 220-unit box, the glass radius 62, spikes out to 98. Scaled to the canvas. */
const BOX = 220, C = BOX / 2, R = 62;
/** Where the rank's ring runs: down the middle of the stone. */
const RING = R + 7;
/** And your creature's health: outside it, over the iron teeth. */
const BEAST_RING = R + 27;

class Orb {
  private readonly cv: HTMLCanvasElement;
  private readonly g: CanvasRenderingContext2D;
  private cage: HTMLCanvasElement | null = null;
  private css = 0;
  private px = 0;
  private drawnFill = -1;
  private drawnKey = '';
  private drawnAt = 0;
  private wear = 0;

  constructor(parent: HTMLElement, cls: string, private readonly textured: boolean, private readonly seed: number) {
    this.cv = el('canvas', `wf-h-orb ${cls}`, parent);
    this.g = this.cv.getContext('2d')!;
    const ro = new ResizeObserver(([e]) => { this.css = e.contentRect.width; this.drawnFill = -1; });
    ro.observe(this.cv);
  }

  draw(fill: number, liquid: readonly string[], now: number, wear: number): void {
    if (!this.css) return;
    if (wear !== this.wear) { this.wear = wear; this.cage = null; this.drawnFill = -1; }
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const px = Math.round(this.css * dpr);
    if (px !== this.px) { this.px = px; this.cv.width = this.cv.height = px; this.cage = null; this.drawnFill = -1; }
    const key = liquid.join();
    const moving = fill > 0.01;
    // Redraw when the level or colour changed, or ~20 fps while the surface sways.
    if (Math.abs(fill - this.drawnFill) < 0.002 && key === this.drawnKey && (!moving || now - this.drawnAt < 50)) return;
    this.drawnFill = fill; this.drawnKey = key; this.drawnAt = now;
    this.cage ??= paintCage(px, this.wear, this.seed);
    const g = this.g;
    const k = px / BOX;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, px, px);
    g.drawImage(this.cage, 0, 0);
    g.setTransform(k, 0, 0, k, 0, 0);
    paintLiquid(g, fill, liquid, this.textured, now / 1000);
  }
}

function bevel(g: CanvasRenderingContext2D, path: Path2D, light: number, dark: number, w: number): void {
  g.save();
  g.clip(path);
  g.lineWidth = w * 2;
  g.strokeStyle = `rgba(0,0,0,${dark})`;
  g.translate(-w * 0.6, -w * 0.6);
  g.stroke(path);
  g.translate(w * 1.2, w * 1.2);
  g.strokeStyle = `rgba(255,230,190,${light})`;
  g.stroke(path);
  g.restore();
}

function rivet(g: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  const gr = g.createRadialGradient(x - r * 0.35, y - r * 0.35, 0, x, y, r);
  gr.addColorStop(0, '#a08a6a'); gr.addColorStop(0.5, '#4a3a2a'); gr.addColorStop(1, '#0a0806');
  g.fillStyle = gr;
  g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
}

/** The spiked iron cage, stone ring and rivets: static, painted once per size. */
function paintCage(px: number, wear: number, seed: number): HTMLCanvasElement {
  const m = materials();
  const c = document.createElement('canvas');
  c.width = c.height = px;
  const g = c.getContext('2d')!;
  g.setTransform(px / BOX, 0, 0, px / BOX, 0, 0);
  const iron = g.createPattern(m.iron, 'repeat')!, stone = g.createPattern(m.stone, 'repeat')!;
  const teeth = new Path2D();
  const n = 16, base = R + 20;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2, step = Math.PI / n;
    const ro = base + (i % 2 ? 6 : 16);
    if (i === 0) teeth.moveTo(C + Math.cos(a) * base, C + Math.sin(a) * base);
    teeth.lineTo(C + Math.cos(a + step * 0.5) * base, C + Math.sin(a + step * 0.5) * base);
    teeth.lineTo(C + Math.cos(a + step) * ro, C + Math.sin(a + step) * ro);
    teeth.lineTo(C + Math.cos(a + step * 1.5) * base, C + Math.sin(a + step * 1.5) * base);
    teeth.lineTo(C + Math.cos(a + step * 2) * base, C + Math.sin(a + step * 2) * base);
  }
  teeth.closePath();
  g.save(); g.shadowColor = '#000'; g.shadowBlur = 14; g.fillStyle = iron; g.fill(teeth); g.restore();
  bevel(g, teeth, 0.25, 0.8, 2);
  const ring = new Path2D();
  ring.arc(C, C, R + 14, 0, Math.PI * 2);
  g.fillStyle = stone; g.fill(ring);
  bevel(g, ring, 0.2, 0.85, 3);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    rivet(g, C + Math.cos(a) * (R + 7), C + Math.sin(a) * (R + 7), 3.5);
  }
  // Wear lands on the iron and stone only (source-atop), never on the glass.
  if (wear > 0) {
    g.save();
    g.globalCompositeOperation = 'source-atop';
    paintWear(g, BOX, BOX, wear, seed + wear * 101);
    g.restore();
  }
  return c;
}

/** The glass: dark, filled to `fill` with liquid whose surface sways, shaded at the rim, one highlight. */
function paintLiquid(g: CanvasRenderingContext2D, fill: number, liquid: readonly string[], textured: boolean, t: number): void {
  g.save();
  g.beginPath(); g.arc(C, C, R, 0, Math.PI * 2); g.clip();
  // Empty glass is smoked, not a black hole: with no armour the orb still reads as a glass orb
  // (the D2R orbs are never a flat black disc), lit faintly from above.
  const glass = g.createRadialGradient(C - R * 0.2, C - R * 0.35, R * 0.1, C, C, R);
  glass.addColorStop(0, '#2a2622'); glass.addColorStop(0.6, '#110f0d'); glass.addColorStop(1, '#030202');
  g.fillStyle = glass;
  g.fillRect(C - R, C - R, 2 * R, 2 * R);
  if (fill > 0.005) {
    const lv = C + R - 2 * R * fill;
    const wave = (x: number) => lv + Math.sin(x / 9 + t * 1.6) * 2.5 + Math.sin(x / 23 - t * 0.9) * 1.2;
    const gr = g.createRadialGradient(C - R * 0.3, C - R * 0.1, R * 0.1, C, C, R * 1.1);
    liquid.forEach((c, i) => gr.addColorStop(i / (liquid.length - 1), c));
    g.fillStyle = gr;
    g.beginPath();
    g.moveTo(C - R, wave(-R));
    for (let x = -R; x <= R; x += 4) g.lineTo(C + x, wave(x));
    g.lineTo(C + R, C + R); g.lineTo(C - R, C + R); g.closePath();
    g.fill();
    if (textured) {
      g.save();
      g.clip();
      g.globalCompositeOperation = 'overlay';
      g.globalAlpha = 0.6;
      g.fillStyle = g.createPattern(materials().blood, 'repeat')!;
      g.fillRect(C - R, lv - 4, 2 * R, 2 * R + 4);
      g.restore();
    }
    g.strokeStyle = 'rgba(255,255,255,.25)';
    g.lineWidth = 1.5;
    g.beginPath();
    for (let x = -R; x <= R; x += 4) g.lineTo(C + x, wave(x));
    g.stroke();
  }
  const sh = g.createRadialGradient(C, C, R * 0.6, C, C, R);
  sh.addColorStop(0, 'rgba(0,0,0,0)'); sh.addColorStop(1, 'rgba(0,0,0,.85)');
  g.fillStyle = sh;
  g.fillRect(C - R, C - R, 2 * R, 2 * R);
  const hl = g.createRadialGradient(C - R * 0.35, C - R * 0.45, 0, C - R * 0.35, C - R * 0.45, R * 0.55);
  hl.addColorStop(0, 'rgba(255,255,255,.35)'); hl.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = hl;
  g.fillRect(C - R, C - R, 2 * R, 2 * R);
  g.restore();
  g.strokeStyle = '#000';
  g.lineWidth = 2;
  g.beginPath(); g.arc(C, C, R, 0, Math.PI * 2); g.stroke();
}

const BLOOD = ['#ff6a50', '#a01010', '#3a0204'];
const ROT = ['#d0ff60', '#4a8a10', '#0a2002'];
const STEEL = ['#a8d0ff', '#2a4a8a', '#040818'];

// ── The HUD ─────────────────────────────────────────────────────────────────────────────────────

export class WarHud {
  private readonly cache = new Map<HTMLElement, string>();
  private readonly props = new Map<HTMLElement, Record<string, string>>();
  private readonly map: HTMLCanvasElement;
  private mapAt = -1;
  private readonly chip: HTMLElement;
  private readonly kill: HTMLElement;
  private readonly health: Orb;
  private readonly armour: Orb;
  private readonly rot: HTMLCanvasElement;
  private readonly infect: HTMLElement;
  private readonly infectTitle: HTMLElement;
  private readonly infectSub: HTMLElement;
  private rotSize = '';
  private readonly rank: SVGSVGElement;
  private readonly rankArc: SVGCircleElement;
  private readonly rankN: SVGTextElement;
  private readonly beast: SVGSVGElement;
  private readonly beastArc: SVGCircleElement;

  constructor(private readonly root: HTMLElement) {
    root.replaceChildren();
    // Bitten: green rot over the whole screen, under everything else on the HUD.
    this.rot = el('canvas', 'wf-h-rot', root);
    this.rot.style.display = 'none';
    // Top centre: the one notice that matters now, and a brief kill line under it.
    const notes = el('div', 'wf-h-notes', root);
    this.chip = el('div', 'wf-h-plate wf-h-chip', notes);
    this.kill = el('div', 'wf-h-kill', notes);
    this.kill.style.display = 'none';
    this.infect = el('div', 'wf-h-infect', notes);
    this.infectTitle = el('div', 'wf-h-infect-t', this.infect);
    this.infectSub = el('div', 'wf-h-infect-s', this.infect);
    this.infect.style.display = 'none';
    // TODO(compass): the map is an item. A found or bought compass sets game.ts `hasCompass`; M opens this.
    this.map = el('canvas', 'wf-h-map', root);
    this.map.style.display = 'none';
    this.health = new Orb(root, 'wf-h-orb-hp', true, 3);
    const svg = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>, parent?: SVGElement): SVGElementTagNameMap[K] => {
      const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
      for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
      parent?.appendChild(e);
      return e;
    };
    this.rank = svg('svg', { viewBox: `0 0 ${BOX} ${BOX}`, class: 'wf-h-orb wf-h-orb-hp wf-h-rank' });
    svg('circle', { cx: C, cy: C, r: RING, class: 'wf-h-rank-bed' }, this.rank);
    this.rankArc = svg('circle', { cx: C, cy: C, r: RING, class: 'wf-h-rank-arc', pathLength: 100, transform: `rotate(-90 ${C} ${C})` }, this.rank);
    svg('path', { d: `M${C} ${C - RING - 21}l23 21-23 21-23-21z`, class: 'wf-h-rank-plate' }, this.rank);
    this.rankN = svg('text', { x: C, y: C - RING + 8, 'text-anchor': 'middle' }, this.rank);
    root.appendChild(this.rank);
    this.beast = svg('svg', { viewBox: `0 0 ${BOX} ${BOX}`, class: 'wf-h-orb wf-h-orb-hp wf-h-beast' });
    this.beast.style.display = 'none';
    svg('circle', { cx: C, cy: C, r: BEAST_RING, class: 'wf-h-beast-bed' }, this.beast);
    this.beastArc = svg('circle', { cx: C, cy: C, r: BEAST_RING, class: 'wf-h-beast-arc', pathLength: 100, transform: `rotate(-90 ${C} ${C})` }, this.beast);
    root.appendChild(this.beast);
    this.armour = new Orb(root, 'wf-h-orb-ar', false, 8);
  }

  private rankWas = '';
  private arcWas = 'x';
  private beastWas = '';

  /** Write a string only when it changed (no DOM work on a quiet frame). */
  private set(e: HTMLElement, v: string): void {
    if (this.cache.get(e) === v) return;
    this.cache.set(e, v);
    e.textContent = v;
  }

  /** Same for a style or attribute value, keyed separately from the text. */
  private prop(e: HTMLElement, key: string, v: string, apply: () => void): void {
    let store = this.props.get(e);
    if (!store) this.props.set(e, (store = {}));
    if (store[key] === v) return;
    store[key] = v;
    apply();
  }

  update(f: HudFrame, world: World, me: Soldier, alive: boolean): void {
    this.prop(this.root, 'dead', String(!alive), () => this.root.classList.toggle('wf-h-dead', !alive));
    this.prop(this.root, 'risen', String(f.risen), () => this.root.classList.toggle('wf-h-risen', f.risen));
    if (f.chip) {
      this.set(this.chip, f.chip.text);
      const tone = f.chip.tone;
      this.prop(this.chip, 'tone', tone, () => { this.chip.dataset['tone'] = tone; });
    }
    this.prop(this.chip, 'show', String(!!f.chip), () => { this.chip.style.display = f.chip ? '' : 'none'; });
    const k = f.killLine;
    this.prop(this.kill, 'show', String(!!k), () => { this.kill.style.display = k ? '' : 'none'; });
    if (k) {
      this.set(this.kill, k.text);
      const a = k.alpha.toFixed(2);
      this.prop(this.kill, 'a', a, () => { this.kill.style.opacity = a; });
    }

    const inf = alive ? f.infected : null;
    this.prop(this.infect, 'show', String(!!inf), () => {
      this.infect.style.display = inf ? '' : 'none';
      this.rot.style.display = inf ? '' : 'none';
      this.root.classList.toggle('wf-h-infected', !!inf);
    });
    if (inf) {
      this.set(this.infectTitle, inf.title);
      this.set(this.infectSub, inf.sub);
      this.prop(this.infect, 'loud', String(inf.loud), () => { this.infect.classList.toggle('quiet', !inf.loud); });
      // Painted once per screen size (the rot is static; CSS makes it breathe).
      const w = this.root.clientWidth, h = this.root.clientHeight, size = `${w}x${h}`;
      if (w && h && size !== this.rotSize) { this.rotSize = size; paintRot(this.rot, w, h); }
    }
    const r = f.rank && alive ? f.rank : null, arc = r ? `${(r.k * 100).toFixed(1)} 100` : '', n = r ? String(r.n) : '';
    if (r && n !== this.rankWas) {
      // One flash of the whole ring as the number turns.
      if (Number(n) > Number(this.rankWas) && this.rankWas) this.rank.animate?.([{ filter: 'brightness(3)' }, { filter: 'brightness(1)' }], { duration: 900, easing: 'ease-out' });
      this.rankWas = this.rankN.textContent = n;
    }
    if (arc !== this.arcWas) { this.arcWas = arc; this.rank.style.display = r ? '' : 'none'; this.rankArc.setAttribute('stroke-dasharray', arc); }
    const beast = f.beast && alive ? `${Math.max(0.1, f.beast.hp / f.beast.max * 100).toFixed(1)} 200` : '';
    if (beast !== this.beastWas) { this.beastWas = beast; this.beast.style.display = beast ? '' : 'none'; this.beastArc.setAttribute('stroke-dasharray', beast); }
    const wear = String(f.wear);
    this.prop(this.root, 'wear', wear, () => { this.root.dataset['wear'] = wear; });

    const now = performance.now();
    const hp = Math.max(0, Math.min(1, f.hp / f.hpMax));
    this.health.draw(alive ? hp : 0, f.risen || inf ? ROT : BLOOD, now, f.wear);
    this.armour.draw(Math.max(0, Math.min(1, f.armour / (f.armourMax || 1))), STEEL, now, f.wear);

    this.prop(this.map, 'show', String(f.map), () => { this.map.style.display = f.map ? '' : 'none'; });
    if (f.map && (world.time - this.mapAt >= 0.1 || world.time < this.mapAt)) {
      this.mapAt = world.time;
      paintMap(this.map, world, me, f.mates ?? [], f.marks ?? [], !world.battle);
    }
  }
}

/** The King's sign, on the map and over his head: a three-pointed gold crown, `r` = half its width. */
export function crown(g: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  g.fillStyle = '#ffc545'; g.strokeStyle = '#1a0d04'; g.lineWidth = 1.5; g.lineJoin = 'round';
  g.beginPath();
  g.moveTo(x - r, y + r * 0.7); g.lineTo(x - r, y - r * 0.5); g.lineTo(x - r * 0.5, y + r * 0.05); g.lineTo(x, y - r * 0.85);
  g.lineTo(x + r * 0.5, y + r * 0.05); g.lineTo(x + r, y - r * 0.5); g.lineTo(x + r, y + r * 0.7); g.closePath();
  g.stroke(); g.fill();
}

/** Radiation, on the map and over the Foreman's head: three blades round a dot, `r` = half its width. */
/** The Lamplighter's sign, and Ash's: a small flame. */
export function flame(g: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  g.strokeStyle = '#1a0a02'; g.lineWidth = 1.5; g.lineJoin = 'round';
  for (const [k, color] of [[1, '#ff8a2a'], [0.52, '#ffe08a']] as const) {
    const q = r * k, b = y + r * 0.8;
    g.fillStyle = color;
    g.beginPath(); g.moveTo(x + q * 0.1, b - q * 1.9);
    g.bezierCurveTo(x + q * 0.2, b - q * 1.2, x + q * 0.8, b - q * 1.05, x + q * 0.75, b - q * 0.5);
    g.bezierCurveTo(x + q * 0.7, b, x - q * 0.7, b, x - q * 0.75, b - q * 0.5);
    g.bezierCurveTo(x - q * 0.75, b - q * 1.05, x - q * 0.1, b - q * 1.1, x + q * 0.1, b - q * 1.9);
    g.closePath(); if (k === 1) g.stroke(); g.fill();
  }
}

export function trefoil(g: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  g.fillStyle = '#c6ff3d'; g.strokeStyle = '#0c1404'; g.lineWidth = 1.5;
  for (let i = 0; i < 3; i++) {
    const a = Math.PI / 2 + (i * Math.PI * 2) / 3;
    g.beginPath(); g.arc(x, y, r, a - Math.PI / 6 + Math.PI / 3, a + Math.PI / 6 + Math.PI / 3); g.arc(x, y, r * 0.32, a + Math.PI / 6 + Math.PI / 3, a - Math.PI / 6 + Math.PI / 3, true); g.closePath(); g.stroke(); g.fill();
  }
  g.beginPath(); g.arc(x, y, r * 0.2, 0, Math.PI * 2); g.stroke(); g.fill();
}

/**
 * The round map (a zone battle has its own ground, war-art.ts `drawBattle`): heat rings, Haven, the outposts (the safe one lit), prices on heads, you; every soldier too when
 * `everyone` (the heartbeat sensor's map; the Judge's own only shows who is wanted).
 */
export function paintMap(cv: HTMLCanvasElement, world: World, me: Soldier, mates: readonly { id: string; x: number; y: number }[], marks: readonly MapMark[], everyone: boolean): void {
  const size = cv.clientWidth;
  if (!size) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const px = Math.round(size * dpr);
  if (cv.width !== px) { cv.width = px; cv.height = px; }
  const g = cv.getContext('2d')!;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, size, size);
  const across = world.map.size * TILE, view = world.map.battle?.round, k = view ? size / (view.r * 2.06) : size / across, c = across / 2;
  g.save();
  g.beginPath(); g.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2); g.clip();
  if (view) g.translate(size / 2 - view.x * k, size / 2 - view.y * k);
  if (world.map.battle) drawBattle(g, world.map.battle, k, size, sideIn(world, me.id), world.battle?.zones); else {
  const heat = ['#1b1712', '#211812', '#281813', '#2f1714', '#371514'];
  for (let h = 5; h >= 1; h--) {
    g.fillStyle = heat[h - 1];
    g.beginPath(); g.arc(c * k, c * k, (h / 5) * c * Math.SQRT2 * k, 0, Math.PI * 2); g.fill();
  }
  g.strokeStyle = 'rgba(176,138,74,0.08)'; g.lineWidth = 1;
  for (let i = 1; i < 8; i++) {
    const p = Math.round((i / 8) * size) + 0.5;
    g.beginPath(); g.moveTo(p, 0); g.lineTo(p, size); g.moveTo(0, p); g.lineTo(size, p); g.stroke();
  }
  const ring = (x: number, y: number, r: number, stroke: string, dashed: boolean) => {
    g.fillStyle = 'rgba(127,178,255,0.12)'; g.strokeStyle = stroke; g.lineWidth = 1.5;
    g.setLineDash(dashed ? [3, 3] : []);
    g.beginPath(); g.arc(x * k, y * k, Math.max(4, r * k), 0, Math.PI * 2); g.fill(); g.stroke();
    g.setLineDash([]);
  };
  ring(c, c, HAVEN_RADIUS, '#7fb2ff', false);
  const { index } = activeOutpost(world.time);
  OUTPOSTS.forEach((o, i) => ring(o.x, o.y, OUTPOST_RADIUS, i === index ? '#7fb2ff' : 'rgba(154,140,120,0.5)', i !== index));
  if (melted(world.time)) {
    const x = MELTDOWN.x * k, y = MELTDOWN.y * k, r = MELTDOWN.radius * k;
    g.fillStyle = 'rgba(140,230,40,0.22)'; g.strokeStyle = '#a4ea34'; g.lineWidth = 1.5;
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); g.stroke();
    trefoil(g, x, y - r, Math.max(6, r * 0.36));
  }
  drawPoints(g, world, me.id, k);
  }
  g.fillStyle = '#c0392b';
  const team = new Set(mates.map(m => m.id));
  if (everyone) for (const s of world.soldiers.values()) {
    if (!s.alive || s.id === me.id || team.has(s.id)) continue;
    g.beginPath(); g.arc(s.x * k, s.y * k, 2, 0, Math.PI * 2); g.fill();
  }
  // The supply drop, or whoever carries it off: a red diamond nobody misses.
  const hot = everyone ? world.supply.drop ?? (world.supply.mark ? world.soldiers.get(world.supply.mark.id) : null) : null;
  if (hot) {
    const r = 5 + Math.sin(world.time * 5);
    g.fillStyle = '#ff5a36'; g.strokeStyle = '#000'; g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(hot.x * k, hot.y * k - r); g.lineTo(hot.x * k + r, hot.y * k); g.lineTo(hot.x * k, hot.y * k + r); g.lineTo(hot.x * k - r, hot.y * k); g.closePath(); g.fill(); g.stroke();
  }
  // The Zombie King: a gold crown somewhere in the ring he was last heard in.
  if (world.king.king) {
    const { x, y } = world.king.king.mark, up = world.time >= world.king.king.rises;
    g.fillStyle = 'rgba(255,190,60,0.16)'; g.strokeStyle = '#ffbe3c'; g.lineWidth = 1.5; g.setLineDash([3, 3]);
    g.beginPath(); g.arc(x * k, y * k, KING.markGrid * 0.7 * k, 0, Math.PI * 2); g.fill(); g.stroke(); g.setLineDash([]);
    if (up || Math.sin(world.time * 6) > 0) crown(g, x * k, y * k, 6.5);
  }
  g.fillStyle = '#5fd4c4'; g.strokeStyle = '#000'; g.lineWidth = 1;
  for (const m of mates) {
    g.beginPath(); g.arc(m.x * k, m.y * k, 3.5, 0, Math.PI * 2); g.fill(); g.stroke();
  }
  for (const m of [...marks].sort((a, b) => a.pay - b.pay)) drawMark(g, m.x * k, m.y * k, m);
  if (me.alive) {
    g.save();
    g.translate(me.x * k, me.y * k);
    g.rotate(me.aim);
    g.fillStyle = '#e8dcc4'; g.strokeStyle = '#000'; g.lineWidth = 1;
    g.beginPath(); g.moveTo(6, 0); g.lineTo(-4, -4); g.lineTo(-2, 0); g.lineTo(-4, 4); g.closePath(); g.fill(); g.stroke();
    g.restore();
  }
  g.restore();
  const v = g.createRadialGradient(size / 2, size / 2, size * 0.36, size / 2, size / 2, size / 2);
  v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,0.6)');
  g.fillStyle = v;
  g.beginPath(); g.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2); g.fill();
}

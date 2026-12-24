/**
 * feedback.ts — how a hit feels to the one who fired: the number that jumps off the target, the ticks round the
 * crosshair, and the kill said out loud. Without it a fight is guesswork (Swink's "Game Feel"; Fortnite's hit feedback:
 * white on health, blue on armour, one running number per target, a mark at the crosshair, the elimination in the middle).
 *
 * Only what YOU did shows here. Nothing stays: every piece is gone within two seconds (owner: a minimal HUD).
 */
import type { WarEvent } from '../sim/world';

type Hit = Extract<WarEvent, { type: 'hit' }>;
export type HitTone = 'flesh' | 'armour' | 'broke' | 'kill';

/** Hits on the same body this close together (s) add up into one number: a burst or a shotgun reads as one hit. */
const RUN_S = 0.6;
/** …and this close together on the ground (world px), for the dead, which carry no id in a hit. */
const RUN_PX = 44;
const NUMBER_S = 0.95;
const MARK_S = 0.16;
const KILL_MARK_S = 0.42;
const BANNER_S = 2;
/** Kills this close together count as one run: "x2", "x3". */
const STREAK_S = 6;

const COLOR: Readonly<Record<HitTone, string>> = { flesh: '#f4e9d2', armour: '#8fc0ff', broke: '#cfe4ff', kill: '#ff4a32' };

interface Num { x: number; y: number; n: number; age: number; tone: HitTone; who: string; side: number }

export class HitFeedback {
  private nums: Num[] = [];
  private mark: { age: number; life: number; tone: HitTone; x: number; y: number } | null = null;
  private banner: { text: string; sub: string; age: number; run: number; gold?: boolean } | null = null;
  private lastKill = -99;
  private run = 0;
  private flip = 1;

  /** You hit something. Returns the tone, for the sound. */
  hit(e: Hit): HitTone {
    const tone: HitTone = e.armour === 'broke' ? 'broke' : e.armour ? 'armour' : 'flesh';
    const who = e.victim ?? '';
    const same = this.nums.find(n => n.tone !== 'kill' && n.who === who && n.age < RUN_S && (who || Math.hypot(n.x - e.x, n.y - e.y) < RUN_PX));
    const dmg = e.dmg ?? 0;
    if (same) { same.n += dmg; same.age = 0; same.x = e.x; same.y = e.y; same.tone = tone; }
    else {
      this.flip = -this.flip;
      this.nums.push({ x: e.x, y: e.y, n: dmg, age: 0, tone, who, side: this.flip });
      if (this.nums.length > 12) this.nums.shift();
    }
    if (this.mark?.tone !== 'kill' || this.mark.age > this.mark.life) this.mark = { age: 0, life: MARK_S, tone, x: e.x, y: e.y };
    return tone;
  }

  /** You killed something at (x, y): its number turns red and the crosshair says so. */
  kill(x: number, y: number, who = ''): void {
    const near = this.nums.filter(n => n.age < RUN_S && (who ? n.who === who : !n.who && Math.hypot(n.x - x, n.y - y) < RUN_PX * 1.5)).pop();
    if (near) near.tone = 'kill';
    this.mark = { age: 0, life: KILL_MARK_S, tone: 'kill', x, y };
  }

  /** A soldier down: their name in the middle, and how many in a row. */
  down(text: string, sub: string, now: number): void {
    this.run = now - this.lastKill < STREAK_S ? this.run + 1 : 1;
    this.lastKill = now;
    this.banner = { text, sub, age: 0, run: this.run };
  }

  /** The power cards are up: an upright phone has them where the banner goes, a low window or a phone on its side just under it, so there it goes over the soldier. */
  low = false;

  /** Big words are up. */
  get loud(): boolean { return !!this.banner; }

  /** Something won: a new rank, a horde beaten. Said in gold. */
  won(text: string, sub: string): void { this.banner = { text, sub, age: 0, run: 0, gold: true }; }

  /** Big news is up: smaller words can wait. */
  get saying(): boolean { return !!this.banner; }

  /** You are dead: that is the only news now. */
  hush(): void { this.banner = null; }

  /** Something smaller worth a line in the same place (one more kill on the gun). Never over a soldier's name. */
  note(text: string): void {
    if (!this.banner?.text) this.banner = { text: '', sub: text, age: 0, run: 0 };
  }

  clear(): void { this.nums = []; this.mark = null; this.banner = null; }

  /** Where the lines in the middle stood last frame, so that name plates step over them. */
  box: { x0: number; y0: number; x1: number; y1: number } | null = null;

  /** For tests: what is showing. */
  get showing(): { numbers: { n: number; tone: HitTone }[]; mark: HitTone | null; banner: string | null; run: number } {
    return { numbers: this.nums.map(({ n, tone }) => ({ n: Math.round(n), tone })), mark: this.mark?.tone ?? null, banner: this.banner?.text ?? null, run: this.banner?.run ?? 0 };
  }

  /** `cross`: where the crosshair is; null on a phone, which gets the mark on the target instead. */
  draw(g: CanvasRenderingContext2D, dt: number, toScreen: (x: number, y: number, h: number) => { x: number; y: number }, cross: { x: number; y: number } | null, w: number, h: number): void {
    dt = Math.min(dt, 0.05); // a slow phone still gets to see each one
    this.nums = this.nums.filter(n => (n.age += dt) < NUMBER_S);
    if (this.mark && (this.mark.age += dt) >= this.mark.life) this.mark = null;
    if (this.banner && (this.banner.age += dt) >= BANNER_S) this.banner = null;
    g.save();
    g.textAlign = 'center';
    g.lineJoin = 'round';
    const taken: { x: number; y: number; half: number; size: number }[] = [];
    for (const n of this.nums) {
      const p = toScreen(n.x, n.y, 1.5), k = n.age / NUMBER_S;
      // Out with a pop, then a slow drift up and to one side.
      const pop = 1 + 0.55 * Math.max(0, 1 - n.age / 0.12);
      const size = (n.tone === 'kill' ? 25 : 19 + Math.min(5, n.n / 25)) * pop;
      g.globalAlpha = Math.min(1, (1 - k) / 0.35);
      g.font = `700 ${size.toFixed(1)}px Cinzel, Georgia, "Times New Roman", serif`;
      const s = String(Math.max(1, Math.round(n.n))), half = g.measureText(s).width / 2 + 3;
      const x = p.x + n.side * (16 + 10 * k);
      let y = p.y - 6 - 26 * (1 - (1 - k) ** 2);
      // Two bodies side by side: the second number stands on the first, or "10" and "90" read as "1090".
      for (const o of taken) if (Math.abs(x - o.x) < half + o.half && Math.abs(y - o.y) < Math.max(size, o.size)) y = o.y - o.size;
      taken.push({ x, y, half, size });
      g.lineWidth = 4; g.strokeStyle = 'rgba(8,4,3,0.9)';
      g.strokeText(s, x, y);
      g.fillStyle = COLOR[n.tone];
      g.fillText(s, x, y);
    }
    if (this.mark) {
      const m = this.mark, at = cross ?? toScreen(m.x, m.y, 0.9), k = m.age / m.life, big = m.tone === 'kill';
      g.globalAlpha = Math.min(1, (1 - k) / 0.4);
      const a = (big ? 9 : 7) + 4 * k, b = a + (big ? 11 : 7);
      for (const [width, color] of [[big ? 6 : 4.5, 'rgba(8,4,3,0.85)'], [big ? 3.2 : 2.2, COLOR[m.tone]]] as const) {
        g.lineWidth = width; g.strokeStyle = color; g.lineCap = 'round';
        g.beginPath();
        for (const [sx, sy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) { g.moveTo(at.x + sx * a, at.y + sy * a); g.lineTo(at.x + sx * b, at.y + sy * b); }
        g.stroke();
      }
    }
    this.box = null;
    if (this.banner) {
      const b = this.banner, small = Math.min(w, h) < 480, y = w < h ? h * (this.low ? 0.56 : 0.34) : this.low ? (small ? h * 0.29 : Math.min(h * 0.7, h - 170)) : h * (small ? 0.72 : 0.7); // an upright phone keeps its notices and buttons low
      const slam = 1 + 0.35 * Math.max(0, 1 - b.age / 0.14);
      g.globalAlpha = Math.min(1, (BANNER_S - b.age) / 0.4);
      const line = (s: string, px: number, dy: number, color: string) => {
        do g.font = `700 ${px}px Cinzel, Georgia, "Times New Roman", serif`; while (g.measureText(s).width > w - 220 && --px > 12);
        g.lineWidth = 5; g.strokeStyle = 'rgba(8,4,3,0.85)';
        g.strokeText(s, w / 2, y + dy); g.fillStyle = color; g.fillText(s, w / 2, y + dy);
      };
      if (b.text) line(b.run > 1 ? `${b.text}  ×${b.run}` : b.text, (small ? 20 : 27) * slam, 0, b.gold ? '#ffcf5a' : '#e8402c');
      let half = b.text ? g.measureText(b.text).width / 2 + 20 : 0;
      if (b.sub) { line(b.sub, small ? 12 : 14, small ? 18 : 23, '#e0c38a'); half = Math.max(half, g.measureText(b.sub).width / 2 + 6); }
      this.box = { x0: w / 2 - half, y0: b.text ? y - (small ? 20 : 27) : y + 4, x1: w / 2 + half, y1: y + (small ? 24 : 30) };
    }
    g.restore();
  }
}

/**
 * combat-fx.ts — how a fight looks: muzzle flashes, tracers, what a bullet does to flesh, brick and dust, blood on
 * the street, explosions, and the bursts that reward you. Each is a recipe of a few layers (the way shipped games build
 * them: a flash you barely see, fire, sparks, smoke that lingers, a mark that stays) over two pools, fx/particles.ts
 * and fx/gore.ts: at most three draw calls however many of the dead go down at once.
 *
 * Positions come in tiles (scene units). Nothing here changes the fight: the sim has already decided it.
 */
import type { PointLight, Scene, Vector3 } from 'three';
import { Gore, Mark } from './gore';
import type { GunStyle } from '../gun-style';
import { Cell, Particles } from './particles';

const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T>(of: readonly T[]): T => of[Math.floor(Math.random() * of.length)];

/** Whose blood: the living bleed red, the dead a thick brown black, the swollen ones bile. */
export type Blood = 'red' | 'dead' | 'bile' | 'oil';
const DROP: Readonly<Record<Blood, number>> = { red: 0x7a0a08, dead: 0x4e0a08, bile: 0x7a7a1c, oil: 0x11161c };
const STAIN: Readonly<Record<Blood, number>> = { red: 0xffffff, dead: 0x9a7a70, bile: 0x8fc860, oil: 0x1c242c };

/** How each gun's shot looks: flash size, tracer width, and how many shells' worth of smoke. */
const SHOT: Readonly<Record<string, { flash: number; line: number; smoke: number }>> = {
  warden: { flash: 0.62, line: 0.045, smoke: 1 }, hornet: { flash: 0.66, line: 0.045, smoke: 1 }, ridgeback: { flash: 0.95, line: 0.06, smoke: 1 },
  vigil: { flash: 1.05, line: 0.065, smoke: 2 }, stag: { flash: 1.15, line: 0.075, smoke: 2 }, longreach: { flash: 1.5, line: 0.1, smoke: 4 },
  mule12: { flash: 1.45, line: 0.05, smoke: 4 }, gravedigger: { flash: 1.35, line: 0.08, smoke: 2 },
  // The War Machine's arms: a dozen a second, so each leaves little smoke.
  form_machine: { flash: 0.95, line: 0.06, smoke: 1 },
};
/** The pellets of one shell share one flash. */
const SAME_SHOT_S = 0.03;

interface Hot { x: number; y: number; z: number; power: number; reach: number; life: number; age: number; color: number }

export class CombatFx {
  readonly p: Particles;
  readonly gore: Gore;
  private now = 0;
  private readonly flashed = new Map<string, number>();
  /** Who fired a glowing gun last, and when: what they kill with it goes out in its colours (trophy). */
  private readonly styled = new Map<string, { style: GunStyle; at: number }>();
  /** The one lamp all flashes share: the strongest of the moment has it. */
  private hot: Hot | null = null;
  /** Shots that have not met a body yet this frame: what is left of them hits the wall. */
  ends: { x: number; z: number; h: number; dx: number; dz: number; wall: boolean; style?: GunStyle | null }[] = [];

  constructor(scene: Scene, private readonly toCamera: Vector3, private readonly lamp: PointLight, private readonly phone: boolean) {
    this.p = new Particles(scene, toCamera, phone ? 420 : 900);
    this.gore = new Gore(scene);
  }

  /** Fewer of the small stuff on a phone, and when the screen is already full of it. */
  n(n: number): number {
    const k = (this.phone ? 0.6 : 1) * (this.p.count > (this.phone ? 260 : 600) ? 0.45 : 1);
    return Math.max(1, Math.round(n * k));
  }

  light(x: number, y: number, z: number, power: number, reach: number, life: number, color: number): void {
    const h = this.hot;
    if (h && h.power * (1 - h.age / h.life) > power) return;
    this.hot = { x, y, z, power, reach, life, age: 0, color };
  }

  // ── Guns ──────────────────────────────────────────────────────────────────

  /** A shot from the muzzle to where it ended. `wall`: something solid stopped it. `style`: a glowing gun's colours, over the same flash. */
  shot(by: string, weapon: string, from: { x: number; y: number; z: number }, to: { x: number; z: number }, wall: boolean, style: GunStyle | null = null): void {
    const look = SHOT[weapon] ?? SHOT['ridgeback'];
    let dx = to.x - from.x, dz = to.z - from.z;
    const d = Math.hypot(dx, dz) || 1; dx /= d; dz /= d;
    this.ends.push({ x: to.x, z: to.z, h: from.y, dx, dz, wall, style });
    const glow = style?.shot ? style.glow : null, hot = style?.shot ? style.hot : null;
    if (style?.kill) this.styled.set(by, { style, at: this.now });
    // The tracer: a hot core that runs the line, and the air it leaves shimmering for a moment.
    const run = Math.min(0.09, d / 90), len = Math.min(3.2, d * 0.6);
    this.p.add({ x: from.x + dx * len / 2, y: from.y, z: from.z + dz * len / 2, vx: dx * (d - len) / run, vz: dz * (d - len) / run, life: run + 0.02, cell: Cell.streak, size: look.line * 2.4, long: len / (look.line * 2.4), color: hot ?? 0xffc070, bright: 3.4, glow: 1 });
    this.p.add({ x: from.x + dx * d / 2, y: from.y, z: from.z + dz * d / 2, life: 0.16, cell: Cell.streak, size: look.line * 1.6, long: d / (look.line * 1.6), ax: dx, ay: 0, az: dz, color: glow ?? 0xff9a4a, alpha: glow === null ? 0.3 : 0.7, bright: glow === null ? 1 : 1.8, glow: 1 });
    if (this.now - (this.flashed.get(by) ?? -1) < SAME_SHOT_S) return;
    this.flashed.set(by, this.now);
    const f = look.flash * rnd(0.85, 1.2), at = { x: from.x + dx * f * 0.3, y: from.y, z: from.z + dz * f * 0.3 };
    this.p.add({ ...at, life: 0.055, cell: pick([Cell.muzzleStar, Cell.muzzleFork, Cell.muzzleLong]), size: f, long: 1.05, ax: dx, ay: 0, az: dz, color: glow ?? 0xffa040, bright: 2.6, glow: 1 });
    this.p.add({ x: from.x + dx * 0.05, y: from.y, z: from.z + dz * 0.05, life: 0.05, cell: Cell.burst, size: f * 0.6, rot: rnd(0, 6), color: hot ?? 0xffc880, bright: 2, glow: 1 });
    this.p.add({ ...at, life: 0.09, cell: Cell.dot, size: f * 1.1, color: glow ?? 0xff7a28, alpha: 0.35, glow: 1 });
    if (style) for (let i = style.shot && this.n(style.shot); i > 0; i--) this.p.add({ ...from, vx: dx * rnd(2, 8) + rnd(-2, 2), vy: rnd(-0.3, 2.2), vz: dz * rnd(2, 8) + rnd(-2, 2), fall: -3, drag: 2.5, life: rnd(0.25, 0.6), cell: Cell.streak, size: rnd(0.03, 0.055), long: 5, color: style.hot, bright: 3.5, cool: style.glow, glow: 1 });
    for (let i = this.n(look.smoke); i > 0; i--) this.p.add({ ...at, vx: dx * rnd(0.5, 1.6), vy: rnd(0.2, 0.5), vz: dz * rnd(0.5, 1.6), drag: 3, life: rnd(0.5, 0.9), cell: pick([Cell.wisp, Cell.haze]), size: 0.16, grow: rnd(0.5, 0.9), rot: rnd(0, 6), spin: rnd(-1, 1), color: 0x9a938a, alpha: 0.26, rise: 0.15 });
    for (let i = this.n(3); i > 0; i--) this.p.add({ ...from, vx: dx * rnd(4, 9) + rnd(-1.5, 1.5), vy: rnd(-0.5, 2), vz: dz * rnd(4, 9) + rnd(-1.5, 1.5), fall: -7, life: rnd(0.1, 0.24), cell: Cell.streak, size: 0.03, long: 7, color: 0xffb050, bright: 4, glow: 1 });
    // The case, spinning out to the right of the gun.
    if (weapon !== 'longreach') this.p.add({ x: from.x - dx * 0.4, y: from.y, z: from.z - dz * 0.4, vx: -dz * rnd(1, 1.8), vy: rnd(1.4, 2.2), vz: dx * rnd(1, 1.8), fall: -9, life: 0.9, cell: Cell.streak, size: 0.04, long: 2, color: 0xd8a040, bright: 1.6 });
    this.light(from.x + dx * 0.6, from.y + 0.1, from.z + dz * 0.6, 7 * look.flash, 6, 0.07, glow ?? 0xffb45e);
  }

  /** A glowing gun in somebody's hands, from its grip to its muzzle: the light it trails, and what glints off it. Every frame. */
  gleam(style: GunStyle, from: Vector3, to: Vector3, dt: number): void {
    // A fight needs the room more than a gun's shine does.
    const room = this.p.count < (this.phone ? 200 : 520) ? (this.phone ? 0.5 : 1) : 0;
    const at = (k: number) => ({ x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k, z: from.z + (to.z - from.z) * k });
    // Soft light, each puff outliving the next one's birth, left hanging where the gun was: it streams behind a runner.
    if (Math.random() < 14 * room * dt) this.p.add({ ...at(rnd(0.15, 0.85)), life: 0.5, rise: 0.4, cell: Cell.dot, size: 0.6, grow: 0.8, color: style.glow, alpha: 0.3 * style.halo, glow: 1 });
    if (Math.random() < style.sparks * room * dt) this.p.add({ ...at(rnd(0, 1)), vx: rnd(-0.25, 0.25), vy: style.rise * rnd(0.5, 1.2), vz: rnd(-0.25, 0.25), life: rnd(0.5, 1.1), rise: 0.15, cell: Cell.dot, size: rnd(0.07, 0.13), grow: 0.03, color: style.hot, bright: 3.6, cool: style.glow, glow: 1 });
    // Now and then a star of light flares on the steel.
    if (Math.random() < style.sparks * 0.16 * room * dt) {
      const p = at(rnd(0.1, 1)), star = { ...p, life: 0.34, rise: 0.4, cell: Cell.streak, size: 0.045, long: rnd(10, 16), color: style.hot, bright: 3, glow: 1 };
      this.p.add({ ...star, ax: 0, ay: 1, az: 0 });
      this.p.add({ ...star, ax: 1, ay: 0, az: -1 }); // level on the screen: the camera never turns
    }
  }

  /** Someone died by `by`: if a glowing gun just fired, they go out in its colours. */
  trophy(by: string, x: number, z: number): void {
    const s = this.styled.get(by);
    if (!s || this.now - s.at > 0.35) return;
    const { glow, hot, kill } = s.style, p = this.p;
    p.add({ x, y: 0.05, z, life: 0.5, cell: Cell.ring, size: 0.4, grow: 2.8, flat: true, color: glow, bright: 2, glow: 1 });
    p.add({ x, y: 0.9, z, life: 0.28, cell: Cell.dot, size: 1.7, color: glow, bright: 1.2, glow: 1 });
    for (let i = this.n(kill); i > 0; i--) { const a = rnd(0, 6.28), v = rnd(0.3, 1.6); p.add({ x: x + Math.cos(a) * 0.25, y: rnd(0.2, 1.2), z: z + Math.sin(a) * 0.25, vx: Math.cos(a) * v, vy: rnd(0.8, 3.2), vz: Math.sin(a) * v, fall: -0.8, drag: 1.2, wait: rnd(0, 0.12), life: rnd(0.5, 1.2), cell: Cell.streak, size: rnd(0.035, 0.07), long: 4, color: hot, bright: 3.5, cool: glow, glow: 1 }); }
    this.light(x, 1, z, 16, 6, 0.35, glow);
  }

  /** The shot that met something at (x, z): the way it flew and how high. It no longer hits the wall behind. */
  met(x: number, z: number): { dx: number; dz: number; h: number } {
    const i = this.ends.findIndex(e => Math.hypot(e.x - x, e.z - z) < 0.6);
    if (i >= 0) return this.ends.splice(i, 1)[0];
    // A round that went through and on: the line it flew still tells which way the blood goes.
    return this.ends.find(e => Math.abs((x - e.x) * e.dz - (z - e.z) * e.dx) < 0.5) ?? { dx: 0, dz: 0, h: 0.95 };
  }

  /** A bullet met a body. */
  hit(x: number, z: number, blood: Blood): void {
    const { dx, dz, h } = this.met(x, z);
    const color = DROP[blood];
    // Out of the back, along the shot; a little comes back at the gun.
    for (let k = this.n(9); k > 0; k--) {
      const back = Math.random() < 0.25 ? -0.5 : 1, v = rnd(1.4, 4.6) * back;
      this.p.add({
        x, y: h + rnd(-0.12, 0.12), z, vx: dx * v + rnd(-1, 1), vy: rnd(0.4, 2.6), vz: dz * v + rnd(-1, 1), fall: -10, life: 1.2, cell: Cell.streak, size: rnd(0.045, 0.1), long: 3, color,
        land: Math.random() < 0.4 ? (lx, lz, vx, vz) => this.gore.mark(Mark.spatter, lx, lz, rnd(0.3, 0.65), Math.atan2(vz, vx), { tint: STAIN[blood] }) : () => undefined,
      });
    }
    this.p.add({ x: x + dx * 0.15, y: h, z: z + dz * 0.15, vx: dx * 1.2, vy: 0.3, vz: dz * 1.2, drag: 4, life: 0.32, cell: Cell.dirt, size: 0.3, grow: 0.8, rot: rnd(0, 6), color, alpha: 0.95 });
    this.p.add({ x: x + dx * 0.1, y: h, z: z + dz * 0.1, vx: dx * 0.8, vz: dz * 0.8, drag: 3, life: 0.4, cell: Cell.haze, size: 0.25, grow: 0.85, rot: rnd(0, 6), color, alpha: 0.55 });
    this.p.add({ x, y: h, z, life: 0.05, cell: Cell.burst, size: 0.4, rot: rnd(0, 6), color: 0xffc890, bright: 2.5, glow: 1 });
  }

  /** What a shot does to a wall, or to the street where it runs out. */
  private strike(e: CombatFx['ends'][number]): void {
    const { x, z, h, dx, dz, wall } = e, y = wall ? h : 0.05, style = e.style?.shot ? e.style : null;
    for (let i = this.n(wall ? 8 : 3); i > 0; i--) this.p.add({ x, y, z, vx: -dx * rnd(1, 5) + rnd(-2, 2), vy: rnd(0.5, 3.5), vz: -dz * rnd(1, 5) + rnd(-2, 2), fall: -9, life: rnd(0.15, 0.4), cell: Cell.streak, size: 0.035, long: 6, color: style?.hot ?? 0xffc060, bright: 5, cool: style?.glow ?? 0x802000, glow: 1 });
    this.p.add({ x: x - dx * 0.1, y, z: z - dz * 0.1, vx: -dx * 0.7, vy: 0.4, vz: -dz * 0.7, drag: 2, life: 0.8, cell: Cell.billow, size: 0.18, grow: wall ? 1 : 0.6, rot: rnd(0, 6), spin: rnd(-0.6, 0.6), color: 0x8d7f6c, alpha: 0.5, rise: 0.08 });
    if (!wall) return;
    this.p.add({ x: x - dx * 0.08, y, z: z - dz * 0.08, life: 0.06, cell: Cell.burst, size: 0.55, rot: rnd(0, 6), color: style?.hot ?? 0xffd9a0, bright: 4, glow: 1 });
    if (style) this.p.add({ x: x - dx * 0.08, y, z: z - dz * 0.08, life: 0.3, cell: Cell.dot, size: 0.7, grow: 0.3, color: style.glow, bright: 1.6, glow: 1 });
    for (let i = this.n(4); i > 0; i--) this.p.add({ x, y, z, vx: -dx * rnd(0.6, 2.4) + rnd(-0.8, 0.8), vy: rnd(0.6, 2.4), vz: -dz * rnd(0.6, 2.4) + rnd(-0.8, 0.8), fall: -9, life: 0.8, cell: Cell.chips, size: rnd(0.08, 0.2), rot: rnd(0, 6), spin: rnd(-9, 9), color: 0x7a6250 });
  }

  // ── Death ─────────────────────────────────────────────────────────────────

  /** Somebody went down here: a pool spreads under them, and what the last shot carried lies behind. */
  death(x: number, z: number, blood: Blood, from: { x: number; z: number } | null): void {
    const tint = STAIN[blood], a = from ? Math.atan2(z - from.z, x - from.x) : rnd(0, 6.28), dx = Math.cos(a), dz = Math.sin(a);
    this.gore.mark(Mark.pool, x + dx * 0.35, z + dz * 0.35, rnd(1.2, 1.6), rnd(0, 6.28), { grow: 3.2, tint });
    if (from) this.gore.mark(pick([Mark.spatter, Mark.jet]), x + dx * 0.9, z + dz * 0.9, rnd(1.5, 2.1), a, { tint });
    else this.gore.mark(Mark.burst, x, z, rnd(1.3, 1.8), a, { tint });
    this.p.add({ x, y: 0.9, z, vx: dx, vy: 0.2, vz: dz, drag: 2, life: 0.55, cell: Cell.haze, size: 0.4, grow: 1.5, rot: a, color: DROP[blood], alpha: 0.65 });
    for (let k = this.n(8); k > 0; k--) this.p.add({ x, y: rnd(0.7, 1.2), z, vx: dx * rnd(0.5, 4) + rnd(-1.2, 1.2), vy: rnd(1, 3.4), vz: dz * rnd(0.5, 4) + rnd(-1.2, 1.2), fall: -10, life: 1.2, cell: Cell.streak, size: rnd(0.05, 0.12), long: 2.6, color: DROP[blood], land: () => undefined });
  }

  /** A head goes: a burst at its height, most of it thrown on along the shot. */
  head(x: number, z: number, y: number, blood: Blood, dx: number, dz: number): void {
    const color = DROP[blood];
    this.p.add({ x, y, z, vx: dx * 1.4, vy: 0.5, vz: dz * 1.4, drag: 3, life: 0.45, cell: Cell.dirt, size: 0.4, grow: 1.3, rot: rnd(0, 6), color, alpha: 1 });
    this.p.add({ x: x + dx * 0.2, y, z: z + dz * 0.2, vx: dx, vy: 0.2, vz: dz, drag: 2, life: 0.7, cell: Cell.haze, size: 0.5, grow: 1.6, rot: rnd(0, 6), color, alpha: 0.7 });
    for (let i = this.n(16); i > 0; i--) this.p.add({ x, y, z, vx: dx * rnd(0.5, 5) + rnd(-1.6, 1.6), vy: rnd(0.8, 4.4), vz: dz * rnd(0.5, 5) + rnd(-1.6, 1.6), fall: -10, life: 1.3, cell: Cell.streak, size: rnd(0.05, 0.13), long: 2.8, color,
      land: Math.random() < 0.35 ? (lx, lz, vx, vz) => this.gore.mark(Mark.spatter, lx, lz, rnd(0.35, 0.8), Math.atan2(vz, vx), { tint: STAIN[blood] }) : () => undefined });
    this.gore.gib(x, z, this.n(4), 2.2, dx * 2, dz * 2, 0x3c0a07);
  }

  /** A body meets the street: dust goes out from under it, and what was on it lands round it. */
  thud(x: number, z: number, blood: Blood): void {
    for (let i = this.n(7); i > 0; i--) { const a = rnd(0, 6.28), v = rnd(0.8, 1.7); this.p.add({ x: x + Math.cos(a) * 0.15, y: 0.08, z: z + Math.sin(a) * 0.15, vx: Math.cos(a) * v, vy: rnd(0.1, 0.35), vz: Math.sin(a) * v, drag: 3.2, life: rnd(0.5, 0.9), cell: pick([Cell.haze, Cell.billow]), size: 0.2, grow: rnd(0.5, 0.9), rot: rnd(0, 6), color: 0x8a7a66, alpha: 0.42, rise: 0.08 }); }
    this.gore.mark(Mark.splash, x, z, rnd(0.6, 0.9), rnd(0, 6.28), { tint: STAIN[blood], grow: 0.4 });
  }

  /** A body torn apart: by a blast, or swollen until it went. */
  burstBody(x: number, z: number, blood: Blood, from: { x: number; z: number } | null, size = 1): void {
    const a = from ? Math.atan2(z - from.z, x - from.x) : 0, k = from ? 1.6 : 0;
    this.gore.gib(x, z, this.n(12 * size), 3 * size, Math.cos(a) * k, Math.sin(a) * k, blood === 'bile' ? 0x5a5a18 : blood === 'oil' ? 0x4a5866 : 0x3c0a07, 0.9);
    this.gore.mark(Mark.burst, x, z, rnd(2, 2.6) * size, rnd(0, 6), { tint: STAIN[blood] });
    this.gore.mark(Mark.splash, x, z, rnd(1.3, 1.7) * size, rnd(0, 6), { tint: STAIN[blood], grow: 1 });
    for (let i = this.n(7); i > 0; i--) this.p.add({ x, y: rnd(0.4, 1), z, vx: rnd(-2.6, 2.6), vy: rnd(0.3, 1.8), vz: rnd(-2.6, 2.6), drag: 3.5, life: rnd(0.4, 0.8), cell: pick([Cell.haze, Cell.dirt]), size: 0.4, grow: rnd(1, 1.7) * size, rot: rnd(0, 6), color: DROP[blood], alpha: 0.75 });
  }

  // ── Explosions ────────────────────────────────────────────────────────────

  /** Fire, dirt and a wave through the air: `r` tiles is how far it kills. */
  blast(x: number, z: number, r: number): void {
    const p = this.p;
    p.add({ x, y: 0.7, z, life: 0.08, cell: Cell.dot, size: r * 1.5, color: 0xffb060, bright: 1.1, glow: 1 });
    p.add({ x, y: 0.6, z, life: 0.14, cell: Cell.burst, size: r * 0.9, grow: r * 1.5, rot: rnd(0, 6), color: 0xffb060, bright: 2, glow: 1 });
    p.add({ x, y: 0.05, z, life: 0.34, cell: Cell.ring, size: r * 0.4, grow: r * 2.5, flat: true, color: 0xffa860, alpha: 0.4, glow: 1 });
    p.add({ x, y: 0.07, z, life: 0.9, cell: Cell.haze, size: r * 0.8, grow: r * 3, flat: true, rot: rnd(0, 6), color: 0x7a6c5a, alpha: 0.6 });
    // The film, several times over, each its own size, turn and start: a ball, not a card.
    for (let i = 0; i < (this.phone ? 4 : 6); i++) {
      const a = i * 2.4, d = i ? r * 0.2 : 0;
      p.add({ x: x + Math.cos(a) * d, y: 0.55 + (i % 3) * 0.35, z: z + Math.sin(a) * d, vx: Math.cos(a) * 0.5, vy: 0.55, vz: Math.sin(a) * 0.5, wait: i * 0.025, life: rnd(0.95, 1.35), cell: Cell.film, size: r * rnd(0.85, 1.15) * (i ? 0.85 : 1.3), rot: rnd(-0.7, 0.7) + (i % 2) * 3.14, color: 0xffffff });
    }
    for (let i = this.n(9); i > 0; i--) { const a = rnd(0, 6.28), v = rnd(0.5, 2.2); p.add({ x, y: rnd(0.3, 0.9), z, vx: Math.cos(a) * v, vy: rnd(0.5, 1.3), vz: Math.sin(a) * v, drag: 1.3, wait: rnd(0.12, 0.35), life: rnd(1.8, 3.2), cell: pick([Cell.smoke, Cell.billow, Cell.wisp]), size: r * 0.25, grow: r * rnd(0.55, 0.95), rot: rnd(0, 6), spin: rnd(-0.4, 0.4), color: 0x4a4038, cool: 0x6a625a, alpha: 0.62, rise: 0.12 }); }
    for (let i = this.n(34); i > 0; i--) { const a = rnd(0, 6.28), v = rnd(2.5, 9); p.add({ x, y: 0.4, z, vx: Math.cos(a) * v, vy: rnd(1.5, 7), vz: Math.sin(a) * v, fall: -9, drag: 0.6, life: rnd(0.4, 1.1), cell: Cell.streak, size: rnd(0.035, 0.07), long: 7, color: 0xffb850, bright: 6, cool: 0xa02800, glow: 1 }); }
    for (let i = this.n(12); i > 0; i--) { const a = rnd(0, 6.28), v = rnd(1.5, 5); p.add({ x, y: 0.2, z, vx: Math.cos(a) * v, vy: rnd(2, 6), vz: Math.sin(a) * v, fall: -10, life: rnd(0.8, 1.4), cell: pick([Cell.chips, Cell.dirt]), size: rnd(0.14, 0.4), rot: rnd(0, 6), spin: rnd(-7, 7), color: 0x4c3d30 }); }
    this.gore.mark(Mark.scorch, x, z, r * 1.9, rnd(0, 6));
    this.gore.mark(Mark.crater, x, z, r * 0.95, rnd(0, 6));
    this.light(x, 1.5, z, 42, 11, 0.55, 0xff8a3a);
  }

  /** A swollen one goes up: bile and gas. */
  bileBlast(x: number, z: number, r: number): void {
    const p = this.p;
    p.add({ x, y: 0.7, z, life: 0.12, cell: Cell.dot, size: r * 1.2, color: 0xb8c840, glow: 1 });
    p.add({ x, y: 0.05, z, life: 0.36, cell: Cell.ring, size: r * 0.4, grow: r * 2.4, flat: true, color: 0x98a830, alpha: 0.4, glow: 1 });
    for (let i = this.n(11); i > 0; i--) { const a = rnd(0, 6.28), v = rnd(0.6, 2.6); p.add({ x, y: rnd(0.3, 1), z, vx: Math.cos(a) * v, vy: rnd(0.3, 1.1), vz: Math.sin(a) * v, drag: 1.8, life: rnd(1.2, 2.4), cell: pick([Cell.smoke, Cell.billow]), size: r * 0.25, grow: r * rnd(0.5, 0.85), rot: rnd(0, 6), spin: rnd(-0.4, 0.4), color: 0x8a9430, cool: 0x5a5c34, alpha: 0.6, rise: 0.06 }); }
    this.burstBody(x, z, 'bile', null, 1.5);
    this.light(x, 1.2, z, 14, 7, 0.3, 0xb8d040);
  }

  // ── Creatures (client/forms3d.ts) ─────────────────────────────────────────

  /** Somebody turns into a creature, or back: smoke thick enough to hide the swap, gone in under 0.4 s. `wet`: skin tears. */
  turn(x: number, z: number, wet: boolean): void {
    const p = this.p, c = this.toCamera;
    // Between the lens and the body, and never thinned on a full screen: a gap here shows the trick.
    for (let i = 0; i < 18; i++) { const a = i * 2.4, d = 0.1 + (i % 3) * 0.16; p.add({ x: x + Math.cos(a) * d + c.x * 1.4, y: (i % 5) * 0.32 - 0.05 + c.y * 1.4, z: z + Math.sin(a) * d + c.z * 1.4, vx: Math.cos(a) * 1.1, vy: 0.7, vz: Math.sin(a) * 1.1, drag: 2, life: rnd(0.3, 0.38), cell: i % 2 ? Cell.smoke : Cell.billow, size: 1.15, grow: 1.9, rot: rnd(0, 6), spin: rnd(-1.5, 1.5), color: 0x15100e, alpha: 1 }); }
    for (let i = this.n(5); i > 0; i--) { const a = rnd(0, 6.28); p.add({ x, y: rnd(0.2, 1), z, vx: Math.cos(a) * 1.6, vy: rnd(0.4, 1), vz: Math.sin(a) * 1.6, drag: 2.4, wait: 0.1, life: rnd(0.6, 1), cell: Cell.wisp, size: 0.5, grow: 1.3, rot: rnd(0, 6), color: 0x2a201c, alpha: 0.4, rise: 0.15 }); }
    for (let i = this.n(22); i > 0; i--) { const a = rnd(0, 6.28), v = rnd(0.6, 3); p.add({ x, y: rnd(0.2, 1.2), z, vx: Math.cos(a) * v, vy: rnd(1, 4.2), vz: Math.sin(a) * v, fall: -3, drag: 0.8, life: rnd(0.4, 0.9), cell: Cell.streak, size: rnd(0.04, 0.07), long: 4, color: 0xff7a28, bright: 4, cool: 0x7a1400, glow: 1 }); }
    p.add({ x, y: 0.05, z, life: 0.32, cell: Cell.ring, size: 0.6, grow: 4.4, flat: true, color: 0xff4a1c, bright: 1.4, alpha: 0.7, glow: 1 });
    this.light(x, 1.2, z, 18, 7, 0.35, 0xff5a24);
    if (!wet) return;
    this.gore.mark(Mark.burst, x, z, rnd(1.4, 1.8), rnd(0, 6), { tint: STAIN.red });
    this.gore.gib(x, z, this.n(5), 2.4, 0, 0, 0x3c0a07, 0.9);
    for (let i = this.n(6); i > 0; i--) p.add({ x, y: rnd(0.5, 1.2), z, vx: rnd(-2, 2), vy: rnd(0.3, 1.4), vz: rnd(-2, 2), drag: 3, life: rnd(0.3, 0.5), cell: pick([Cell.haze, Cell.dirt]), size: 0.35, grow: 1.1, rot: rnd(0, 6), color: DROP.red, alpha: 0.85 });
  }

  /** Dust thrown outward along the ground from a circle of `r` tiles. */
  private dust(x: number, z: number, r: number, n: number): void {
    for (let i = this.n(n), m = i; i > 0; i--) { const a = i / m * 6.283 + rnd(-0.2, 0.2), v = r * rnd(1.6, 2.6); this.p.add({ x: x + Math.cos(a) * 0.3, y: 0.12, z: z + Math.sin(a) * 0.3, vx: Math.cos(a) * v, vy: rnd(0.2, 0.7), vz: Math.sin(a) * v, drag: 2.6, life: rnd(0.6, 1.1), cell: pick([Cell.billow, Cell.haze, Cell.smoke]), size: 0.35, grow: rnd(0.9, 1.5), rot: rnd(0, 6), spin: rnd(-0.6, 0.6), color: 0xa08e76, bright: 1.7, alpha: 0.7, rise: 0.08 }); }
  }

  /** The ground is struck: a wave as wide as it hits (`r` tiles), dust, stones. `k` 1 the slam, less for the lesser blows. */
  slam(x: number, z: number, r: number, k = 1): void {
    const p = this.p;
    p.add({ x, y: 0.05, z, life: 0.4, cell: Cell.ring, size: r * 0.5, grow: r * 2.2, flat: true, color: 0xffa050, bright: 1.2, alpha: 0.75 * k, glow: 1 });
    p.add({ x, y: 0.07, z, life: 0.75, cell: Cell.haze, size: r * 0.7, grow: r * 2.4, flat: true, rot: rnd(0, 6), color: 0xa08e76, bright: 1.6, alpha: 0.7 * k });
    this.dust(x, z, r, 16 * k);
    for (let i = this.n(16 * k); i > 0; i--) { const a = rnd(0, 6.28), v = rnd(0.8, 3.4); p.add({ x, y: 0.1, z, vx: Math.cos(a) * v, vy: rnd(1.8, 5), vz: Math.sin(a) * v, fall: -10, life: rnd(0.6, 1), cell: pick([Cell.chips, Cell.dirt]), size: rnd(0.12, 0.32), rot: rnd(0, 6), spin: rnd(-7, 7), color: 0x5c4c3c }); }
    if (k < 1) return;
    this.gore.mark(Mark.crater, x, z, r * 0.75, rnd(0, 6));
    this.light(x, 0.8, z, 16, 7, 0.2, 0xffa050);
  }

  /** A body flung from here to there in one bound: what it leaves in the air, dust for a leap, dark and blood red for a dive. */
  dash(from: { x: number; z: number }, to: { x: number; z: number }, y: number, dive: boolean): void {
    const dx = to.x - from.x, dz = to.z - from.z, d = Math.hypot(dx, dz) || 1, ux = dx / d, uz = dz / d, run = d / 26; // BEAST.dash
    if (!dive) this.dust(from.x, from.z, 0.8, 6);
    for (let i = this.n(d * 2.4); i > 0; i--) {
      const k = Math.random(), side = rnd(-0.28, 0.28);
      this.p.add({ x: from.x + dx * k - uz * side, y: y + rnd(-0.35, 0.35), z: from.z + dz * k + ux * side, vx: ux * 1.4, vy: 0.1, vz: uz * 1.4, drag: 3, wait: k * run, life: rnd(0.28, 0.5), cell: pick([Cell.wisp, Cell.smoke]), size: 0.5, grow: 0.95, rot: rnd(0, 6), color: dive ? 0x1c0c0e : 0x4a4038, alpha: dive ? 0.75 : 0.5 });
    }
    // Claws or wing tips draw lines through the air.
    for (const side of dive ? [-0.42, 0, 0.42] : [-0.2, 0.2]) this.p.add({ x: from.x + dx / 2 - uz * side, y: y + (side ? 0 : 0.15), z: from.z + dz / 2 + ux * side, wait: run * 0.5, life: 0.26, cell: Cell.streak, size: 0.1, long: d / 0.1, ax: ux, ay: 0, az: uz, color: dive ? 0xff2a18 : 0xffb070, bright: 1.6, alpha: 0.6, glow: 1 });
  }

  /** Three claws through the air in front of it. */
  claws(x: number, z: number, y: number, aim: number, reach: number): void {
    const dx = Math.cos(aim), dz = Math.sin(aim), way = Math.random() < 0.5 ? -1 : 1;
    for (let i = -1; i <= 1; i++) this.p.add({ x: x + dx * (reach * 0.55 + i * 0.12), y: y + i * 0.13, z: z + dz * (reach * 0.55 + i * 0.12), wait: 0.05, life: 0.13, cell: Cell.streak, size: 0.07, long: reach * 6, ax: -dz * way, ay: -0.55, az: dx * way, color: 0xffd0a0, bright: 1.3, alpha: 0.7, glow: 1 });
  }

  /** Spit: a green gob that runs the line and bursts where it ends. */
  gob(from: { x: number; y: number; z: number }, to: { x: number; z: number }): void {
    const p = this.p, dx = to.x - from.x, dz = to.z - from.z, d = Math.hypot(dx, dz) || 1, run = Math.max(0.05, d / 45), fly = { vx: dx / run, vz: dz / run }; // fast enough to read as the hit it already is
    p.add({ ...from, ...fly, life: run, cell: Cell.streak, size: 0.26, long: 4, color: 0x8fe02a, bright: 2.2, glow: 1 });
    p.add({ ...from, ...fly, life: run, cell: Cell.dot, size: 0.55, color: 0x5aa818, alpha: 0.8, glow: 1 });
    for (let i = this.n(5); i > 0; i--) { const k = Math.random(); p.add({ x: from.x + dx * k, y: from.y, z: from.z + dz * k, vy: 0.2, fall: -6, wait: k * run, life: rnd(0.3, 0.5), cell: Cell.streak, size: 0.06, long: 2, color: 0x7ab828, bright: 1.4 }); }
    for (let i = this.n(8); i > 0; i--) p.add({ x: to.x, y: from.y, z: to.z, vx: rnd(-2, 2), vy: rnd(0.4, 2.6), vz: rnd(-2, 2), fall: -9, wait: run, life: 0.6, cell: Cell.streak, size: rnd(0.05, 0.1), long: 2.6, color: 0x7ab828, bright: 1.5 });
    p.add({ x: to.x, y: from.y, z: to.z, wait: run, life: 0.35, cell: Cell.haze, size: 0.3, grow: 0.95, rot: rnd(0, 6), color: 0x6a9a24, alpha: 0.8 });
  }

  /** Silk bursts over a circle of `r` tiles (the web itself lies on the ground: client/forms3d.ts). */
  silk(from: { x: number; y: number; z: number }, to: { x: number; z: number }, r: number): void {
    const dx = to.x - from.x, dz = to.z - from.z, d = Math.hypot(dx, dz) || 1;
    this.p.add({ x: from.x + dx / 2, y: 0.5, z: from.z + dz / 2, life: 0.22, cell: Cell.streak, size: 0.16, long: d / 0.16, ax: dx, ay: 0, az: dz, color: 0xd8dccf, alpha: 0.8 });
    for (let i = this.n(12); i > 0; i--) { const a = rnd(0, 6.28), v = r * rnd(2, 4); this.p.add({ x: to.x, y: 0.5, z: to.z, vx: Math.cos(a) * v, vy: rnd(0.2, 1.4), vz: Math.sin(a) * v, drag: 3, fall: -2, life: rnd(0.3, 0.55), cell: Cell.streak, size: 0.05, long: 12, color: 0xe0e4d8, alpha: 0.8 }); }
    for (let i = this.n(5); i > 0; i--) this.p.add({ x: to.x + rnd(-1, 1), y: 0.3, z: to.z + rnd(-1, 1), life: rnd(0.4, 0.7), cell: Cell.haze, size: 0.5, grow: 1.5, rot: rnd(0, 6), color: 0xb8bcae, alpha: 0.35 });
  }

  /** A rocket: the kick at the shoulder, a line of smoke, and the blast that kills `r` tiles round. */
  rocket(from: { x: number; y: number; z: number }, to: { x: number; z: number }, r: number): void {
    const p = this.p, dx = to.x - from.x, dz = to.z - from.z, d = Math.hypot(dx, dz) || 1, drop = 0.4 - from.y;
    p.add({ ...from, life: 0.09, cell: Cell.muzzleStar, size: 1.5, long: 1.05, ax: dx, ay: 0, az: dz, color: 0xffa040, bright: 2.6, glow: 1 });
    for (let i = this.n(4); i > 0; i--) p.add({ ...from, vx: -dx / d * rnd(1, 3), vy: rnd(0, 0.6), vz: -dz / d * rnd(1, 3), drag: 2.4, life: rnd(0.5, 0.9), cell: Cell.billow, size: 0.4, grow: 1.2, rot: rnd(0, 6), color: 0x8a8278, alpha: 0.6 });
    for (let i = this.n(d * 2.2), m = i; i > 0; i--) { const k = (i - 0.5) / m; p.add({ x: from.x + dx * k, y: from.y + drop * k, z: from.z + dz * k, vx: rnd(-0.2, 0.2), vy: 0.15, vz: rnd(-0.2, 0.2), life: rnd(0.5, 0.7) + k * 0.4, cell: pick([Cell.smoke, Cell.wisp]), size: 0.26, grow: 0.8, rot: rnd(0, 6), color: 0x8a8278, alpha: 0.6 }); }
    p.add({ x: from.x + dx / 2, y: from.y + drop / 2, z: from.z + dz / 2, life: 0.16, cell: Cell.streak, size: 0.14, long: d / 0.14, ax: dx, ay: drop, az: dz, color: 0xff8a34, bright: 2.4, alpha: 0.9, glow: 1 });
    this.blast(to.x, to.z, r);
  }

  /** A scream you can see: rings run out as far as the dead hear it (`r` tiles). */
  scream(x: number, z: number, r: number): void {
    for (let i = 0; i < 3; i++) this.p.add({ x, y: 0.06, z, wait: i * 0.13, life: 0.75, cell: Cell.ring, size: 0.8, grow: r * 2, flat: true, color: 0xff3a22, bright: 1.1, alpha: 0.38 - i * 0.09, glow: 1 });
    for (let i = this.n(8); i > 0; i--) { const a = rnd(0, 6.28); this.p.add({ x, y: 1.1, z, vx: Math.cos(a) * 3, vy: rnd(-0.2, 0.6), vz: Math.sin(a) * 3, drag: 2, life: rnd(0.35, 0.6), cell: Cell.haze, size: 0.3, grow: 1.2, rot: a, color: 0x4e0a08, alpha: 0.5 }); }
  }

  /** Plate is hit: sparks, no blood. */
  sparks(x: number, z: number, y: number): void {
    for (let i = this.n(10); i > 0; i--) this.p.add({ x, y, z, vx: rnd(-4, 4), vy: rnd(0.5, 4), vz: rnd(-4, 4), fall: -9, life: rnd(0.15, 0.4), cell: Cell.streak, size: 0.035, long: 6, color: 0xffb050, bright: 5, cool: 0x802000, glow: 1 });
  }

  // ── Buildings (sim/buildings.ts) ───────────────────────────────────────────

  /** Something thrown in an arc from `from` to the ground at `to`; it lands `s` seconds later. Its height and pull, for whoever adds the picture. */
  private arc(from: { x: number; y: number; z: number }, to: { x: number; z: number }, s: number, pull: number): { x: number; y: number; z: number; vx: number; vy: number; vz: number; fall: number } {
    return { ...from, vx: (to.x - from.x) / s, vy: (0.5 * pull * s * s - from.y) / s, vz: (to.z - from.z) / s, fall: -pull };
  }

  /** The hive's spitter: a glob of acid with drops strung out behind it, and a splash. */
  spit(from: { x: number; y: number; z: number }, to: { x: number; z: number }): void {
    const s = 0.12 + Math.hypot(to.x - from.x, to.z - from.z) * 0.035, orange = 0xe08a18, green = 0x9aa81c;
    for (let i = this.n(6); i > 0; i--) this.p.add({ ...this.arc(from, { x: to.x + rnd(-0.12, 0.12), z: to.z + rnd(-0.12, 0.12) }, s, 6), wait: i * 0.016, life: s, cell: Cell.streak, size: rnd(0.1, 0.17), long: 2.4, color: i % 2 ? green : orange, bright: 2, glow: 0.7, land: () => undefined });
    this.p.add({ ...this.arc(from, to, s, 6), life: s, cell: Cell.dot, size: 0.36, grow: 0.3, color: orange, bright: 2.6, glow: 0.8, land: () => undefined });
    this.p.add({ ...from, life: 0.1, cell: Cell.burst, size: 0.5, rot: rnd(0, 6), color: orange, bright: 1.6, glow: 1 });
    for (let i = this.n(6); i > 0; i--) this.p.add({ x: to.x, y: 0.3, z: to.z, wait: s, vx: rnd(-1.6, 1.6), vy: rnd(0.8, 2.4), vz: rnd(-1.6, 1.6), fall: -8, life: 0.5, cell: Cell.streak, size: 0.07, long: 2.5, color: i % 2 ? green : orange, bright: 1.6, glow: 0.7, land: () => undefined });
    this.p.add({ x: to.x, y: 0.3, z: to.z, wait: s, vy: 0.3, life: 0.6, cell: Cell.haze, size: 0.3, grow: 1, rot: rnd(0, 6), color: green, alpha: 0.5 });
  }

  /** The howitzer's shell going up and over; gives back when it lands (s). The burst is the caller's, with `blast`. */
  lob(from: { x: number; y: number; z: number }, to: { x: number; z: number }): number {
    const s = 0.3 + Math.hypot(to.x - from.x, to.z - from.z) * 0.03;
    this.p.add({ ...from, life: 0.08, cell: Cell.burst, size: 1.5, rot: rnd(0, 6), color: 0xffb060, bright: 2.4, glow: 1 });
    for (let i = this.n(6); i > 0; i--) this.p.add({ ...from, vx: (to.x - from.x) * rnd(0.05, 0.3) + rnd(-0.5, 0.5), vy: rnd(0.3, 1.4), vz: (to.z - from.z) * rnd(0.05, 0.3) + rnd(-0.5, 0.5), drag: 2.5, life: rnd(0.7, 1.4), cell: pick([Cell.billow, Cell.wisp]), size: 0.35, grow: rnd(1, 1.6), rot: rnd(0, 6), spin: rnd(-0.6, 0.6), color: 0x8a8074, alpha: 0.5, rise: 0.08 });
    this.p.add({ ...this.arc(from, to, s, 16), life: s + 0.1, cell: Cell.streak, size: 0.2, long: 2.2, color: 0x2a2622, bright: 1, land: () => undefined });
    for (let i = this.n(5); i > 0; i--) this.p.add({ ...this.arc(from, to, s, 16), wait: i * 0.014, life: s + 0.1, cell: Cell.streak, size: 0.09, long: 4, color: 0xffa040, bright: 2.4, alpha: 0.7, glow: 1, land: () => undefined });
    this.light(from.x, from.y + 0.3, from.z, 16, 7, 0.12, 0xffb45e);
    return s;
  }

  /** Smoke off something that will not stand much longer. */
  smoulder(x: number, z: number): void {
    this.p.add({ x: x + rnd(-0.25, 0.25), y: rnd(0.5, 0.9), z: z + rnd(-0.25, 0.25), vx: rnd(0, 0.25), vy: rnd(0.5, 0.9), vz: rnd(-0.2, 0.05), life: rnd(1.4, 2.2), cell: pick([Cell.smoke, Cell.wisp, Cell.billow]), size: 0.3, grow: rnd(0.9, 1.4), rot: rnd(0, 6), spin: rnd(-0.5, 0.5), color: 0x35302b, alpha: 0.6, rise: 0.2 });
    if (Math.random() < 0.5) this.p.add({ x: x + rnd(-0.3, 0.3), y: 0.6, z: z + rnd(-0.3, 0.3), vx: rnd(-0.3, 0.3), vy: rnd(0.8, 1.8), vz: rnd(-0.3, 0.3), life: rnd(0.5, 1), cell: Cell.streak, size: 0.035, long: 3, color: 0xff9030, bright: 4, cool: 0xa02800, glow: 1 });
  }

  /** A building comes down: planks, plates and sand, or everything that was alive in it. */
  collapse(x: number, z: number, alive: boolean): void {
    if (alive) this.burstBody(x, z, 'red', null, 1.5);
    for (let i = this.n(20); i > 0; i--) { const a = rnd(0, 6.28), v = rnd(0.8, 3.6); this.p.add({ x: x + Math.cos(a) * 0.3, y: rnd(0.2, 1), z: z + Math.sin(a) * 0.3, vx: Math.cos(a) * v, vy: rnd(1.5, 5), vz: Math.sin(a) * v, fall: -10, life: rnd(0.8, 1.5), cell: alive ? Cell.dirt : pick([Cell.chips, Cell.chips, Cell.dirt]), size: rnd(0.15, 0.42), rot: rnd(0, 6), spin: rnd(-8, 8), color: alive ? 0x5a1a14 : pick([0x5a5c40, 0x6a6660, 0x7a5c3c]) }); }
    for (let i = this.n(9); i > 0; i--) { const a = rnd(0, 6.28), v = rnd(0.5, 1.8); this.p.add({ x, y: rnd(0.2, 0.7), z, vx: Math.cos(a) * v, vy: rnd(0.3, 1), vz: Math.sin(a) * v, drag: 1.6, life: rnd(1.2, 2.4), cell: pick([Cell.smoke, Cell.billow]), size: 0.5, grow: rnd(1.3, 2.1), rot: rnd(0, 6), spin: rnd(-0.4, 0.4), color: alive ? 0x5a3a30 : 0x7a6e5e, alpha: 0.6, rise: 0.08 }); }
    this.p.add({ x, y: 0.05, z, life: 0.4, cell: Cell.ring, size: 0.6, grow: 4, flat: true, color: alive ? 0xff5a20 : 0xffa860, alpha: 0.5, glow: 1 });
    this.gore.mark(Mark.scorch, x, z, 2.2, rnd(0, 6));
    this.light(x, 1.2, z, 20, 8, 0.35, alive ? 0xff5a28 : 0xff9a4a);
  }

  // ── Rewards and wood ──────────────────────────────────────────────────────

  /** A new rank: gold runs up round you. */
  glory(x: number, z: number): void {
    const p = this.p, gold = 0xff9a2c;
    p.add({ x, y: 0.04, z, life: 0.75, cell: Cell.ring, size: 0.5, grow: 4.6, flat: true, color: gold, bright: 2.4, glow: 1 });
    p.add({ x, y: 0.05, z, life: 1.3, cell: Cell.burst, size: 1.4, grow: 3.6, flat: true, rot: rnd(0, 6), spin: 0.5, color: gold, bright: 1.6, alpha: 0.8, glow: 1 });
    p.add({ x, y: 1.4, z, life: 0.85, cell: Cell.streak, size: 1.5, grow: 0.4, long: 3.4, ax: 0, ay: 1, az: 0, color: 0xffa83c, bright: 1.1, alpha: 0.5, glow: 1 });
    p.add({ x, y: 0.9, z, life: 0.3, cell: Cell.dot, size: 2.6, color: gold, bright: 0.8, glow: 1 });
    for (let i = this.n(44); i > 0; i--) { const a = rnd(0, 6.28), d = rnd(0.25, 0.8), v = rnd(0.2, 1); p.add({ x: x + Math.cos(a) * d, y: rnd(0, 0.5), z: z + Math.sin(a) * d, vx: Math.cos(a) * v, vy: rnd(1.4, 4.6), vz: Math.sin(a) * v, fall: -1.5, drag: 0.9, wait: rnd(0, 0.35), life: rnd(0.6, 1.4), cell: Cell.streak, size: rnd(0.04, 0.08), long: 4, color: 0xffd27a, bright: 4, cool: 0xc05a10, glow: 1 }); }
    this.light(x, 1.4, z, 30, 9, 0.7, gold);
  }

  /** The Grave power: one of the dead goes off among the others. */
  grave(x: number, z: number): void {
    const p = this.p;
    this.burstBody(x, z, 'dead', null, 1.35);
    p.add({ x, y: 0.05, z, life: 0.45, cell: Cell.ring, size: 0.4, grow: 4.4, flat: true, color: 0xff2a14, bright: 2.2, glow: 1 });
    p.add({ x, y: 0.8, z, life: 0.22, cell: Cell.arcs, size: 1.2, grow: 2.6, rot: rnd(0, 6), color: 0xff3a1c, bright: 3.5, glow: 1 });
    p.add({ x, y: 0.7, z, life: 0.2, cell: Cell.dot, size: 2.8, color: 0xc01008, bright: 1.8, glow: 1 });
    for (let i = this.n(16); i > 0; i--) { const a = rnd(0, 6.28), v = rnd(2, 5.5); p.add({ x, y: 0.7, z, vx: Math.cos(a) * v, vy: rnd(0.8, 3.6), vz: Math.sin(a) * v, fall: -7, life: rnd(0.35, 0.8), cell: Cell.streak, size: 0.07, long: 5, color: 0xff4020, bright: 3, cool: 0x500400, glow: 1 }); }
    this.light(x, 1, z, 26, 8, 0.3, 0xff3a20);
  }

  /** Planks fly from a crate. */
  planks(x: number, z: number): void {
    for (let i = this.n(16); i > 0; i--) this.p.add({ x, y: 0.4, z, vx: rnd(-2.6, 2.6), vy: rnd(2, 4.6), vz: rnd(-2.6, 2.6), fall: -9, life: rnd(0.7, 1.1), cell: Cell.streak, size: 0.12, long: rnd(2, 5), color: 0x7a5432 });
    for (let i = this.n(6); i > 0; i--) this.p.add({ x, y: 0.4, z, vx: rnd(-1.5, 1.5), vy: rnd(0.3, 1), vz: rnd(-1.5, 1.5), drag: 2, life: rnd(0.7, 1.2), cell: Cell.billow, size: 0.4, grow: 1.4, rot: rnd(0, 6), color: 0x8a7860, alpha: 0.55, rise: 0.1 });
  }

  /** The flash of a stun grenade. */
  dazzle(x: number, z: number): void {
    this.p.add({ x, y: 0.6, z, life: 0.22, cell: Cell.dot, size: 9, color: 0xeaf2ff, bright: 5, glow: 1 });
    this.p.add({ x, y: 0.6, z, life: 0.3, cell: Cell.burst, size: 3, grow: 6, color: 0xffffff, bright: 4, glow: 1 });
    this.light(x, 1.4, z, 120, 16, 0.35, 0xdfe8ff);
  }

  /** Dust off a boot. */
  step(x: number, z: number): void {
    this.p.add({ x, y: 0.06, z, vx: rnd(-0.2, 0.2), vy: 0.18, vz: rnd(-0.2, 0.2), life: 0.6, cell: Cell.haze, size: 0.14, grow: 0.5, rot: rnd(0, 6), color: 0x8a7a66, alpha: 0.24, rise: 0.15 });
  }

  // ── Frame ─────────────────────────────────────────────────────────────────

  /** The brightest flash of this moment (tiles), `k` 1 as it goes off … 0. */
  get flash(): { x: number; y: number; z: number; reach: number; k: number } | null {
    const h = this.hot;
    return h && { x: h.x, y: h.y, z: h.z, reach: h.reach, k: 1 - h.age / h.life };
  }

  clear(): void { this.p.clear(); this.gore.clear(); this.ends.length = 0; this.hot = null; }

  /** `day` 0 … 1: how much light there is for smoke and dust to stand in. */
  update(dt: number, day: number): void {
    this.now += dt;
    for (const e of this.ends.splice(0)) this.strike(e);
    this.p.update(dt, 0.16 + 0.6 * day);
    this.gore.update(dt);
    const h = this.hot;
    // Put out by intensity, never by `visible`: hiding a lamp makes every material compile again.
    if (h && (h.age += dt) < h.life) {
      this.lamp.position.set(h.x, h.y, h.z);
      this.lamp.color.setHex(h.color);
      this.lamp.distance = h.reach;
      this.lamp.intensity = h.power * (1 - h.age / h.life) ** 1.5;
    } else { this.hot = null; this.lamp.intensity = 0; }
  }
}

/**
 * machine-fx.ts — what the machines' fighting looks like: cold white-blue shots, sparks instead of blood, the mender's
 * weld, the drone's mark, the smoke of a wreck, and the shapes on the ground that warn of a blow.
 *
 * Everything but the ground shapes goes into the fight's own particles (combat-fx.ts), so it adds no draw call; the
 * shapes are one more, and only while there are any. No light is added: the flash lamp is shared.
 */
import { DoubleSide, InstancedBufferAttribute, InstancedMesh, Matrix4, PlaneGeometry, Quaternion, type Scene, ShaderMaterial, Vector3 } from 'three';
import { WARNING_GLSL } from '../king3d';
import type { CombatFx } from './combat-fx';
import { Mark } from './gore';
import { Cell } from './particles';

const COLD = 0x8fd0ff, WHITE = 0xe4f4ff, HOT = 0xffb050, CORE = 0xff8a30;
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T>(of: readonly T[]): T => of[Math.floor(Math.random() * of.length)];
export interface P3 { x: number; y: number; z: number }

export class MachineFx {
  private readonly tells: Tells;
  constructor(scene: Scene, private readonly c: CombatFx) { this.tells = new Tells(scene); }

  // ── Shots ─────────────────────────────────────────────────────────────────

  /** `heavy` 0 the android's rifle … 1 the sentinel's cannon. */
  shot(from: P3, to: P3, heavy: number, wall: boolean): void {
    const p = this.c.p, dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z, d = Math.hypot(dx, dy, dz) || 1, a = { ax: dx, ay: dy, az: dz }, wide = 0.06 + 0.2 * heavy;
    const mid = { x: from.x + dx / 2, y: from.y + dy / 2, z: from.z + dz / 2 };
    const run = Math.min(0.09, d / 90), len = Math.min(3 + heavy * 4, d * 0.7), k = (d - len) / d / run;
    p.add({ x: from.x + dx * len / d / 2, y: from.y, z: from.z + dz * len / d / 2, vx: dx * k, vy: dy * k, vz: dz * k, life: run + 0.03, cell: Cell.streak, size: wide * 2, long: len / (wide * 2), color: WHITE, bright: 2.6, glow: 1 });
    p.add({ ...mid, ...a, life: 0.16 + 0.3 * heavy, cell: Cell.streak, size: wide * 2.2, long: d / (wide * 2.2), color: COLD, bright: 1 + heavy, alpha: 0.5, glow: 1 });
    this.muzzle(from, dx / d, dz / d, 0.8 + heavy * 1.3);
    if (heavy > 0.5) { this.impact(to, dx / d, dz / d, 1.6); this.c.gore.mark(Mark.scorch, to.x, to.z, 1.5, rnd(0, 6)); }
    else if (wall) this.impact(to, dx / d, dz / d, 0.7);
  }

  private muzzle(from: P3, dx: number, dz: number, f: number): void {
    const p = this.c.p, at = { x: from.x + dx * f * 0.25, y: from.y, z: from.z + dz * f * 0.25 };
    p.add({ ...at, life: 0.06, cell: pick([Cell.muzzleStar, Cell.muzzleLong]), size: f, ax: dx, ay: 0, az: dz, long: 1.05, color: COLD, bright: 2.6, glow: 1 });
    p.add({ ...from, life: 0.09, cell: Cell.dot, size: f * 1.2, color: 0x5aa8ff, alpha: 0.5, glow: 1 });
    this.c.light(from.x + dx * 0.5, from.y + 0.1, from.z + dz * 0.5, 9 * f, 6, 0.09, 0x9fd4ff);
  }

  /** Where a heavy shot ends: a cold burst, stone and dust. */
  impact(at: P3, dx: number, dz: number, r: number): void {
    const p = this.c.p, y = Math.max(0.15, at.y * 0.5);
    p.add({ x: at.x, y, z: at.z, life: 0.1, cell: Cell.burst, size: r * 0.9, grow: r * 1.5, rot: rnd(0, 6), color: COLD, bright: 2.4, glow: 1 });
    if (r > 1) p.add({ x: at.x, y: 0.05, z: at.z, life: 0.3, cell: Cell.ring, size: r * 0.4, grow: r * 1.8, flat: true, color: COLD, alpha: 0.6, glow: 1 });
    for (let i = this.c.n(8 * r); i > 0; i--) p.add({ x: at.x, y, z: at.z, vx: -dx * rnd(0, 3) + rnd(-3, 3), vy: rnd(1, 5), vz: -dz * rnd(0, 3) + rnd(-3, 3), fall: -9, life: rnd(0.2, 0.55), cell: Cell.streak, size: 0.045, long: 6, color: WHITE, bright: 3.5, cool: 0x2050a0, glow: 1 });
    for (let i = this.c.n(3 * r); i > 0; i--) p.add({ x: at.x, y, z: at.z, vx: rnd(-1, 1), vy: rnd(0.3, 1), vz: rnd(-1, 1), drag: 2, life: rnd(0.6, 1.2), cell: pick([Cell.billow, Cell.smoke]), size: 0.3, grow: r, rot: rnd(0, 6), color: 0x8a8378, alpha: 0.5, rise: 0.1 });
  }

  /** The drone's zap: a crooked thread of light, its corners never twice the same. */
  zap(from: P3, to: P3): void {
    const n = 5;
    let a = from;
    for (let i = 1; i <= n; i++) {
      const k = i / n, off = i < n ? 0.2 : 0, b = { x: from.x + (to.x - from.x) * k + rnd(-off, off), y: from.y + (to.y - from.y) * k + rnd(-off, off), z: from.z + (to.z - from.z) * k + rnd(-off, off) };
      this.line(a, b, 0.09, COLD, 2.6, 0.13);
      a = b;
    }
    this.c.p.add({ ...to, life: 0.12, cell: Cell.arcs, size: 0.6, rot: rnd(0, 6), color: COLD, bright: 2.5, glow: 1 });
    this.c.light(to.x, to.y, to.z, 7, 4, 0.1, 0x9fd4ff);
  }

  private line(a: P3, b: P3, wide: number, color: number, bright: number, life: number): void {
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, d = Math.hypot(dx, dy, dz) || 0.01;
    this.c.p.add({ x: a.x + dx / 2, y: a.y + dy / 2, z: a.z + dz / 2, ax: dx, ay: dy, az: dz, life, cell: Cell.streak, size: wide, long: (d * 1.12) / wide, color, bright, glow: 1 });
  }

  /** The sweep: fire walks down the lane from both cannons, over in a blink. */
  sweep(from: readonly P3[], a: P3, b: P3): void {
    const n = 6, dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz) || 1;
    for (const f of from) { this.line(f, { x: b.x, y: 0.4, z: b.z }, 0.34, COLD, 1.8, 0.4); this.muzzle(f, dx / d, dz / d, 2); }
    for (let i = 1; i <= n; i++) this.impact({ x: a.x + dx * i / n, y: 0.3, z: a.z + dz * i / n }, dx / d, dz / d, 1.5);
  }

  /** The foot comes down: the ground jumps in a ring `r` tiles wide. */
  stomp(x: number, z: number, r: number): void {
    const p = this.c.p;
    p.add({ x, y: 0.06, z, life: 0.4, cell: Cell.ring, size: r * 0.5, grow: r * 2.1, flat: true, color: 0xc8b490, alpha: 0.7, glow: 0.4 });
    p.add({ x, y: 0.07, z, life: 1, cell: Cell.haze, size: r * 0.8, grow: r * 2.4, flat: true, rot: rnd(0, 6), color: 0x8a7c68, alpha: 0.6 });
    for (let i = this.c.n(16); i > 0; i--) { const a = rnd(0, 6.28), v = rnd(2, 5); p.add({ x: x + Math.cos(a) * 0.4, y: 0.15, z: z + Math.sin(a) * 0.4, vx: Math.cos(a) * v, vy: rnd(0.3, 1.2), vz: Math.sin(a) * v, drag: 2.6, life: rnd(0.7, 1.3), cell: pick([Cell.billow, Cell.smoke]), size: 0.4, grow: rnd(1, 1.7), rot: rnd(0, 6), color: 0x8f8270, alpha: 0.55, rise: 0.08 }); }
    for (let i = this.c.n(12); i > 0; i--) { const a = rnd(0, 6.28), v = rnd(1, 4); p.add({ x, y: 0.1, z, vx: Math.cos(a) * v, vy: rnd(2, 5), vz: Math.sin(a) * v, fall: -10, life: rnd(0.6, 1.1), cell: Cell.chips, size: rnd(0.12, 0.3), rot: rnd(0, 6), spin: rnd(-8, 8), color: 0x6a5c4c }); }
    this.c.gore.mark(Mark.crater, x, z, 1.7, rnd(0, 6));
  }

  // ── Hits and wrecks ───────────────────────────────────────────────────────

  /** A bullet on plate: sparks fly back at the gun. On the glowing core they are orange, and many more. */
  hit(x: number, z: number, core: boolean): void {
    const p = this.c.p, { dx, dz, h } = this.c.met(x, z), big = core ? 2 : 1, color = core ? CORE : HOT;
    for (let i = this.c.n(7 * big); i > 0; i--) p.add({ x, y: h, z, vx: -dx * rnd(0.5, 4) + rnd(-2.4, 2.4), vy: rnd(0.5, 3.8), vz: -dz * rnd(0.5, 4) + rnd(-2.4, 2.4), fall: -9, life: rnd(0.15, 0.4) * big, cell: Cell.streak, size: 0.04 * (core ? 1.5 : 1), long: 6, color, bright: 5, cool: 0x802000, glow: 1 });
    p.add({ x: x - dx * 0.1, y: h, z: z - dz * 0.1, life: core ? 0.14 : 0.06, cell: Cell.burst, size: core ? 1.3 : 0.5, grow: core ? 2 : 0.5, rot: rnd(0, 6), color: core ? CORE : 0xffe0b0, bright: core ? 3.4 : 3, glow: 1 });
    if (!core) return;
    p.add({ x, y: h, z, life: 0.2, cell: Cell.dot, size: 2, color: 0xff6a18, alpha: 0.7, glow: 1 });
    this.c.light(x, h, z, 16, 5, 0.16, CORE);
  }

  /** Electrics letting go: a snap of light and a few sparks that fall and bounce. */
  sparks(at: P3, n: number, color = HOT): void {
    const p = this.c.p;
    p.add({ ...at, life: 0.09, cell: Cell.arcs, size: 0.55, rot: rnd(0, 6), color: COLD, bright: 2.2, glow: 1 });
    for (let i = this.c.n(n); i > 0; i--) p.add({ ...at, vx: rnd(-2, 2), vy: rnd(0.5, 3), vz: rnd(-2, 2), fall: -9, life: rnd(0.35, 0.9), cell: Cell.streak, size: 0.035, long: 5, color, bright: 5, cool: 0x802000, glow: 1 });
  }

  smoke(at: P3, size = 1): void {
    this.c.p.add({ ...at, vx: rnd(-0.15, 0.15), vy: rnd(0.5, 0.9), vz: rnd(-0.15, 0.15), life: rnd(1.2, 2), cell: pick([Cell.smoke, Cell.wisp]), size: 0.25 * size, grow: rnd(0.8, 1.3) * size, rot: rnd(0, 6), spin: rnd(-0.5, 0.5), color: 0x2c2a2a, alpha: 0.6, rise: 0.15 });
  }

  /** Goes up at the end: `r` tiles of fire. */
  blow(x: number, z: number, r: number): void { this.c.blast(x, z, r); }

  /** Power comes on: a ring of cold light runs out from under it. */
  boot(x: number, z: number, size: number): void {
    this.c.p.add({ x, y: 0.05, z, life: 0.7, cell: Cell.ring, size: size * 0.4, grow: size * 2.4, flat: true, color: COLD, bright: 1.4, glow: 1 });
    this.sparks({ x, y: size * 0.6, z }, 8, WHITE);
  }

  // ── Going on: drawn again every frame ─────────────────────────────────────

  /** The mender's weld from the tips of its arms to what it mends. */
  weld(from: readonly P3[], to: P3, dt: number): void {
    const life = dt * 1.9, p = this.c.p;
    for (const f of from) {
      this.line(f, { x: to.x + rnd(-0.05, 0.05), y: to.y + rnd(-0.05, 0.05), z: to.z + rnd(-0.05, 0.05) }, 0.07, WHITE, 2.2, life);
      this.line(f, to, 0.3, 0x3c8cff, 0.7, life);
    }
    p.add({ ...to, life, cell: Cell.burst, size: rnd(0.35, 0.75), rot: rnd(0, 6), color: COLD, bright: rnd(1.5, 3.5), glow: 1 });
    p.add({ ...to, life, cell: Cell.dot, size: rnd(0.8, 1.2), color: 0x5aa8ff, alpha: 0.5, glow: 1 });
    if (Math.random() < dt * 40) for (let i = this.c.n(3); i > 0; i--) p.add({ ...to, vx: rnd(-1.6, 1.6), vy: rnd(0.4, 2.6), vz: rnd(-1.6, 1.6), fall: -9, life: rnd(0.3, 0.8), cell: Cell.streak, size: 0.035, long: 5, color: 0xffd9a0, bright: 5, cool: 0xa04010, glow: 1 });
    this.c.light(to.x, to.y, to.z, rnd(4, 9), 4, 0.05, 0x9fd4ff);
  }

  /** Over the head of whoever the drone lit up: two turning arcs and a ring round the feet. `k` 1 fresh … 0 worn off. */
  mark(at: P3, t: number, k: number, dt: number): void {
    const life = dt * 1.9, p = this.c.p, beat = 1 + 0.12 * Math.sin(t * 9), a = Math.min(1, k * 4);
    p.add({ x: at.x, y: 0.06, z: at.z, life, cell: Cell.ring, size: 1.5 * beat, flat: true, color: COLD, bright: 1.5, alpha: a, glow: 1 });
    // A pointer hangs over them, drawn from four strokes of light.
    const y = 2.05 + 0.06 * Math.sin(t * 6), c = Math.cos(t * 2.4) * 0.2, s = Math.sin(t * 2.4) * 0.2, foot = { x: at.x, y: y - 0.3, z: at.z };
    for (const [ex, ez] of [[c, s], [-c, -s], [-s, c], [s, -c]]) {
      const tip = { x: at.x + ex, y: y + 0.08, z: at.z + ez };
      this.line(tip, foot, 0.07, WHITE, 2 * a, life);
    }
  }

  // ── Frame ─────────────────────────────────────────────────────────────────

  /** Warn of a blow. World in tiles and seconds; `x2, z2` = the far end of a lane `r` tiles to each side, else a circle of `r`. */
  warn(id: number, x: number, z: number, r: number, at: number, lands: number, x2?: number, z2?: number): void { this.tells.add({ id, x, z, r, at, lands, x2, z2 }); }
  /** Whoever was about to strike is gone. */
  callOff(id: number): void { this.tells.drop(id); }
  update(t: number): void { this.tells.update(t); }
  clear(): void { this.tells.clear(); }
  dispose(): void { this.tells.dispose(); }
}

interface Tell { id: number; x: number; z: number; r: number; at: number; lands: number; x2?: number; z2?: number }
const MOST = 12, AFTER_S = 0.28, FLOOR = 0.065;

/** Every warning on the ground in one draw, the King's own shape and colours: red means get off it. */
class Tells {
  private list: Tell[] = [];
  private readonly mesh: InstancedMesh<PlaneGeometry, ShaderMaterial>;
  private readonly look = new InstancedBufferAttribute(new Float32Array(MOST * 4), 4);

  constructor(scene: Scene) {
    const flat = new PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    flat.setAttribute('look', this.look);
    this.mesh = new InstancedMesh(flat, new ShaderMaterial({
      transparent: true, depthWrite: false, side: DoubleSide,
      vertexShader: 'attribute vec4 look; varying vec2 p; varying vec4 l; void main() { p = uv; l = look; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }',
      fragmentShader: `varying vec2 p; varying vec4 l; ${WARNING_GLSL} void main() { gl_FragColor = warning(p, l.x, l.y, l.z, l.w, 0.0); }`,
    }), MOST);
    this.mesh.renderOrder = 2;
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  add(t: Tell): void { this.drop(t.id); this.list.push(t); if (this.list.length > MOST) this.list.shift(); }
  drop(id: number): void { this.list = this.list.filter(t => t.id !== id); }
  clear(): void { this.list = []; this.mesh.visible = false; }

  update(now: number): void {
    if (!this.list.length) { this.mesh.visible = false; return; }
    this.list = this.list.filter(t => now <= t.lands + AFTER_S && now >= t.at - 1);
    this.list.forEach((t, i) => {
      const lane = t.x2 !== undefined && t.z2 !== undefined, k = Math.min(1, (now - t.at) / (t.lands - t.at)), gone = Math.max(0, (now - t.lands) / AFTER_S);
      if (lane) {
        const dx = t.x2! - t.x, dz = t.z2! - t.z, len = Math.hypot(dx, dz) || 0.01;
        m.compose(at.set(t.x + dx / 2, FLOOR, t.z + dz / 2), turn.setFromAxisAngle(UP, -Math.atan2(dz, dx)), size.set(len, 1, t.r * 2));
        this.look.setXYZW(i, 1, k, gone ? 1.6 * (1 - gone) : 0.85, len / (t.r * 2));
      } else {
        m.compose(at.set(t.x, FLOOR, t.z), turn.identity(), size.set(t.r * 2, 1, t.r * 2));
        this.look.setXYZW(i, 0, k, gone ? 1.6 * (1 - gone) : 0.85, 1);
      }
      this.mesh.setMatrixAt(i, m);
    });
    this.mesh.count = this.list.length;
    this.mesh.visible = this.list.length > 0;
    this.mesh.instanceMatrix.needsUpdate = this.look.needsUpdate = true;
  }

  dispose(): void { this.mesh.geometry.dispose(); this.mesh.material.dispose(); this.mesh.dispose(); this.mesh.removeFromParent(); }
}
const m = new Matrix4(), at = new Vector3(), size = new Vector3(), turn = new Quaternion(), UP = new Vector3(0, 1, 0);

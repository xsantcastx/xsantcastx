/**
 * landmarks.ts: the thing you steer by in each district, up on its ruins: the harbour crane, the plant's cooling tower,
 * the railway's water tower, the great dead tree, the watchtower, the steeple, the neon, the hospital's cross. Smaller
 * signs of the same kind stand over its other crossings, and lamps hang on walls that face the street.
 *
 * Everything stands on wall tiles, above head height, so nothing solid is added that the sim does not know of.
 */
import { pitTile, Tile, tileAt, type WarMap } from '../../sim/map';
import { PIT } from '../../sim/rules';
import { districtAt, homesOf } from './districts';
import type { Glow } from './light-map';
import { GLOW, GLOWS, hash, PAINT, type Pile } from './pile';
import type { Room } from './roofs3d';
import { SURFACE } from './surfaces';

/** Wall tops (tiles up). */
const TOP = 1.36;
const { mud, tin, planks, brick, slate, plaster, wall_concrete: concrete } = SURFACE;

/** Pixel letters five high, a row to a digit (4 left, 2 middle, 1 right); M is five wide, so its rows are written out. */
const LETTERS: Readonly<Record<string, string>> = {
  A: '25755', B: '65656', D: '65556', E: '74647', H: '55755', L: '44447', N: '65555', O: '75557', P: '75744', Q: '75571', R: '65655',
  T: '72222', '2': '71747', '4': '55711', '9': '75717', I: '72227',
};

/** Glowing letters on a dark board, standing at the pile's origin, facing its +z. `s`: the size of one dot. */
export function sign(p: Pile, text: string, glow: number, s: number, rim: number): void {
  const rows = (c: string) => c === 'M' ? ['10001', '11011', '10101', '10001', '10001'] : [...(LETTERS[c] ?? '00000')].map(d => (+d).toString(2).padStart(3, '0'));
  const dots = [...text].reduce((n, c) => n + rows(c)[0].length + 1, 1), w = dots * s, h = 7 * s;
  p.paint = PAINT.iron;
  p.box(-w / 2, 0, -0.05, w / 2, h, 0, tin);
  for (const [x0, y0, x1, y1] of [[-w / 2, h - s * 0.35, w / 2, h], [-w / 2, 0, w / 2, s * 0.35], [-w / 2, 0, -w / 2 + s * 0.35, h], [w / 2 - s * 0.35, 0, w / 2, h]]) p.box(x0, y0, 0, x1, y1, 0.03, rim);
  let at = 1;
  for (const c of text) {
    rows(c).forEach((row, y) => [...row].forEach((dot, x) => { if (dot === '1') p.box(-w / 2 + (at + x) * s, h - (y + 2) * s, 0, -w / 2 + (at + x + 1) * s, h - (y + 1) * s, 0.035, glow); }));
    at += rows(c)[0].length + 1;
  }
}

/** A mast of four posts with crossed braces, from y0 up. */
export function lattice(p: Pile, half: number, y0: number, y1: number, t: number, step: number): void {
  const c = [[-half, -half], [half, -half], [half, half], [-half, half]];
  for (const [x, z] of c) p.box(x - t / 2, y0, z - t / 2, x + t / 2, y1, z + t / 2, tin);
  for (let y = y0, k = 0; y < y1 - 0.05; y += step, k++) for (let i = 0; i < 4; i++) {
    const a = c[i], b = c[(i + 1) % 4], up = Math.min(y1, y + step);
    p.beam([a[0], k % 2 ? y : up, a[1]], [b[0], k % 2 ? up : y, b[1]], t * 0.6, tin);
    p.beam([a[0], up - t, a[1]], [b[0], up - t, b[1]], t * 0.6, tin);
  }
}

function container(p: Pile, x: number, y: number, z: number, paint: number): void {
  p.paint = paint;
  p.box(x - 1.15, y, z - 0.48, x + 1.15, y + 1, z + 0.48, tin);
  p.paint = PAINT.iron;
  for (const s of [-1.15, 1.07]) for (const q of [-0.5, 0.44]) p.box(x + s, y - 0.01, z + q, x + s + 0.08, y + 1.02, z + q + 0.06, tin);
}

/** A bare tree: limbs that fork and droop. Returns the ends of its lower boughs. */
function tree(p: Pile, seed: number, tall: number, thick: number): number[][] {
  const ends: number[][] = [];
  let k = 0;
  const grow = (a: number[], dir: number[], len: number, r: number, left: number) => {
    const b = a.map((v, i) => v + dir[i] * len);
    p.limb(a, b, r, r * 0.68, planks, r > 0.12 ? 7 : 4);
    if (!left) return;
    const forks = left > 3 ? 3 : 2;
    for (let i = 0; i < forks; i++) {
      const turn = (i / forks) * Math.PI * 2 + hash(seed, ++k, 71) * 3, wide = 0.45 + 0.5 * hash(seed, k, 72);
      const d = [dir[0] + Math.cos(turn) * wide, dir[1] * 0.8 + 0.12 - 0.35 * hash(seed, k, 73), dir[2] + Math.sin(turn) * wide], l = Math.hypot(d[0], d[1], d[2]);
      if (left === 2 && b[1] > 1.2 && hash(seed, k, 74) < 0.4) ends.push(b);
      grow(b, d.map(v => v / l), len * (0.62 + 0.2 * hash(seed, k, 75)), r * 0.66, left - 1);
    }
  };
  p.paint = PAINT.bark;
  grow([0, 0, 0], [0.08, 1, 0.05], tall * 0.36, thick, 4);
  // Roots over the wall it broke.
  for (let i = 0; i < 6; i++) { const t = i + hash(seed, i, 76); p.limb([0, 0.25, 0], [Math.cos(t) * thick * 3.2, -0.3 - 0.8 * hash(seed, i, 77), Math.sin(t) * thick * 3.2], thick * 0.5, thick * 0.12, planks, 5); }
  return ends;
}

/** What stands over a crossing. `big` is the district's own landmark, else a lesser sign. Draws at the pile's origin, on the wall top; returns its height and lights (x, y, z, glow). */
type Build = (p: Pile, big: boolean, seed: number) => { high: number; wide: number; lights: number[][] };

const LANDMARKS: Readonly<Record<string, Build>> = {
  docks: (p, big, seed) => {
    if (!big) {
      container(p, 0, 0, 0, [PAINT.red, PAINT.blue, PAINT.yellow][seed % 3]);
      if (seed % 2) { container(p, 0.25, 1, 0.05, [PAINT.blue, PAINT.yellow, PAINT.red][seed % 3]); }
      return { high: seed % 2 ? 2 : 1, wide: 1, lights: [] };
    }
    p.paint = PAINT.yellow;
    lattice(p, 0.38, 0, 3.4, 0.09, 0.68);
    // The jib over the street, with its counterweight behind.
    for (const z of [-0.2, 0.2]) { p.beam([-2, 3.4, z], [4.6, 3.4, z], 0.08, tin); }
    p.beam([-2, 3.85, 0], [4.6, 3.6, 0], 0.07, tin);
    for (let x = -2; x < 4.4; x += 0.6) for (const z of [-0.2, 0.2]) p.beam([x, 3.42, z], [x + 0.3, 3.8 - x * 0.03, 0], 0.035, tin);
    p.box(-0.35, 3.5, -0.35, 0.35, 4.5, 0.35, tin);
    p.beam([0, 4.45, 0], [4.4, 3.65, 0], 0.03, tin); p.beam([0, 4.45, 0], [-1.9, 3.85, 0], 0.03, tin);
    p.paint = PAINT.iron;
    p.box(-2.1, 2.9, -0.35, -1.3, 3.4, 0.35, concrete);
    for (const x of [2.5, 4.3]) p.box(x - 0.012, 1.9, -0.012, x + 0.012, 3.4, 0.012, tin);
    p.box(3.38, 1.9, -0.012, 3.42, 3.4, 0.012, tin);
    container(p, 3.4, 0.95, 0, PAINT.red);
    p.box(4.55, 3.42, -0.06, 4.7, 3.56, 0.06, GLOW.red); p.box(-0.06, 4.5, -0.06, 0.06, 4.64, 0.06, GLOW.red);
    p.box(0.42, 3.05, -0.14, 0.5, 3.25, 0.14, GLOW.sodium);
    return { high: 4.4, wide: 1, lights: [[3, 1.6, 0.8, GLOW.sodium]] };
  },
  plant: (p, big) => {
    p.paint = PAINT.none;
    if (!big) {
      p.turned([[-0.2, 0.42], [2.2, 0.34], [2.25, 0.4], [2.45, 0.4], [2.45, 0.28]], brick, 10);
      p.turned([[2.44, 0.28], [2.45, 0.02]], GLOW.green, 10);
      return { high: 2.5, wide: 0.5, lights: [[0.8, 0.8, 0.8, GLOW.green]] };
    }
    const wall: [number, number][] = [];
    for (let i = 0; i <= 9; i++) { const t = i / 9; wall.push([t * 4.1 - 0.1, 0.92 + 0.62 * (t - 0.68) ** 2 / 0.46]); }
    p.turned(wall, concrete, 20, true);
    p.paint = PAINT.red;
    p.turned([[3.35, 1.0], [3.75, 1.03]], concrete, 20);
    p.turned([[3.1, 0.92], [3.1, 0.01]], GLOW.green, 20);
    for (let i = 0; i < 6; i++) { const t = (i / 6) * Math.PI * 2; p.box(Math.cos(t) * 1.06 - 0.04, 4, Math.sin(t) * 1.06 - 0.04, Math.cos(t) * 1.06 + 0.04, 4.1, Math.sin(t) * 1.06 + 0.04, GLOW.red); }
    return { high: 4.1, wide: 1.4, lights: [[1.6, 1, 1.6, GLOW.green]] };
  },
  rail: (p, big) => {
    if (!big) { // a signal on its post
      p.paint = PAINT.iron;
      p.box(-0.05, 0, -0.05, 0.05, 1.7, 0.05, tin); p.box(-0.05, 1.5, -0.05, 1.3, 1.6, 0.05, tin);
      for (const x of [0.55, 1.1]) { p.box(x - 0.13, 0.95, -0.02, x + 0.13, 1.6, 0.06, tin); p.box(x - 0.07, 1.36, 0.06, x + 0.07, 1.5, 0.09, GLOW.red); p.box(x - 0.07, 1.08, 0.06, x + 0.07, 1.2, 0.08, tin); }
      return { high: 1.7, wide: 0.5, lights: [[1, 1.2, 0.4, GLOW.red]] };
    }
    p.paint = PAINT.none;
    for (const [x, z] of [[-0.7, -0.7], [0.7, -0.7], [0.7, 0.7], [-0.7, 0.7]]) p.limb([x, -0.1, z], [x * 0.75, 1.9, z * 0.75], 0.07, 0.07, planks, 5);
    for (const y of [0.5, 1.2]) for (const [a, b] of [[[-1, -1], [1, -1]], [[1, -1], [1, 1]], [[1, 1], [-1, 1]], [[-1, 1], [-1, -1]]]) { const k = 0.7 - y * 0.09, q = 0.7 - (y + 0.6) * 0.09; p.beam([a[0] * k, y, a[1] * k], [b[0] * q, y + 0.6, b[1] * q], 0.06, planks); }
    p.box(-0.85, 1.85, -0.85, 0.85, 1.95, 0.85, planks);
    p.turned([[1.95, 0.88], [3.35, 0.82], [3.35, 0.98], [4.05, 0.05]], tin, 16);
    p.paint = PAINT.iron;
    for (const y of [2.15, 2.65, 3.15]) p.turned([[y, 0.9], [y + 0.07, 0.9]], tin, 16);
    p.box(0.6, 1.2, 0.6, 0.72, 1.36, 0.72, GLOW.warm);
    return { high: 4, wide: 1, lights: [[1.2, 1.2, 1.2, GLOW.warm]] };
  },
  woods: (p, big, seed) => {
    const lights: number[][] = [], ends = tree(p, seed, big ? 4.2 : 2.6, big ? 0.36 : 0.2);
    ends.slice(0, big ? 7 : 2).forEach((e, i) => {
      p.paint = PAINT.iron;
      const y = e[1] - 0.45 - 0.5 * hash(seed, i, 78), g = i % 3 === 1 ? GLOW.warm : GLOW.blue;
      p.box(e[0] - 0.008, y + 0.16, e[2] - 0.008, e[0] + 0.008, e[1], e[2] + 0.008, tin);
      p.box(e[0] - 0.09, y + 0.15, e[2] - 0.09, e[0] + 0.09, y + 0.19, e[2] + 0.09, tin);
      p.box(e[0] - 0.06, y, e[2] - 0.06, e[0] + 0.06, y + 0.15, e[2] + 0.06, g);
      if (i < 3) lights.push([e[0], y, e[2], g]);
    });
    return { high: big ? 4.6 : 2.6, wide: big ? 1.4 : 0.8, lights };
  },
  base: (p, big) => {
    p.paint = PAINT.army;
    const h = big ? 2.3 : 1.3;
    lattice(p, big ? 0.55 : 0.18, 0, h, 0.08, big ? 0.77 : 0.43);
    if (big) {
      p.box(-0.85, h, -0.85, 0.85, h + 0.1, 0.85, planks);
      for (const [x0, z0, x1, z1] of [[-0.85, 0.79, 0.85, 0.85], [0.79, -0.85, 0.85, 0.85], [-0.85, -0.85, 0.85, -0.79], [-0.85, -0.85, -0.79, 0.85]]) p.box(x0, h + 0.1, z0, x1, h + 0.5, z1, tin);
      for (const [x, z] of [[-0.75, -0.75], [0.7, -0.75], [0.7, 0.7], [-0.75, 0.7]]) p.box(x, h, z, x + 0.06, h + 1.25, z + 0.06, planks);
      const y = h + 1.25, e = 1.05;
      p.quad([-e, y, e], [e, y, e], [0.1, y + 0.45, 0], [-0.1, y + 0.45, 0], tin); p.quad([e, y, e], [e, y, -e], [0.1, y + 0.45, 0], [0.1, y + 0.45, 0], tin);
      p.quad([e, y, -e], [-e, y, -e], [-0.1, y + 0.45, 0], [0.1, y + 0.45, 0], tin); p.quad([-e, y, -e], [-e, y, e], [-0.1, y + 0.45, 0], [-0.1, y + 0.45, 0], tin);
    }
    // Floodlights over the street.
    p.paint = PAINT.iron;
    const y = big ? h + 0.55 : h;
    for (const a of [-0.35, 0, 0.35]) { p.box(a - 0.15, y, big ? 0.86 : 0.1, a + 0.15, y + 0.26, big ? 1 : 0.24, tin); p.box(a - 0.12, y + 0.03, big ? 1 : 0.24, a + 0.12, y + 0.23, big ? 1.03 : 0.27, GLOW.white); }
    return { high: big ? h + 1.7 : h + 0.3, wide: big ? 1 : 0.4, lights: [[0, 1.6, 2.2, GLOW.white]] };
  },
  suburbs: (p, big) => {
    p.paint = PAINT.none;
    if (!big) { // a chimney stack that still smokes
      p.box(-0.3, 0, -0.22, 0.3, 1.25, 0.22, brick); p.box(-0.36, 1.25, -0.28, 0.36, 1.36, 0.28, concrete);
      for (const x of [-0.14, 0.14]) p.shift(x, 1.36, () => p.turned([[0, 0.09], [0.25, 0.07]], brick, 7));
      return { high: 1.6, wide: 0.4, lights: [] };
    }
    p.box(-0.8, -0.3, -0.8, 0.8, 2.2, 0.8, brick);
    p.box(-0.88, 2.2, -0.88, 0.88, 2.32, 0.88, concrete); p.box(-0.88, 0.9, -0.88, 0.88, 0.98, 0.88, concrete);
    for (const z of [0, 1]) { // belfry windows, still lit, on the two sides you see
      const f = (x0: number, y0: number, x1: number, y1: number, d: number, l: number) => (z ? p.box(x0, y0, 0.79, x1, y1, 0.8 + d, l) : p.box(0.79, y0, x0, 0.8 + d, y1, x1, l));
      f(-0.3, 1.15, 0.3, 1.95, 0.02, GLOW.warm);
      for (let y = 1.2; y < 1.95; y += 0.16) f(-0.3, y, 0.3, y + 0.05, 0.06, planks);
      f(-0.36, 1.1, -0.3, 2, 0.08, concrete); f(0.3, 1.1, 0.36, 2, 0.08, concrete); f(-0.03, 1.12, 0.03, 2, 0.07, concrete);
      f(-0.14, 0.2, 0.14, 0.65, 0.02, GLOW.warm);
    }
    p.turned([[2.3, 1.12], [2.75, 0.72], [4.5, 0.03]], slate, 8);
    p.paint = PAINT.iron;
    p.box(-0.03, 4.4, -0.03, 0.03, 5.1, 0.03, tin); p.box(-0.18, 4.8, -0.03, 0.18, 4.86, 0.03, tin);
    return { high: 5, wide: 1, lights: [[1.4, 0.9, 1.4, GLOW.warm]] };
  },
  mall: (p, big, seed) => {
    p.paint = PAINT.iron;
    const w = big ? 1.5 : 0.9;
    for (const x of [-w * 0.8, 0, w * 0.8]) { p.box(x - 0.04, 0, -0.12, x + 0.04, big ? 1 : 0.6, -0.05, tin); p.beam([x, 0, -0.8], [x, big ? 1.6 : 0.8, -0.08], 0.05, tin); }
    if (big) {
      p.shift(0, 0.55, () => sign(p, 'MALL', GLOW.pink, 0.2, GLOW.cyan));
      // An arrow of bulbs down to the door.
      for (let i = 0; i < 9; i++) { const t = i / 8; p.box(1.85 + Math.sin(t * 2.4) * 0.5 - 0.05, 2 - t * 1.9, 0, 1.85 + Math.sin(t * 2.4) * 0.5 + 0.05, 2.1 - t * 1.9, 0.05, GLOW.warm); }
      return { high: 2.1, wide: 1.3, lights: [[0, 0.7, 1.8, GLOW.pink], [1.4, 0.7, 1.4, GLOW.cyan]] };
    }
    const cyan = seed % 2;
    p.shift(0, 0.35, () => sign(p, ['BAR', 'HOTEL', 'DINER', '24H'][seed % 4], cyan ? GLOW.cyan : GLOW.pink, 0.1, cyan ? GLOW.pink : GLOW.warm));
    return { high: 1.1, wide: 0.7, lights: [[0, 0.5, 1.2, cyan ? GLOW.cyan : GLOW.pink]] };
  },
  hive: (p, _big, seed) => { // bone and gristle grown over the wall
    p.paint = PAINT.bone;
    for (let i = 0; i < 5; i++) {
      const a = i * 1.3 + hash(seed, i, 141), h = 0.9 + 1.3 * hash(seed, i, 142), out = 0.25 + 0.4 * hash(seed, i, 143), x = Math.cos(a), z = Math.sin(a);
      p.limb([x * out, -0.3, z * out], [x * out * 2.2, h * 0.6, z * out * 2.2], 0.13, 0.09, concrete);
      p.limb([x * out * 2.2, h * 0.6, z * out * 2.2], [x * out * 1.5, h, z * out * 1.5], 0.09, 0.01, concrete);
    }
    p.paint = PAINT.flesh;
    p.turned([[-0.3, 0.7], [0, 0.62], [0.35, 0.34], [0.5, 0.02]], mud, 10);
    p.turned([[0.36, 0.2], [0.62, 0.17], [0.74, 0.02]], GLOW.spore, 8);
    return { high: 2.2, wide: 0.8, lights: [[0.6, 0.6, 0.6, GLOW.spore]] };
  },
  core: p => { // a stake of steel with a stone of light: this ground is counted
    p.paint = PAINT.keel;
    p.limb([0, -0.3, 0], [0, 0.25, 0], 0.42, 0.3, tin);
    p.paint = PAINT.steel;
    p.limb([0, 0.25, 0], [0, 1.9, 0], 0.24, 0.1, tin, 4);
    for (let i = 0; i < 3; i++) { const a = i * 2.094 + 0.4, c = Math.cos(a), s = Math.sin(a); p.limb([c * 0.1, 1.7, s * 0.1], [c * 0.42, 2.05, s * 0.42], 0.06, 0.05, tin, 4); p.limb([c * 0.42, 2.05, s * 0.42], [c * 0.34, 2.5, s * 0.34], 0.05, 0.01, tin, 4); }
    p.limb([0, 2.25, 0], [0, 1.95, 0], 0.19, 0.01, GLOW.blue, 4); p.limb([0, 2.25, 0], [0, 2.6, 0], 0.19, 0.01, GLOW.white, 4);
    return { high: 2.6, wide: 0.6, lights: [[0.7, 0.8, 0.7, GLOW.blue]] };
  },
  hospital: (p, big) => {
    const k = big ? 1 : 0.5;
    p.paint = PAINT.iron;
    for (const x of [-0.6 * k, 0.6 * k]) p.box(x - 0.05, 0, -0.14, x + 0.05, 1.2 * k, -0.06, tin);
    p.paint = PAINT.white;
    p.box(-0.95 * k, 0.5 * k, -0.06, 0.95 * k, 2.4 * k, 0, concrete);
    p.box(-0.24 * k, 0.75 * k, 0, 0.24 * k, 2.15 * k, 0.05, GLOW.red); p.box(-0.7 * k, 1.21 * k, 0, 0.7 * k, 1.69 * k, 0.051, GLOW.red);
    for (const [x0, y0, x1, y1] of [[-0.95, 2.34, 0.95, 2.4], [-0.95, 0.5, 0.95, 0.56], [-0.95, 0.5, -0.89, 2.4], [0.89, 0.5, 0.95, 2.4]]) p.box(x0 * k, y0 * k, 0, x1 * k, y1 * k, 0.04, GLOW.teal);
    return { high: 2.4 * k, wide: k, lights: [[-0.6, 0.8, 1.5, GLOW.red], [1.2, 0.8, 1.3, GLOW.teal]] };
  },
};

/** Signs face the camera's corner of the sky; the crane swings its jib over the street. */
const TURN: Readonly<Record<string, number>> = { mall: Math.PI / 4, hospital: Math.PI / 4, base: Math.PI / 4 };

/** White light looks far brighter than red of the same power: this evens them out. */
const even = (c: number): number => Math.min(1, 0.75 / (0.35 + (0.3 * (c >> 16) + 0.59 * ((c >> 8) & 255) + 0.11 * (c & 255)) / 255));

/** Something with its own place in the fade list. */
export function own(rooms: Room[], x: number, z: number, wide: number, high: number): void {
  rooms.push({ x0: x - wide, y0: z - wide, x1: x + wide - 1, y1: z + wide - 1, high: TOP + high });
}

export function landmarks(map: WarMap, rooms: Room[], p: Pile, glows: Glow[]): void {
  const ruin = (x: number, y: number) => tileAt(map, x, y) === Tile.Wall && !map.houseOf?.[y * map.size + x] && !pitTile(map, x, y);
  const homes = homesOf();
  // The four corners of every crossing: right and left of it first, where something tall hides no street.
  for (let by = 0; by < map.size; by += 12) for (let bx = 0; bx < map.size; bx += 12) {
    const cx = bx + 1.5, cy = by + 1.5, d = districtAt(cx, cy), build = LANDMARKS[d.id], seed = Math.floor(hash(bx, by, 81) * 1000);
    const big = homes.some(h => Math.hypot(h.x - cx, h.y - cy) < 4);
    if (!build || (!big && hash(bx, by, 82) > 0.6)) continue;
    let spot: number[] | null = null;
    for (const [sx, sy] of [[1, -1], [-1, 1], [-1, -1]]) {
      for (let k = 0; k < 16 && !spot; k++) { const x = Math.floor(cx + sx * (3 + (k % 4))), y = Math.floor(cy + sy * (3 + Math.floor(k / 4))); if (ruin(x, y)) spot = [x + 0.5, y + 0.5, sx]; }
      if (spot) break;
    }
    if (!spot) continue;
    const turn = d.id === 'docks' ? (spot[2] > 0 ? Math.PI + 0.35 : 0.35 - Math.PI / 2 + Math.PI) : TURN[d.id] ?? 0;
    p.room = rooms.length;
    const { high, wide, lights } = build(p.from(spot[0], TOP, spot[1], turn), big, seed);
    own(rooms, spot[0], spot[1], wide, high);
    const c = Math.cos(turn), s = Math.sin(turn);
    for (const [x, y, z, g] of lights) glows.push({ x: spot[0] + x * c + z * s, y: spot[1] - x * s + z * c, h: Math.max(0.6, TOP + y), color: GLOWS[g - 100], power: (big ? 26 : 16) * even(GLOWS[g - 100]), reach: big ? 9 : 6 });
  }
  p.from(0, 0, 0); p.paint = 0;
}

/** Lamps on walls that look to the street from the two sides the camera sees, in the district's colours. */
export function streetLamps(map: WarMap, rooms: Room[], p: Pile, glows: Glow[]): void {
  const n = map.size, hung: number[][] = [];
  for (let y = 1; y < n - 1; y++) for (let x = 1; x < n - 1; x++) {
    if (tileAt(map, x, y) !== Tile.Wall || pitTile(map, x, y) || hash(x, y, 91) > 0.3) continue;
    const south = tileAt(map, x, y + 1) === Tile.Ground, east = tileAt(map, x + 1, y) === Tile.Ground;
    if ((!south && !east) || hung.some(([a, b]) => Math.hypot(a - x, b - y) < 5)) continue;
    const d = districtAt(x, y), color = d.lamps[Math.floor(hash(x, y, 92) * d.lamps.length)];
    // The nearest of the glows we have.
    let g = 0, near = Infinity;
    GLOWS.forEach((c, i) => { const off = Math.abs((c >> 16) - (color >> 16)) + Math.abs(((c >> 8) & 255) - ((color >> 8) & 255)) + Math.abs((c & 255) - (color & 255)); if (off < near) { near = off; g = 100 + i; } });
    hung.push([x, y]);
    const turn = south ? 0 : Math.PI / 2;
    p.room = rooms.length;
    p.from(x + 0.5, 0.98, y + 0.5, turn).paint = PAINT.iron;
    p.box(-0.03, 0.1, 0.1, 0.03, 0.15, 0.4, tin); p.box(-0.1, 0.05, 0.27, 0.1, 0.1, 0.47, tin); p.box(-0.06, -0.12, 0.31, 0.06, 0.05, 0.43, g);
    own(rooms, x + 0.5, y + 0.5, 0.4, -0.2);
    glows.push({ x: x + 0.5 + (south ? 0 : 0.62), y: y + 0.5 + (south ? 0.62 : 0), h: 0.95, color, power: 18 * even(color), reach: 6 });
  }
  p.from(0, 0, 0); p.paint = 0;
}

/** Never fades: for what lies on the floor and hides nobody. */
function flat(rooms: Room[], p: Pile): void { p.room = rooms.length; rooms.push({ x0: -99, y0: -99, x1: -99, y1: -99, high: 0 }); }

/** Somebody was here: a lantern or the embers of a fire on the floor of two ruins in three, so light falls out of doors and rafters. */
export function hearths(map: WarMap, rooms: Room[], walkIn: number, p: Pile, glows: Glow[]): void {
  flat(rooms, p);
  for (const r of rooms.slice(0, walkIn)) {
    if (hash(r.x0, r.y0, 121) > 0.68) continue;
    const cx = (r.x0 + r.x1) / 2, cy = (r.y0 + r.y1) / 2;
    let spot: number[] | null = null, near = Infinity;
    for (let y = r.y0; y <= r.y1; y++) for (let x = r.x0; x <= r.x1; x++) {
      const off = Math.hypot(x - cx, y - cy);
      if (tileAt(map, x, y) === Tile.Floor && off < near) { near = off; spot = [x + 0.5, y + 0.5]; }
    }
    if (!spot || districtAt(...spot as [number, number]).id === 'core') continue; // nobody camps among the machines
    const fire = hash(r.x0, r.y0, 122) < 0.45;
    p.from(spot[0], 0, spot[1], hash(r.x0, r.y0, 123) * 3);
    if (fire) {
      p.paint = PAINT.iron;
      for (let i = 0; i < 7; i++) { const a = i * 0.9; p.box(Math.cos(a) * 0.24 - 0.06, 0, Math.sin(a) * 0.24 - 0.06, Math.cos(a) * 0.24 + 0.06, 0.08, Math.sin(a) * 0.24 + 0.06, concrete); }
      p.box(-0.14, 0.01, -0.14, 0.14, 0.05, 0.14, GLOW.sodium);
      p.paint = PAINT.bark;
      p.beam([-0.22, 0.04, -0.1], [0.2, 0.12, 0.1], 0.06, planks); p.beam([-0.16, 0.05, 0.16], [0.16, 0.13, -0.16], 0.06, planks);
    } else {
      p.paint = PAINT.iron;
      p.box(-0.08, 0, -0.08, 0.08, 0.04, 0.08, tin); p.box(-0.055, 0.04, -0.055, 0.055, 0.19, 0.055, GLOW.warm); p.box(-0.08, 0.19, -0.08, 0.08, 0.23, 0.08, tin);
    }
    glows.push({ x: spot[0], y: spot[1], h: 0.5, color: fire ? 0xff7a2a : 0xffb060, power: fire ? 15 : 20, reach: 6.5, fire });
  }
  p.from(0, 0, 0); p.paint = 0;
}

/** The line that gave the Rail Yard its name, down the middle of its main street. Low enough to walk over. */
export function rails(map: WarMap, rooms: Room[], p: Pile): void {
  const home = homesOf().find(d => d.id === 'rail');
  if (!home) return;
  const y = Math.floor(home.y / 12) * 12 + 1, on = (x: number) => tileAt(map, x, y) === Tile.Road && districtAt(x + 0.5, y + 0.5).id === 'rail';
  flat(rooms, p);
  for (let x = 0; x < map.size; x++) {
    if (!on(x)) continue;
    p.from(x, 0, y + 0.5);
    p.paint = PAINT.bark;
    for (const s of [0.08, 0.58]) if (hash(x, s > 0.5 ? 1 : 0, 131) > 0.08) { const o = (hash(x, s > 0.5 ? 1 : 0, 132) - 0.5) * 0.12; p.box(s, 0, -0.92 + o, s + 0.24, 0.035, 0.92 + o, planks); }
    p.paint = PAINT.none;
    for (const z of [-0.6, 0.55]) p.box(0, 0.03, z, 1, 0.09, z + 0.055, tin);
  }
  p.from(0, 0, 0); p.paint = 0;
}

/** The Arena: pillars of banded stone where the sim has a wall tile standing alone, torches and war cloths on the two back walls, its name in bulbs. */
export function arena(map: WarMap, rooms: Room[], p: Pile, glows: Glow[]): void {
  if (map.battle) return;
  const end = PIT.size - 1;
  for (let y = 1; y < end; y++) for (let x = 1; x < end; x++) {
    if (tileAt(map, PIT.x + x, PIT.y + y) !== Tile.Wall) continue;
    p.room = rooms.length;
    rooms.push({ x0: PIT.x + x, y0: PIT.y + y, x1: PIT.x + x, y1: PIT.y + y, high: 1.5 });
    p.from(PIT.x + x + 0.5, 0, PIT.y + y + 0.5).paint = PAINT.none;
    p.box(-0.5, 0, -0.5, 0.5, 0.16, 0.5, concrete); p.box(-0.41, 0.16, -0.41, 0.41, 1.2, 0.41, brick); p.box(-0.47, 1.2, -0.47, 0.47, 1.4, 0.47, concrete);
    p.paint = PAINT.iron;
    for (const h of [0.34, 0.98]) p.box(-0.43, h, -0.43, 0.43, h + 0.07, 0.43, tin);
    // A cloth on each face you see: red one side, blue the other.
    p.paint = PAINT.red; p.box(-0.22, 0.3, 0.44, 0.22, 1.24, 0.46, plaster);
    p.paint = PAINT.blue; p.box(0.44, 0.3, -0.22, 0.46, 1.24, 0.22, plaster);
  }
  // North wall looks down +z, west wall down +x.
  for (const north of [true, false]) {
    p.room = rooms.length;
    rooms.push(north ? { x0: PIT.x, y0: PIT.y, x1: PIT.x + end, y1: PIT.y, high: 1.9 } : { x0: PIT.x, y0: PIT.y, x1: PIT.x, y1: PIT.y + end, high: 1.9 });
    for (let k = 1; k < end; k++) {
      const x = PIT.x + (north ? k + 0.5 : 0.5), z = PIT.y + (north ? 0.5 : k + 0.5);
      if (tileAt(map, Math.floor(x), Math.floor(z)) !== Tile.Wall) continue;
      p.from(x, 0, z, north ? 0 : Math.PI / 2).paint = PAINT.iron;
      for (const s of [-0.25, 0.25]) p.limb([s, 1.3, 0], [s + 0.05, 1.72, 0.1], 0.035, 0.005, tin, 4);
      if (k % 3 === 2) { // a torch in its ring
        p.beam([0, 0.8, 0.12], [0, 1.0, 0.34], 0.06, planks);
        p.box(-0.07, 0.98, 0.27, 0.07, 1.07, 0.41, tin); p.box(-0.05, 1.07, 0.29, 0.05, 1.24, 0.39, GLOW.sodium);
        glows.push({ x: x + (north ? 0 : 0.6), y: z + (north ? 0.6 : 0), h: 1, color: 0xff8f3c, power: 6, reach: 6, fire: true });
      } else {
        p.box(-0.36, 1.2, 0.17, 0.36, 1.25, 0.22, tin);
        p.paint = k % 3 ? PAINT.red : PAINT.yellow;
        // Cut to two tails, with a pale stripe.
        p.box(-0.3, 0.62, 0.18, 0.3, 1.2, 0.2, plaster);
        for (const s of [-0.3, 0]) p.quad([s, 0.62, 0.2], [s + (s ? 0.02 : 0.28), 0.32, 0.2], [s + (s ? 0.02 : 0.28) + 0.001, 0.32, 0.2], [s + 0.3, 0.62, 0.2], plaster);
        p.paint = PAINT.white; p.box(-0.3, 1.0, 0.2, 0.3, 1.06, 0.205, plaster);
      }
    }
  }
  for (const [x, z] of [[1.25, 1.25], [PIT.size - 1.25, PIT.size - 1.25]]) glows.push({ x: PIT.x + x, y: PIT.y + z, h: 0.9, color: 0xff8f3c, power: 7.5, reach: 8, fire: true });
  p.room = rooms.length;
  p.from(PIT.x + 0.5, TOP, PIT.y + 0.5, Math.PI / 4).paint = PAINT.iron;
  for (const x of [-1, 1]) p.box(x - 0.04, 0, -0.12, x + 0.04, 0.6, -0.05, tin);
  p.shift(0, 0.4, () => sign(p, 'ARENA', GLOW.warm, 0.13, GLOW.red));
  own(rooms, PIT.x + 0.5, PIT.y + 0.5, 1, 1.4);
  p.from(0, 0, 0); p.paint = 0;
}

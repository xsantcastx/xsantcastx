/**
 * hearts.ts: what stands in the middle of a base on a zone battle's map: the humans' command post, the hive's brood
 * heart, and the machines' Core. Each fills the round the sim keeps solid (`HEART`, sim/props.ts); the hive's roots go further, flat enough to
 * step over.
 */
import type { WarMap } from '../../sim/map';
import { HEART } from '../../sim/props';
import { TILE } from '../../sim/rules';
import { lattice, own, sign } from './landmarks';
import type { Glow } from './light-map';
import { GLOW, GLOWS, hash, PAINT, type Pile } from './pile';
import type { Room } from './roofs3d';
import { SURFACE } from './surfaces';

const { mud, tin, planks, wall_concrete: concrete } = SURFACE;
type Lights = number[][];

/** A squat bunker with a mast, an aerial and its name, so you find home from two streets off. */
function commandPost(p: Pile): Lights {
  const r = HEART.humans;
  p.paint = PAINT.none;
  p.turned([[0, r], [0.95, r * 0.94], [0.95, r + 0.02], [1.12, r + 0.02], [1.12, 0]], concrete, 8);
  // Firing slits, lit from inside.
  for (let i = 0; i < 8; i++) {
    const a = ((i + 0.5) / 8) * Math.PI * 2, x = Math.cos(a) * r * 0.915, z = -Math.sin(a) * r * 0.915, tx = Math.sin(a) * 0.3, tz = Math.cos(a) * 0.3;
    p.beam([x - tx, 0.62, z - tz], [x + tx, 0.62, z + tz], 0.09, GLOW.warm);
  }
  p.paint = PAINT.army;
  p.shift(-0.45, 1.12, () => lattice(p, 0.24, 0, 2.5, 0.07, 0.5));
  p.paint = PAINT.iron;
  p.box(-0.48, 3.6, -0.03, -0.42, 4.5, 0.03, tin); p.box(-0.5, 4.5, -0.05, -0.4, 4.6, 0.05, GLOW.red);
  p.box(-0.95, 3.5, -0.04, 0.05, 3.56, 0.04, tin);
  for (const x of [-0.95, -0.05]) { p.box(x, 3.3, 0.05, x + 0.2, 3.52, 0.2, tin); p.box(x + 0.02, 3.32, 0.2, x + 0.18, 3.5, 0.22, GLOW.white); }
  // Crates and a dish on the roof.
  p.paint = PAINT.army;
  p.box(0.35, 1.12, -0.85, 1.0, 1.45, -0.4, planks); p.box(0.45, 1.45, -0.78, 0.85, 1.7, -0.45, planks);
  p.paint = PAINT.white;
  p.limb([0.7, 1.12, 0.1], [0.7, 1.5, 0.1], 0.05, 0.05, tin); p.limb([0.7, 1.5, 0.1], [0.95, 1.72, 0.35], 0.06, 0.42, tin, 10);
  p.shift(0.1, 1.12, () => { p.paint = PAINT.iron; sign(p, 'HQ', GLOW.warm, 0.09, GLOW.sodium); });
  return [[1.7, 0.9, 1.7, GLOW.warm], [-1.9, 0.9, 1.2, GLOW.white]];
}

/** Something swollen that breathes light through its seams, held in ribs, with its brood round the foot. */
function broodHeart(p: Pile, seed: number): Lights {
  const r = HEART.hive, out = (a: number, d: number, y: number) => [Math.cos(a) * d, y, Math.sin(a) * d];
  p.paint = PAINT.flesh;
  p.turned([[0, r * 0.92], [0.35, r * 0.84], [0.8, r * 0.7], [1.35, r * 0.6], [1.9, r * 0.44], [2.25, r * 0.3], [2.5, r * 0.34], [2.6, r * 0.24]], mud, 18);
  // Swellings, so nothing about it is turned on a lathe.
  for (let i = 0; i < 13; i++) {
    const a = i * 2.4, y = 0.25 + 1.5 * (i / 13), s = 0.5 - 0.22 * (i / 13), at = out(a, r * (0.72 - 0.3 * (i / 13)), 0), dome: [number, number][] = [];
    for (let k = 0; k <= 5; k++) { const t = (k / 5) * Math.PI; dome.push([y + s * (1 - Math.cos(t)) * 0.75 - s * 0.6, Math.max(0.01, s * Math.sin(t))]); }
    round(p, at[0], at[2], dome, mud);
  }
  // The mouth on top: a throat of light behind a ring of teeth.
  p.turned([[2.58, r * 0.25], [2.4, r * 0.02]], GLOW.spore, 16);
  p.paint = PAINT.bone;
  for (let i = 0; i < 9; i++) { const a = (i / 9) * Math.PI * 2; p.limb(out(a, r * 0.29, 2.5), out(a, r * 0.17, 3.05 + 0.15 * hash(seed, i, 151)), 0.07, 0.008, concrete, 5); }
  // Ribs that rise from the ground and close over it.
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + 0.25, lean = 0.16 * (hash(seed, i, 152) - 0.5), top = 2.3 + 0.7 * hash(seed, i, 153);
    const at = [out(a, r * 0.98, -0.05), out(a + lean, r * 0.93, 0.9), out(a + lean * 2, r * 0.76, top * 0.72), out(a + lean * 2, r * 0.5, top + 0.2)];
    for (let k = 0; k < 3; k++) p.limb(at[k], at[k + 1], [0.17, 0.13, 0.09][k], [0.13, 0.09, 0.01][k], concrete, 6);
  }
  // Light in the seams between them.
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + 0.25 + Math.PI / 7;
    p.limb(out(a, r * 0.86, 0.32), out(a + 0.1, r * 0.72, 0.85), 0.03, 0.07, GLOW.spore, 5); p.limb(out(a + 0.1, r * 0.72, 0.85), out(a, r * 0.57, 1.5), 0.07, 0.02, GLOW.spore, 5);
  }
  // The brood: sacs with something lit inside.
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.3 * hash(seed, i, 154), s = 0.2 + 0.12 * hash(seed, i, 155), at = out(a, r * 0.95 - s, 0);
    const ring = (y: number, w: number) => [y * s, w * s] as const;
    p.paint = i % 2 ? PAINT.flesh : PAINT.bone;
    round(p, at[0], at[2], [ring(0, 0.9), ring(0.6, 1.1), ring(1.3, 0.95)], mud);
    round(p, at[0], at[2], [ring(1.3, 0.93), ring(1.8, 0.6), ring(2, 0.05)], GLOW.spore);
  }
  // Roots through the mud, low enough to walk on, thinning as they fork.
  p.paint = PAINT.flesh;
  const creep = (a: number, d: number, w: number, k: number, way: number): void => {
    if (w < 0.035) return;
    const b = a + way + (hash(seed, k, 157) - 0.5) * 0.16, e = d + 0.34 + 0.12 * hash(seed, k, 158);
    p.limb(out(a, d, w * 0.1), out(b, e, w * 0.08), w, w * 0.9, mud, 7);
    creep(b, e, w * 0.9, k + 1, way * 0.8 + (hash(seed, k, 159) - 0.5) * 0.12);
    if (k % 5 === 4) creep(b, e, w * 0.62, k * 3 + 50, way > 0 ? -0.14 : 0.14);
  };
  for (let i = 0; i < 13; i++) creep((i / 13) * Math.PI * 2 + 0.3 * hash(seed, i, 156), r * 0.8, 0.2 + 0.07 * hash(seed, i, 160), i * 100, 0);
  return [[2.4, 1, 2.4, GLOW.spore], [-2.6, 1, 1.6, GLOW.pink], [1.6, 1, -2.6, GLOW.spore]];
}

/** The Core: a stone of cold light in its rings, over a plinth of eight sides, and four horns of steel that hold it up there. */
function core(p: Pile): Lights {
  const r = HEART.robots, plate = tin;
  // Eight flat sides, not one round one: each step of the plinth is drawn face by face.
  const step = (y0: number, y1: number, r0: number, r1: number, layer: number, top = layer) => {
    const at = (i: number, y: number, d: number) => { const a = ((i + 0.5) / 8) * Math.PI * 2; return [Math.cos(a) * d, y, -Math.sin(a) * d]; };
    for (let i = 0; i < 8; i++) { p.quad(at(i, y0, r0), at(i + 1, y0, r0), at(i + 1, y1, r1), at(i, y1, r1), layer); p.quad(at(i, y1, r1), at(i + 1, y1, r1), [0, y1, 0], [0, y1, 0], top); }
  };
  p.paint = PAINT.keel; step(0, 0.34, r, r * 0.97, plate);
  p.paint = PAINT.steel; step(0.34, 0.42, r * 0.93, r * 0.9, plate); step(0.42, 0.8, r * 0.74, r * 0.68, plate);
  step(0.8, 0.84, r * 0.56, r * 0.56, GLOW.blue);
  p.paint = PAINT.keel; step(0.84, 0.94, r * 0.47, r * 0.44, plate);
  step(0.94, 0.97, r * 0.2, r * 0.2, GLOW.white);
  // A line of light round the foot of the second step.
  for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2, x = Math.cos(a) * r * 0.672, z = -Math.sin(a) * r * 0.672, tx = Math.sin(a) * 0.36, tz = Math.cos(a) * 0.36; p.beam([x - tx, 0.55, z - tz], [x + tx, 0.55, z + tz], 0.07, GLOW.blue); }
  // The horns: out, up, and in again over the stone. [out, up, how deep, half as wide]
  const horn = [[1.6, 0.2, 0.42, 0.26], [1.72, 1, 0.36, 0.23], [1.62, 2, 0.28, 0.18], [1.2, 2.95, 0.2, 0.13], [0.72, 3.45, 0.06, 0.05]];
  for (let k = 0; k < 4; k++) {
    const a = k * Math.PI / 2, c = Math.cos(a), s = Math.sin(a), at = (d: number, y: number, w: number) => [c * d - s * w, y, s * d + c * w];
    for (let i = 0; i + 1 < horn.length; i++) {
      const [d0, y0, t0, w0] = horn[i], [d1, y1, t1, w1] = horn[i + 1];
      p.paint = i ? PAINT.steel : PAINT.keel;
      p.quad(at(d0 + t0 / 2, y0, w0), at(d0 + t0 / 2, y0, -w0), at(d1 + t1 / 2, y1, -w1), at(d1 + t1 / 2, y1, w1), plate);
      p.quad(at(d0 - t0 / 2, y0, -w0), at(d0 - t0 / 2, y0, w0), at(d1 - t1 / 2, y1, w1), at(d1 - t1 / 2, y1, -w1), plate);
      p.quad(at(d0 - t0 / 2, y0, w0), at(d0 + t0 / 2, y0, w0), at(d1 + t1 / 2, y1, w1), at(d1 - t1 / 2, y1, w1), plate);
      p.quad(at(d0 + t0 / 2, y0, -w0), at(d0 - t0 / 2, y0, -w0), at(d1 - t1 / 2, y1, -w1), at(d1 + t1 / 2, y1, -w1), plate);
    }
    // Power runs up its inside and its back.
    p.limb(at(1.39, 0.9, 0), at(1.44, 1.95, 0), 0.05, 0.035, GLOW.white, 4); p.limb(at(1.93, 0.75, 0), at(1.78, 1.9, 0), 0.045, 0.03, GLOW.blue, 4);
    p.paint = PAINT.keel;
    p.limb(at(1.7, 0, 0), at(1.7, 0.55, 0), 0.42, 0.3, plate, 6);
  }
  // The stone, and two rings that turn about it.
  p.limb([0, 2.15, 0], [0, 1.35, 0], 0.46, 0.01, GLOW.cyan, 4); p.limb([0, 2.15, 0], [0, 2.95, 0], 0.46, 0.01, GLOW.blue, 4);
  p.paint = PAINT.steel;
  for (const [d, tilt, way] of [[0.82, 0.35, 0.6], [1.02, -0.3, 2.2]]) for (let i = 0; i < 20; i++) {
    const at = (k: number) => { const a = (k / 20) * Math.PI * 2, u = Math.cos(a) * d, v = Math.sin(a) * d; return [u, 2.15 + (u * Math.cos(way) + v * Math.sin(way)) * tilt, v]; };
    p.limb(at(i), at(i + 1), 0.045, 0.045, plate, 5);
  }
  return [[1.5, 1.6, 1.5, GLOW.blue], [-2.1, 1.2, 1.9, GLOW.blue], [1.9, 1.2, -2.1, GLOW.blue]];
}

/** Rings round a point beside the pile's origin. */
function round(p: Pile, x: number, z: number, rings: readonly (readonly [number, number])[], layer: number): void {
  for (let k = 0; k + 1 < rings.length; k++) p.limb([x, rings[k][0], z], [x, rings[k + 1][0], z], rings[k][1], rings[k + 1][1], layer, 9);
}

export function hearts(map: WarMap, rooms: Room[], p: Pile, glows: Glow[]): void {
  for (const b of map.battle?.bases ?? []) {
    if (!HEART[b.side]) continue;
    const x = b.heart.x / TILE, z = b.heart.y / TILE, human = b.side === 'humans';
    p.room = rooms.length;
    own(rooms, x, z, HEART[b.side], { humans: 1.6, hive: 1.4, robots: 2 }[b.side]);
    // Its name and its best side face the camera's corner.
    const turn = human ? Math.PI / 4 : 0, c = Math.cos(turn), s = Math.sin(turn);
    p.from(x, 0, z, turn);
    for (const [lx, h, lz, g] of human ? commandPost(p) : b.side === 'hive' ? broodHeart(p, Math.floor(x)) : core(p)) glows.push({ x: x + lx * c + lz * s, y: z - lx * s + lz * c, h, color: GLOWS[g - 100], power: human ? 26 : b.side === 'hive' ? 15 : 20, reach: 10 });
  }
  p.from(0, 0, 0); p.paint = 0;
}

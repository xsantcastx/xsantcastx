/**
 * machines3d.ts — the people's tank and walker, built in code (robots3d.ts has the machines). Each faces +z, stands on y = 0, and
 * names what moves: `leg0` … swing as it walks, `body` bobs, `head` turns to its target.
 */
import { Group, SphereGeometry, TorusGeometry } from 'three';
import { melt } from './parts';
import { bar, box, cyl, glow, M, plate, put, slab, V } from './tools';

const MOVING = new Set(['leg0', 'leg1', 'leg2', 'leg3', 'body', 'head', 'rotor']);
const once = (make: () => Group): (() => Group) => { let g: Group | undefined; return () => (g ??= melt(make(), MOVING)).clone(); };

/** The half-made drone that hangs in an assembler. */
export const drone = once(() => {
  const g = new Group(), b = new Group();
  b.name = 'body';
  b.position.y = 1.7;
  put(b, new SphereGeometry(0.34, 14, 10), M.hull).scale.set(1.1, 0.7, 1.2);
  put(b, new SphereGeometry(0.15, 10, 8), M.ice, 0, -0.02, 0.33);
  for (const x of [-1, 1]) {
    bar(b, M.hull2, V(0, 0.05, 0), V(x * 0.62, 0.16, 0), 0.05);
    put(b, new TorusGeometry(0.32, 0.045, 6, 18), M.hull2, x * 0.68, 0.2, 0, Math.PI / 2);
    cyl(b, M.steel, 0.28, 0.28, 0.02, x * 0.68, 0.2, 0, 14);
    bar(b, M.black, V(x * 0.2, -0.2, 0.1), V(x * 0.2, -0.2, 0.62), 0.05);
  }
  glow(b, 0x70d0ff, 0.9, 0, 0, 0.45, 0.8);
  g.add(b);
  return g;
});

/** The people's tank: tracks, a fat turret and one long gun. */
export const tank = once(() => {
  const g = new Group(), h = new Group();
  for (const x of [-0.85, 0.85]) {
    plate(g, M.black, [[-1.45, 0.25], [-1.15, 0], [1.15, 0], [1.5, 0.3], [1.35, 0.72], [-1.35, 0.72]], 0.42, x, true);
    for (let i = 0; i < 5; i++) cyl(g, M.steel, 0.2, 0.2, 0.46, x, 0.28, -0.96 + i * 0.48, 10, 0, Math.PI / 2);
  }
  box(g, M.green, 1.35, 0.55, 2.6, 0, 0.35, 0);
  box(g, M.green, 1.9, 0.14, 2.5, 0, 0.76, -0.05);
  box(g, M.rust, 0.5, 0.24, 0.4, -0.55, 0.9, -1);
  h.name = 'head';
  h.position.y = 0.9;
  slab(h, M.green, [[-0.62, -0.7], [0.62, -0.7], [0.72, 0.2], [0.35, 0.75], [-0.35, 0.75], [-0.72, 0.2]], 0.42, 0, 0.09);
  cyl(h, M.steel, 0.09, 0.11, 1.7, 0, 0.25, 1.5, 10, Math.PI / 2);
  cyl(h, M.black, 0.15, 0.15, 0.3, 0, 0.25, 2.3, 10, Math.PI / 2);
  cyl(h, M.dark, 0.24, 0.24, 0.14, -0.2, 0.5, -0.2, 12);
  box(h, M.warm, 0.2, 0.1, 0.05, 0.42, 0.28, 0.72, 0, 0.01);
  g.add(h);
  return g;
});

/** The people's giant: a two-legged suit of armour with a cannon for each arm. */
export const juggernaut = once(() => {
  const g = new Group(), b = new Group();
  b.name = 'body';
  b.position.y = 2.1;
  box(b, M.yellow, 1.9, 1.1, 1.25, 0, 0.25, 0, 0, 0.16);
  box(b, M.dark, 1.3, 0.5, 1, 0, -0.2, 0, 0, 0.1);
  box(b, M.black, 0.9, 0.42, 0.2, 0, 0.72, 0.62, 0, 0.04);
  box(b, M.warm, 0.72, 0.16, 0.06, 0, 0.84, 0.74, 0, 0.01);
  box(b, M.green, 1.1, 0.5, 0.6, 0, 0.9, -0.62);
  for (const x of [-0.35, 0.35]) cyl(b, M.rust, 0.11, 0.13, 0.9, x, 1.2, -0.7, 8);
  for (const x of [-1, 1]) {
    box(b, M.yellow, 0.75, 0.6, 0.95, x * 1.3, 0.85, 0, 0, 0.12);
    box(b, M.steel, 0.42, 0.8, 0.5, x * 1.4, 0.1, 0);
    for (let i = 0; i < 3; i++) { const a = i * 2.094; cyl(b, M.black, 0.09, 0.09, 1.5, x * 1.4 + Math.cos(a) * 0.13, 0.1 + Math.sin(a) * 0.13, 0.85, 8, Math.PI / 2); }
    cyl(b, M.steel, 0.27, 0.27, 0.4, x * 1.4, 0.1, 0.35, 12, Math.PI / 2);
  }
  glow(b, 0xffb050, 1.6, 0, 0.9, 0.9, 0.6);
  g.add(b);
  [-1, 1].forEach((x, i) => {
    const l = new Group();
    l.name = `leg${i}`;
    l.position.set(x * 0.55, 2, 0);
    box(l, M.steel, 0.42, 0.95, 0.5, 0, -0.95, 0.05);
    box(l, M.yellow, 0.58, 0.85, 0.66, 0, -1.72, 0.12, 0, 0.09);
    box(l, M.dark, 0.72, 0.26, 1.15, 0, -2, 0.18, 0, 0.07);
    g.add(l);
  });
  return g;
});

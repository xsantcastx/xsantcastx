/**
 * buildings.ts: what the realm's people built, by the engine's sprite key (`house:5:3:red:timber:true:0`, `stall:4:1:books:110`,
 * `fence:3`…). Each fills the tiles its top-down sprite blocks and stands on the same foot line, so nothing about where
 * the Keeper can walk changes. The foot of a thing is its origin; it faces +z, down the screen to the left.
 */
import type { BufferGeometry } from 'three';
import { Mason, type Stuff } from './mason';
import { TILE_M as T } from './frame';

const WARM = [2.6, 1.25, 0.42] as const;
/** Shutters, doors and awnings: dyes that have seen weather. */
const DYES: readonly (readonly [number, number, number])[] = [[0.62, 0.2, 0.15], [0.24, 0.34, 0.42], [0.55, 0.42, 0.18], [0.3, 0.38, 0.22], [0.42, 0.24, 0.36]];

/** A leaded window in a timber frame, lit from within; faces `n` (z+ or x+). */
function pane(m: Mason, x: number, y: number, z: number, w: number, h: number, gable: boolean, dye: readonly number[], shutters = true): void {
  const P = (a: number, b: number, o: number): [number, number, number] => gable ? [x + o, y + b, z - a] : [x + a, y + b, z + o], lit = m.rnd() > 0.22;
  m.quad(P(-w / 2, 0, 0.13), P(w / 2, 0, 0.13), P(w / 2, h, 0.13), P(-w / 2, h, 0.13), 'plaster', lit ? WARM : [0.1, 0.11, 0.13], lit ? 0.5 : 0);
  for (const i of [-1, 0, 1]) m.beam(P(i * w / 2, -0.04, 0.14), P(i * w / 2, h + 0.04, 0.14), i ? 0.1 : 0.05, 'timber', 0.8);
  for (const j of [0, 0.5, 1]) m.beam(P(-w / 2, j * h, 0.14), P(w / 2, j * h, 0.14), j === 0.5 ? 0.05 : 0.1, 'timber', 0.8);
  m.beam(P(-w / 2 - 0.12, -0.08, 0.16), P(w / 2 + 0.12, -0.08, 0.16), 0.12, 'timber', 1.1);
  if (shutters) for (const i of [-1, 1]) { const a = i * (w / 2 + 0.2); m.quad(P(a - 0.17, -0.04, 0.13), P(a + 0.17, -0.04, 0.16), P(a + 0.17, h + 0.04, 0.16), P(a - 0.17, h + 0.04, 0.13), 'planks', [dye[0] * 2, dye[1] * 2, dye[2] * 2]); }
}

/** A pitched roof, ridge along x, laid in overlapping courses over a sagging ridge. */
function roof(m: Mason, w: number, d: number, eave: number, rise: number, z: number, stuff: Stuff, sag: number): void {
  const thick = stuff === 'thatch' ? 0.3 : 0.09, courses = stuff === 'thatch' ? 5 : 9, seg = 5, half = d / 2, lift = stuff === 'thatch' ? 0.1 : 0.05;
  const at = (u: number, t: number, side: number, up: number): [number, number, number] => {
    const s = Math.sin(Math.PI * (u + 0.5)) * sag * t; // the ridge sags; the eave keeps its line
    const belly = Math.sin(Math.PI * t) * 0.09;
    return [u * w, eave + rise * t - belly - s + up, z + side * half * (1 - t)];
  };
  for (const side of [1, -1]) for (let c = 0; c < courses; c++) for (let i = 0; i < seg; i++) {
    const t0 = c / courses - (c ? 0.02 : 0), t1 = (c + 1) / courses, u0 = i / seg - 0.5, u1 = (i + 1) / seg - 0.5, k = 0.86 + m.rnd() * 0.24, j = m.rnd() * 0.03;
    const a = at(u0, t0, side, thick + lift + j), b = at(u1, t0, side, thick + lift + j), e = at(u1, t1, side, thick), f = at(u0, t1, side, thick), a2 = at(u0, t0, side, c ? thick - 0.02 : 0), b2 = at(u1, t0, side, c ? thick - 0.02 : 0);
    const off = [(u0 + 0.5) * w, c * rise / courses * 1.2] as const;
    if (side > 0) { m.quad(a, b, e, f, stuff, k, 0, 0.9, off); m.quad(a2, b2, b, a, stuff, k * 0.55, 0, 1, off); } else { m.quad(b, a, f, e, stuff, k, 0, 0.9, off); m.quad(b2, a2, a, b, stuff, k * 0.55, 0, 1, off); }
  }
  // Under the eaves, the barge boards, the ridge.
  for (const u of [-0.5, 0.5]) for (const side of [1, -1]) for (let i = 0; i < 3; i++) { const e = Math.sign(u) * 0.03, p = at(u, i / 3, side, thick * 0.4), q = at(u, (i + 1) / 3, side, thick * 0.4); m.beam([p[0] + e, p[1], p[2]], [q[0] + e, q[1], q[2]], 0.09, stuff === 'thatch' ? 'thatch' : 'timber', 0.8, thick + 0.16); }
  for (let i = 0; i < seg; i++) { const p = at(i / seg - 0.5, 1, 1, thick + 0.03), q = at((i + 1) / seg - 0.5, 1, 1, thick + 0.03); m.beam(p, q, stuff === 'thatch' ? 0.42 : 0.24, stuff, 0.8, stuff === 'thatch' ? 0.2 : 0.13); }
  // The boards under it sag with it, or they come up through the tiles.
  for (const side of [1, -1]) for (let i = 0; i < seg; i++) for (let c = 0; c < 5; c++) {
    const p = at(i / seg - 0.5, c / 5, side, 0), q = at((i + 1) / seg - 0.5, c / 5, side, 0), r = at((i + 1) / seg - 0.5, (c + 1) / 5, side, 0), e = at(i / seg - 0.5, (c + 1) / 5, side, 0);
    if (side > 0) m.quad(q, p, e, r, 'planks', 0.4); else m.quad(p, q, r, e, 'planks', 0.4);
  }
}

function chimney(m: Mason, x: number, z: number, y0: number, y1: number): void {
  m.box(x, y0, z, 0.72, y1 - y0, 0.62, 'fieldstone', 0.9, { taper: 0.1 });
  m.box(x, y1, z, 0.82, 0.14, 0.74, 'blocks', 0.8);
  for (const i of [-1, 1]) m.turned(x + i * 0.17, y1 + 0.14, z, [[0.12, 0], [0.09, 0.3], [0.11, 0.34], [0.07, 0.34]], 8, 'clay', 0.55);
}

function house(w: number, d: number, top: string, wall: string, smoke: boolean, seed: number): BufferGeometry {
  const m = new Mason(seed * 7 + w * 3 + d), W = w * T - 0.3, D = (d + 1) * T - 0.55, z = -D / 2 - 0.12, sill = 0.95, H = 3.55, dye = DYES[seed % DYES.length];
  const timber = wall === 'timber', body: Stuff = timber ? 'plaster' : wall === 'stone' ? 'fieldstone' : 'blocks', shade = wall === 'basalt' ? 0.55 : timber ? 0.85 + m.rnd() * 0.2 : 1;
  const stuff: Stuff = top === 'red' ? 'clay' : top === 'thatch' || top === 'leaf' ? 'thatch' : 'slate', rise = D * (stuff === 'thatch' ? 0.95 : 0.88), front = z + D / 2, right = W / 2;
  m.box(0, 0, z, W + 0.16, sill, D + 0.16, 'fieldstone', 0.8, { taper: 0.02 });
  m.box(0, sill, z, W, H - sill, D, body, shade);
  // Gable ends.
  for (const s of [1, -1]) {
    const x = s * right, a: [number, number, number] = [x, H, z + s * D / 2], b: [number, number, number] = [x, H, z - s * D / 2], c: [number, number, number] = [x, H + rise * 0.98, z];
    m.quad(a, b, c, c, body, shade);
  }
  if (timber) {
    const post = (x: number, zz: number, y = H) => m.beam([x, sill, zz], [x, y, zz], 0.2), n = Math.max(3, Math.round(W / 1.05));
    for (let i = 0; i <= n; i++) post(-W / 2 + i * W / n, front + 0.01);
    for (const y of [sill + 0.08, 2.3, H - 0.08]) { m.beam([-W / 2 - 0.06, y, front + 0.02], [W / 2 + 0.06, y, front + 0.02], 0.19); m.beam([right + 0.02, y, front + 0.06], [right + 0.02, y, z - D / 2 - 0.06], 0.19); m.beam([-right - 0.02, y, front], [-right - 0.02, y, z - D / 2], 0.19); }
    for (const t of [0.34, 0.68, 1]) post(right + 0.01, front - D * t);
    for (const [a, b] of [[0, 1], [n, n - 1]]) m.beam([-W / 2 + a * W / n, 2.4, front + 0.015], [-W / 2 + b * W / n, H - 0.1, front + 0.015], 0.14);
    // The gable's own frame: a king post and two braces.
    m.beam([right + 0.02, H, z], [right + 0.02, H + rise * 0.9, z], 0.18);
    for (const s of [1, -1]) { m.beam([right + 0.02, H + 0.05, z + s * D * 0.34], [right + 0.02, H + rise * 0.55, z + s * 0.05], 0.14); }
    m.beam([right + 0.02, H + rise * 0.42, z + D * 0.28], [right + 0.02, H + rise * 0.42, z - D * 0.28], 0.15);
  } else for (const x of [-W / 2, W / 2]) for (let y = sill; y < H - 0.1; y += 0.42) m.box(x, y, front, 0.3 + 0.14 * ((y / 0.42 | 0) % 2), 0.4, 0.3 + 0.14 * ((y / 0.42 | 0) % 2), 'blocks', shade * 0.95);
  // The door: planks, straps, a stone step, a lantern over it.
  m.box(0, 0, front + 0.3, 1.7, 0.16, 0.5, 'blocks', 0.8);
  m.quad([-0.56, 0.12, front + 0.13], [0.56, 0.12, front + 0.13], [0.56, 2.72, front + 0.13], [-0.56, 2.72, front + 0.13], 'planks', [dye[0] * 1.5 + 0.2, dye[1] * 1.5 + 0.2, dye[2] * 1.5 + 0.2]);
  for (const x of [-0.66, 0.66]) m.beam([x, 0.05, front + 0.14], [x, 2.85, front + 0.14], 0.22, timber ? 'timber' : 'blocks');
  m.beam([-0.9, 2.86, front + 0.16], [0.9, 2.86, front + 0.16], 0.26, timber ? 'timber' : 'blocks');
  for (const y of [0.6, 2.1]) m.beam([-0.5, y, front + 0.16], [0.4, y, front + 0.16], 0.03, 'iron', 1, 0.1);
  lantern(m, 1.02, 2.35, front + 0.34);
  m.beam([1.02, 2.84, front], [1.02, 2.84, front + 0.4], 0.05, 'iron');
  const side = (W / 2 - 0.75) / 2 + 0.75;
  if (W > 3) for (const s of [-1, 1]) pane(m, s * side, 1.45, front, 0.62, 0.78, false, dye, W > 3.5);
  pane(m, right, 1.45, z + 0.1, 0.72, 0.8, true, dye);
  pane(m, right, H + 0.25, z, 0.5, 0.62, true, dye, false);
  roof(m, W + 0.7, D + 0.72, H - 0.28, rise + 0.34, z, stuff, 0.16);
  if (smoke) chimney(m, (m.rnd() > 0.5 ? 1 : -1) * W * 0.27, z - D * 0.16, H, H + rise + 0.75);
  return m.done();
}

/** A hanging lantern: iron cage, a warm pane inside; `y` is its foot. */
function lantern(m: Mason, x: number, y: number, z: number, k = 1): void {
  m.box(x, y, z, 0.2 * k, 0.3 * k, 0.2 * k, 'plaster', WARM, { glow: 1.1 });
  m.box(x, y - 0.03, z, 0.27 * k, 0.05 * k, 0.27 * k, 'iron'); m.box(x, y + 0.29 * k, z, 0.3 * k, 0.15 * k, 0.3 * k, 'iron', 1, { taper: 0.75 });
  for (const i of [-1, 1]) for (const j of [-1, 1]) m.beam([x + i * 0.11 * k, y, z + j * 0.11 * k], [x + i * 0.11 * k, y + 0.3 * k, z + j * 0.11 * k], 0.03, 'iron');
}

function stall(w: number, dyeAt: number, goods: string, seed: number): BufferGeometry {
  const m = new Mason(seed + 3), W = w * T, D = 1.15, hi = 3.25, lo = 2.75, dye = DYES[dyeAt % DYES.length], n = Math.round(W / 0.4);
  for (const x of [-W / 2 + 0.08, W / 2 - 0.08]) { m.beam([x, 0, 0.12], [x, lo, 0.12], 0.13); m.beam([x, 0, -D], [x, hi, -D], 0.13); m.beam([x, lo - 0.5, 0.1], [x, lo + 0.1, -0.5], 0.08); }
  m.beam([-W / 2, lo, 0.12], [W / 2, lo, 0.12], 0.1); m.beam([-W / 2, hi, -D], [W / 2, hi, -D], 0.1);
  // The counter.
  m.box(0, 0.06, -0.22, W - 0.3, 0.98, 0.5, 'planks', 0.8); m.box(0, 1.04, -0.2, W - 0.1, 0.08, 0.74, 'planks', 1.15);
  for (let x = -W / 2 + 0.3; x < W / 2 - 0.1; x += 0.85) m.beam([x, 0, 0.05], [x, 1.02, 0.05], 0.1);
  // The awning: dyed stripes of sacking, sagging between the poles, a ragged valance.
  for (let i = 0; i < n; i++) {
    const x0 = -W / 2 - 0.15 + i * (W + 0.3) / n, x1 = x0 + (W + 0.3) / n, c = i % 2 ? [0.95, 0.86, 0.7] : [dye[0] * 1.5, dye[1] * 1.5, dye[2] * 1.5], sag = (x: number, t: number) => Math.sin(Math.PI * (x / W + 0.5)) * 0.1 * Math.sin(Math.PI * t);
    const P = (x: number, t: number): [number, number, number] => [x, hi + 0.1 + (lo - hi) * t - sag(x, t), -D - 0.05 + (D + 0.55) * t];
    for (const t of [0, 1, 2, 3]) m.quad(P(x0, (t + 1) / 4), P(x1, (t + 1) / 4), P(x1, t / 4), P(x0, t / 4), 'cloth', c, 0, 1, [x0, t]);
    const drop = 0.2 + m.rnd() * 0.12, a = P(x0, 1), b = P(x1, 1);
    m.quad([a[0], a[1] - drop * 0.8, a[2] + 0.02], [b[0], b[1] - drop, b[2] + 0.02], b, a, 'cloth', c.map(v => v * 0.85));
  }
  for (let x = -W / 2 + 0.35; x < W / 2 - 0.2; x += goods === 'books' ? 0.22 : 0.34) {
    const r = m.rnd(), z = -0.2 + (m.rnd() - 0.5) * 0.3, y = 1.12, c = DYES[Math.floor(r * 5)].map(v => v * 1.6);
    if (goods === 'books') m.box(x, y, z, 0.2, 0.07 + r * 0.22, 0.28, 'cloth', c, { turn: (r - 0.5) * 0.7 });
    else if (goods === 'bread') m.turned(x, y, z, [[0.06, 0], [0.14, 0.05], [0.12, 0.12], [0.02, 0.16]], 8, 'plaster', [1.1, 0.68, 0.34]);
    else if (goods === 'tools') { m.beam([x, y + 0.03, z - 0.2], [x + 0.1, y + 0.03, z + 0.2], 0.05); m.box(x + 0.1, y, z + 0.2, 0.2, 0.1, 0.09, 'iron', 2.4); }
    else if (goods === 'fish') m.beam([x - 0.05, y + 0.05, z - 0.18], [x + 0.05, y + 0.05, z + 0.18], 0.1, 'iron', [3.4, 3.8, 4.2], 0.06);
    else if (goods === 'gems') m.turned(x, y, z, [[0.07, 0], [0.09, 0.08], [0.01, 0.17]], 5, 'iron', [1.2, 2.6, 4], 0.25);
    else m.turned(x, y, z, [[0.07, 0], [0.13, 0.1], [0.1, 0.2], [0.05, 0.25], [0.07, 0.3], [0.03, 0.3]], 9, 'clay', [0.8 + c[0], 0.8 + c[1], 0.8 + c[2]]);
  }
  lantern(m, -W / 2 + 0.4, lo - 0.55, 0.2, 0.9); lantern(m, W / 2 - 0.4, lo - 0.55, 0.2, 0.9);
  for (const x of [-W / 2 + 0.4, W / 2 - 0.4]) m.beam([x, lo - 0.15, 0.2], [x, lo + 0.02, 0.2], 0.02, 'iron');
  return m.done();
}

function fence(tiles: number): BufferGeometry {
  const m = new Mason(tiles), W = tiles * T;
  for (let x = -W / 2; x <= W / 2 + 0.01; x += T) m.beam([x, 0, 0], [x + (m.rnd() - 0.5) * 0.08, 1.15 + m.rnd() * 0.18, (m.rnd() - 0.5) * 0.08], 0.15, 'timber', 1.2);
  for (const y of [0.45, 0.9]) for (let x = -W / 2; x < W / 2 - 0.01; x += T) m.beam([x - 0.08, y + (m.rnd() - 0.5) * 0.08, 0.08], [x + T + 0.08, y + (m.rnd() - 0.5) * 0.08, 0.08], 0.07, 'timber', 1.35, 0.13);
  return m.done();
}

const post = (m: Mason, h: number) => { m.box(0, 0, 0, 0.42, 0.22, 0.42, 'blocks', 0.8, { taper: 0.2 }); m.beam([0, 0.2, 0], [0, h, 0], 0.13); };
const SIMPLE: readonly [RegExp, (m: Mason, n: number) => void][] = [
  [/^(lamp|lantern-post|root-lamp|great-lantern)$/, m => { post(m, 3.1); m.beam([-0.05, 2.95, 0], [0.62, 2.95, 0], 0.09); m.beam([0.02, 2.5, 0], [0.4, 2.92, 0], 0.07); m.beam([0.5, 2.7, 0], [0.5, 2.92, 0], 0.02, 'iron'); lantern(m, 0.5, 2.25, 0, 1.25); }],
  [/^(torch-post|dark-post)$/, m => { post(m, 2); m.turned(0, 1.9, 0, [[0.06, 0], [0.2, 0.22], [0.22, 0.34], [0.12, 0.3]], 8, 'iron'); }],
  [/^brazier/, m => { for (const a of [0, 2.1, 4.2]) m.beam([Math.sin(a) * 0.35, 0, Math.cos(a) * 0.35], [Math.sin(a) * 0.15, 0.9, Math.cos(a) * 0.15], 0.06, 'iron'); m.turned(0, 0.85, 0, [[0.1, 0], [0.4, 0.2], [0.46, 0.42], [0.36, 0.34], [0, 0.3]], 10, 'iron', 1.2); }],
  [/^fountain$/, m => {
    m.turned(0, 0, 0, [[1.95, 0], [1.95, 0.18], [1.75, 0.2], [1.72, 0.85], [1.86, 0.9], [1.86, 1.04], [1.48, 1.04], [1.46, 0.6]], 12, 'blocks', 1);
    m.turned(0, 0.78, 0, [[1.48, 0], [0, 0.001]], 12, 'iron', [0.5, 0.8, 1]);
    m.turned(0, 0.6, 0, [[0.5, 0], [0.42, 0.35], [0.24, 0.5], [0.2, 1.3], [0.34, 1.42], [0.85, 1.62], [0.92, 1.78], [0.78, 1.74], [0, 1.66]], 12, 'blocks', 0.95);
    m.turned(0, 2.2, 0, [[0.22, 0], [0.16, 0.5], [0.24, 0.62], [0.05, 1.05]], 8, 'blocks', 0.9);
  }],
  [/^signpost$/, m => { post(m, 2.5); for (const [y, t] of [[1.95, 0.25], [1.55, -0.35]]) m.box(Math.cos(t) * 0.25, y, 0.1, 1.05, 0.3, 0.06, 'planks', 1.5, { turn: t }); }],
  [/^bench$/, m => { m.box(0, 0.5, 0, 1.6, 0.1, 0.5, 'planks', 1.3); for (const x of [-0.6, 0.6]) m.box(x, 0, 0, 0.14, 0.5, 0.42, 'timber'); }],
  [/^cart$/, m => {
    m.box(0, 0.75, 0, 2, 0.1, 1, 'planks', 1.1); for (const z of [-0.5, 0.5]) { m.box(0, 0.85, z, 2, 0.4, 0.06, 'planks', 1.2); m.beam([0.9, 0.8, z * 0.8], [2.1, 0.25, z * 0.7], 0.09); }
    m.box(-1, 0.85, 0, 0.06, 0.4, 1, 'planks', 1.2); for (let i = 0; i < 9; i++) m.turned(-0.7 + i * 0.18, 0.85, (m.rnd() - 0.5) * 0.5, [[0.16, 0], [0.24, 0.2], [0.14, 0.42], [0, 0.45]], 8, 'cloth', [0.85, 0.7, 0.45]);
    for (const z of [-0.62, 0.62]) for (let i = 0; i < 14; i++) { const a = i / 14 * 6.283, b = (i + 1) / 14 * 6.283; m.beam([-0.15 + Math.cos(a) * 0.66, 0.68 + Math.sin(a) * 0.66, z], [-0.15 + Math.cos(b) * 0.66, 0.68 + Math.sin(b) * 0.66, z], 0.09); if (i % 2) m.beam([-0.15, 0.68, z], [-0.15 + Math.cos(a) * 0.66, 0.68 + Math.sin(a) * 0.66, z], 0.06); }
  }],
  [/^(waystone|beacon)$/, m => { m.turned(0, 0, 0, [[1.5, 0], [1.45, 0.16], [1.2, 0.18], [1.15, 0.34], [0, 0.35]], 10, 'blocks', 0.9); m.box(0, 0.3, 0, 0.85, 2.9, 0.55, 'blocks', 0.75, { taper: 0.32 }); for (const y of [1, 1.55, 2.1]) m.box(0, y, 0.24 - y * 0.03, 0.2, 0.3, 0.08, 'plaster', [0.5, 1.5, 2.8], { glow: 0.9 }); }],
  [/^grave/, (m, n) => { m.box(0, 0, 0, 0.85, 1.05 + 0.25 * (n % 2), 0.22, 'blocks', 0.85, { taper: n % 3 === 1 ? 0.3 : 0.08, turn: (m.rnd() - 0.5) * 0.3 }); m.box(0, 0, 0.75, 0.9, 0.12, 1.3, 'fieldstone', 0.5, { taper: 0.25 }); }],
  [/^stone-/, m => m.box(0, 0, 0, 1, 2.6 + m.rnd(), 0.7, 'blocks', 0.7, { taper: 0.35, turn: m.rnd() })],
  [/^pillar/, (m, n) => { m.box(0, 0, 0, 1.1, 0.35, 1.1, 'blocks', 0.9); const h = n % 3 === 1 ? 1.5 : 3.6; m.turned(0, 0.35, 0, [[0.48, 0], [0.4, 0.15], [0.38, h], [0.5, h + 0.18], [0.5, h + 0.3], [0, h + 0.3]], 12, 'blocks', 0.95); }],
  [/^ruin/, (m, n) => m.stones([-1.1, 0, 0], [1.1, 0, 0], 1.5 + 0.3 * (n % 3), 0.6, 0.95, 0.55)],
  [/^forge$/, m => {
    m.box(0, 0, -0.4, 1.9, 0.95, 1, 'fieldstone', 0.8); m.box(0, 0.95, -0.4, 1.1, 0.06, 0.6, 'plaster', [3.4, 0.9, 0.16], { glow: 1.4 }); m.box(0, 0.95, -0.85, 1.9, 1.3, 0.3, 'fieldstone', 0.7);
    for (const x of [-0.8, 0.8]) m.box(x, 0.95, -0.4, 0.26, 1.1, 0.9, 'fieldstone', 0.75); m.box(0, 2.05, -0.5, 2, 1.1, 1.1, 'fieldstone', 0.75, { taper: 0.55 }); m.box(0, 3.1, -0.5, 0.8, 1, 0.5, 'fieldstone', 0.7);
  }],
  [/^anvil$/, m => { m.turned(0, 0, 0, [[0.34, 0], [0.32, 0.55], [0, 0.55]], 9, 'timber', 1.2); m.box(0, 0.55, 0, 0.34, 0.14, 0.26, 'iron', 2); m.box(0, 0.68, 0, 0.72, 0.18, 0.26, 'iron', 2.6); m.beam([0.3, 0.78, 0], [0.68, 0.8, 0], 0.12, 'iron', 2.4); }],
  [/^altar$/, m => { m.box(0, 0, -0.3, 2.3, 0.25, 1.3, 'blocks', 0.7); m.box(0, 0.25, -0.3, 1.8, 0.85, 0.85, 'blocks', 0.85); m.box(0, 1.1, -0.3, 2.1, 0.16, 1.05, 'blocks', 1); }],
  [/^statue-broken$/, m => { m.box(0, 0, 0, 1.2, 0.9, 1.2, 'blocks', 0.9); m.turned(0, 0.9, 0, [[0.45, 0], [0.36, 0.5], [0.28, 1.1], [0.36, 1.5], [0.1, 1.7]], 9, 'blocks', 1.05); }],
  [/^cage$/, m => { for (let i = 0; i < 12; i++) { const a = i / 12 * 6.283; m.beam([Math.sin(a) * 0.55, 0.1, Math.cos(a) * 0.55], [Math.sin(a) * 0.5, 2, Math.cos(a) * 0.5], 0.05, 'iron', 1.5); } m.turned(0, 0, 0, [[0.62, 0], [0.62, 0.1], [0, 0.1]], 12, 'iron', 1.4); m.turned(0, 2, 0, [[0.56, 0], [0.1, 0.45]], 12, 'iron', 1.4); }],
  [/^ladder/, m => { for (const x of [-0.3, 0.3]) m.beam([x, 0, 0.3], [x, 3.6, -0.3], 0.09); for (let y = 0.3; y < 3.5; y += 0.38) m.beam([-0.3, y, 0.3 - y / 6], [0.3, y, 0.3 - y / 6], 0.06, 'timber', 1.3); }],
  [/ship$/, m => {
    // A cog at her mooring: a round-bellied hull of planks, a mast, a square sail that has seen weather.
    const L = 5, rib = (t: number): number => 1.5 * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(t), 2.6)), 0.6), rise = (t: number): number => 1.15 + 1.1 * t * t;
    for (const side of [1, -1]) for (let i = 0; i < 12; i++) for (let j = 0; j < 5; j++) {
      const a = -1 + i / 6, b = -1 + (i + 1) / 6, P = (t: number, k: number): [number, number, number] => [t * L * (0.86 + 0.14 * k), -0.3 + (rise(t) + 0.3) * k, side * rib(t) * (0.45 + 0.55 * Math.sqrt(k))];
      const q = [P(a, j / 5), P(b, j / 5), P(b, (j + 1) / 5), P(a, (j + 1) / 5)], [o, r, u, v] = side > 0 ? q : [q[1], q[0], q[3], q[2]];
      m.quad(o, r, u, v, 'planks', j === 4 ? 1.5 : 0.75 + 0.1 * j); m.quad(r, o, v, u, 'planks', 0.5);
    }
    for (let i = 0; i < 9; i++) { const x = -3.6 + i * 0.9; m.box(x, 0.75, 0, 0.88, 0.08, 2 * rib(x / L) * 0.9, 'planks', 1.1 + m.rnd() * 0.3); }
    m.box(-3.7, 1.2, 0, 1.7, 1, 1.9, 'planks', 0.95); m.box(-3.7, 2.2, 0, 1.9, 0.1, 2.1, 'planks', 1.3);
    m.beam([0.3, 0.6, 0], [0.3, 8, 0], 0.24); m.beam([0.3, 7, -2.4], [0.3, 7, 2.4], 0.15); m.beam([4.6, 2, 0], [6.6, 3.1, 0], 0.16);
    for (let i = 0; i < 6; i++) for (let j = 0; j < 5; j++) {
      const S = (a: number, b: number): [number, number, number] => [0.45 + Math.sin(Math.PI * b) * 0.8, 6.9 - b * 4.1, -2.2 + a * 4.4], c = i % 2 ? [1.0, 0.92, 0.76] : [0.72, 0.3, 0.2];
      const q = [S(i / 6, (j + 1) / 5), S((i + 1) / 6, (j + 1) / 5), S((i + 1) / 6, j / 5), S(i / 6, j / 5)];
      m.quad(q[1], q[0], q[3], q[2], 'cloth', c, 0, 1, [i, j]); m.quad(q[0], q[1], q[2], q[3], 'cloth', c, 0, 1, [i, j]);
    }
    for (const z of [-1.3, 1.3]) for (const x of [-2, 2.4]) m.beam([x, 1.3, z], [0.3, 6.9, 0], 0.035, 'timber', 0.7);
    lantern(m, -4.5, 2.5, 0.7);
  }],
  [/^(tower|lantern-tower)$/, (m, n) => {
    m.box(0, 0, -1.7, 3.9, 0.7, 3.9, 'blocks', 0.75, { taper: 0.06 }); m.box(0, 0.7, -1.7, 3.3, 7.6, 3.3, 'fieldstone', 0.95, { taper: 0.08 }); m.box(0, 8.2, -1.7, 3.7, 0.45, 3.7, 'blocks', 0.9);
    for (const a of [-1, 0, 1]) for (const z of [-1, 0, 1]) if (a || z) m.box(a * 1.5, 8.65, -1.7 + z * 1.5, 0.65, 0.75, 0.65, 'blocks', 0.85);
    m.box(0, 0.5, 0, 1.3, 2.3, 0.2, 'planks', 0.9); m.box(0, 2.8, 0, 1.7, 0.35, 0.34, 'blocks', 1);
    for (const y of [4, 6.3]) { m.box(0, y, -0.18, 0.5, 1, 0.1, 'plaster', WARM, { glow: 0.9 }); m.box(1.5, y, -1.7, 0.1, 1, 0.5, 'plaster', WARM, { glow: 0.9 }); }
    if (n === 0) { m.turned(0, 8.6, -1.7, [[0.5, 0], [0.7, 0.3], [0.7, 1.3], [0.4, 1.6]], 8, 'plaster', WARM, 0.8); m.turned(0, 10.2, -1.7, [[1, 0], [0.1, 1.5]], 8, 'slate', 1); }
    lantern(m, 1, 2.3, 0.25);
  }],
  [/^rootglass-bole$/, m => {
    // The great hollow tree they live in: a bole as wide as a house, roots like knees, lit windows.
    m.turned(0, 0, -1.5, [[2.9, 0], [2.2, 0.8], [1.85, 2], [1.7, 4], [1.9, 5.4], [2.3, 6.4], [0, 6.6]], 14, 'timber', 1.1);
    for (let i = 0; i < 9; i++) { const a = i / 9 * 6.283 + 0.3; m.beam([Math.cos(a) * 1.5, 1.5, -1.5 + Math.sin(a) * 1.5], [Math.cos(a) * 3.9, -0.1, -1.5 + Math.sin(a) * 3.9], 0.55, 'timber', 0.95); m.beam([Math.cos(a) * 1.2, 5.4, -1.5 + Math.sin(a) * 1.2], [Math.cos(a) * 4, 7.8 + m.rnd() * 1.6, -1.5 + Math.sin(a) * 4], 0.4, 'timber', 0.9); }
    for (let i = 0; i < 260; i++) { const a = m.rnd() * 6.283, r = Math.sqrt(m.rnd()) * 4.6, y = 7 + m.rnd() * 3.4 * (1 - r / 7); m.box(Math.cos(a) * r, y, -1.5 + Math.sin(a) * r, 0.9 + m.rnd() * 0.6, 0.16, 0.8 + m.rnd() * 0.5, 'thatch', [0.28 + m.rnd() * 0.16, 0.5 + m.rnd() * 0.2, 0.2], { turn: m.rnd() * 3 }); }
    m.box(0, 0.05, 0.55, 1.25, 2.2, 0.2, 'planks', 1); for (const [x, y] of [[-0.75, 3.5], [0.75, 3.5], [0, 4.7]]) m.box(x, y, 0.16, 0.5, 0.7, 0.16, 'plaster', WARM, { glow: 1 });
    lantern(m, 1, 2, 0.8); lantern(m, -1, 2, 0.8);
  }],
  [/^blessing-shrine$/, m => { m.box(0, 0, 0, 1.5, 0.22, 1.5, 'blocks', 0.8); m.box(0, 0.22, 0, 0.95, 1.1, 0.95, 'blocks', 1, { taper: 0.12 }); m.box(0, 1.32, 0, 1.25, 0.2, 1.25, 'blocks', 1.1); m.turned(0, 1.52, 0, [[0.2, 0], [0.45, 0.18], [0.5, 0.34], [0.36, 0.28]], 10, 'iron', 2); m.turned(0, 1.66, 0, [[0.3, 0], [0.26, 0.12], [0, 0.2]], 8, 'plaster', WARM, 1.6); }],
  [/^chains$/, m => { for (const x of [-0.35, 0.3]) for (let y = 0.6; y < 2.8; y += 0.16) m.box(x, y, 0, 0.09, 0.14, 0.05, 'iron', 1.8, { turn: (y * 10) % 3 }); }],
  [/^bones$/, m => { for (let i = 0; i < 11; i++) { const a = m.rnd() * 6.283, x = (m.rnd() - 0.5) * 1, z = (m.rnd() - 0.5) * 0.8; m.beam([x, 0.05 + i * 0.012, z], [x + Math.cos(a) * 0.42, 0.06 + i * 0.012, z + Math.sin(a) * 0.42], 0.05, 'plaster', [0.9, 0.82, 0.64]); } m.turned(0.1, 0.05, 0.15, [[0.07, 0], [0.13, 0.08], [0.13, 0.17], [0.05, 0.24]], 8, 'plaster', [0.95, 0.87, 0.7]); }],
  [/^split-stump$/, m => { m.turned(0, 0, 0, [[0.62, 0], [0.42, 0.3], [0.4, 0.7], [0, 0.71]], 9, 'timber', 1.2); m.box(0.12, 0.7, 0, 0.3, 0.6, 0.5, 'timber', 1.4, { taper: 0.7 }); }],
  [/^(circle|inscription)$/, (m, n) => { void n; for (const r of [0.95, 0.7]) for (let i = 0; i < 26; i++) { if (m.rnd() > 0.88) continue; const a = i / 26 * 6.283, b = (i + 0.8) / 26 * 6.283; m.beam([Math.cos(a) * r, 0.02, Math.sin(a) * r], [Math.cos(b) * r, 0.02, Math.sin(b) * r], 0.05, 'plaster', [0.75, 0.68, 0.9]); } for (let i = 0; i < 5; i++) { const a = i * 2.513, b = a + 2.513; m.beam([Math.cos(a) * 0.68, 0.02, Math.sin(a) * 0.68], [Math.cos(b) * 0.68, 0.02, Math.sin(b) * 0.68], 0.03, 'plaster', [0.75, 0.68, 0.9]); } }],
  [/^cobweb/, m => { for (let i = 0; i < 6; i++) { const a = i / 5 * 1.57; m.beam([0, 2.2, -0.3], [Math.cos(a) * 1.1, 2.2 - Math.sin(a) * 1.1, -0.1], 0.012, 'plaster', 0.8); if (i) for (const r of [0.4, 0.7, 1]) { const b = (i - 1) / 5 * 1.57; m.beam([Math.cos(a) * r, 2.2 - Math.sin(a) * r, -0.2], [Math.cos(b) * r, 2.2 - Math.sin(b) * r, -0.2], 0.01, 'plaster', 0.7); } } }],
  [/^table$/, m => { m.box(0, 0.86, 0, 1.5, 0.09, 0.95, 'planks', 1.4); for (const x of [-0.62, 0.62]) for (const z of [-0.36, 0.36]) m.box(x, 0, z, 0.11, 0.86, 0.11, 'timber', 1.2); m.turned(0.3, 0.95, 0.1, [[0.06, 0], [0.08, 0.16], [0.07, 0.2], [0.05, 0.2]], 8, 'iron', 2.4); m.turned(-0.3, 0.95, -0.1, [[0.05, 0], [0.16, 0.04], [0.17, 0.06], [0, 0.04]], 10, 'clay', 0.9); m.turned(0, 0.95, 0.2, [[0.03, 0], [0.03, 0.16], [0, 0.17]], 6, 'plaster', WARM, 0.8); }],
  [/^counter$/, m => { m.box(0, 0, 0, 1.6, 1.05, 0.6, 'planks', 1); m.box(0, 1.05, 0, 1.75, 0.1, 0.78, 'planks', 1.5); for (const x of [-0.4, 0, 0.45]) m.turned(x, 1.15, 0, [[0.06, 0], [0.1, 0.12], [0.04, 0.24], [0.05, 0.3]], 8, 'clay', 1); }],
  [/^shelf$/, m => { m.box(0, 0, -0.1, 1.5, 2.5, 0.08, 'planks', 0.7); for (const x of [-0.74, 0.74]) m.box(x, 0, 0.08, 0.08, 2.5, 0.42, 'planks', 1); for (let i = 0; i < 5; i++) { const y = 0.1 + i * 0.58; m.box(0, y, 0.08, 1.5, 0.06, 0.4, 'planks', 1.3); if (i < 4) for (let x = -0.62; x < 0.62; x += 0.13) if (m.rnd() > 0.2) m.box(x, y + 0.06, 0.1, 0.1, 0.24 + m.rnd() * 0.14, 0.26, 'cloth', DYES[Math.floor(m.rnd() * 5)].map(v => v * 1.5)); } }],
  [/^bed/, m => { m.box(0, 0.12, -0.9, 1.3, 0.3, 2.3, 'timber', 1.2); m.box(0, 0.42, -0.9, 1.2, 0.2, 2.2, 'cloth', [0.9, 0.84, 0.7]); m.box(0, 0.5, -0.6, 1.26, 0.17, 1.55, 'cloth', DYES[0].map(v => v * 1.5)); m.box(0, 0.6, -1.75, 0.8, 0.16, 0.36, 'cloth', [1.2, 1.15, 1]); m.box(0, 0, -2.05, 1.4, 1.3, 0.1, 'planks', 1.2); }],
  [/^(cave-mouth|mine-shaft|crypt-door|barrow-door|sealed-door|temple-gate|forge-gate)/, m => {
    // A way under the ground: two rough piers, a lintel, the dark between them.
    for (const x of [-1.05, 1.05]) m.box(x, 0, -0.3, 0.7, 2.9, 0.9, 'blocks', 0.8, { taper: 0.12 });
    m.box(0, 2.75, -0.3, 3, 0.55, 1, 'blocks', 0.9, { taper: 0.05 }); m.box(0, 3.3, -0.4, 2.1, 0.4, 0.8, 'blocks', 0.75, { taper: 0.3 });
    m.quad([-0.8, 0, -0.1], [0.8, 0, -0.1], [0.8, 2.8, -0.1], [-0.8, 2.8, -0.1], 'iron', 0.02); m.box(0, 0, 0.35, 1.8, 0.14, 0.5, 'blocks', 0.8);
    for (const x of [-1.05, 1.05]) m.box(x, 0, -1, 1.2, 2.2 + m.rnd(), 1.1, 'fieldstone', 0.6, { taper: 0.4, turn: m.rnd() });
    lantern(m, 0.75, 2.2, 0.15);
  }],
  [/^stairs/, (m) => { for (let i = 0; i < 6; i++) m.box(0, 0, 0.3 - i * 0.3, 1.5, 0.12 + i * 0.16, 0.32, 'blocks', 0.9); }],
];

/** The shape a sprite key stands for, or null: nothing here builds it. */
export function build(key: string): BufferGeometry | null {
  const [kind, ...a] = key.split(':');
  if (kind === 'house') return house(+a[0], +a[1], a[2], a[3], a[4] === 'true', +a[5]);
  if (kind === 'stall') return stall(+a[0], +a[1], a[2], +a[3]);
  if (kind === 'fence') return fence(+a[0]);
  const s = SIMPLE.find(([re]) => re.test(key));
  if (!s) return null;
  const n = Number(/\d+$/.exec(key)?.[0] ?? 0), m = new Mason(n + key.length);
  s[1](m, n);
  return m.done();
}

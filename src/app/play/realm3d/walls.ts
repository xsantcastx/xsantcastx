/**
 * walls.ts: solid ground stood up. The engine's maps mark what can't be walked on tile by tile; here the edge of it
 * rises: masonry where it was built, rock where it is the hill itself. A wall behind a room stands its full height; one in
 * front of a room is a broken stub, so the slanted view always sees in.
 */
import type { BufferGeometry, Group, Matrix4 } from 'three';
import type { Ground } from '../td/td-art';
import { type FrameIn, TILE_M as T } from './frame';
import { Mason, type Stuff } from './mason';
import { Crowd, hash, place } from './scatter';

const BUILT: Partial<Record<Ground, { stuff: Stuff; tint: number | readonly number[]; high: number }>> = {
  wall: { stuff: 'blocks', tint: 0.8, high: 3.1 }, vinewall: { stuff: 'blocks', tint: [0.62, 0.8, 0.5], high: 3.1 }, drownwall: { stuff: 'blocks', tint: [0.5, 0.68, 0.74], high: 3 }, bark: { stuff: 'timber', tint: 1.5, high: 3.3 },
};
const ROCKS = ['rock_b', 'rock_c', 'rock_d', 'rock_e'];
const SOLID: ReadonlySet<Ground> = new Set<Ground>(['rock', 'wall', 'vinewall', 'drownwall', 'bark']);

/** One tile of wall: `low` a broken stub; else its full height, capped, with a pier every so often. */
export function piece(kind: Ground, low: boolean, v: number): BufferGeometry {
  const m = new Mason(v * 13 + (low ? 5 : 1)), w = BUILT[kind]!, h = low ? 0.55 + 0.35 * m.rnd() : w.high;
  m.box(0, 0, 0, T + 0.01, h, T + 0.01, w.stuff, w.tint, { glow: -1 });
  if (low) for (let i = 0; i < 3; i++) m.box((m.rnd() - 0.5) * 0.5, h - 0.04, (m.rnd() - 0.5) * 0.5, 0.3 + m.rnd() * 0.25, 0.12 + m.rnd() * 0.22, 0.3 + m.rnd() * 0.2, w.stuff, w.tint, { turn: m.rnd() * 2, taper: 0.2 });
  else {
    m.box(0, 0, 0, T + 0.16, 0.32, T + 0.16, w.stuff, w.tint, { glow: -1 });
    m.box(0, h, 0, T + 0.14, 0.16, T + 0.14, w.stuff, 0.55, { glow: -1 });
    if (v === 0) { m.box(0, 0, 0, T + 0.34, h + 0.2, T + 0.34, w.stuff, w.tint, { glow: -1, taper: 0.06 }); m.box(0, h + 0.2, 0, T + 0.5, 0.2, T + 0.5, w.stuff, 0.7, { glow: -1 }); }
  }
  return m.done();
}

export class Walls {
  private readonly crowds = new Map<string, Crowd>();
  private at = '';
  constructor(private readonly stage: Group) {}
  raise(f: FrameIn, x: number, z: number, half: number): void {
    const c0 = Math.floor(x / T / 4) * 4, r0 = Math.floor(z / T / 4) * 4, at = `${f.level}:${c0},${r0}`;
    if (at === this.at) return;
    this.at = at;
    const n = Math.ceil(half / T) + 7, by = new Map<string, Matrix4[]>(), put = (k: string, m: Matrix4) => { const l = by.get(k); if (l) l.push(m); else by.set(k, [m]); };
    const open = (c: number, r: number) => { const g = f.ground(c, r); return !SOLID.has(g) && g !== 'canopy'; };
    for (let r = r0 - n; r <= r0 + n; r++) for (let c = c0 - n; c <= c0 + n; c++) {
      if (Math.abs((c - c0) - (r - r0)) > n * 1.35 || Math.abs((c - c0) + (r - r0)) > n * 1.35) continue;
      const g = f.ground(c, r);
      if (!SOLID.has(g)) continue;
      // Floor to its south or east: the wall is behind that floor, seen whole. Floor only behind it: it stands in the way.
      const near = open(c, r + 1) || open(c + 1, r) || open(c + 1, r + 1), far = open(c, r - 1) || open(c - 1, r) || open(c - 1, r - 1) || open(c - 1, r + 1) || open(c + 1, r - 1);
      if (!near && !far) continue;
      const h = hash(c, r, 7), px = (c + 0.5) * T, pz = (r + 0.5) * T;
      // Any floor close behind it would be hidden by a tall one.
      const blocks = [1, 2, 3].some(i => open(c, r - i) || open(c - i, r) || open(c - i, r - i));
      if (BUILT[g]) { put(`${g}|${blocks ? 1 : 0}|${blocks ? Math.floor(h * 3) : (c * 3 + r * 5) % 7 === 0 ? 0 : 1}`, place(px, 0, pz, 0, 1)); continue; }
      // The hill: scanned rock, shouldered together, higher at the back.
      const s = blocks ? 0.55 + h * 0.3 : 1.05 + h * 0.5;
      put(ROCKS[Math.floor(hash(c, r, 8) * 4)], place(px + (h - 0.5) * 0.4, -0.25 * s, pz + (hash(c, r, 9) - 0.5) * 0.4, hash(c, r, 10) * 6.283, s, s * (blocks ? 0.8 : 1.5 + hash(c, r, 11) * 0.9)));
    }
    for (const [k, list] of by) this.crowd(k).put(list);
    for (const [k, c] of this.crowds) if (!by.has(k)) c.put([]);
  }
  private crowd(k: string): Crowd {
    let c = this.crowds.get(k);
    if (!c) { const [g, low, v] = k.split('|'); this.crowds.set(k, c = low === undefined ? new Crowd(this.stage, k, { shadow: true, tint: '#7486a0' }) : new Crowd(this.stage, k, { shadow: true }, piece(g as Ground, low === '1', +v))); }
    return c;
  }
}

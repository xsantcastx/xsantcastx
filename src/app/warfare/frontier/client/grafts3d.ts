/**
 * grafts3d.ts — an army's powers, worn on its bodies: bomb sacs, ice shards, bat wings, a second head. The three
 * strongest show, one on the back, one on the shoulders and one on the head, so a crazy build is a shape and not a mess.
 *
 * A look is one mesh: every part is joined, coloured by its corners, and what glows, beats or shines is written there too.
 */
import {
  BufferAttribute, BufferGeometry, Color, CylinderGeometry, ExtrudeGeometry, Matrix4, Mesh, MeshStandardMaterial, type Object3D, Quaternion, Shape, SphereGeometry, SRGBColorSpace, Vector2, Vector3,
} from 'three';
import type { Mutation, Mutations } from '../sim/kit';
import { TINT } from './signs';
import { type Pts, tools, uTime, V } from './tools';

type Place = 'back' | 'shoulders' | 'head';
const PLACES: readonly Place[] = ['back', 'shoulders', 'head'];
interface Worn { id: Mutation; level: number; place: Place }

/** Where each power would rather sit, best first. Every power has a shape of its own for every place. */
const LIKES: Readonly<Record<Mutation, readonly [Place, Place, Place]>> = {
  boom: ['back', 'shoulders', 'head'], twins: ['head', 'shoulders', 'back'], giant: ['shoulders', 'back', 'head'], fire: ['head', 'back', 'shoulders'],
  ice: ['shoulders', 'back', 'head'], zap: ['shoulders', 'back', 'head'], vampire: ['back', 'head', 'shoulders'], undead: ['back', 'shoulders', 'head'],
  fast: ['back', 'shoulders', 'head'], spikes: ['shoulders', 'back', 'head'], split: ['back', 'shoulders', 'head'], gold: ['head', 'shoulders', 'back'],
};
const SEATS = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]] as const;

/** The three strongest, each in its own place; the stronger chooses first. Of two as strong, the newer one shows. */
function worn(m: Mutations): Worn[] {
  const top = (Object.keys(m) as Mutation[]).reverse().filter(id => m[id]).sort((a, b) => m[b]! - m[a]!).slice(0, 3);
  let best: readonly number[] = SEATS[0], least = Infinity;
  for (const seat of SEATS) {
    const cost = top.reduce((sum, id, i) => sum + LIKES[id].indexOf(PLACES[seat[i]]) * (4 - i), 0);
    if (cost < least) { least = cost; best = seat; }
  }
  return top.map((id, i) => ({ id, level: Math.min(3, m[id]!), place: PLACES[best[i]] }));
}

/** Changes exactly when the look does. */
export const graftKey = (m: Mutations): string => worn(m).map(w => `${w.place[0]}${w.id}${w.level}`).sort().join(' ');

/** Every body the Frontier has, in metres: its height and radius, how big its parts are, then where they sit. */
interface Frame { tall: number; wide: number; part: number; /** Top of the head: y, z. */ head: Pair; /** y, x, z of one shoulder. */ arm: readonly [number, number, number]; /** y, z, and how far it bends over. */ back: readonly [number, number, number] }
type Pair = readonly [number, number];
const FRAMES: readonly Frame[] = [
  { tall: 2.6, wide: 0.45, part: 0.5, head: [2.42, 0.08], arm: [2, 0.36, 0], back: [1.75, -0.2, 0] }, // rifle
  { tall: 2.9, wide: 0.45, part: 0.55, head: [2.7, 0.09], arm: [2.22, 0.4, 0], back: [1.95, -0.22, 0] }, // hero
  { tall: 3, wide: 0.45, part: 0.55, head: [2.3, 0.38], arm: [2, 0.38, 0.1], back: [1.8, -0.2, 0.4] }, // the hive's hero
  { tall: 2.5, wide: 0.45, part: 0.5, head: [2.08, 0.22], arm: [1.75, 0.34, 0], back: [1.55, -0.25, 0.4] }, // runner
  { tall: 1.2, wide: 0.45, part: 0.42, head: [0.56, 1.12], arm: [0.42, 0.32, 0.9], back: [0.4, 0.5, 1.4] }, // crawler
  { tall: 3.4, wide: 0.9, part: 0.8, head: [3, 0.35], arm: [2.8, 0.66, 0], back: [2.4, -0.5, 0.35] }, // brute
  { tall: 5.9, wide: 1.6, part: 1.35, head: [6.1, 1], arm: [5.6, 1.15, 0.4], back: [4.8, -0.35, 0.3] }, // behemoth
  { tall: 2.2, wide: 0.5, part: 0.46, head: [1.92, 0], arm: [2.05, 0.68, 0], back: [1.75, -0.36, 0] }, // drone
  { tall: 2.3, wide: 1.1, part: 0.66, head: [2.08, -0.05], arm: [1.85, 0.62, -0.25], back: [1.65, -0.72, 0] }, // sentinel
  { tall: 6, wide: 1.9, part: 1.45, head: [5.9, 0], arm: [4.3, 1.2, -0.2], back: [3.5, -1.5, 0] }, // colossus
  { tall: 1.9, wide: 1.3, part: 0.75, head: [1.4, -0.1], arm: [0.92, 0.9, -0.2], back: [1, -1.15, 0] }, // tank
  { tall: 3.9, wide: 1.6, part: 1.05, head: [3.45, 0.05], arm: [3.55, 1.3, 0], back: [2.9, -0.95, 0] }, // juggernaut
];
const frameOf = (tall: number, wide: number): Frame => FRAMES.reduce((a, b) => (Math.abs(b.tall - tall) + Math.abs(b.wide - wide) < Math.abs(a.tall - tall) + Math.abs(a.wide - wide) ? b : a));

/** How a part looks: `to` is its colour at the far end, `sway` how far that end waves (below zero: how far it swells). */
interface Skin { c: Color; to?: Color; glow?: number; sway?: number; metal?: number; smooth?: boolean }
const UP = V(0, 1, 0), ONE = V(1, 1, 1), TWO = [-1, 1] as const;

/** Lumps of coloured shape, pressed into one. Sizes are in parts: 1 is about as wide as the body's own head. */
class Clay {
  readonly at = new Matrix4();
  /** Which sides to make: one shoulder at a time, everything else at once. */
  sides: readonly number[] = TWO;
  private readonly pos: number[] = [];
  private readonly nor: number[] = [];
  private readonly col: number[] = [];
  private readonly act: number[] = [];

  constructor(readonly seed: number) {}
  /** A little more or less, the same each time. */
  odd(i: number): number { return 1 + 0.16 * Math.sin(i * 12.9 + this.seed * 4.1); }

  add(shape: BufferGeometry, m: Matrix4, s: Skin): void {
    const g = shape.index ? shape.toNonIndexed() : shape, p = g.getAttribute('position'), n = g.getAttribute('normal'), v = V(0, 0, 0), t: number[] = [];
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < p.count; i++) { lo = Math.min(lo, p.getY(i)); hi = Math.max(hi, p.getY(i)); }
    for (let i = 0; i < p.count; i++) t.push((p.getY(i) - lo) / (hi - lo || 1));
    const w = new Matrix4().multiplyMatrices(this.at, m), size = w.getMaxScaleOnAxis(), turned = w.clone().invert().transpose(), flip = w.determinant() < 0, c = new Color(), part = this.at.getMaxScaleOnAxis();
    for (let f = 0; f < p.count; f += 3) {
      const three = flip ? [f, f + 2, f + 1] : [f, f + 1, f + 2], spots = three.map(i => V(0, 0, 0).fromBufferAttribute(p, i).applyMatrix4(w));
      const face = spots[1].clone().sub(spots[0]).cross(spots[2].clone().sub(spots[0]));
      if (face.length() < size * size * 1e-7) continue;
      face.normalize();
      // Painted by hand, not cast in plastic: no two faces quite the same, and darker underneath.
      const shade = s.glow && s.glow > 0.5 ? 1 : 1 + 0.16 * Math.sin(f * 7.3 + this.pos.length);
      three.forEach((i, k) => {
        this.pos.push(...spots[k].toArray());
        if (s.smooth) v.fromBufferAttribute(n, i).transformDirection(turned); else v.copy(face);
        this.nor.push(v.x, v.y, v.z);
        c.copy(s.c).lerp(s.to ?? s.c, t[i]).multiplyScalar(shade * (0.8 + 0.2 * v.y));
        this.col.push(c.r, c.g, c.b);
        const sway = s.sway ?? 0;
        this.act.push(s.glow ?? 0, sway * part * (sway > 0 ? t[i] : 1), s.metal ?? 0);
      });
    }
  }
  ball(at: Vector3, r: number, s: Skin, tall = 1, n = 8): void { this.add(new SphereGeometry(r, n, n < 6 ? 3 : n - 3), new Matrix4().compose(at, new Quaternion(), V(1, tall, 1)), { smooth: true, ...s }); }
  /** A round bar from `a` to `b`; with no `r1` it ends in a point. */
  stick(a: Vector3, b: Vector3, r0: number, r1: number, s: Skin, n = 6, shut = false): void {
    const d = b.clone().sub(a), l = d.length();
    this.add(new CylinderGeometry(r1, r0, l, n, 1, !shut).translate(0, l / 2, 0), new Matrix4().compose(a, new Quaternion().setFromUnitVectors(UP, d.normalize()), ONE), s);
  }
  /** A chain of bars that thins to a point: horns, ribs, claws. */
  horn(pts: Vector3[], r: number, s: Skin, n = 6): void {
    const last = pts.length - 1, c = (i: number) => s.c.clone().lerp(s.to ?? s.c, i / last), w = (i: number) => r * (1 - (i / last) ** 1.4);
    for (let i = 0; i < last; i++) this.stick(pts[i], pts[i + 1], w(i), w(i + 1), { smooth: true, ...s, c: c(i), to: c(i + 1) }, n);
  }
  /** A flat cut-out: `right` and `up` say which way its drawing lies. */
  sheet(pts: Pts, thick: number, at: Vector3, right: Vector3, up: Vector3, s: Skin): void {
    const out = right.clone().cross(up).normalize();
    this.add(new ExtrudeGeometry(new Shape(pts.map(p => new Vector2(p[0], p[1]))), { depth: thick, bevelEnabled: false }).translate(0, 0, -thick / 2), new Matrix4().makeBasis(right, up, out).setPosition(at), s);
  }
  done(): BufferGeometry {
    const g = new BufferGeometry();
    for (const [n, list] of [['position', this.pos], ['normal', this.nor], ['color', this.col], ['act', this.act]] as const) g.setAttribute(n, new BufferAttribute(new Float32Array(list), 3));
    return g;
  }
}

/** Parts are worn, not carried: any bigger and a crowd is all parts and no bodies. */
const WORN = 0.72;
const DEEPER = 1.9;
/** A power's own colour, darker or lighter. It is deepened first: the film look of the game bleaches pale paint. */
const tint = (id: Mutation, by = 1, white = 0): Color => {
  const [r, g, b] = TINT[id].match(/\d+/g)!.map(n => (Number(n) / 255) ** DEEPER), top = Math.max(r, g, b);
  return new Color().setRGB(r / top, g / top, b / top, SRGBColorSpace).multiplyScalar(by).lerp(new Color(1, 1, 1), white);
};
const IRON = new Color(0x34363c), INK = new Color(0x15110f), BONE = new Color(0xe8dcb4), MOSS = new Color(0xb4d39a);

/**
 * One power in one place. The frame is the place's own: on the head and shoulders y = 0 is where the body ends, on the
 * back the body is at +z. `k` grows with the level, `l` is the level.
 */
type Draw = (g: Clay, place: Place, l: number, k: number) => void;

const bomb = (g: Clay, x: number, y: number, z: number, r: number, lean = 0): void => {
  g.ball(V(x, y, z), r, { c: tint('boom', 0.25), to: tint('boom', 0.6), glow: 0.4, sway: -0.05 }, 1, 7);
  g.stick(V(x + lean * r * 0.8, y + r * 0.8, z), V(x + lean * r * 1.1, y + r * 1.25, z), r * 0.4, r * 0.34, { c: IRON }, 4);
  g.ball(V(x + lean * r * 1.25, y + r * 1.5, z), r * 0.3, { c: new Color(1, 0.5, 0.04), glow: 1 }, 1.4, 4);
};
const shard = (g: Clay, a: Vector3, way: Vector3, len: number, r: number): void => {
  const mid = a.clone().addScaledVector(way.normalize(), len * 0.62), ice: Skin = { c: tint('ice', 0.12), to: tint('ice', 0.55), glow: 0.35 };
  g.stick(a, mid, r * 0.7, r, ice, 5);
  g.stick(mid, a.clone().addScaledVector(way, len), r, 0, { c: tint('ice', 0.55), to: tint('ice', 0.9, 0.4), glow: 0.4 }, 5);
};
const flame = (g: Clay, x: number, y: number, z: number, h: number): void => {
  const hot = new Color(1, 0.38, 0.02), red = new Color(0.85, 0.06, 0);
  g.stick(V(x, y, z), V(x, y + h * 0.3, z), h * 0.16, h * 0.27, { c: hot, to: hot, glow: 0.8 }, 6);
  g.stick(V(x, y + h * 0.3, z), V(x, y + h, z), h * 0.27, 0, { c: hot, to: red, glow: 0.8, sway: 0.16 }, 6);
};
const coil = (g: Clay, a: Vector3, b: Vector3, r: number): void => {
  const up = b.clone().sub(a), t = (n: number) => a.clone().addScaledVector(up, n);
  g.stick(a, b, r * 0.5, r * 0.4, { c: IRON }, 4);
  for (const n of [0.2, 0.5]) g.stick(t(n), t(n + 0.16), r, r, { c: tint('zap', 0.45), glow: 0.4 }, 6, true);
  g.ball(b, r * 1.05, { c: tint('zap', 0.45), to: tint('zap', 0.8), glow: 0.9 }, 1, 7);
};
/** Lightning from `a` to `b`. */
const bolt = (g: Clay, a: Vector3, b: Vector3, r: number): void => {
  const side = V(0, 0, 1).cross(b.clone().sub(a)).normalize().multiplyScalar(r * 3.4);
  let p = a;
  for (let i = 1; i <= 4; i++) { const q = a.clone().lerp(b, i / 4); if (i < 4) q.addScaledVector(side, i % 2 ? 1 : -1); g.stick(p, q, r * 1.2, i < 4 ? r * 1.2 : r * 0.3, { c: tint('zap', 1, 0.2), glow: 1.5 }, 3); p = q; }
};
const skull = (g: Clay, x: number, y: number, z: number, r: number): void => {
  g.ball(V(x, y + r, z), r, { c: BONE }, 1, 7);
  g.stick(V(x, y - r * 0.15, z + r * 0.3), V(x, y + r * 0.6, z + r * 0.3), r * 0.5, r * 0.65, { c: BONE });
  for (const s of TWO) g.ball(V(x + s * r * 0.42, y + r, z + r * 0.8), r * 0.32, { c: tint('undead', 0.8), glow: 1.4 }, 1, 4);
};
const egg = (g: Clay, x: number, y: number, z: number, r: number): void => g.ball(V(x, y, z), r, { c: tint('split', 0.2), to: tint('split', 0.75), glow: 0.3, sway: -0.06 }, 1.2, 7);
/** A small second head: its own face, in the blue of the card. */
const face = (g: Clay, x: number, y: number, z: number, r: number, from: Vector3, turn = 1): void => {
  g.stick(from, V(x, y, z), r * 0.42, r * 0.42, { c: tint('twins', 0.12), to: tint('twins', 0.3) }, 5);
  g.ball(V(x, y, z), r, { c: tint('twins', 0.3), to: tint('twins', 0.65), glow: 0.15 }, 1.1, 7);
  for (const s of TWO) g.ball(V(x + s * r * 0.4, y + r * 0.2, z + turn * r * 0.82), r * 0.27, { c: new Color(1, 0.8, 0.25), glow: 1.2 }, 1, 4);
  g.stick(V(x - r * 0.4, y - r * 0.42, z + turn * r * 0.86), V(x + r * 0.4, y - r * 0.42, z + turn * r * 0.86), r * 0.15, r * 0.15, { c: INK }, 3);
};
/** A half dome over a shoulder, in two layers with a bright rim. */
const pauldron = (g: Clay, s: number, r: number, c: Color, rim: Color, metal: number): void => {
  const tilt = (y: number, x: number) => new Matrix4().compose(V(s * x, y, 0), new Quaternion().setFromAxisAngle(V(0, 0, 1), -s * 0.45), V(1, 0.75, 1.15));
  for (const [y, x, k] of [[-0.25, 0.3, 1], [0.05, 0.12, 0.82]] as const) {
    g.add(new SphereGeometry(r * k, 8, 3, 0, Math.PI * 2, 0, Math.PI / 2), tilt(y * r, x * r), { c, metal });
    g.add(new CylinderGeometry(r * k * 1.08, r * k * 1.08, r * 0.16, 8, 1, true), tilt(y * r, x * r), { c: rim, metal });
  }
};
const GOLD = new Color(1, 0.62, 0.07), DEEP = new Color(0.62, 0.27, 0.01);

const DRAW: Readonly<Record<Mutation, Draw>> = {
  boom(g, place, l, k) {
    if (place === 'head') return bomb(g, 0, 0.5 * k, 0, 0.55 * k, 0.4);
    if (place === 'shoulders') { for (const s of g.sides) bomb(g, s * 0.3, 0.3 * k, 0, 0.46 * k, s * 0.4); return; }
    bomb(g, 0, 0.15, -0.5 * k, 0.68 * k);
    bomb(g, 0.62 * k, 0.72, -0.3 * k, 0.42 * k, 0.5);
    if (l > 1) bomb(g, -0.68 * k, 0.6, -0.3 * k, 0.46 * k, -0.5);
    if (l > 2) bomb(g, 0, 1.2, -0.45 * k, 0.44 * k);
  },
  ice(g, place, l, k) {
    if (place === 'shoulders') {
      for (const s of g.sides) for (let i = 0; i <= l; i++) shard(g, V(s * (0.1 + 0.15 * i), -0.15, (i % 2) * -0.3), V(s * (0.15 + 0.5 * i), 1, i % 2 ? -0.5 : 0.15), (1.5 - 0.3 * i) * k * g.odd(i), 0.27 * k);
      return;
    }
    const n = 2 + l, back = place === 'back';
    for (let i = 0; i < n; i++) { const a = (i / (n - 1) - 0.5) * (back ? 2.3 : 1.7), mid = 1 - Math.abs(a) * 0.3; shard(g, V(Math.sin(a) * 0.4, back ? 0.1 : -0.15, back ? -0.1 : 0), V(Math.sin(a), Math.cos(a), back ? -0.65 : -0.15), (back ? 1.75 : 1.15) * k * mid * g.odd(i), (back ? 0.3 : 0.22) * k); }
  },
  fire(g, place, l, k) {
    const ember: Skin = { c: INK, to: new Color(1, 0.2, 0.01), glow: 1 };
    if (place === 'head') {
      for (const s of g.sides) {
        g.horn([V(s * 0.3, -0.25, 0), V(s * 0.8 * k, 0.05, 0), V(s * 1.05 * k, 0.55 * k, 0.1), V(s * 0.85 * k, 1.15 * k, 0.25)], 0.27 * k, ember);
        if (l > 2) g.horn([V(s * 0.2, -0.1, -0.2), V(s * 0.5, 0.45, -0.4), V(s * 0.45, 1, -0.75)], 0.2 * k, ember);
      }
      return flame(g, 0, -0.1, -0.05, (0.6 + 0.25 * l) * k);
    }
    for (const s of g.sides) {
      const x = s * (place === 'back' ? 0.48 : 0.2), z = place === 'back' ? -0.4 : 0, y = place === 'back' ? 0.55 : 0.25;
      g.stick(V(x, y - 0.8, z), V(x * 1.15, y, z), 0.24 * k, 0.36 * k, { c: INK, to: IRON }, 7);
      g.stick(V(x * 1.15, y, z), V(x * 1.17, y + 0.1, z), 0.42 * k, 0.42 * k, { c: tint('fire', 0.7), glow: 0.7 }, 7, true);
      flame(g, x * 1.17, y + 0.05, z, 1.25 * k * g.odd(s));
    }
    if (place === 'back' && l > 1) flame(g, 0, 0.3, -0.5, 1.5 * k);
  },
  zap(g, place, l, k) {
    if (place === 'head') { coil(g, V(0, -0.1, 0), V(0, 1.15 * k, -0.1), 0.24 * k); if (l > 1) for (const s of TWO) bolt(g, V(0, 1.15 * k, -0.1), V(s * 0.8 * k, 0.5 * k, 0), 0.06 * k); return; }
    const x = place === 'back' ? 0.55 : 0.1, tops = TWO.map(s => V(s * (x + 0.4 * k), (place === 'back' ? 1.6 : 1.25) * k, place === 'back' ? -0.6 : -0.1));
    for (const s of g.sides) coil(g, V(s * x, place === 'back' ? -0.4 : -0.2, place === 'back' ? -0.15 : 0), tops[s < 0 ? 0 : 1], 0.3 * k);
    if (place === 'shoulders') for (const s of g.sides) { const top = tops[s < 0 ? 0 : 1]; bolt(g, top, top.clone().add(V(s * (0.35 + 0.2 * l), 0.7 + 0.25 * l, 0)), 0.07 * k); }
    else for (let i = 0; i < l; i++) bolt(g, tops[0].clone().setY(tops[0].y - i * 0.45), tops[1].clone().setY(tops[1].y - i * 0.45), 0.07 * k);
  },
  vampire(g, place, l, k) {
    const skin: Skin = { c: tint('vampire', 0.5), to: tint('vampire', 0.22) }, black: Skin = { c: new Color(0x2a1216) };
    for (const s of g.sides) {
      if (place === 'back') {
        // Drawn outward (y) and up (x), so its far end is the one that beats.
        const out = V(s * 0.93, 0, -0.36), P = (o: number, u: number) => V(s * 0.1, 0.25, -0.1).addScaledVector(out, o * k).addScaledVector(UP, u * k), sway = 0.3 * k;
        g.sheet([[-0.35, 0], [0, 0], [1, 0.85], [0.75, 2.3], [0.1, 1.75], [-0.7, 1.9], [-0.35, 1.15], [-0.95, 0.95], [-0.45, 0.5]].map(([u, o]) => [u * k, o * k]), 0.06, P(0, 0), UP, out, { ...skin, sway, glow: 0.15 });
        g.stick(P(0, 0), P(0.85, 1), 0.13 * k, 0.11 * k, { ...black, sway: sway * 0.37 }, 5);
        g.stick(P(0.85, 1), P(0.9, 1.4), 0.1 * k, 0, { c: BONE, sway: sway * 0.4 }, 5);
      } else if (place === 'head') {
        g.sheet([[-0.32, 0], [0.32, 0], [0.42, 0.55], [0.1, 1.45], [-0.3, 0.7]].map(p => [p[0] * k, p[1] * k]), 0.16, V(s * 0.42, -0.25, 0), V(s, -0.25, -0.2).normalize(), V(s * 0.3, 1, 0).normalize(), black);
        g.sheet([[-0.18, 0.1], [0.2, 0.1], [0.26, 0.55], [0.08, 1.15], [-0.17, 0.65]].map(p => [p[0] * k, p[1] * k]), 0.24, V(s * 0.42, -0.25, 0), V(s, -0.25, -0.2).normalize(), V(s * 0.3, 1, 0).normalize(), { c: tint('vampire', 0.9), glow: 0.4 });
      } else g.sheet([[-0.4, -0.3], [0.7, -0.35], [1.1, 0.9], [0.55, 1.35], [0.25, 0.75], [-0.35, 0.65]].map(p => [p[0] * k, p[1] * k]), 0.14, V(-s * 0.1, 0, -0.35), V(s * 0.8, 0, 0.6), V(s * 0.25, 1, -0.3).normalize(), { ...skin, glow: 0.2 });
    }
  },
  undead(g, place, l, k) {
    const lamp: Skin = { c: tint('undead', 0.45), to: tint('undead', 0.8), glow: 0.9 };
    if (place === 'shoulders') { for (const s of g.sides) skull(g, s * 0.25, 0, 0, 0.42 * k); return; }
    if (place === 'head') {
      const y = 0.75 + 0.3 * k;
      g.horn([V(0, -0.5, -0.5), V(0, 0.6 * k, -0.9), V(0, y + 0.55 * k, -0.6), V(0, y + 0.45 * k, 0.1)], 0.13, { c: BONE });
      g.ball(V(0, y - 0.1, 0), 0.36 * k, lamp, 1.2, 6);
      for (const h of [-0.55, 0.4]) g.stick(V(0, y + h * k, 0), V(0, y + (h + 0.14) * k, 0), 0.36 * k, 0.3 * k, { c: IRON }, 6, true);
      return;
    }
    g.ball(V(0, 0.2, -0.42 * k), 0.5 * k, lamp, 1.5, 7);
    for (let i = 0; i < Math.min(4, 2 + l); i++) {
      const y = 1.05 * k - i * 0.5, w = (1.15 - Math.abs(i - 1) * 0.15) * k;
      for (const s of TWO) g.horn([V(0, y, -0.95 * k), V(s * w * 0.6, y + 0.12, -0.95 * k), V(s * w, y - 0.1, -0.5 * k), V(s * w * 0.85, y - 0.35, 0.1)], 0.17 * k, { c: MOSS, to: tint('undead', 0.7), glow: 0.35 }, 4);
    }
    g.stick(V(0, 1.4 * k, -0.85 * k), V(0, 0.55 * k - 0.5 * l, -0.95 * k), 0.17 * k, 0.14 * k, { c: MOSS }, 5, true);
  },
  fast(g, place, l, k) {
    const blade = (at: Vector3, way: Vector3, len: number, w: number) => {
      const up = way.clone().normalize(), right = V(0, 1, 0).addScaledVector(up, -up.y).normalize();
      g.sheet([[-w * 0.4, 0], [w * 0.6, 0], [w * 0.75, len * 0.35], [0.1 * w, len], [-w * 0.4, len * 0.45]], 0.1, at, right, up, { c: tint('fast', 0.3), to: tint('fast', 1), glow: 0.4, metal: 0.3 });
    };
    if (place === 'head') { for (let i = 0; i <= l; i++) blade(V(0, -0.05 - 0.12 * i, 0.25 - 0.3 * i), V(0, 0.75 - 0.2 * i, -1), 1.35 * k, 0.5); return; }
    const back = place === 'back', n = back ? 1 + l : l;
    for (const s of g.sides) for (let i = 0; i < n; i++) blade(V(s * (back ? 0.25 : 0.2), (back ? 0.75 : 0.25) - i * 0.45, back ? -0.1 : 0.1), V(s * (0.75 + 0.1 * i), 0.55 - 0.35 * i, -1), (back ? 2.3 - 0.25 * i : 1.5 - 0.2 * i) * k, 0.6);
  },
  spikes(g, place, l, k) {
    const bone: Skin = { c: tint('spikes', 0.12), to: tint('spikes', 0.9, 0.35) };
    if (place === 'shoulders') {
      for (const s of g.sides) for (let i = 0; i < 2 + l; i++) { const a = -1 + (i / (1 + l)) * 2; g.stick(V(s * 0.1, -0.2, a * 0.2), V(s * (0.35 + Math.cos(a) * 1.2 * k), (i % 2 ? 1.25 : 0.4) * k, Math.sin(a) * 1.5 * k), 0.32 * k, 0, bone, 5); }
      return;
    }
    const n = 2 + l;
    for (let i = 0; i < n; i++) {
      if (place === 'head') g.stick(V(0, -0.2, 0.35 - i * 0.25), V(0, (0.95 - Math.abs(i - 1) * 0.12) * k, 0.55 - i * 0.55), 0.22 * k, 0, bone, 5);
      else for (const s of TWO) g.stick(V(s * 0.22, 0.95 - i * 0.45, 0), V(s * 0.65 * k, 1.35 - i * 0.5, (-1.45 + 0.12 * i) * k), 0.27 * k, 0, bone, 5);
    }
  },
  split(g, place, l, k) {
    if (place === 'back') { for (let i = 0; i < 3 + l; i++) { const a = i * 2.4, r = 0.28 * Math.sqrt(i) * k; egg(g, Math.cos(a) * r * 1.25, 0.25 + Math.sin(a) * r * 1.3, (-0.55 + 0.3 * r) * k, (0.46 - 0.018 * i) * k * g.odd(i)); } return; }
    if (place === 'head') { for (let i = 0; i < 1 + l; i++) { const a = (i * 6.283) / l; egg(g, i ? Math.cos(a) * 0.4 * k : 0, i ? 0.1 : 0.5 * k, i ? Math.sin(a) * 0.4 * k : 0, 0.36 * k * g.odd(i)); } return; }
    for (const s of g.sides) for (let i = 0; i <= Math.min(l, 2); i++) egg(g, s * [0.15, 0.6, 0.3][i], [0.4, 0.1, 0.15][i] * k, [0, 0.1, -0.5][i], [0.45, 0.36, 0.34][i] * k);
  },
  gold(g, place, l, k) {
    const gold: Skin = { c: DEEP, to: GOLD, metal: 0.45, glow: 0.25 };
    if (place === 'shoulders') { for (const s of g.sides) pauldron(g, s, 0.46 + 0.13 * l, DEEP, GOLD, 0.45); return; }
    if (place === 'head') {
      const r = 0.44 + 0.1 * l, n = 4 + l;
      g.stick(V(0, -0.15, 0), V(0, 0.36, 0), r, r * 1.08, gold, 10);
      g.stick(V(0, 0.36, 0), V(0, -0.15, 0), r * 0.98, r * 0.92, { c: DEEP, metal: 0.4 }, 10);
      for (let i = 0; i < n; i++) {
        const a = Math.PI / 2 + (i * 2 * Math.PI) / n, c = Math.cos(a) * r, z = Math.sin(a) * r;
        g.stick(V(c, 0.28, z), V(c * 1.25, 0.7 + 0.12 * l, z * 1.25), r * 0.38, 0, gold, 4);
      }
      return g.ball(V(0, 0.12, r * 1.05), 0.12 + 0.04 * l, { c: new Color(0.9, 0.04, 0.06), glow: 0.8 }, 1.2, 5);
    }
    g.stick(V(0, 0.4, -0.15), V(0, 0.4, -0.35), 0.8 * k, 0.8 * k, gold, 12, true);
    for (let i = 0; i < 8; i++) { const a = (i * Math.PI) / 4; g.stick(V(Math.cos(a) * 0.7 * k, 0.4 + Math.sin(a) * 0.7 * k, -0.25), V(Math.cos(a) * 1.35 * k, 0.4 + Math.sin(a) * 1.35 * k, -0.25), 0.2 * k, 0, gold, 4); }
  },
  twins(g, place, l, k) {
    if (place === 'back') return face(g, 0, 0.9 * k, -0.7 * k, 0.6 * k, V(0, 0.1, 0), -1);
    for (const s of g.sides) {
      if (place === 'shoulders') face(g, s * 0.45, 0.62 * k, 0, 0.44 * k, V(s * 0.1, -0.2, 0));
      else if (l > 2 || s === (g.seed % 2 ? 1 : -1)) face(g, s * (0.6 + 0.25 * k), 0.1, 0, 0.35 + 0.15 * l, V(s * 0.2, -0.9, -0.1));
    }
  },
  giant(g, place, l, k) {
    const c = tint('giant', 0.16), rim = tint('giant', 0.75);
    if (place === 'shoulders') { for (const s of g.sides) { pauldron(g, s, 0.52 + 0.11 * l, c, rim, 0.25); if (l > 1) g.stick(V(s * 0.15, 0.4, 0), V(s * 0.5, 0.75 + 0.3 * l, 0), 0.24, 0, { c: rim, to: BONE }, 5); } return; }
    if (place === 'head') {
      g.stick(V(0, -0.45, 0), V(0, 0.3 * k, 0), 0.66 * k, 0.5 * k, { c, metal: 0.2 }, 6, true);
      g.stick(V(0, -0.5, 0), V(0, -0.3, 0), 0.74 * k, 0.74 * k, { c: rim }, 6);
      return g.stick(V(0, 0.25 * k, 0), V(0, 0.95 * k, 0), 0.25 * k, 0, { c: rim, to: BONE }, 5);
    }
    for (let i = 0; i < 2 + Math.min(l, 2); i++) g.sheet([[-0.8, 0.3], [0.8, 0.3], [0.65, -0.3], [0, -0.55], [-0.65, -0.3]].map(p => [p[0] * (1.1 - i * 0.12) * k, p[1] * k]), 0.3, V(0, 0.85 * k - i * 0.5, -0.35 + 0.05 * i), V(1, 0, 0), V(0, 0.94, -0.34), { c, to: rim });
  },
};

/** One paint for every graft: colour, light, beat and shine all come from the corners. */
let paint: MeshStandardMaterial | undefined;
function paintOf(): MeshStandardMaterial {
  if (paint) return paint;
  paint = new MeshStandardMaterial({ vertexColors: true, roughness: 0.5 });
  paint.onBeforeCompile = s => {
    s.uniforms['uT'] = uTime;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 act;varying vec2 vA;varying vec3 vP;uniform float uT;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvA=act.xz;vP=position;float wv=sin(uT*5.+(modelMatrix[3].x+modelMatrix[3].z)*.4);if(act.y>0.)transformed.y+=act.y*wv;else transformed-=objectNormal*act.y*wv;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vA;varying vec3 vP;uniform float uT;'
        // Cracks that run over every part: grime in what is dead, light in what glows a little.
        + 'float crack(vec3 p){p=p*9.+1.7*sin(p.yzx*7.+vec3(0.,2.,4.));return pow(1.-abs(sin(p.x+p.z)*cos(p.y-p.x*.4)),5.);}')
      // What gives light takes less of the sun's, or the two together bleach it white.
      .replace('#include <color_fragment>', '#include <color_fragment>\nfloat ck=crack(vP),hot=smoothstep(.55,.8,vA.x);diffuseColor.rgb=mix(vec3(dot(diffuseColor.rgb,vec3(.3,.59,.11))),diffuseColor.rgb,.7)*(1.-.75*hot)*(.5-.25*ck);')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor=vA.y;roughnessFactor-=.2*vA.y;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance+=vColor.rgb*vA.x*mix(ck*1.6,1.,hot)*(.85+.15*sin(uT*5.));');
  };
  return paint;
}

const looks = new Map<string, BufferGeometry>();
/** Looks kept: more than a field ever shows at once. */
const KEPT = 80;

/** The parts to hang on a body `tall` metres high and `wide` in radius, facing +z with its feet at y = 0; null when it has no powers. */
export function grafts(m: Mutations, tall: number, wide: number, seed: number): Object3D | null {
  const key = graftKey(m);
  if (!key) return null;
  const kind = Math.abs(Math.floor(seed)) % 2, id = `${key}|${tall}|${wide}|${kind}`;
  let geo = looks.get(id);
  if (!geo) {
    const f = frameOf(tall, wide), by = tall / f.tall, g = new Clay(kind);
    for (const w of worn(m)) {
      const [y, z, bend] = w.place === 'head' ? [...f.head, 0] : w.place === 'back' ? f.back : [f.arm[0], f.arm[2], 0], turn = new Quaternion().setFromAxisAngle(V(1, 0, 0), bend);
      for (const s of w.place === 'shoulders' ? TWO : [0]) {
        g.sides = s ? [s] : TWO;
        g.at.compose(V(s * f.arm[1] * by, y * by, z * by), turn, ONE.clone().multiplyScalar(f.part * by * WORN));
        DRAW[w.id](g, w.place, w.level, w.id === 'vampire' || w.id === 'fast' ? 0.95 + 0.1 * w.level : 0.82 + 0.18 * w.level);
      }
    }
    geo = g.done();
    if (looks.size >= KEPT) { const [old, was] = looks.entries().next().value!; was.dispose(); looks.delete(old); }
    looks.set(id, geo);
  }
  const o = new Mesh(geo, paintOf());
  o.castShadow = !tools.lite;
  o.receiveShadow = true;
  return o;
}

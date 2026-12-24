/**
 * growths.ts — what grows out of the dead: horns, antlers, a spined back, a crest of bone, ruined wings. Built from
 * bent, tapering spikes in the figure's own space (x to its left, y up, z the way it faces, metres), hung from one bone,
 * one draw each. Looks only: nobody is harder to hit for it than the sim says.
 */
import { BufferAttribute, BufferGeometry, Vector3 } from 'three';
import type { ZombieLook } from '../../sim/zombie-look';

type P = readonly [number, number, number];
const SIDES = 5, STEPS = 5;

class Shape {
  private readonly at: number[] = [];
  private readonly tint: number[] = [];
  private readonly index: number[] = [];

  /** A spike from `a` bent through `b` to its point at `c`. Dark at the root, pale at the tip. */
  spike(a: P, b: P, c: P, r: number, flat = 1): this {
    const p = new Vector3(), q = new Vector3(), dir = new Vector3(), u = new Vector3(), v = new Vector3(), from = this.at.length / 3;
    const on = (t: number, o: Vector3) => o.set(...([0, 1, 2].map(i => (1 - t) ** 2 * a[i] + 2 * t * (1 - t) * b[i] + t * t * c[i]) as [number, number, number]));
    for (let s = 0; s <= STEPS; s++) {
      const t = s / STEPS, w = r * (1 - t * 0.97);
      on(t, p); on(Math.min(1, t + 0.05), q); dir.subVectors(q, on(Math.max(0, t - 0.05), v)).normalize();
      u.set(dir.z, 0, -dir.x); if (u.lengthSq() < 1e-4) u.set(1, 0, 0);
      u.normalize(); v.crossVectors(dir, u);
      for (let k = 0; k < SIDES; k++) {
        const x = Math.cos((k / SIDES) * 6.2832) * w, y = Math.sin((k / SIDES) * 6.2832) * w * flat;
        this.at.push(p.x + u.x * x + v.x * y, p.y + u.y * x + v.y * y, p.z + u.z * x + v.z * y);
        const g = 0.25 + 0.75 * t; this.tint.push(g, g * 0.95, g * 0.86);
      }
    }
    for (let s = 0; s < STEPS; s++) for (let k = 0; k < SIDES; k++) {
      const i = from + s * SIDES + k, j = from + s * SIDES + ((k + 1) % SIDES);
      this.index.push(i, i + SIDES, j, j, i + SIDES, j + SIDES);
    }
    return this;
  }

  /** Torn skin between points: a fan from the first. Seen from both sides. */
  skin(...pts: P[]): this {
    const from = this.at.length / 3;
    pts.forEach((p, i) => { this.at.push(...p); const g = i === 0 ? 0.3 : i % 2 ? 0.42 : 0.2; this.tint.push(g, g * 0.42, g * 0.36); });
    for (let i = 1; i < pts.length - 1; i++) this.index.push(from, from + i, from + i + 1, from, from + i + 1, from + i);
    return this;
  }

  /** The same again on the other side. */
  mirrored(): this {
    const n = this.at.length / 3, m = this.index.length;
    for (let i = 0; i < n; i++) { this.at.push(-this.at[i * 3], this.at[i * 3 + 1], this.at[i * 3 + 2]); this.tint.push(...this.tint.slice(i * 3, i * 3 + 3)); }
    for (let i = 0; i < m; i += 3) this.index.push(this.index[i] + n, this.index[i + 2] + n, this.index[i + 1] + n);
    return this;
  }

  done(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.at), 3));
    g.setAttribute('color', new BufferAttribute(new Float32Array(this.tint), 3));
    g.setIndex(this.index);
    g.computeVertexNormals();
    return g;
  }
}

type Growth = Exclude<ZombieLook['growth'], 'none'>;
/** Which bone each hangs from, and its shape from that bone's root. */
const MAKE: Readonly<Record<Growth, { bone: 'head' | 'chest'; shape: () => Shape }>> = {
  horns: { bone: 'head', shape: () => new Shape().spike([0.06, 0.17, 0.05], [0.26, 0.2, 0.03], [0.21, 0.46, 0.16], 0.042).mirrored() },
  antlers: {
    bone: 'head', shape: () => new Shape().spike([0.05, 0.18, 0], [0.24, 0.32, -0.08], [0.34, 0.66, 0.02], 0.028)
      .spike([0.16, 0.31, -0.04], [0.2, 0.42, 0.1], [0.14, 0.54, 0.2], 0.02).spike([0.25, 0.43, -0.03], [0.38, 0.46, 0.02], [0.5, 0.56, 0.08], 0.018)
      .spike([0.29, 0.52, -0.02], [0.26, 0.62, -0.1], [0.2, 0.74, -0.12], 0.015).mirrored(),
  },
  spines: {
    bone: 'chest', shape: () => {
      const s = new Shape();
      for (const [y, l] of [[0.24, 0.3], [0.13, 0.4], [0.01, 0.36], [-0.1, 0.27], [-0.2, 0.18]]) s.spike([0, y, -0.1], [0, y + l * 0.2, -0.12 - l * 0.6], [0, y + l * 0.75, -0.12 - l], 0.038);
      for (const [y, l] of [[0.2, 0.26], [0.06, 0.28]]) for (const k of [1, -1]) s.spike([k * 0.1, y, -0.08], [k * 0.17, y + 0.06, -0.12 - l * 0.6], [k * 0.24, y + l * 0.7, -0.1 - l], 0.028);
      return s;
    },
  },
  crest: {
    bone: 'head', shape: () => {
      const s = new Shape();
      for (let i = 0; i < 7; i++) { const a = -0.35 + i * 0.42, l = 0.2 + 0.16 * Math.sin((i / 6) * 3.14); s.spike([0, 0.1 + Math.cos(a) * 0.1, -Math.sin(a) * 0.1 + 0.02], [0, 0.1 + Math.cos(a) * (0.1 + l * 0.6), -Math.sin(a) * (0.1 + l * 0.6)], [0, 0.1 + Math.cos(a + 0.35) * (0.1 + l), -Math.sin(a + 0.35) * (0.1 + l)], 0.03); }
      return s.spike([0.09, 0.08, 0.02], [0.2, 0.1, -0.02], [0.26, 0.24, -0.12], 0.028).spike([-0.09, 0.08, 0.02], [-0.2, 0.1, -0.02], [-0.26, 0.24, -0.12], 0.028);
    },
  },
  wings: {
    bone: 'chest', shape: () => {
      const root: P = [0.08, 0.14, -0.1], wrist: P = [0.42, 0.62, -0.3];
      return new Shape().spike(root, [0.18, 0.5, -0.3], [0.44, 0.66, -0.3], 0.035)
        .spike(wrist, [0.74, 0.7, -0.36], [1.02, 0.42, -0.42], 0.022).spike(wrist, [0.66, 0.42, -0.38], [0.82, 0.02, -0.42], 0.02).spike(wrist, [0.46, 0.24, -0.36], [0.5, -0.24, -0.36], 0.018)
        .skin(wrist, [1, 0.42, -0.42], [0.84, 0.28, -0.4], [0.82, 0.04, -0.42], [0.66, 0.08, -0.39], [0.5, -0.22, -0.36], [0.36, 0.02, -0.3], [0.22, -0.12, -0.22], root).mirrored();
    },
  },
};

const made = new Map<Growth, BufferGeometry>();
export function growth(kind: Growth): { bone: 'head' | 'chest'; geometry: BufferGeometry } {
  let geometry = made.get(kind);
  if (!geometry) made.set(kind, geometry = MAKE[kind].shape().done());
  return { bone: MAKE[kind].bone, geometry };
}

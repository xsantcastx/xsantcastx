/**
 * pile.ts: quads into one mesh. Everything that stands on top of Ashfall's ruins (roofs3d.ts, landmarks.ts) goes into
 * one pile: position, normal and a tag (which surface, which building it fades with, which paint, which way a facet looks).
 */

/** Painted over the scan. */
export const PAINTS = [0xffffff, 0xd0583c, 0x4f86b4, 0xe0a83a, 0x5a5550, 0x7d8a52, 0xf0eee6, 0x6b5442, 0xb0485a, 0xe6d3a6, 0x7c8d9e, 0x46525e] as const;
export const PAINT = { none: 0, red: 1, blue: 2, yellow: 3, iron: 4, army: 5, white: 6, bark: 7, flesh: 8, bone: 9, steel: 10, keel: 11 } as const;

/** What shines by itself: a layer of 100 and up. */
export const GLOWS = [0xffa648, 0xff1468, 0x0f9dff, 0xff2a18, 0xdfeaff, 0x8dff34, 0xff7e22, 0x8ff5ee, 0x6aa8ff, 0xc04bff] as const;
export const GLOW = { warm: 100, pink: 101, cyan: 102, red: 103, white: 104, green: 105, sodium: 106, teal: 107, blue: 108, spore: 109 } as const;

type V = readonly number[];

export function hash(x: number, y: number, salt: number): number {
  let h = Math.imul(x * 374761393 + y * 668265263 + salt * 2246822519, 3266489917) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export class Pile {
  readonly pos: number[] = []; readonly nor: number[] = []; readonly tag: number[] = [];
  /** The building these pieces fade with. */
  room = 0;
  paint = 0;
  private ox = 0; private oy = 0; private oz = 0; private c = 1; private s = 0;

  /** Pieces from here on are measured from this point, turned about the vertical. */
  from(x: number, y: number, z: number, turn = 0): this { this.ox = x; this.oy = y; this.oz = z; this.c = Math.cos(turn); this.s = Math.sin(turn); return this; }

  /** Draw something moved along x and up. */
  shift(x: number, y: number, draw: () => void): void { const dx = x * this.c, dz = -x * this.s; this.ox += dx; this.oy += y; this.oz += dz; draw(); this.ox -= dx; this.oy -= y; this.oz -= dz; }

  /** Counter-clockwise as seen from its face. `round`: a normal for each corner, else it is flat. */
  quad(a: V, b: V, c: V, d: V, layer: number, round?: readonly V[]): void {
    const u = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], v = [d[0] - b[0], d[1] - b[1], d[2] - b[2]];
    const k = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(k[0], k[1], k[2]) || 1;
    // A round thing is painted facet by facet: the way this one looks, 1 to 65535 round the compass (0: it is flat).
    const wx = k[0] * this.c + k[2] * this.s, wz = -k[0] * this.s + k[2] * this.c;
    const way = round ? 1 + Math.round((Math.atan2(wz, wx) / (Math.PI * 2) + 0.5) * 65534) : 0;
    const corners = [a, b, c, d];
    for (const i of [0, 1, 2, 0, 2, 3]) {
      const p = corners[i], [nx, ny, nz] = round ? round[i] : [k[0] / l, k[1] / l, k[2] / l];
      this.pos.push(this.ox + p[0] * this.c + p[2] * this.s, this.oy + p[1], this.oz - p[0] * this.s + p[2] * this.c);
      this.nor.push(nx * this.c + nz * this.s, ny, -nx * this.s + nz * this.c);
      this.tag.push(layer, this.room, this.paint, way);
    }
  }

  /** A box along the axes; the underside is left out. */
  box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, layer: number, cap = layer): void {
    this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], cap);
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], layer);
    this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], layer);
    this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], layer);
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], layer);
  }

  /** A square beam from a to b, `t` thick, any slant but straight up. */
  beam(a: V, b: V, t: number, layer: number): void {
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], flat = Math.hypot(d[0], d[2]) || 1;
    const sx = (-d[2] / flat) * t / 2, sz = (d[0] / flat) * t / 2;
    const at = (p: V, s: number, up: number) => [p[0] + sx * s, p[1] + up * t, p[2] + sz * s];
    this.quad(at(a, 1, 1), at(b, 1, 1), at(b, -1, 1), at(a, -1, 1), layer);
    this.quad(at(a, 1, 0), at(b, 1, 0), at(b, 1, 1), at(a, 1, 1), layer);
    this.quad(at(b, -1, 0), at(a, -1, 0), at(a, -1, 1), at(b, -1, 1), layer);
  }

  /** A round limb from a (radius ra) to b (rb), any slant. */
  limb(a: V, b: V, ra: number, rb: number, layer: number, sides = 6): void {
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = Math.hypot(d[0], d[1], d[2]) || 1, w = d.map(v => v / l);
    const h = Math.abs(w[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
    let u = [w[1] * h[2] - w[2] * h[1], w[2] * h[0] - w[0] * h[2], w[0] * h[1] - w[1] * h[0]];
    const ul = Math.hypot(u[0], u[1], u[2]); u = u.map(v => v / ul);
    const v = [w[1] * u[2] - w[2] * u[1], w[2] * u[0] - w[0] * u[2], w[0] * u[1] - w[1] * u[0]];
    const out = (i: number) => { const t = (i / sides) * Math.PI * 2, c = Math.cos(t), s = Math.sin(t); return u.map((q, k) => q * c + v[k] * s); };
    const at = (p: V, r: number, i: number) => { const t = (i / sides) * Math.PI * 2, c = Math.cos(t) * r, s = Math.sin(t) * r; return [p[0] + u[0] * c + v[0] * s, p[1] + u[1] * c + v[1] * s, p[2] + u[2] * c + v[2] * s]; };
    for (let i = 0; i < sides; i++) this.quad(at(a, ra, i), at(a, ra, i + 1), at(b, rb, i + 1), at(b, rb, i), layer, [out(i), out(i + 1), out(i + 1), out(i)]);
  }

  /** Stacked rings round the upright: [height, radius] from the foot up. `inside` also draws the wall seen from within. */
  turned(rings: readonly (readonly [number, number])[], layer: number, sides = 14, inside = false): void {
    const at = ([y, r]: readonly [number, number], i: number) => { const t = (i / sides) * Math.PI * 2; return [Math.cos(t) * r, y, -Math.sin(t) * r]; };
    for (let k = 0; k + 1 < rings.length; k++) for (let i = 0; i < sides; i++) {
      const a = at(rings[k], i), b = at(rings[k], i + 1), c = at(rings[k + 1], i + 1), d = at(rings[k + 1], i);
      const dy = rings[k + 1][0] - rings[k][0], dr = rings[k][1] - rings[k + 1][1], l = Math.hypot(dy, dr) || 1;
      const out = (j: number) => { const t = (j / sides) * Math.PI * 2; return [Math.cos(t) * dy / l, dr / l, -Math.sin(t) * dy / l]; };
      this.quad(a, b, c, d, layer, [out(i), out(i + 1), out(i + 1), out(i)]);
      if (inside) this.quad(b, a, d, c, layer);
    }
  }
}

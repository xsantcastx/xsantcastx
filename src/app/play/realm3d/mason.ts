/**
 * mason.ts: how Eclipse Realms builds. Houses, stalls and walls are laid up from boxes, beams and turned shapes, every
 * face cut from one sheet of ten scanned surfaces (scripts/realms3d/surfaces.json), so a whole town is one material.
 * Lengths are metres; y is up; a thing faces +z.
 */
import { BufferAttribute, BufferGeometry, DoubleSide, MeshStandardMaterial, type Matrix4, Vector3 } from 'three';
import { strip } from '../../warfare/client/world/surfaces';
import { seeThrough } from './see-through';

/** Layer, metres one repeat covers, roughness, depth of relief. In the sheet's order. */
export const STUFF = {
  fieldstone: [0, 1.7, 0.9, 1.5], blocks: [1, 2.2, 0.9, 1.5], plaster: [2, 2.6, 0.95, 1], timber: [3, 1.1, 0.85, 1.3], planks: [4, 1.5, 0.85, 1.3],
  slate: [5, 2.2, 0.75, 1.6], thatch: [6, 1.4, 1, 1.6], clay: [7, 2.1, 0.85, 1.6], cloth: [8, 0.5, 1, 0.8], iron: [9, 1, 0.5, 0.8],
} as const;
export type Stuff = keyof typeof STUFF;
type P = readonly [number, number, number];
const sub = (a: P, b: P): P => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: P, b: P): P => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a: P) => Math.hypot(a[0], a[1], a[2]);
const norm = (a: P): P => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const mix = (a: P, b: P, t: number): P => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** Night light in windows and lanterns, and the clock. */
export const GLOW = { value: 1 };

export class Mason {
  private readonly pos: number[] = [];
  private readonly nor: number[] = [];
  private readonly uv: number[] = [];
  /** Layer, and how much it glows. */
  private readonly lay: number[] = [];
  private readonly col: number[] = [];
  private readonly idx: number[] = [];
  private n = 0;
  constructor(private readonly seed = 1) {}
  /** The next number 0–1 of this thing's own. */
  rnd(): number { const v = Math.sin(++this.n * 127.1 + this.seed * 311.7) * 43758.5453; return v - Math.floor(v); }
  private tint = (t: number | readonly number[]): readonly number[] => typeof t === 'number' ? [t, t, t] : t;

  /** Four corners counter-clockwise from outside; `along` a–b is the grain's u. `dark` shades the first two corners. */
  quad(a: P, b: P, c: P, d: P, stuff: Stuff, tint: number | readonly number[] = 1, glow = 0, dark = 1, off: readonly [number, number] = [this.rnd() * 3, 0]): void {
    const [layer, span] = STUFF[stuff], n = norm(cross(sub(b, a), sub(d, a))), i = this.pos.length / 3, t = this.tint(tint);
    const u = norm(sub(b, a)), v = norm(cross(n, u));
    for (const p of [a, b, c, d]) {
      const q = sub(p, a), k = p === a || p === b ? dark : 1;
      this.pos.push(...p); this.nor.push(...n);
      this.uv.push((q[0] * u[0] + q[1] * u[1] + q[2] * u[2] + off[0]) / span, (q[0] * v[0] + q[1] * v[1] + q[2] * v[2] + off[1]) / span);
      this.lay.push(layer, glow); this.col.push(t[0] * k, t[1] * k, t[2] * k);
    }
    this.idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }
  /** A box standing on y, `turn` about y, its top drawn in by `taper`. */
  box(x: number, y: number, z: number, w: number, h: number, d: number, stuff: Stuff, tint: number | readonly number[] = 1, o: { turn?: number; taper?: number; glow?: number; dark?: number; upright?: boolean } = {}): void {
    const c = Math.cos(o.turn ?? 0), s = Math.sin(o.turn ?? 0), k = 1 - (o.taper ?? 0), P = (i: number, j: number, l: number): P => { const q = j ? k : 1, px = i * w / 2 * q, pz = l * d / 2 * q; return [x + px * c + pz * s, y + j * h, z - px * s + pz * c]; };
    const side = (a: P, b: P, e: P, f: P) => o.upright ? this.quad(b, e, f, a, stuff, tint, o.glow) : this.quad(a, b, e, f, stuff, tint, o.glow, o.dark ?? 1);
    side(P(-1, 0, 1), P(1, 0, 1), P(1, 1, 1), P(-1, 1, 1)); side(P(1, 0, 1), P(1, 0, -1), P(1, 1, -1), P(1, 1, 1));
    side(P(1, 0, -1), P(-1, 0, -1), P(-1, 1, -1), P(1, 1, -1)); side(P(-1, 0, -1), P(-1, 0, 1), P(-1, 1, 1), P(-1, 1, -1));
    this.quad(P(-1, 1, 1), P(1, 1, 1), P(1, 1, -1), P(-1, 1, -1), stuff, tint, o.glow);
    if (y > 0.05) this.quad(P(-1, 0, -1), P(1, 0, -1), P(1, 0, 1), P(-1, 0, 1), stuff, tint, o.glow);
  }
  /** A squared beam from one point to another, its grain along it. */
  beam(a: P, b: P, w: number, stuff: Stuff = 'timber', tint: number | readonly number[] = 1, h = w): void {
    const f = norm(sub(b, a)), side = norm(Math.abs(f[1]) > 0.95 ? cross([0, 0, 1], f) : cross([0, 1, 0], f)), up = cross(f, side);
    const at = (p: P, i: number, j: number): P => [p[0] + side[0] * i * w / 2 + up[0] * j * h / 2, p[1] + side[1] * i * w / 2 + up[1] * j * h / 2, p[2] + side[2] * i * w / 2 + up[2] * j * h / 2];
    const t = this.tint(tint), k = 0.85 + this.rnd() * 0.3, tt = [t[0] * k, t[1] * k, t[2] * k], o = this.rnd() * 3;
    // The wood's grain runs up its picture, so a side is turned a quarter: v along the beam.
    const face = (i: number, j: number, i2: number, j2: number) => this.quad(at(a, i, j), at(a, i2, j2), at(b, i2, j2), at(b, i, j), stuff, tt, 0, 1, [o, o]);
    face(1, -1, 1, 1); face(1, 1, -1, 1); face(-1, 1, -1, -1); face(-1, -1, 1, -1);
    this.quad(at(b, -1, -1), at(b, 1, -1), at(b, 1, 1), at(b, -1, 1), stuff, tt); this.quad(at(a, 1, -1), at(a, -1, -1), at(a, -1, 1), at(a, 1, 1), stuff, tt);
  }
  /** A turned shape: [radius, height] from the bottom up, `n` sides. */
  turned(x: number, y: number, z: number, profile: readonly (readonly [number, number])[], n: number, stuff: Stuff, tint: number | readonly number[] = 1, glow = 0): void {
    for (let i = 0; i < n; i++) {
      const a0 = (i + 0.5) / n * Math.PI * 2, a1 = (i + 1.5) / n * Math.PI * 2, at = (a: number, [r, h]: readonly [number, number]): P => [x + Math.sin(a) * r, y + h, z + Math.cos(a) * r];
      for (let j = 0; j + 1 < profile.length; j++) this.quad(at(a0, profile[j]), at(a1, profile[j]), at(a1, profile[j + 1]), at(a0, profile[j + 1]), stuff, tint, glow, 1, [i * 0.4, j * 0.3]);
    }
  }
  /** Rough stones laid in courses along a line: a drystone wall. */
  stones(a: P, b: P, height: number, thick: number, tint = 1, broken = 0): void {
    const L = Math.hypot(b[0] - a[0], b[2] - a[2]), turn = -Math.atan2(b[2] - a[2], b[0] - a[0]);
    for (let y = 0; y < height; ) {
      const h = 0.2 + this.rnd() * 0.1;
      for (let s = -0.1; s < L; ) {
        const w = 0.26 + this.rnd() * 0.34, t = (s + w / 2) / L, top = height * (1 - broken * (0.5 + 0.5 * Math.sin(t * 7 + this.seed)));
        if (y < top) { const p = mix(a, b, Math.min(1, Math.max(0, t))), g = tint * (0.72 + this.rnd() * 0.5); this.box(p[0], y, p[2], w * 0.98, h * (0.95 + this.rnd() * 0.2), thick * (0.9 + this.rnd() * 0.25) * (1 - y / height * 0.25), 'blocks', g, { turn: turn + (this.rnd() - 0.5) * 0.18, taper: 0.16 + this.rnd() * 0.14 }); }
        s += w;
      }
      y += h;
    }
  }
  move(m: Matrix4, from = 0): void { const v = new Vector3(); for (let i = from * 3; i < this.pos.length; i += 3) { v.set(this.pos[i], this.pos[i + 1], this.pos[i + 2]).applyMatrix4(m); this.pos.splice(i, 3, v.x, v.y, v.z); v.set(this.nor[i], this.nor[i + 1], this.nor[i + 2]).transformDirection(m); this.nor.splice(i, 3, v.x, v.y, v.z); } }
  get count(): number { return this.pos.length / 3; }
  done(): BufferGeometry {
    const g = new BufferGeometry(), set = (k: string, a: number[], n: number) => g.setAttribute(k, new BufferAttribute(new Float32Array(a), n));
    set('position', this.pos, 3); set('normal', this.nor, 3); set('uv', this.uv, 2); set('lay', this.lay, 2); set('color', this.col, 3);
    g.setIndex(this.idx);
    return g;
  }
}

const row = (k: 1 | 2 | 3) => Object.values(STUFF).map(s => s[k].toFixed(2)).join(', ');
let made: Promise<MeshStandardMaterial> | null = null;
/** The one material every built thing wears. */
export function masonry(): Promise<MeshStandardMaterial> {
  return made ??= (async () => {
    const [color, form] = await Promise.all([strip('assets/realms3d/surfaces-512-color.webp', true), strip('assets/realms3d/surfaces-512-form.webp', false)]), n = Object.keys(STUFF).length;
    const mat = new MeshStandardMaterial({ vertexColors: true, side: DoubleSide, envMapIntensity: 0.3 });
    mat.onBeforeCompile = s => {
      Object.assign(s.uniforms, { msColor: { value: color }, msForm: { value: form }, msGlow: GLOW });
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nconst float MS_SPAN[${n}] = float[${n}](${row(1)}); attribute vec2 lay; varying vec2 vLay; varying vec2 vAt; varying vec3 vPlace;`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vLay = lay; vAt = uv;
          #ifdef USE_INSTANCING
            vPlace = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
          #else
            vPlace = (modelMatrix * vec4(transformed, 1.0)).xyz;
          #endif
          // A wall built of many pieces is one wall: its courses run on by where they stand, not piece by piece.
          if (lay.y < -0.5) vAt = (abs(normal.x) > 0.7 ? vPlace.zy : abs(normal.y) > 0.7 ? vPlace.xz : vPlace.xy) / MS_SPAN[int(lay.x + 0.5)];`);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
          precision highp sampler2DArray;
          uniform sampler2DArray msColor, msForm; uniform float msGlow; varying vec2 vLay; varying vec2 vAt; varying vec3 vPlace;
          const float MS_ROUGH[${n}] = float[${n}](${row(2)}); const float MS_RELIEF[${n}] = float[${n}](${row(3)});`)
        .replace('#include <map_fragment>', `
          vec3 msUv = vec3(vAt, vLay.x); int msI = int(vLay.x + 0.5);
          vec4 msF = texture(msForm, msUv);
          // Soot and damp: dark at the foot, and in the cracks; the sheet repeats less for a slow stain over it.
          float msStain = 0.78 + 0.22 * sin(vPlace.x * 0.9 + 1.7 * sin(vPlace.y * 1.1 + vPlace.z * 0.7)) * sin(vPlace.z * 0.8 + vPlace.y * 0.6);
          float msFoot = mix(0.62, 1.0, smoothstep(0.0, 0.7, vPlace.y));
          diffuseColor.rgb = texture(msColor, msUv).rgb * (0.95 + 0.9 * msF.b) * msStain * msFoot;`)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = MS_ROUGH[msI];')
        .replace('#include <normal_fragment_maps>', `
          vec3 msP = -vViewPosition, msX = dFdx(msP), msY = dFdy(msP); vec2 msU = dFdx(vAt), msV = dFdy(vAt);
          vec3 msA = cross(msY, normal), msB = cross(normal, msX);
          vec3 msT = msA * msU.x + msB * msV.x, msS = msA * msU.y + msB * msV.y;
          float msK = inversesqrt(max(max(dot(msT, msT), dot(msS, msS)), 1e-12));
          vec2 msN = (msF.rg * 2.0 - 1.0) * MS_RELIEF[msI];
          normal = normalize(msT * msK * msN.x * faceDirection + msS * msK * msN.y * faceDirection + normal);`)
        .replace('#include <emissivemap_fragment>', `
          if (vLay.y > 0.0) { totalEmissiveRadiance += vColor.rgb * vLay.y * msGlow * (0.75 + 0.25 * msF.b); diffuseColor.rgb *= 0.3; }`);
    };
    seeThrough(mat, 'mason');
    return mat;
  })();
}

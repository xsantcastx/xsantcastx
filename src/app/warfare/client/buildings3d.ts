/**
 * buildings3d.ts: what players put up in a zone battle (sim/buildings.ts), as models: the humans' turret, howitzer and
 * medical tent, the hive's nest, spitter and healing pod, and the robots' assembler, lance and relay, each at three levels.
 *
 * Everything is made here from simple shapes, so there is no file to wait for. One of each kind and level is built the
 * first time it is asked for and every copy shares it. All hard parts share one material and all flesh another: what a
 * part is made of (rough, metal, lit from inside) is written on its vertices, so a whole building is two or three meshes.
 *
 * Shapes are drawn looking along +Z in their own units; `make` scales them to tiles and turns them to face +X, the way
 * the sim counts angles.
 */
import {
  AdditiveBlending, BoxGeometry, BufferAttribute, type BufferGeometry, CatmullRomCurve3, Color, CylinderGeometry, ExtrudeGeometry, Group, IcosahedronGeometry, type Material, Matrix4, Mesh,
  MeshStandardMaterial, OctahedronGeometry, Shape, SphereGeometry, Sprite, SpriteMaterial, type Texture, TorusGeometry, TubeGeometry, Vector3,
} from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { type BuildKind, BUILDS } from '../sim/buildings';
import { glowTexture } from './textures';
import { lit } from './world/lit';

// ── Materials ──────────────────────────────────────────────────────────────

/** What a part is made of: colour, roughness, metalness, light from inside. */
type Paint = readonly [color: number, rough: number, metal: number, glow: number];
const HARD = {
  army: [0x68704a, 0.7, 0.25, 0], steel: [0x7d8285, 0.45, 0.6, 0], black: [0x1d2023, 0.4, 0.65, 0], rust: [0x8a4826, 0.75, 0.35, 0],
  bag: [0x7c7052, 0.95, 0, 0], wood: [0x7a5f40, 0.85, 0, 0], canvas: [0x737555, 0.92, 0, 0], brass: [0xb08a3c, 0.4, 0.7, 0], hazard: [0xd08a20, 0.6, 0.1, 0],
  white: [0xb4c2b6, 0.8, 0, 0.06], cross: [0x0a9a46, 0.5, 0, 1.1], lamp: [0xffc274, 0.5, 0, 2], red: [0xff4a2a, 0.5, 0, 2.2], mint: [0x9affc4, 0.6, 0, 0.8],
  // The robots': steel too new to have rusted, and a light with no warmth in it.
  hull: [0x4a5866, 0.42, 0.16, 0], keel: [0x232a32, 0.5, 0.16, 0], edge: [0x93a4b2, 0.36, 0.2, 0], ice: [0x2f9cf0, 0.3, 0, 1.15], core: [0x86d2ff, 0.2, 0, 1.2], plate: [0x2f8fe0, 0.4, 0, 0.45],
} satisfies Record<string, Paint>;
const FLESH = {
  meat: [0x7a2f2b, 0.42, 0, 0.22], dark: [0x4c2227, 0.42, 0, 0.12], sac: [0xa8602a, 0.26, 0, 0.8], chitin: [0x2f1d22, 0.28, 0, 0.08], bone: [0xc9b48c, 0.5, 0, 0], eye: [0xffa030, 0.3, 0, 2.4],
} satisfies Record<string, Paint>;

const NOISE = /* glsl */ `
  float bh(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float bn(vec3 x) { vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(bh(i), bh(i + vec3(1,0,0)), f.x), mix(bh(i + vec3(0,1,0)), bh(i + vec3(1,1,0)), f.x), f.y),
      mix(mix(bh(i + vec3(0,0,1)), bh(i + vec3(1,0,1)), f.x), mix(bh(i + vec3(0,1,1)), bh(i + vec3(1,1,1)), f.x), f.y), f.z); }`;
const LOOK = {
  // Dirt in blotches, dust that climbs from the ground, rust where metal has it.
  hard: /* glsl */ `
    float bA = bn(vAt * 5.0), bB = bn(vAt * 17.0 + 3.0), bK = bA * 0.65 + bB * 0.35;
    diffuseColor.rgb *= 0.3 + 0.6 * bK;
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.13, 0.05, 0.022), vFeel.y * smoothstep(0.56, 0.72, bK) * 0.75);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.10, 0.082, 0.06), 0.65 * smoothstep(0.42, 0.0, vAt.y + 0.2 * bA));
    vec3 bGlow = vColor.rgb * vFeel.z;`,
  // Mottled, with veins that light up on the heartbeat.
  flesh: /* glsl */ `
    float bK = bn(vAt * 4.0) * 0.6 + bn(vAt * 9.0) * 0.4;
    float bV = smoothstep(0.07, 0.0, abs(bn(vAt * 3.4 + 2.0) - 0.5)) + 0.6 * smoothstep(0.05, 0.0, abs(bn(vAt * 6.0 + 7.0) - 0.5));
    float bLive = step(0.001, vFeel.z), bBeat = pow(0.5 + 0.5 * sin(uT * 2.6 - vPhase), 6.0);
    diffuseColor.rgb *= 0.5 + bK;
    vec3 bGlow = mix(vec3(1.0, 0.09, 0.012), vec3(1.0, 0.3, 0.03), min(1.0, vFeel.z)) * bLive * vFeel.z * (bV * (0.35 + 1.1 * bBeat) + vFeel.z * bK * (0.4 + 0.35 * bBeat));`,
} as const;
type Stuff = keyof typeof LOOK;

const clock = { value: 0 };

/** `hurt`: the same, scorched and with its light failing. */
function material(stuff: Stuff, hurt: boolean): MeshStandardMaterial {
  const m = new MeshStandardMaterial({ vertexColors: true, color: hurt ? 0x7a6f66 : 0xffffff });
  m.onBeforeCompile = s => {
    s.uniforms['uT'] = clock;
    s.uniforms['uLife'] = { value: hurt ? 0.35 : 1 };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 feel; varying vec3 vFeel, vAt; varying float vPhase;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFeel = feel; vAt = position; vPhase = modelMatrix[3].x + modelMatrix[3].z;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vFeel, vAt; varying float vPhase; uniform float uT, uLife;${NOISE}`)
      .replace('#include <color_fragment>', '#include <color_fragment>' + LOOK[stuff])
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(vFeel.x + 0.3 * (bK - 0.5), 0.12, 1.0);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vFeel.y;')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += bGlow * uLife;');
  };
  m.customProgramCacheKey = () => 'building:' + stuff;
  lit(m);
  return m;
}

// ── Shapes ─────────────────────────────────────────────────────────────────

const V = (x: number, y: number, z: number) => new Vector3(x, y, z);
const FEEL = 'feel';

/** The same dice for everybody: a building looks the same on every screen. */
let seed = 1;
const rr = (a: number, b: number) => { seed = (seed * 16807) % 2147483647; return a + (seed / 2147483647) * (b - a); };

/** The pieces of one mesh, merged when all are in. */
class Parts {
  private readonly list: BufferGeometry[] = [];
  /** Turns whatever is added until it is put back. */
  private readonly turn = new Matrix4();

  constructor(readonly stuff: Stuff) {}

  within(m: Matrix4, make: () => void): void { this.turn.copy(m); make(); this.turn.identity(); }

  add(g: BufferGeometry, paint: Paint, m?: Matrix4): void {
    const out = g.index ? g.toNonIndexed() : g;
    for (const name of Object.keys(out.attributes)) if (name !== 'position' && name !== 'normal') out.deleteAttribute(name);
    if (m) out.applyMatrix4(m);
    out.applyMatrix4(this.turn);
    const n = out.getAttribute('position').count, c = new Color(paint[0]).multiplyScalar(rr(0.9, 1.1)), col = new Float32Array(n * 3), feel = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { col.set([c.r, c.g, c.b], i * 3); feel.set([paint[1], paint[2], paint[3]], i * 3); }
    out.setAttribute('color', new BufferAttribute(col, 3));
    out.setAttribute(FEEL, new BufferAttribute(feel, 3));
    this.list.push(out);
  }

  /** A box with worn edges, standing on `y`. */
  box(p: Paint, w: number, h: number, d: number, x = 0, y = 0, z = 0, ry = 0, bevel = 0.05): void {
    const b = Math.min(bevel, h / 3, w / 3, d / 3), s = new Shape();
    s.moveTo(-w / 2 + b, -d / 2 + b); s.lineTo(w / 2 - b, -d / 2 + b); s.lineTo(w / 2 - b, d / 2 - b); s.lineTo(-w / 2 + b, d / 2 - b);
    const g = new ExtrudeGeometry(s, { depth: h - 2 * b, bevelSize: b, bevelThickness: b, bevelSegments: 1 });
    this.add(g.translate(0, 0, b).rotateX(-Math.PI / 2), p, new Matrix4().makeRotationY(ry).setPosition(x, y, z));
  }
  /** A round bar from one point to another. */
  bar(p: Paint, a: Vector3, b: Vector3, r: number, r2 = r, n = 10): void {
    const g = new CylinderGeometry(r2, r, a.distanceTo(b), n).rotateX(Math.PI / 2);
    this.add(g, p, new Matrix4().lookAt(b, a, V(0.01, 1, 0.02).normalize()).setPosition(a.clone().lerp(b, 0.5)));
  }
  ball(p: Paint, r: number, x: number, y: number, z: number): void { this.add(new SphereGeometry(r, 10, 7), p, new Matrix4().makeTranslation(x, y, z)); }

  /** Something grown along a line, thin at its end. */
  tube(p: Paint, pts: Vector3[], r: number, end = 0.12, seg = 14): void {
    const g = new TubeGeometry(new CatmullRomCurve3(pts), seg, r, 7), at = g.getAttribute('position'), c = new Vector3(), v = new Vector3();
    for (let i = 0; i <= seg; i++) {
      g.parameters.path.getPointAt(i / seg, c);
      const k = 1 - (1 - end) * (i / seg) ** 1.5;
      for (let j = 0; j <= 7; j++) { const n = i * 8 + j; v.fromBufferAttribute(at, n).sub(c).multiplyScalar(k).add(c); at.setXYZ(n, v.x, v.y, v.z); }
    }
    g.computeVertexNormals();
    this.add(g, p);
  }
  /** A lump of flesh: a ball pushed in and out. */
  lump(p: Paint, r: number, x: number, y: number, z: number, tall = 1, rough = 0.16, detail = 4): void {
    const ball = new IcosahedronGeometry(r, detail);
    ball.deleteAttribute('uv'); ball.deleteAttribute('normal');
    const g = mergeVertices(ball), at = g.getAttribute('position'), v = new Vector3(), o = rr(0, 50);
    for (let i = 0; i < at.count; i++) {
      v.fromBufferAttribute(at, i);
      const a = v.x / r * 1.8 + o, b = v.y / r * 1.8, c = v.z / r * 1.8 + o;
      const push = Math.sin(a * 1.7 + 1.3 * Math.sin(b * 1.9 + c)) * Math.cos(c * 1.6 + 1.1 * Math.sin(a * 1.4)) * 0.6 + Math.sin(b * 3.1 + a * 2.3) * Math.sin(c * 3.3) * 0.4;
      v.multiplyScalar(1 + rough * push);
      at.setXYZ(i, v.x, v.y * tall, v.z);
    }
    g.computeVertexNormals();
    this.add(g, p, new Matrix4().makeTranslation(x, y, z));
  }
  /** A horn from (x, y, z), out along angle `a` and curling back in by `lean`. */
  horn(p: Paint, x: number, y: number, z: number, a: number, len: number, lean = 0.6, r = 0.16): void {
    const c = Math.cos(a) * len, s = Math.sin(a) * len, back = 0.45 - lean * 0.5;
    this.tube(p, [V(x, y, z), V(x + c * 0.45, y + len * 0.45, z + s * 0.45), V(x + c * back, y + len, z + s * back)], r, 0.12, 10);
  }
  /** Sandbags in a ring, `rows` high, from angle `from` to `to` (0 = +X, a quarter turn = +Z). */
  bags(r: number, rows: number, from = 0, to = Math.PI * 2): void {
    const n = Math.round(((to - from) * r) / 0.56);
    for (let row = 0; row < rows; row++) for (let i = 0; i < n - (to - from < 6 ? row % 2 : 0); i++) {
      const a = from + ((i + 0.5 + (row % 2) * 0.5) / n) * (to - from), g = new SphereGeometry(1, 9, 6), at = g.getAttribute('position');
      const sq = (v: number) => Math.sign(v) * Math.abs(v) ** 0.6;
      for (let k = 0; k < at.count; k++) at.setXYZ(k, sq(at.getX(k)) * 0.17, sq(at.getY(k)) * 0.125, sq(at.getZ(k)) * 0.29);
      g.computeVertexNormals();
      const d = r - row * 0.05;
      this.add(g, HARD.bag, new Matrix4().makeRotationY(-a + rr(-0.12, 0.12)).setPosition(Math.cos(a) * d, 0.12 + row * 0.215, Math.sin(a) * d));
    }
  }

  merge(size: number): BufferGeometry | null {
    if (!this.list.length) return null;
    const g = mergeGeometries(this.list)!;
    for (const p of this.list) p.dispose();
    return g.scale(size, size, size).rotateY(Math.PI / 2);
  }
}

// ── The buildings ──────────────────────────────────────────────────────────

/** A building's meshes: what stands still, what turns, what breathes (on the head when `beatTurns`). */
interface Draft { base: Parts; head?: Parts; beat?: Parts; beatTurns?: boolean; /** Units to tiles. */ size: number; /** Colour, size, height and strength of the light it seems to give. */ glow: readonly [number, number, number, number]; /** Where shots leave the head: out and up. */ muzzle?: readonly [number, number] }

const cross = (p: Parts, x: number, y: number, z: number, s: number) => { p.box(HARD.cross, s, s * 0.32, 0.08, x, y - s * 0.16, z, 0, 0.01); p.box(HARD.cross, s * 0.32, s, 0.11, x, y - s / 2, z, 0, 0.01); };

// The robots build on six sides: a slab with a lighter rim, a stone of light, a plate that leans in.
const slab = (p: Parts, paint: Paint, r: number, y: number, h: number, r2 = r) => p.bar(paint, V(0, y, 0), V(0, y + h, 0), r, r2, 6);
const crystal = (p: Parts, x: number, y: number, z: number, r: number, tall = 1.5) => p.add(new OctahedronGeometry(r, 0), HARD.core, new Matrix4().makeScale(1, tall, 1).setPosition(x, y, z));
const halo = (p: Parts, paint: Paint, r: number, y: number, thick: number, tilt = 0) => p.add(new TorusGeometry(r, thick, 5, 24).rotateX(Math.PI / 2 + tilt), paint, new Matrix4().makeTranslation(0, y, 0));
/** A flat plate cut to a side view (out from the middle, up), `wide` across, at angle `a` round the building. */
const fin = (p: Parts, paint: Paint, a: number, side: readonly (readonly [number, number])[], wide: number) => {
  const s = new Shape();
  side.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y)));
  const b = 0.03;
  p.within(new Matrix4().makeRotationY(-a), () => p.add(new ExtrudeGeometry(s, { depth: wide - 2 * b, bevelSize: b, bevelThickness: b, bevelSegments: 1 }).translate(0, 0, b - wide / 2), paint));
};

const DRAFTS: Readonly<Record<BuildKind, (level: number) => Draft>> = {
  /** Twin guns on a post behind sandbags; then plated, then four barrels and a searchlight. */
  turret(level) {
    const base = new Parts('hard'), head = new Parts('hard');
    base.bags(0.88, level > 1 ? 3 : 2, 0, level > 2 ? Math.PI * 2 : Math.PI * 1.6);
    base.bar(HARD.steel, V(0, 0, 0), V(0, 1.2, 0), 0.42, 0.26);
    for (let i = 0; i < 3; i++) { const a = i * 2.1 + 0.5; base.bar(HARD.black, V(Math.cos(a) * 0.62, 0.05, Math.sin(a) * 0.62), V(0, 0.85, 0), 0.07); }
    base.box(HARD.army, 0.42, 0.3, 0.3, 0.62, 0, -0.75, 0.9);
    head.bar(HARD.black, V(0, 1.12, 0), V(0, 1.26, 0), 0.4);
    head.box(HARD.army, 0.78, 0.56, 1, 0, 1.24, -0.12);
    head.box(HARD.steel, 1.05, 0.8, 0.09, 0, 1.18, 0.45, 0, 0.02);
    head.box(HARD.hazard, 1.07, 0.09, 0.1, 0, 1.24, 0.46, 0, 0.01);
    for (const y of level > 2 ? [1.4, 1.72] : [1.54]) for (const x of [-0.2, 0.2]) {
      head.bar(HARD.black, V(x, y, 0.4), V(x, y, 1.55), 0.075);
      head.bar(HARD.steel, V(x, y, 0.5), V(x, y, 0.85), 0.115); head.bar(HARD.steel, V(x, y, 1.45), V(x, y, 1.75), 0.11);
    }
    head.box(HARD.rust, 0.32, 0.4, 0.55, 0.58, 1.28, -0.12); head.box(HARD.brass, 0.2, 0.1, 0.3, 0.44, 1.6, 0.1);
    head.box(HARD.red, 0.1, 0.1, 0.1, -0.25, 1.8, -0.4, 0, 0.02);
    if (level > 1) for (const s of [-1, 1]) { head.box(HARD.steel, 0.09, 0.85, 0.8, s * (s > 0 ? 0.8 : 0.52), 1.1, -0.05, 0, 0.02); head.box(HARD.hazard, 0.1, 0.09, 0.82, s * (s > 0 ? 0.8 : 0.52), 1.76, -0.05, 0, 0.01); }
    if (level > 2) { head.bar(HARD.black, V(0, 1.8, -0.2), V(0, 2.02, -0.2), 0.06); head.bar(HARD.steel, V(0, 2.12, -0.4), V(0, 2.12, 0), 0.14, 0.21); head.bar(HARD.lamp, V(0, 2.12, 0), V(0, 2.12, 0.02), 0.17); }
    return { base, head, size: 0.62, glow: [0xffa850, 1.2, 1.1, 0.22], muzzle: [1.8, 1.54] };
  },

  /** A short fat howitzer in a pit of sandbags, its shells beside it. */
  cannon(level) {
    const base = new Parts('hard'), head = new Parts('hard'), up = 0.72, fat = 0.27 + 0.03 * level;
    base.bags(0.98, level + 1, 0.2, Math.PI * 2 - 0.2);
    base.bar(HARD.wood, V(0, 0, 0), V(0, 0.12, 0), 0.8, 0.8, 14);
    for (let i = 0; i < 2 + level; i++) { const a = -0.35 + i * 0.24; base.bar(HARD.brass, V(Math.cos(a) * 1.12, 0, Math.sin(a) * 1.12), V(Math.cos(a) * 1.12, 0.34, Math.sin(a) * 1.12), 0.09); base.bar(HARD.black, V(Math.cos(a) * 1.12, 0.34, Math.sin(a) * 1.12), V(Math.cos(a) * 1.12, 0.52, Math.sin(a) * 1.12), 0.09, 0.02); }
    for (const s of [-1, 1]) {
      head.box(HARD.army, 0.12, 0.75, 0.85, s * (fat + 0.14), 0.25, 0);
      head.bar(HARD.black, V(s * (fat + 0.2), 0.42, -0.05), V(s * (fat + 0.38), 0.42, -0.05), 0.4, 0.4, 14); head.bar(HARD.rust, V(s * (fat + 0.36), 0.42, -0.05), V(s * (fat + 0.42), 0.42, -0.05), 0.2, 0.2, 8);
    }
    // The barrel points up and out.
    const along = (d: number) => V(0, 0.82 + Math.sin(up) * d, Math.cos(up) * d);
    head.bar(HARD.army, along(-0.55), along(0.75), fat * 1.15, fat, 14); head.bar(HARD.steel, along(0.7), along(1.25), fat * 0.86, fat * 0.82, 14);
    head.bar(HARD.black, along(1.15), along(1.42), fat * 1.12, fat * 1.12, 14); head.bar([0x050505, 1, 0, 0], along(1.42), along(1.425), fat * 0.8, fat * 0.8, 14);
    head.bar(HARD.black, along(-0.75), along(-0.5), fat * 0.8, fat * 1.25, 14);
    head.bar(HARD.hazard, along(0.52), along(0.62), fat * 1.1, fat * 1.1, 14);
    if (level > 1) { for (const s of [-1, 1]) head.within(new Matrix4().makeRotationX(-0.3).setPosition(s * (fat + 0.3), 0.72, 0.42), () => { head.box(HARD.steel, 0.52, 0.72, 0.08, 0, 0, 0, 0, 0.02); head.box(HARD.hazard, 0.53, 0.08, 0.09, 0, 0.6, 0, 0, 0.01); }); }
    if (level > 2) { for (const d of [-0.2, 0.15]) head.bar(HARD.steel, along(d), along(d + 0.12), fat * 1.28, fat * 1.28, 14); for (const s of [-1, 1]) head.bar(HARD.brass, along(-0.3).add(V(s * fat, 0.12, 0)), along(0.7).add(V(s * fat, 0.12, 0)), 0.075); }
    return { base, head, size: 0.6, glow: [0xffa850, 1.2, 0.8, 0.18], muzzle: [1.1, 1.75] };
  },

  /** A field tent with a lit cross that can be read from across a crossing. */
  medpost(level) {
    const base = new Parts('hard'), len = 1.7 + 0.12 * level;
    base.box(HARD.wood, 2, 0.1, len + 0.3, -0.05);
    const roof = new Shape();
    const side = [[-0.86, 0], [-0.8, 0.62], [0, 1.28], [0.8, 0.62], [0.86, 0]], cut = [[0.42, 0], [0.38, 0.55], [0, 0.86], [-0.38, 0.55], [-0.42, 0]];
    side.forEach(([x, y], i) => (i ? roof.lineTo(x, y) : roof.moveTo(x, y)));
    for (const [x, y] of cut) roof.lineTo(x, y);
    base.add(new ExtrudeGeometry(roof, { depth: len, bevelEnabled: false }).translate(-0.05, 0.1, -len / 2), HARD.canvas);
    for (const z of [-len / 2 - 0.02, len / 2 + 0.02]) for (const s of [-1, 1]) base.bar(HARD.army, V(s * 0.83 - 0.05, 0.7, z), V(-0.05, 1.4, z), 0.045);
    // Its inside is lit, and a cross is painted on each slope.
    base.box(HARD.mint, 0.86, 0.72, 0.05, -0.05, 0.1, -len / 2 + 0.45);
    const tilt = Math.atan2(0.66, 0.8);
    for (const s of [-1, 1]) base.within(
      new Matrix4().makeTranslation(s * 0.41 - 0.05, 1.075, 0).multiply(new Matrix4().makeRotationZ(-s * tilt)).multiply(new Matrix4().makeRotationX(-Math.PI / 2)),
      () => { base.box(HARD.white, 0.74, 0.74, 0.03, 0, -0.37, 0, 0, 0.01); cross(base, 0, 0, 0.03, 0.54); });
    // The sign on its post, square to the camera.
    const top = 1.35 + 0.2 * level, sign = 0.6 + 0.1 * level;
    base.bar(HARD.black, V(0.95, 0, 0.95), V(0.95, top, 0.95), 0.055);
    base.within(new Matrix4().makeRotationY(-Math.PI / 4).setPosition(0.95, top, 0.95), () => { base.box(HARD.black, sign + 0.12, sign + 0.12, 0.1, 0, -0.06, 0, 0, 0.02); base.box(HARD.white, sign, sign, 0.06, 0, 0, 0.05, 0, 0.01); cross(base, 0, sign / 2, 0.08, sign * 0.78); });
    base.box(HARD.wood, 0.5, 0.36, 0.42, 1.05, 0, 0.15, 0.3); cross(base, 1.0, 0.18, 0.38, 0.2);
    if (level > 1) { for (const x of [0.95, 1.15]) { base.bar(HARD.steel, V(x, 0, -0.5), V(x, 0.72, -0.5), 0.1); base.ball(HARD.hazard, 0.1, x, 0.74, -0.5); } base.bags(1.22, 1, Math.PI * 0.55, Math.PI * 1.45); }
    if (level > 2) { base.bags(1.18, 2, Math.PI * 0.55, Math.PI * 1.45); for (const z of [-len / 2, len / 2]) { base.bar(HARD.black, V(-0.05, 1.3, z), V(-0.05, 1.72, z), 0.04); base.ball(HARD.cross, 0.1, -0.05, 1.75, z); } }
    return { base, size: 0.58, glow: [0x40ff90, 1.9, 1.15, 0.2] };
  },

  /** A clutch of eggs lit from inside; older ones grow horns, then ribs that close over it. */
  nest(level) {
    const base = new Parts('flesh'), beat = new Parts('flesh');
    const eggs = [[0, 0, 0.78], [1.05, 0.3, 0.52], [-1, 0.35, 0.56], [0.42, 1.08, 0.5], [-0.55, -1, 0.55], [0.72, -0.9, 0.48], [-0.7, 1.12, 0.42], [1.42, -0.5, 0.34], [-1.45, -0.45, 0.36]];
    base.lump(FLESH.dark, 1.5, 0, 0, 0, 0.22, 0.2);
    for (const [x, z, r] of eggs) {
      beat.lump(FLESH.sac, r, x, r * 1.05, z, 1.45, 0.06, r > 0.6 ? 4 : 3);
      base.lump(FLESH.dark, r * 1.08, x, 0.05, z, 0.55, 0.2, 3);
      for (let i = 0; i < 3; i++) { const a = i * 2.09 + x, c = Math.cos(a) * r, s = Math.sin(a) * r; base.tube(FLESH.meat, [V(x + c * 1.12, 0, z + s * 1.12), V(x + c * 1.14, r * 0.9, z + s * 1.14), V(x + c * 0.78, r * 1.95, z + s * 0.78)], 0.11, 0.12, 6); }
    }
    for (let i = 0; i < 9; i++) { const a = i * 0.7, w = rr(-0.3, 0.3), c = Math.cos(a), s = Math.sin(a); base.tube(FLESH.dark, [V(c * 1.2, 0.2, s * 1.2), V(c * 1.7 - s * w, 0.1, s * 1.7 + c * w), V(c * 2.3, 0.01, s * 2.3)], 0.2); }
    if (level > 1) for (let i = 0; i < 7; i++) { const a = i * 0.9 + 0.3; base.horn(FLESH.bone, Math.cos(a) * 1.55, 0.05, Math.sin(a) * 1.55, a, 1.15, 0.7, 0.15); }
    if (level > 2) for (let i = 0; i < 6; i++) { const a = i * 1.047 + 0.1, c = Math.cos(a), s = Math.sin(a); base.tube(FLESH.bone, [V(c * 1.7, 0, s * 1.7), V(c * 1.85, 1.3, s * 1.85), V(c * 1.3, 2.5, s * 1.3), V(c * 0.4, 3, s * 0.4)], 0.16); }
    return { base, beat, size: 0.4, glow: [0xff8a28, 2.6, 0.55, 0.4] };
  },

  /** A neck, a jaw and what it is about to spit. */
  spitter(level) {
    const base = new Parts('flesh'), head = new Parts('flesh'), beat = new Parts('flesh');
    base.lump(FLESH.dark, 0.92, 0, 0.15, 0, 0.6, 0.2);
    for (let i = 0; i < 7; i++) { const a = i * 0.9, c = Math.cos(a), s = Math.sin(a), w = rr(-0.3, 0.3); base.tube(FLESH.dark, [V(c * 0.6, 0.35, s * 0.6), V(c * 1.05 - s * w, 0.18, s * 1.05 + c * w), V(c * 1.6, 0.01, s * 1.6)], 0.2); }
    head.tube(FLESH.meat, [V(0, 0.2, -0.1), V(0, 1.1, -0.45), V(0, 2, -0.25), V(0, 2.35, 0.35)], 0.42, 0.8);
    for (let i = 0; i < 5; i++) { const y = 0.7 + i * 0.36; head.tube(FLESH.bone, [V(0, y, -0.65 + i * 0.03), V(0, y + 0.2, -0.95 - 0.05 * level), V(0, y + 0.42, -1.02 - 0.08 * level)], 0.1, 0.1, 6); }
    head.within(new Matrix4().makeScale(1, 0.85, 1.35).setPosition(0, 2.35, 0.5), () => head.lump(FLESH.meat, 0.52, 0, 0, 0, 1, 0.12));
    head.tube(FLESH.chitin, [V(0, 2.12, 0.4), V(0, 1.92, 0.95), V(0, 2.08, 1.42)], 0.2, 0.3);
    for (const s of [-1, 1]) {
      head.tube(FLESH.bone, [V(s * 0.3, 2.35, 0.8), V(s * 0.52, 2.4, 1.25), V(s * 0.14, 2.28, 1.68)], 0.1, 0.1, 10);
      head.horn(FLESH.chitin, s * 0.24, 2.6, 0.2, s > 0 ? -0.4 : Math.PI + 0.4, 0.8 + 0.25 * level, 0.2, 0.13);
      head.ball(FLESH.eye, 0.085, s * 0.3, 2.6, 0.82);
      if (level > 1) head.horn(FLESH.bone, s * 0.3, 2.5, -0.05, s > 0 ? -0.9 : Math.PI + 0.9, 0.9 + 0.2 * level, 0.1, 0.13);
      if (level > 1) beat.lump(FLESH.sac, 0.27, s * 0.42, 1.75, -0.3, 1.1, 0.05, 3);
    }
    beat.lump(FLESH.sac, 0.27, 0, 2.3, 1.08, 1, 0.05, 3);
    for (let i = 0; i < 3; i++) beat.lump(FLESH.sac, 0.28, (i - 1) * 0.36, 1.2 + (i % 2) * 0.35, -0.55 + (i % 2) * 0.12, 1.1, 0.05, 3);
    if (level > 2) for (let i = 0; i < 6; i++) { const a = i * 1.047 + 0.5; base.horn(FLESH.bone, Math.cos(a) * 0.85, 0.15, Math.sin(a) * 0.85, a, 1.2, 0.5, 0.15); }
    return { base, head, beat, beatTurns: true, size: 0.56, glow: [0xffa030, 1.1, 1.3, 0.4], muzzle: [1.6, 2.3] };
  },

  /** A swollen bulb held up on its own roots. */
  pod(level) {
    const base = new Parts('flesh'), beat = new Parts('flesh'), n = 5 + level;
    beat.lump(FLESH.sac, 0.62, 0, 1.15, 0, 1.2, 0.1);
    base.lump(FLESH.dark, 0.8, 0, 0.1, 0, 0.5, 0.2);
    base.lump(FLESH.meat, 0.42, 0, 1.75, 0, 0.6, 0.2, 3);
    for (let i = 0; i < n; i++) {
      const a = i * Math.PI * 2 / n + rr(-0.15, 0.15), c = Math.cos(a), s = Math.sin(a), w = rr(-0.35, 0.35);
      base.tube(FLESH.meat, [V(c * 0.1, 1.85, s * 0.1), V(c * 0.72, 1.5, s * 0.72), V(c * 1.02, 0.55, s * 1.02), V(c * 1.3, 0.05, s * 1.3), V(c * 2 - s * w, 0.02, s * 2 + c * w)], 0.21, 0.12, 20);
      if (i < level * 2 + 1) beat.lump(FLESH.sac, 0.2 + 0.03 * (i % 3), c * 1.2 - s * 0.45, 0.2, s * 1.2 + c * 0.45, 1.3, 0.06, 3);
      if (level > 1) base.horn(FLESH.bone, c * 0.2, 1.75, s * 0.2, a, 0.55 + 0.15 * level, -0.4, 0.09);
      if (level > 2) base.horn(FLESH.bone, c * 1.02 - s * 0.2, 0.05, s * 1.02 + c * 0.2, a, 1.3, 0.8, 0.13);
    }
    return { base, beat, size: 0.5, glow: [0xffb040, 1.9, 0.6, 0.45] };
  },

  /** Ribs closed over a lit plate, and the next machine hanging half made between them. */
  assembler(level) {
    const base = new Parts('hard'), high = 2 + 0.16 * level;
    slab(base, HARD.keel, 1.2, 0, 0.2); slab(base, HARD.edge, 1.08, 0.2, 0.06); slab(base, HARD.keel, 1.02, 0.26, 0.05); slab(base, HARD.plate, 0.66, 0.31, 0.03); slab(base, HARD.keel, 0.54, 0.34, 0.02); slab(base, HARD.ice, 0.2, 0.36, 0.02);
    // Ribs that meet in a collar, open toward the camera's corner.
    for (const k of level > 2 ? [0.5, 1, 1.5, 2] : [0.417, 1.083, 1.75]) {
      const a = k * Math.PI;
      fin(base, HARD.hull, a, [[0.86, 0.2], [1.24, 0.2], [1.3, high * 0.62], [0.62, high + 0.12], [0.2, high + 0.12], [0.24, high - 0.1], [0.98, high * 0.55]], 0.34);
      fin(base, HARD.keel, a, [[1.0, 0.2], [1.42, 0.2], [1.42, 0.75], [1.2, 1.0], [1.0, 0.8]], 0.46);
      fin(base, HARD.ice, a, [[1.24, 0.95], [1.3, 0.95], [1.345, high * 0.6], [1.28, high * 0.6]], 0.1);
    }
    slab(base, HARD.keel, 0.48, high - 0.12, 0.3, 0.4); slab(base, HARD.ice, 0.28, high + 0.18, 0.05);
    // The one being made: a chest, a head, arms not yet let down.
    base.within(new Matrix4().makeRotationY(-Math.PI / 4), () => {
      base.bar(HARD.black, V(0, high - 0.1, 0), V(0, 1.55, 0), 0.05);
      base.box(HARD.edge, 0.44, 0.42, 0.26, 0, 1.02, 0); base.box(HARD.hull, 0.26, 0.24, 0.2, 0, 0.8, 0); base.box(HARD.keel, 0.3, 0.12, 0.22, 0, 0.68, 0);
      base.box(HARD.hull, 0.2, 0.22, 0.22, 0, 1.47, 0); base.box(HARD.core, 0.16, 0.05, 0.04, 0, 1.56, 0.11, 0, 0.01); base.box(HARD.ice, 0.08, 0.08, 0.04, 0, 1.2, 0.13, 0, 0.01);
      for (const s of [-1, 1]) { base.bar(HARD.hull, V(s * 0.3, 1.38, 0), V(s * 0.42, 1.05, 0.08), 0.07); base.bar(HARD.keel, V(s * 0.42, 1.05, 0.08), V(s * 0.36, 0.78, 0.26), 0.055); base.bar(HARD.keel, V(s * 0.09, 0.68, 0), V(s * 0.12, 0.4, 0.03), 0.07); }
      if (level > 1) for (const s of [-1, 1]) { // arms that weld it
        base.bar(HARD.edge, V(s * 0.95, 0.3, 0.55), V(s * 0.95, 1.0, 0.6), 0.09, 0.07); base.bar(HARD.hazard, V(s * 0.95, 1.0, 0.6), V(s * 0.52, 1.35, 0.4), 0.06, 0.04); base.ball(HARD.core, 0.07, s * 0.5, 1.36, 0.38);
      }
    });
    if (level > 2) { halo(base, HARD.edge, 0.62, high + 0.42, 0.05); crystal(base, 0, high + 0.55, 0, 0.2); }
    return { base, size: 0.52, glow: [0x2f8cff, 2, 0.6, 0.32] };
  },

  /** Two long rails with a line of light between them: one beam, a long way. */
  lance(level) {
    const base = new Parts('hard'), head = new Parts('hard'), up = 1.42, long = 1.5 + 0.12 * level;
    slab(base, HARD.keel, 0.98, 0, 0.2); slab(base, HARD.edge, 0.86, 0.2, 0.06); slab(base, HARD.hull, 0.66, 0.26, 0.55, 0.46); slab(base, HARD.ice, 0.44, 0.81, 0.06); slab(base, HARD.keel, 0.46, 0.87, 0.24, 0.34);
    for (let i = 0; i < 3; i++) fin(base, HARD.hull, i * 2.094 + Math.PI / 6, [[0.5, 0.2], [1.08, 0.2], [1.0, 0.5], [0.62, 0.78], [0.46, 0.7]], 0.24);
    head.bar(HARD.keel, V(0, up - 0.34, 0), V(0, up - 0.16, 0), 0.36, 0.36, 6);
    for (const s of [-1, 1]) {
      // The rail, and the cheek it grows out of.
      head.box(HARD.keel, 0.13, 0.26, long + 0.3, s * 0.19, up - 0.1, long / 2 + 0.05, 0, 0.03); head.box(HARD.edge, 0.15, 0.06, long * 0.8, s * 0.19, up + 0.15, long / 2 + 0.1, 0, 0.015);
      head.box(HARD.hull, 0.24, 0.62, 0.9, s * 0.39, up - 0.2, -0.12, 0, 0.09); head.box(HARD.ice, 0.03, 0.07, 0.6, s * 0.52, up + 0.12, -0.12, 0, 0.01);
      if (level > 1) { head.box(HARD.hull, 0.09, 0.44, 0.7, s * 0.33, up - 0.06, 0.75, 0, 0.03); head.box(HARD.hazard, 0.1, 0.07, 0.72, s * 0.33, up + 0.34, 0.75, 0, 0.01); }
      if (level > 2) head.within(new Matrix4().makeRotationZ(-s * 0.5).setPosition(s * 0.5, up + 0.3, -0.35), () => { head.box(HARD.keel, 0.08, 0.62, 0.4, 0, 0, 0, 0, 0.03); head.box(HARD.ice, 0.09, 0.4, 0.05, 0, 0.1, 0.18, 0, 0.01); });
    }
    head.box(HARD.ice, 0.1, 0.09, long, 0, up + 0.02, long / 2 + 0.05, 0, 0.02);
    head.box(HARD.keel, 0.5, 0.42, 0.42, 0, up - 0.16, -0.55, 0, 0.08);
    crystal(head, 0, up + 0.42, -0.3, 0.17 + 0.05 * level, 1.4);
    return { base, head, size: 0.6, glow: [0x2f8cff, 1.3, 1.15, 0.3], muzzle: [long + 0.25, up + 0.06] };
  },

  /** A mast with a stone of light turning in its ring: what stands near it is made whole. */
  relay(level) {
    const base = new Parts('hard'), high = 1.75 + 0.2 * level, top = high + 0.55;
    slab(base, HARD.keel, 1.0, 0, 0.2); slab(base, HARD.edge, 0.88, 0.2, 0.06); slab(base, HARD.ice, 0.72, 0.26, 0.03); slab(base, HARD.hull, 0.56, 0.26, 0.34, 0.36);
    slab(base, HARD.keel, 0.24, 0.6, high - 0.75, 0.13); slab(base, HARD.edge, 0.27, high - 0.16, 0.1);
    for (let i = 0; i < 3; i++) {
      const a = i * 2.094 + Math.PI / 6;
      fin(base, HARD.hull, a, [[0.3, 0.3], [0.92, 0.2], [0.7, 0.62], [0.32, high * 0.72], [0.22, high * 0.72]], 0.16);
      fin(base, HARD.ice, a + 1.047, [[0.17, 0.75], [0.27, 0.75], [0.2, high - 0.3], [0.14, high - 0.3]], 0.07);
      // Three claws hold the ring.
      fin(base, HARD.hull, a, [[0.1, high - 0.1], [0.34, high - 0.05], [0.66, top - 0.05], [0.6, top + 0.12], [0.5, top], [0.24, high + 0.12]], 0.12);
      if (level > 1) { const c = Math.cos(a + 1.047) * 1.02, s = Math.sin(a + 1.047) * 1.02; base.bar(HARD.keel, V(c, 0, s), V(c, 0.62, s), 0.15, 0.11, 6); base.bar(HARD.core, V(c, 0.62, s), V(c, 0.74, s), 0.09, 0.05, 6); }
    }
    halo(base, HARD.edge, 0.6, top, 0.065);
    crystal(base, 0, top, 0, 0.27 + 0.03 * level);
    if (level > 2) { halo(base, HARD.hull, 0.78, top, 0.05, 0.5); halo(base, HARD.ice, 0.46, 0.75, 0.03); }
    return { base, size: 0.56, glow: [0x2f8cff, 1.9, 1.25, 0.34] };
  },
};

// ── Copies ─────────────────────────────────────────────────────────────────

interface Made { base: BufferGeometry; head: BufferGeometry | null; beat: BufferGeometry | null; draft: Draft }
const made = new Map<string, Made>();
const materials = new Map<string, MeshStandardMaterial>();
const glows = new Map<string, SpriteMaterial>();
let spot: Texture | null = null, frost: Texture | null = null;

function shape(kind: BuildKind, level: number): Made {
  const key = `${kind}:${level}`;
  let m = made.get(key);
  if (!m) {
    seed = 5 + kind.length * 97;
    const d = DRAFTS[kind](level), size = d.size * (1 + 0.09 * (level - 1));
    made.set(key, m = { base: d.base.merge(size)!, head: d.head?.merge(size) ?? null, beat: d.beat?.merge(size) ?? null, draft: { ...d, size } });
  }
  return m;
}
function matter(stuff: Stuff, hurt: boolean): MeshStandardMaterial {
  const key = stuff + hurt;
  let m = materials.get(key);
  if (!m) materials.set(key, m = material(stuff, hurt));
  return m;
}

/** What `buildingModel` leaves in `userData`. */
export interface BuildingParts {
  /** Turns to where the building looks: `rotation.y = -rot`. Missing on those that have no front. */
  head?: Group;
  /** Breathes: scale it a little. Missing on what is not alive. */
  beat?: Mesh;
  /** Where its shots leave, in tiles: how far out and how high. */
  muzzle?: { out: number; up: number };
}

/** One building, a tile and a third across, standing on the ground at its middle. */
export function buildingModel(kind: BuildKind, level = 1): Group {
  const { base, head, beat, draft } = shape(kind, level), g = new Group(), parts = g.userData as BuildingParts;
  const mesh = (geo: BufferGeometry, stuff: Stuff, shadow: boolean) => {
    const m = new Mesh(geo, matter(stuff, false));
    m.castShadow = shadow; m.receiveShadow = true;
    return m;
  };
  g.add(mesh(base, draft.base.stuff, true));
  if (head) {
    parts.head = new Group();
    parts.head.add(mesh(head, draft.head!.stuff, true));
    g.add(parts.head);
  }
  if (beat) {
    parts.beat = mesh(beat, draft.beat!.stuff, false); // the rest of it throws the shadow
    (draft.beatTurns ? parts.head! : g).add(parts.beat);
  }
  if (draft.muzzle) parts.muzzle = { out: draft.muzzle[0] * draft.size, up: draft.muzzle[1] * draft.size };
  const [color, size, up, strength] = draft.glow;
  if (!glows.has(kind)) glows.set(kind, new SpriteMaterial({ map: BUILDS[kind].side === 'robots' ? frost ??= glowTexture(true) : spot ??= glowTexture(), color, opacity: strength, blending: AdditiveBlending, transparent: true, depthWrite: false }));
  const light = new Sprite(glows.get(kind)!);
  light.scale.setScalar(size); light.position.y = up;
  g.add(light);
  return g;
}

/** Scorch a building that is nearly down, or clean it again. */
export function charBuilding(model: Group, hurt: boolean): void {
  model.traverse(o => {
    const m = o as Mesh;
    if (m.isMesh) m.material = matter((m.material as Material).customProgramCacheKey().endsWith('flesh') ? 'flesh' : 'hard', hurt);
  });
}

/** The heartbeat in the hive's veins (s). */
export function beatBuildings(t: number): void { clock.value = t; }

export function disposeBuildings(): void {
  for (const m of made.values()) for (const g of [m.base, m.head, m.beat]) g?.dispose();
  for (const m of [...materials.values(), ...glows.values()]) m.dispose();
  spot?.dispose(); frost?.dispose();
  made.clear(); materials.clear(); glows.clear(); spot = frost = null;
}

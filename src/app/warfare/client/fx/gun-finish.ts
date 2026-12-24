/**
 * gun-finish.ts: the patterned gun skins (camouflage, hazard stripes, damascus…), painted in code; no image files.
 *
 * Every gun part has its own baked texture layout, so a pattern laid on by those would change size and direction from
 * one shell to the next. It is thrown on from outside instead, as a hydrographic dip or a spray stencil does it, in
 * the part's own metres: from the side, the top and the end, blending the two planes the surface faces most (Inigo
 * Quilez's biplanar mapping: two texture samples, where three planes cost three). The gun's own wear, bumps and
 * shine stay underneath, and bare rubber and bores stay dark.
 */
import { Color, DataTexture, LinearFilter, LinearMipmapLinearFilter, Matrix4, type Mesh, type MeshStandardMaterial, type Object3D, RepeatWrapping } from 'three';
import type { Pattern, Skin } from '../../sim/skins';

/** One spot of a pattern, each 0 to 1: first colour or second, how light (0.5 = as it is), how rough (0.5), how hot. */
type Spot = readonly [mix: number, shade: number, rough: number, glow: number];
/** `size`: metres before it repeats. `metal`: how much of it is bare metal rather than paint. */
interface Finish { size: number; metal: number; at: (u: number, v: number) => Spot }

const SIDE = 256;
const wrap = (i: number, n: number) => ((i % n) + n) % n;
const hash = (x: number, y: number, s: number) => { const h = Math.sin(x * 127.1 + y * 311.7 + s * 74.7) * 43758.5453; return h - Math.floor(h); };
const step = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** Smooth noise with `n` by `m` bumps that meets itself at the edges. */
function noise(u: number, v: number, n: number, m: number, s: number): number {
  const x = u * n, y = v * m, i = Math.floor(x), j = Math.floor(y), a = step(0, 1, x - i), b = step(0, 1, y - j);
  const h = (p: number, q: number) => hash(wrap(i + p, n), wrap(j + q, m), s);
  return (h(0, 0) * (1 - a) + h(1, 0) * a) * (1 - b) + (h(0, 1) * (1 - a) + h(1, 1) * a) * b;
}
/** The same with finer and finer bumps on top. */
function cloud(u: number, v: number, n: number, m: number, s: number, layers = 3): number {
  let sum = 0, k = 0.5, all = 0;
  for (let i = 0; i < layers; i++, k /= 2) { sum += k * noise(u, v, n << i, m << i, s + i); all += k; }
  return sum / all;
}
/** How far from the nearest crack between `n` by `n` plates, in plates. */
function crack(u: number, v: number, n: number, s: number): number {
  const x = u * n, y = v * n, i = Math.floor(x), j = Math.floor(y);
  let a = 9, b = 9;
  for (let q = -1; q <= 1; q++) for (let p = -1; p <= 1; p++) {
    const d = Math.hypot(i + p + hash(wrap(i + p, n), wrap(j + q, n), s) - x, j + q + hash(wrap(i + p, n), wrap(j + q, n), s + 9) - y);
    if (d < a) { b = a; a = d; } else if (d < b) b = d;
  }
  return b - a;
}
const TAU = Math.PI * 2;
const relief = (u: number, v: number) => cloud(u, v, 3, 3, 41, 3) * 11;

/** u runs down the barrel, v up the gun. */
const FINISHES: Readonly<Record<Pattern, Finish>> = {
  // Four tones from two: big soft blots, earth and near-black laid over them.
  woodland: { size: 0.3, metal: 0, at: (u, v) => {
    const du = cloud(u, v, 6, 6, 3) * 0.12, a = cloud(u + du, v, 4, 6, 11), b = cloud(u, v + du, 4, 6, 23), c = cloud(u + du, v + du, 5, 7, 31);
    const dark = step(0.6, 0.62, b);
    return [step(0.5, 0.52, a), dark ? 0.5 - 0.36 * dark : 0.5 + 0.24 * step(0.6, 0.62, c), 0.6, 0];
  } },
  // The same idea in squares: 5 mm ones, with coarser ones among them.
  digital: { size: 0.32, metal: 0, at: (u, v) => {
    const at = (n: number, s: number) => { const x = (Math.floor(u * n) + 0.5) / n, y = (Math.floor(v * n) + 0.5) / n; return cloud(x, y, 5, 8, s) + (hash(x * 91, y * 57, s) - 0.5) * 0.12; };
    const a = at(64, 5) * 0.6 + at(32, 6) * 0.4, b = at(64, 15) * 0.6 + at(32, 16) * 0.4;
    return [a > 0.52 ? 1 : 0, b > 0.59 ? 0.17 : b < 0.4 ? 0.7 : 0.5, 0.6, 0];
  } },
  // Claw strokes across the gun: thick in the middle, torn to points, no two alike.
  tiger: { size: 0.32, metal: 0, at: (u, v) => {
    const bend = (cloud(u, v, 3, 3, 51) - 0.5) * 0.24 + (noise(u, v, 12, 24, 52) - 0.5) * 0.02;
    const wave = Math.abs(((u + bend) * 7 + v * 2 + 99) % 1 - 0.5) * 2, thick = 0.1 + 0.95 * (cloud(u, v, 7, 4, 55, 2) - 0.18);
    const ink = step(thick + 0.04, thick - 0.04, wave);
    return [ink, 0.5 + (1 - ink) * (cloud(u, v, 5, 5, 58) - 0.5) * 0.5, 0.55 + ink * 0.1, 0];
  } },
  // A field map of ground that isn't there: thin height lines, every fourth one heavy.
  contour: { size: 0.3, metal: 0, at: (u, v) => {
    const e = 1 / SIDE, h = relief(u, v), slope = Math.max(1.5, Math.hypot(relief(u + e, v) - h, relief(u, v + e) - h) / e), line = Math.round(h);
    const wide = line % 4 === 0 ? 0.0085 : 0.004, far = Math.abs(h - line) / slope;
    return [step(wide, wide * 0.45, far), 0.42 + 0.16 * step(5, 6, h) - 0.1 * step(4, 3, h), 0.55, 0];
  } },
  // Site stripes, 2 cm across, chipped along the edges and rubbed thin.
  hazard: { size: 0.17, metal: 0, at: (u, v) => {
    const d = Math.abs(((u + v) * 3 + 9 + (noise(u, v, 40, 40, 61) - 0.5) * 0.05) % 1 - 0.5) * 4, ink = step(0.94, 1.06, d);
    const chip = step(0.66, 0.72, cloud(u, v, 14, 14, 65)), grime = cloud(u, v, 4, 4, 68);
    return [Math.max(ink, chip * 0.8), 0.32 + 0.3 * grime - chip * 0.08, 0.45 + grime * 0.3, 0];
  } },
  // Woven cloth under lacquer: each thread goes over two and under two, one step along every row.
  carbon: { size: 0.072, metal: 0.25, at: (u, v) => {
    const n = 16, x = u * n, y = v * n, over = wrap(Math.floor(x) - Math.floor(y), 4) < 2;
    const across = over ? y - Math.floor(y) : x - Math.floor(x), round = Math.sin(across * Math.PI), thread = 0.9 + 0.1 * Math.sin(across * TAU * 4);
    return [over ? 0.05 : 0.95, (0.12 + 0.45 * round) * thread, 0.18 + 0.25 * (1 - round), 0];
  } },
  // Folded steel, etched: many thin layers, bent, with an eye here and there.
  damascus: { size: 0.18, metal: 0.8, at: (u, v) => {
    const h = v * 12 + cloud(u, v, 3, 3, 71, 2) * 7 + cloud(u, v, 9, 9, 74, 2) * 1.2, w = 0.5 + 0.5 * Math.sin(h * TAU);
    const etched = step(0.15, 0.8, w) * (0.7 + 0.3 * noise(u, v, 7, 9, 77));
    return [1 - etched, 0.5 + (noise(u, v, 8, 64, 79) - 0.5) * 0.12, 0.25 + 0.4 * (1 - etched), 0];
  } },
  // Cooled crust over live coals: plates, and the fire between some of them.
  cinder: { size: 0.24, metal: 0, at: (u, v) => {
    const x = u + (cloud(u, v, 8, 8, 81) - 0.5) * 0.09, y = v + (cloud(u, v, 8, 8, 85) - 0.5) * 0.09, d = Math.min(crack(x, y, 6, 88), crack(x, y, 13, 95) * 1.6 + 0.05);
    const alive = step(0.42, 0.68, cloud(u, v, 3, 3, 91, 2)), hot = step(0.1, 0, d) * (0.12 + 0.88 * alive);
    return [hot, 0.34 + 0.3 * cloud(u, v, 16, 16, 97) + 0.1 * step(0.12, 0.3, d), 0.75, hot];
  } },
};

const paints = new Map<Pattern, Uint8Array<ArrayBuffer>>();
/** Painted the first time somebody wears or looks at it, then kept. */
function painted(p: Pattern): Uint8Array<ArrayBuffer> {
  let px = paints.get(p);
  if (!px) {
    paints.set(p, px = new Uint8Array(SIDE * SIDE * 4));
    for (let i = 0; i < SIDE * SIDE; i++) FINISHES[p].at((i % SIDE + 0.5) / SIDE, (Math.floor(i / SIDE) + 0.5) / SIDE).forEach((c, k) => { px![i * 4 + k] = Math.round(255 * Math.min(1, Math.max(0, c))); });
  }
  return px;
}

const textures = new Map<Pattern, DataTexture>();
function texture(p: Pattern): DataTexture {
  let t = textures.get(p);
  if (!t) {
    textures.set(p, t = new DataTexture(painted(p), SIDE, SIDE));
    t.wrapS = t.wrapT = RepeatWrapping;
    t.magFilter = LinearFilter; t.minFilter = LinearMipmapLinearFilter; t.generateMipmaps = true;
    t.anisotropy = 4;
    t.needsUpdate = true;
  }
  return t;
}

const VERTEX = /* glsl */ `#include <begin_vertex>
  vFinAt = (finFile * vec4(position, 1.0)).xyz;
  // A long barrel is a short one drawn out (gun-parts.ts): its pattern is not.
  vFinAt.z *= length(modelMatrix[2].xyz) / length(modelMatrix[0].xyz);
  vFinN = objectNormal;`;
const PARS = /* glsl */ `#include <common>
  uniform sampler2D finMap; uniform vec3 finA, finB; uniform vec2 finK; varying vec3 vFinAt, vFinN;
  // 0 the side, 1 the top, 2 the end.
  vec2 finPlane(int i, vec3 p) { return i == 0 ? p.zy : i == 1 ? p.zx : p.xy; }
  vec4 finSpot() {
    vec3 n = abs(normalize(vFinN)), p = vFinAt * finK.x, dx = dFdx(p), dy = dFdy(p);
    int most = n.x >= n.y && n.x >= n.z ? 0 : n.y >= n.z ? 1 : 2, least = n.x < n.y && n.x < n.z ? 0 : n.y < n.z ? 1 : 2, next = 3 - most - least;
    if (least == most) next = most == 0 ? 1 : 0;
    // 0.5773: all three alike, where the plane left out would show as a seam.
    vec2 w = pow(clamp((vec2(n[most], n[next]) - 0.5773) / 0.4227, 0.0, 1.0), vec2(0.5)) + vec2(0.001, 0.0);
    return (textureGrad(finMap, finPlane(most, p), finPlane(most, dx), finPlane(most, dy)) * w.x
      + textureGrad(finMap, finPlane(next, p), finPlane(next, dx), finPlane(next, dy)) * w.y) / (w.x + w.y);
  }`;
const PAINT = /* glsl */ `#include <map_fragment>
  vec4 fin = finSpot();
  // A coat hides what the part was made of: black polymer, blue steel and tan come close together under it. Not all
  // the way, so dirt, scratches and rubber still show.
  diffuseColor.rgb = mix(finA, finB, fin.r) * fin.g * 2.0 * min(1.8 * pow(dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722)) + 0.0005, 0.4), 1.0);`;

/**
 * Put a patterned skin on `mat`, a copy made for `mesh` whose file is still loose (its topmost parent is the file).
 * Plain skins are left alone.
 */
export function gunFinish(mat: MeshStandardMaterial, mesh: Mesh, skin: Skin): void {
  if (!skin.pattern) return;
  const f = FINISHES[skin.pattern], file = new Matrix4();
  // The file's numbers are packed and its node unpacks them, by another amount in every part.
  for (let o: Object3D = mesh; o.parent; o = o.parent) { o.updateMatrix(); file.premultiply(o.matrix); }
  const uniforms = {
    finMap: { value: texture(skin.pattern) }, finFile: { value: file }, finK: { value: [1 / f.size, f.metal] },
    finA: { value: new Color(skin.color) }, finB: { value: new Color(skin.color2) },
  };
  mat.color.set(0xffffff);
  const before = mat.onBeforeCompile.bind(mat), had = mat.customProgramCacheKey();
  mat.onBeforeCompile = (s, r) => {
    before(s, r);
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform mat4 finFile; varying vec3 vFinAt, vFinN;').replace('#include <begin_vertex>', VERTEX);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', PARS).replace('#include <map_fragment>', PAINT)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor + (fin.b - 0.5) * 0.7, 0.12, 1.0);')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = max(metalnessFactor * 0.3, finK.y);')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += finB * fin.a * fin.a;');
  };
  mat.customProgramCacheKey = () => `finish:${had}`;
  mat.needsUpdate = true;
}

const swatches = new Map<string, string>();
/** The pattern as a CSS background image, for the menus; '' for a plain skin. */
export function finishSwatch(skin: Skin): string {
  if (!skin.pattern) return '';
  let url = swatches.get(skin.id);
  if (!url) {
    const px = painted(skin.pattern), cv = document.createElement('canvas'), g = (cv.width = cv.height = SIDE, cv.getContext('2d')!), out = g.createImageData(SIDE, SIDE);
    const [a, b] = [skin.color, skin.color2!].map(c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)));
    for (let i = 0; i < px.length; i += 4) {
      const k = Math.min(1, (px[i] + px[i + 3]) / 255), light = Math.sqrt(px[i + 1] / 127.5); // a square root: these are screen colours, not light; what glows is brighter still
      const o = (SIDE - 1 - Math.floor(i / 4 / SIDE)) * SIDE * 4 + (i % (SIDE * 4)); // v runs up
      for (let c = 0; c < 3; c++) out.data[o + c] = (a[c] + (b[c] - a[c]) * k) * light;
      out.data[o + 3] = 255;
    }
    g.putImageData(out, 0, 0);
    swatches.set(skin.id, url = `url(${cv.toDataURL()})`);
  }
  return url;
}

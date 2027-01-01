/**
 * surfaces.ts: the scanned stone, mud, brick and slate Ashfall is made of (Poly Haven, CC0), as two texture arrays:
 * colour, and form (red and green the normal, blue the height). scripts/warfare-world/surfaces.py packs them; the order
 * here is the order there. The ground (ground3d.ts), walls (skin.ts) and roofs (roofs3d.ts) all read the same two, so
 * a street full of different materials is still one program and two textures.
 */
import { DataArrayTexture, DataTexture, LinearFilter, LinearMipmapLinearFilter, NoColorSpace, RepeatWrapping, RGBAFormat, SRGBColorSpace } from 'three';

export const SURFACE = {
  cobble: 0, flags: 1, asphalt: 2, mud: 3, grass: 4, leaves: 5, burnt: 6, rubble: 7, planks: 8, concrete: 9,
  pavers: 10, gravel: 11, moss_cobble: 12, brick: 13, plaster: 14, wall_concrete: 15, slate: 16, tin: 17, clay: 18, tiles: 19,
} as const;
export type Surface = keyof typeof SURFACE;

/** Tiles one repeat covers, how rough it is, and how deep its relief reads. */
const NATURE: Readonly<Record<Surface, readonly [span: number, rough: number, relief: number]>> = {
  cobble: [2.6, 0.62, 1.25], flags: [2.8, 0.66, 1.3], asphalt: [4.2, 0.8, 1], mud: [3.2, 0.78, 1.2], grass: [3, 0.95, 1.2],
  leaves: [2.4, 0.85, 1], burnt: [3.4, 0.9, 1.3], rubble: [2.4, 0.9, 1.3], planks: [2, 0.72, 1], concrete: [4, 0.75, 1],
  pavers: [2.4, 0.72, 1.2], gravel: [2.8, 0.92, 1.2], moss_cobble: [2.6, 0.75, 1.3], brick: [2.2, 0.9, 1.2],
  plaster: [2.4, 0.88, 1.2], wall_concrete: [2.6, 0.85, 1.1], slate: [2.2, 0.6, 1.3], tin: [1.6, 0.5, 1], clay: [2.2, 0.8, 1.2], tiles: [2, 0.45, 1],
};
const NAMES = Object.keys(SURFACE) as Surface[];

export interface Surfaces {
  color: { value: DataArrayTexture }; form: { value: DataArrayTexture }; noise: { value: DataTexture };
  /** Phones and weak computers: the same picture with fewer look-ups. */
  lite: boolean;
}

const ROOT = 'assets/warfare/world/';

export async function strip(url: string, srgb: boolean): Promise<DataArrayTexture> {
  const img = new Image();
  img.src = url;
  await img.decode();
  const size = img.naturalWidth, layers = Math.round(img.naturalHeight / size);
  const c = document.createElement('canvas');
  c.width = size; c.height = img.naturalHeight;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(img, 0, 0);
  const t = new DataArrayTexture(new Uint8Array(g.getImageData(0, 0, size, c.height).data.buffer), size, size, layers);
  c.width = c.height = 0; // phones count canvases against the page
  t.format = RGBAFormat;
  t.colorSpace = srgb ? SRGBColorSpace : NoColorSpace;
  t.wrapS = t.wrapT = RepeatWrapping;
  t.magFilter = LinearFilter;
  t.minFilter = LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = size > 256 ? 2 : 1; // the slant is a mild one, and every step costs a whole look-up more
  t.needsUpdate = true;
  return t;
}

/** Unpacked once for the page: every place in the world stands on the same stones (kept.ts lets the card's copies go). */
const unpacked = new Map<boolean, Promise<Surfaces>>();
export function loadSurfaces(lite: boolean): Promise<Surfaces> {
  let sf = unpacked.get(lite);
  if (!sf) { unpacked.set(lite, sf = unpack(lite)); sf.catch(() => unpacked.delete(lite)); }
  return sf;
}

async function unpack(lite: boolean): Promise<Surfaces> {
  const size = lite ? 256 : 512;
  const [color, form] = await Promise.all([strip(`${ROOT}surfaces-${size}-color.webp`, true), strip(`${ROOT}surfaces-${size}-form.webp`, false)]);
  return { color: { value: color }, form: { value: form }, noise: { value: noiseTexture() }, lite };
}

/** Four seamless clouds of noise, coarse to fine: what breaks every straight edge in the city. */
function noiseTexture(n = 128): DataTexture {
  const out = new Uint8Array(n * n * 4);
  [4, 8, 16, 32].forEach((cells, ch) => {
    const sum = new Float32Array(n * n);
    let top = 0;
    for (let o = 0, amp = 1; o < 3 && cells << o <= n; o++, amp *= 0.5) {
      const k = cells << o, grid = new Float32Array(k * k);
      for (let i = 0; i < grid.length; i++) { const v = Math.sin(i * 127.1 + ch * 311.7 + o * 74.7 + 1) * 43758.5453; grid[i] = v - Math.floor(v); }
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
        const fx = (x / n) * k, fy = (y / n) * k, xi = Math.floor(fx), yi = Math.floor(fy);
        const u = (fx - xi) ** 2 * (3 - 2 * (fx - xi)), v = (fy - yi) ** 2 * (3 - 2 * (fy - yi));
        const at = (i: number, j: number) => grid[((yi + j) % k) * k + ((xi + i) % k)];
        sum[y * n + x] += amp * ((at(0, 0) * (1 - u) + at(1, 0) * u) * (1 - v) + (at(0, 1) * (1 - u) + at(1, 1) * u) * v);
      }
      top += amp;
    }
    for (let i = 0; i < sum.length; i++) out[i * 4 + ch] = Math.round(255 * Math.min(1, Math.max(0, (sum[i] / top - 0.5) * 1.6 + 0.5)));
  });
  const t = new DataTexture(out, n, n);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.magFilter = LinearFilter;
  t.minFilter = LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

const list = (k: 0 | 1 | 2) => NAMES.map(n => NATURE[n][k].toFixed(2)).join(', ');
/** Fragment shader: the two arrays, the noise, and what each surface is like. */
export const surfaceGlsl = (sf: Surfaces): string => /* glsl */ `
  precision highp sampler2DArray;
  uniform sampler2DArray sfColor, sfForm;
  uniform sampler2D sfNoise;
  const float SF_SPAN[${NAMES.length}] = float[${NAMES.length}](${list(0)});
  const float SF_ROUGH[${NAMES.length}] = float[${NAMES.length}](${list(1)});
  const float SF_RELIEF[${NAMES.length}] = float[${NAMES.length}](${list(2)});
  // One reading of an array, x and y being how uv changes to the next pixel. textureGrad is slow on phones; without
  // anisotropy (lite) the same mip level worked out by hand gives the same picture for much less.
  vec4 sfAt(sampler2DArray s, vec3 uv, vec2 x, vec2 y) {
    ${sf.lite ? `float across = float(textureSize(s, 0).x);
    return textureLod(s, uv, 0.5 * log2(across * across * max(dot(x, x), dot(y, y))));` : 'return textureGrad(s, uv, x, y);'}
  }`;

/** Fragment shader: lets `left` (0 to 1) of a thing be drawn, in an even weave: see-through without sorting or blending. */
export const WOVEN = (left: string): string => `if (${left} < 0.99 && fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715)))) > ${left}) discard;`;

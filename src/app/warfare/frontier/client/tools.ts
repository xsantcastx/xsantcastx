/**
 * tools.ts — the workbench the Frontier's buildings are made on: materials cut from Warfare's own scanned surfaces
 * (client/world/surfaces.ts), living flesh, and a dozen small shapes (bevelled boxes, plates, lumps, horns).
 *
 * `openTools` must have finished before anything here is used.
 */
import {
  AdditiveBlending,
  type BufferAttribute,
  type BufferGeometry,
  CanvasTexture,
  CatmullRomCurve3,
  Color,
  CylinderGeometry,
  ExtrudeGeometry,
  IcosahedronGeometry,
  type Material,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  type Object3D,
  RepeatWrapping,
  Shape,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  type Texture,
  TubeGeometry,
  Vector2,
  Vector3,
} from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { SURFACE, type Surface } from '../../client/world/surfaces';

export type Pts = readonly (readonly number[])[];

/** Seconds since the page opened: what the shaders beat to. */
export const uTime = { value: 0 };

const CUT = ['mud', 'burnt', 'gravel', 'asphalt', 'planks', 'concrete', 'wall_concrete', 'tin', 'tiles'] as const satisfies readonly Surface[];
type Cut = (typeof CUT)[number];
type Metal = 'conc' | 'dark' | 'tin' | 'green' | 'wood' | 'steel' | 'rust' | 'yellow' | 'hull' | 'hull2' | 'black' | 'bone';
type Lit = 'ice' | 'warm' | 'red';
type Flesh = 'meat' | 'dark' | 'sac' | 'pale' | 'chitin';

export const tools = { lite: false, tex: {} as Record<Cut, Texture>, bump: {} as Record<Cut, Texture> };
export const M = {} as Record<Metal, MeshStandardMaterial> & Record<Lit, MeshBasicMaterial>;
export const F = {} as Record<Flesh, MeshStandardMaterial>;

async function picture(url: string): Promise<HTMLImageElement> {
  const img = new Image();
  img.src = url;
  await img.decode();
  return img;
}

/** One surface out of the strip. The strip keeps height where a normal map wants its third axis, so that is put back. */
function slice(img: HTMLImageElement, row: number, bump: boolean): Texture {
  const n = img.naturalWidth,
    c = document.createElement('canvas');
  c.width = c.height = n;
  const g = c.getContext('2d', { willReadFrequently: bump })!;
  g.drawImage(img, 0, row * n, n, n, 0, 0, n, n);
  if (bump) {
    const d = g.getImageData(0, 0, n, n),
      p = d.data;
    for (let i = 0; i < p.length; i += 4) {
      const x = p[i] / 127.5 - 1,
        y = p[i + 1] / 127.5 - 1;
      p[i + 2] = Math.round((Math.sqrt(Math.max(0, 1 - x * x - y * y)) + 1) * 127.5);
    }
    g.putImageData(d, 0, 0);
  }
  const t = new CanvasTexture(c);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.anisotropy = tools.lite ? 1 : 4;
  if (!bump) t.colorSpace = SRGBColorSpace;
  return t;
}

export async function openTools(lite: boolean): Promise<void> {
  tools.lite = lite;
  const root = `assets/warfare/world/surfaces-${lite ? 256 : 512}-`;
  const [color, form] = await Promise.all([picture(root + 'color.webp'), picture(root + 'form.webp')]);
  for (const n of CUT) {
    tools.tex[n] = slice(color, SURFACE[n], false);
    tools.bump[n] = slice(form, SURFACE[n], true);
  }
  const std = (t: Cut, tint: number, metalness = 0, roughness = 0.85) =>
    new MeshStandardMaterial({ map: tools.tex[t], normalMap: tools.bump[t], color: tint, metalness, roughness });
  Object.assign(M, {
    conc: std('wall_concrete', 0xc9c1b2),
    dark: std('concrete', 0x7c766c),
    tin: std('tin', 0x9da499, 0.35, 0.6),
    green: std('tin', 0xa3ae78, 0.3, 0.65),
    wood: std('planks', 0xac9475),
    steel: std('concrete', 0xb3b8bc, 0.5, 0.45),
    rust: std('concrete', 0xaa6240, 0.4, 0.7),
    yellow: std('concrete', 0xe0a63c, 0.2, 0.6),
    hull: std('tiles', 0xdfebf4, 0.4, 0.42),
    hull2: std('tiles', 0x94a2af, 0.45, 0.45),
    black: new MeshStandardMaterial({ color: 0x1b1e22, metalness: 0.6, roughness: 0.4 }),
    bone: new MeshStandardMaterial({ color: 0xc9b48c, roughness: 0.55 }),
    ice: new MeshBasicMaterial({ color: 0xbdf0ff }),
    warm: new MeshBasicMaterial({ color: 0xffc274 }),
    red: new MeshBasicMaterial({ color: 0xff5a3a }),
  });
  Object.assign(F, {
    meat: flesh(0x7e3532, 0xff5a20, 0.24, 0.5),
    dark: flesh(0x55292e, 0xff4a18, 0.13, 0.5),
    sac: flesh(0x9c5a24, 0xff9a28, 0.8, 0.3),
    pale: flesh(0xa8806a, 0xff7a30, 0.18),
    chitin: flesh(0x38262a, 0xff4a18, 0.1, 0.3),
  });
  halo = haloTexture();
}

/** Fragment shader: cheap value noise, clouds and veins. */
export const NOISE = `
float h3(vec3 p){p=fract(p*.3183099+.1);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
float n3(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);return mix(mix(mix(h3(i),h3(i+vec3(1,0,0)),f.x),mix(h3(i+vec3(0,1,0)),h3(i+vec3(1,1,0)),f.x),f.y),mix(mix(h3(i+vec3(0,0,1)),h3(i+vec3(1,0,1)),f.x),mix(h3(i+vec3(0,1,1)),h3(i+vec3(1,1,1)),f.x),f.y),f.z);}
float fbm(vec3 p){return n3(p)*.55+n3(p*2.1)*.28+n3(p*4.3)*.17;}
float vein(vec3 p){float a=abs(n3(p)-.5),b=abs(n3(p*1.9+7.)-.5);return smoothstep(.06,.0,a)+.6*smoothstep(.05,.0,b);}`;
/** Living flesh: mottled, wet, with veins that light up on the heartbeat. `glow` = how much light is inside it. */
function flesh(color: number, glowColor: number, glow = 0.25, roughness = 0.42): MeshStandardMaterial {
  const m = tools.lite ? new MeshStandardMaterial({ color, roughness }) : new MeshPhysicalMaterial({ color, roughness, clearcoat: 0.7, clearcoatRoughness: 0.35 });
  m.onBeforeCompile = s => {
    s.uniforms['uT'] = uTime;
    s.uniforms['uG'] = { value: new Color(glowColor) };
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvP=(modelMatrix*vec4(position,1.)).xyz;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vP;uniform float uT;uniform vec3 uG;${NOISE}`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float f=fbm(vP*1.7);float vn=vein(vP*1.25);
        diffuseColor.rgb*=.45+1.15*f;
        diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*vec3(1.5,.7,.75),vn*.8);`,
      )
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor=clamp(roughnessFactor+.35*(f-.5),.12,1.);')
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        float bt=pow(.5+.5*sin(uT*2.6-length(vP.xz)*.35),6.);
        totalEmissiveRadiance+=uG*(vn*(.25+1.1*bt)*${glow.toFixed(2)}+${(glow * glow).toFixed(3)}*f*(.6+.4*bt));`,
      );
  };
  m.customProgramCacheKey = () => `flesh${glow}`;
  return m;
}

/** A soft round light, for lamps and everything that glows. */
let halo: Texture;
export const haloOf = (): Texture => halo;
function haloTexture(): Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!,
    q = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  q.addColorStop(0, 'rgba(255,255,255,.9)');
  q.addColorStop(0.25, 'rgba(255,255,255,.35)');
  q.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = q;
  g.fillRect(0, 0, 64, 64);
  return new CanvasTexture(c);
}
export function glow(g: Object3D, color: number, size: number, x: number, y: number, z: number, opacity = 0.6): Sprite {
  const s = new Sprite(new SpriteMaterial({ map: halo, color, blending: AdditiveBlending, depthWrite: false, transparent: true, opacity }));
  s.scale.setScalar(size);
  s.position.set(x, y, z);
  g.add(s);
  return s;
}

export const V = (x: number, y: number, z: number): Vector3 => new Vector3(x, y, z);
let seed = 5;
/** The same dice for the same thing, so a building looks the same every time. */
export const reseed = (n: number): void => {
  seed = n;
};
const R = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
export const rr = (a: number, b: number): number => a + R() * (b - a);
export function put(g: Object3D, geo: BufferGeometry, mat: Material, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0): Mesh {
  const m = new Mesh(geo, mat);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  m.castShadow = m.receiveShadow = !(mat instanceof MeshBasicMaterial);
  g.add(m);
  return m;
}
/** A box with a small bevel, whose texture keeps one size whatever the box. y = its foot. */
export function box(g: Object3D, mat: Material, w: number, h: number, d: number, x = 0, y = 0, z = 0, ry = 0, b = 0.05): Mesh {
  b = Math.min(b, h / 3, w / 3, d / 3);
  const s = new Shape();
  s.moveTo(-w / 2 + b, -d / 2 + b);
  s.lineTo(w / 2 - b, -d / 2 + b);
  s.lineTo(w / 2 - b, d / 2 - b);
  s.lineTo(-w / 2 + b, d / 2 - b);
  const e = new ExtrudeGeometry(s, { depth: h - 2 * b, bevelSize: b, bevelThickness: b, bevelSegments: 1 });
  e.translate(0, 0, b);
  e.rotateX(-Math.PI / 2);
  scaleUV(e, 0.35);
  return put(g, e, mat, x, y, z, 0, ry);
}
export function scaleUV(g: BufferGeometry, k: number): void {
  const u = g.getAttribute('uv') as BufferAttribute;
  for (let i = 0; i < u.count; i++) u.setXY(i, u.getX(i) * k, u.getY(i) * k);
}
/** Extruded polygon standing on the ground. */
export function slab(g: Object3D, mat: Material, pts: Pts, h: number, y = 0, b = 0.08): Mesh {
  const s = new Shape(pts.map(p => new Vector2(p[0], -p[1])));
  const e = new ExtrudeGeometry(s, { depth: h, bevelSize: b, bevelThickness: b, bevelSegments: 1 });
  e.rotateX(-Math.PI / 2);
  scaleUV(e, 0.35);
  return put(g, e, mat, 0, y, 0);
}
export const ngon = (n: number, r: number, o = 0): Pts =>
  Array.from({ length: n }, (_, i) => [Math.cos(o + (i * 2 * Math.PI) / n) * r, Math.sin(o + (i * 2 * Math.PI) / n) * r]);
export const cyl = (g: Object3D, mat: Material, r1: number, r2: number, h: number, x: number, y: number, z: number, n = 14, rx = 0, rz = 0): Mesh =>
  put(g, new CylinderGeometry(r1, r2, h, n), mat, x, y + (rx || rz ? 0 : h / 2), z, rx, 0, rz);
export const tube = (g: Object3D, mat: Material, pts: Vector3[], r: number, seg = 24): Mesh =>
  put(g, taper(new TubeGeometry(new CatmullRomCurve3(pts), seg, r, 7), seg, 7), mat);
/** Thin a tube towards its end: tentacles, ribs and horns. */
function taper(t: TubeGeometry, seg: number, rad: number, end = 0.12): TubeGeometry {
  const p = t.getAttribute('position'),
    c = new Vector3(),
    v = new Vector3();
  for (let i = 0; i <= seg; i++) {
    t.parameters.path.getPointAt(i / seg, c);
    const k = 1 - (1 - end) * Math.pow(i / seg, 1.5);
    for (let j = 0; j <= rad; j++) {
      const n = i * (rad + 1) + j;
      v.fromBufferAttribute(p, n).sub(c).multiplyScalar(k).add(c);
      p.setXYZ(n, v.x, v.y, v.z);
    }
  }
  t.computeVertexNormals();
  return t;
}
export const n3 = (x: number, y: number, z: number): number =>
  Math.sin(x * 1.7 + 1.3 * Math.sin(y * 1.9 + z)) * Math.cos(z * 1.6 + 1.1 * Math.sin(x * 1.4)) * 0.6 + Math.sin(y * 3.1 + x * 2.3) * Math.sin(z * 3.3) * 0.4;
/** A lump of flesh: a sphere pushed in and out by noise, flat underneath. */
export function lump(g: Object3D, mat: Material, r: number, x: number, y: number, z: number, sy = 1, amp = 0.16, det = 5): Mesh {
  det = Math.min(det, tools.lite ? 3 : 4);
  const e = mergeVertices(new IcosahedronGeometry(r, det * 2 + 1).deleteAttribute('uv').deleteAttribute('normal'));
  const p = e.getAttribute('position'),
    v = new Vector3(),
    o = rr(0, 50);
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const k = 1 + amp * n3((v.x / r) * 1.8 + o, (v.y / r) * 1.8, (v.z / r) * 1.8 + o);
    v.multiplyScalar(k);
    v.y *= sy;
    p.setXYZ(i, v.x, v.y, v.z);
  }
  e.computeVertexNormals();
  return put(g, e, mat, x, y, z);
}
export const horn = (g: Object3D, mat: Material, x: number, y: number, z: number, a: number, len: number, lean = 0.6, r = 0.16): Mesh => {
  const c = Math.cos(a),
    s = Math.sin(a);
  return tube(
    g,
    mat,
    [V(x, y, z), V(x + c * len * 0.45, y + len * 0.45, z + s * len * 0.45), V(x + c * len * (0.45 - lean * 0.5), y + len, z + s * len * (0.45 - lean * 0.5))],
    r,
    14,
  );
};
/** A straight bar between two points. */
export function bar(g: Object3D, mat: Material, a: Vector3, b: Vector3, r: number): Mesh {
  const d = b.clone().sub(a),
    m = put(g, new CylinderGeometry(r, r, d.length(), 7), mat);
  m.position.copy(a).addScaledVector(d, 0.5);
  m.quaternion.setFromUnitVectors(V(0, 1, 0), d.normalize());
  return m;
}
/** A thick neck. */
export function neck(g: Object3D, mat: Material, pts: Vector3[], r: number): Mesh {
  return put(g, taper(new TubeGeometry(new CatmullRomCurve3(pts), 24, r, 10), 24, 10, 0.75), mat);
}
/** A plate standing on edge: outline in x and y, thick along z (or facing along z). */
export function plate(g: Object3D, mat: Material, pts: Pts, d: number, z = 0, turn = false): Mesh {
  const e = new ExtrudeGeometry(new Shape(pts.map(p => new Vector2(p[0], p[1]))), { depth: d - 0.08, bevelSize: 0.04, bevelThickness: 0.04, bevelSegments: 1 });
  e.translate(0, 0, -d / 2 + 0.04);
  scaleUV(e, 0.4);
  if (turn) {
    e.rotateY(-Math.PI / 2);
    return put(g, e, mat, z, 0, 0);
  }
  return put(g, e, mat, 0, 0, z);
}

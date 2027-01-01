/**
 * scatter.ts: everything that stands or grows, drawn in crowds (one draw a model). `Props` stands the engine's own things
 * (trees, boulders, barrels) as scanned or grown models; `Growth` sows grass, ferns and stones over the ground tiles,
 * the same ones in the same place every time.
 */
import {
  BufferAttribute, BufferGeometry, Color, DoubleSide, DynamicDrawUsage, type Group, InstancedMesh, Matrix4, type Material, type Mesh, MeshStandardMaterial, type Object3D, Quaternion, Vector3,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { Ground } from '../td/td-art';
import { build } from './buildings';
import { masonry } from './mason';
import { seeThrough } from './see-through';
import { type FrameIn, type ThingIn, TILE_M, U } from './frame';

const ROOT = 'assets/realms3d/';
const loader = new GLTFLoader();
const UP = new Vector3(0, 1, 0);
export const WIND = { value: 0 };

/** A number 0–1 that belongs to a place. */
export function hash(x: number, y: number, s = 0): number { const v = Math.sin(x * 127.1 + y * 311.7 + s * 74.7) * 43758.5453; return v - Math.floor(v); }

/** Leaves and grass lean in the wind, the more the higher they are. */
function sway(mat: MeshStandardMaterial, k: number): void {
  mat.onBeforeCompile = s => {
    s.uniforms['wind'] = WIND;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float wind;')
      .replace('#include <project_vertex>', `
        #ifdef USE_INSTANCING
          vec3 root = instanceMatrix[3].xyz;
        #else
          vec3 root = vec3(0.0);
        #endif
        float gust = sin(wind * 1.3 + root.x * 0.35 + root.z * 0.27) + 0.45 * sin(wind * 3.1 + root.x * 1.7 + position.y);
        transformed.x += gust * ${k.toFixed(4)} * position.y; transformed.z += gust * ${(k * 0.6).toFixed(4)} * position.y;
        #include <project_vertex>`);
  };
}

/** One model in many places. */
export class Crowd {
  private parts: { mesh: InstancedMesh; local: Matrix4 }[] = [];
  private cap = 0;
  private places: Matrix4[] = [];
  private src: { geo: BufferGeometry; mat: Material; local: Matrix4; leaf: boolean }[] | null = null;
  constructor(private readonly stage: Group, name: string, private readonly opts: { shadow: boolean; tint?: string; cut?: number }, geo?: BufferGeometry) {
    if (geo) { void masonry().then(mat => { this.src = [{ geo, mat, local: new Matrix4(), leaf: false }]; this.put(this.places); }); return; }
    void loader.loadAsync(`${ROOT}${name}.glb`).then(g => {
      g.scene.updateMatrixWorld(true);
      this.src = [];
      g.scene.traverse((o: Object3D) => {
        const m = o as Mesh;
        if (!m.isMesh) return;
        const mat = m.material as MeshStandardMaterial, leaf = mat.name === 'leaf' || mat.transparent || mat.alphaTest > 0;
        if (leaf) { mat.transparent = false; mat.alphaTest = opts.cut ?? 0.4; mat.side = DoubleSide; mat.depthWrite = true; sway(mat, mat.name === 'leaf' ? 0.006 : 0.03); }
        if (opts.tint) mat.color.multiply(new Color(opts.tint));
        if (name.startsWith('rock_')) { mat.color.multiplyScalar(1.6); mat.roughness = 1; mat.roughnessMap = null; mat.metalness = 0; mat.metalnessMap = null; }
        mat.envMapIntensity = 0.35;
        if (name.startsWith('rock_')) seeThrough(mat, 'rock');
        if (name.startsWith('tree_')) { seeThrough(mat, mat.name); if (leaf) mat.color.multiplyScalar(2.1); else mat.color.multiplyScalar(1.5); }
        this.src!.push({ geo: m.geometry, mat, local: m.matrixWorld.clone(), leaf });
      });
      this.put(this.places);
    });
  }
  put(places: Matrix4[]): void {
    this.places = places;
    if (!this.src) return;
    if (places.length > this.cap) {
      this.cap = Math.ceil(places.length * 1.4) + 4;
      for (const p of this.parts) { this.stage.remove(p.mesh); p.mesh.dispose(); }
      this.parts = this.src.map(s => {
        const mesh = new InstancedMesh(s.geo, s.mat, this.cap);
        mesh.instanceMatrix.setUsage(DynamicDrawUsage);
        mesh.castShadow = this.opts.shadow; mesh.receiveShadow = true; mesh.frustumCulled = false;
        this.stage.add(mesh);
        return { mesh, local: s.local };
      });
    }
    for (const p of this.parts) {
      places.forEach((m, i) => p.mesh.setMatrixAt(i, tmp.multiplyMatrices(m, p.local)));
      p.mesh.count = places.length;
      p.mesh.instanceMatrix.needsUpdate = true;
    }
  }
}
const tmp = new Matrix4();
export const place = (x: number, y: number, z: number, turn: number, s: number, sy = s): Matrix4 =>
  new Matrix4().compose(new Vector3(x, y, z), new Quaternion().setFromAxisAngle(UP, turn), new Vector3(s, sy, s));

/** A model that plays one of the engine's things: sizes from … to, sunk a little into the ground. */
interface Part { model: string; size: readonly [number, number]; sink?: number; tint?: string }
const T = (model: string, a = 0.85, b = 1.15, sink = 0, tint?: string): Part => ({ model, size: [a, b], sink, tint });
const R = (model: string, a: number, b: number, sink: number, tint = '#7e8da2'): Part => T(model, a, b, sink, tint);
/** The engine's sprite key → the models that can play it. */
const CAST: readonly [RegExp, readonly Part[]][] = [
  [/^(low-|flat-)?tree:pine|^giant/, [T('tree_pine_a', 0.8, 1.1), T('tree_pine_b', 0.9, 1.2)]],
  [/tree:(oak|fruit)|^hd-tree|^jungle/, [T('tree_dead_a'), T('tree_oak_a', 0.8, 1.05), T('tree_dead_b'), T('tree_oak_b', 0.75, 1)]],
  [/^swamp-tree|^storm-oak|^dark-post/, [T('tree_dead_a'), T('tree_dead_b')]],
  [/^boulder/, [R('rock_b', 0.38, 0.6, 0.12), R('rock_c', 0.45, 0.7, 0.1), R('rock_d', 0.45, 0.7, 0.12), R('rock_e', 0.38, 0.6, 0.1)]],
  [/^ore-seam/, [R('rock_d', 0.5, 0.6, 0.1, '#b08a78')]],
  [/^bush|^thorn-hedge|^reeds/, [T('shrub_a', 0.55, 0.8, 0.03), T('shrub_b', 0.6, 0.85, 0.03), T('shrub_d', 0.7, 0.95, 0.03)]],
  [/^fern|^flowerbed|^gloomcap/, [T('fern_a', 0.9, 1.3), T('fern_b', 0.8, 1.1)]],
  [/^(split-)?stump/, [T('stump', 0.6, 0.8, 0.02)]],
  [/^hearth/, [T('firepit', 0.9, 0.9)]],
  [/^barrel/, [T('barrel', 1, 1.05)]], [/^crate/, [T('crate', 0.8, 0.85)]], [/^chest/, [T('chest', 1, 1)]],
];

export class Props {
  private readonly crowds = new Map<string, Crowd>();
  private sig = '';
  constructor(private readonly stage: Group) {}
  /** Stand these things up. Cheap when nothing came or went. */
  show(things: readonly ThingIn[]): void {
    let sig = '';
    for (const t of things) sig += `${t.key}@${t.x},${t.y};`;
    if (sig === this.sig) return;
    this.sig = sig;
    const by = new Map<string, Matrix4[]>();
    for (const t of things) {
      const parts = CAST.find(([re]) => re.test(t.key))?.[1];
      if (!parts) {
        if (!this.built(t.key)) continue;
        const k = `=${t.key}`, list = by.get(k) ?? [];
        by.set(k, list);
        list.push(place(t.x * U, 0, t.y * U, 0, 1));
        continue;
      }
      const h = hash(t.x, t.y), p = parts[Math.floor(h * parts.length)], s = p.size[0] + (p.size[1] - p.size[0]) * hash(t.x, t.y, 1);
      const k = `${p.model}|${p.tint ?? ''}`, list = by.get(k) ?? [];
      by.set(k, list);
      list.push(place(t.x * U, -(p.sink ?? 0), (t.y - 6) * U, hash(t.x, t.y, 2) * 6.283, s));
    }
    for (const [k, list] of by) this.crowd(k).put(list);
    for (const [k, c] of this.crowds) if (!by.has(k)) c.put([]);
  }
  private readonly shapes = new Map<string, BufferGeometry | null>();
  /** Is there a model for it? */
  has(key: string): boolean { return !!key && (CAST.some(([re]) => re.test(key)) || !!this.built(key)); }
  private built(key: string): BufferGeometry | null {
    let g = this.shapes.get(key);
    if (g === undefined) this.shapes.set(key, g = build(key));
    return g;
  }
  private crowd(k: string): Crowd {
    let c = this.crowds.get(k);
    if (!c && k.startsWith('=')) this.crowds.set(k, c = new Crowd(this.stage, k, { shadow: true }, this.built(k.slice(1))!));
    if (!c) { const [model, tint] = k.split('|'); this.crowds.set(k, c = new Crowd(this.stage, model, { shadow: true, tint: tint || undefined })); }
    return c;
  }
}

/** A tuft: `n` bent blades of three triangles, dark at the root. */
function tuft(n: number, seed: number): BufferGeometry {
  const pos: number[] = [], nor: number[] = [], col: number[] = [], idx: number[] = [];
  for (let b = 0; b < n; b++) {
    const a = hash(b, seed) * 6.283, d = Math.sqrt(hash(b, seed, 1)) * 0.21, h = 0.1 + hash(b, seed, 2) * 0.14, w = 0.008 + hash(b, seed, 3) * 0.008, lean = 0.02 + hash(b, seed, 4) * 0.11, t = hash(b, seed, 5) * 6.283;
    const x = Math.cos(a) * d, z = Math.sin(a) * d, sx = Math.cos(t) * w, sz = Math.sin(t) * w, lx = -Math.sin(t) * lean, lz = Math.cos(t) * lean, i = pos.length / 3;
    pos.push(x - sx, 0, z - sz, x + sx, 0, z + sz, x - sx * 0.75 + lx * 0.4, h * 0.6, z - sz * 0.75 + lz * 0.4, x + sx * 0.75 + lx * 0.4, h * 0.6, z + sz * 0.75 + lz * 0.4, x + lx, h, z + lz);
    const dry = hash(b, seed, 6), tone = 0.75 + hash(b, seed, 7) * 0.5;
    for (const k of [0.22, 0.22, 0.75, 0.75, 1.15]) { col.push((0.07 + 0.13 * dry * dry) * k * tone, (0.155 + 0.03 * dry) * k * tone, (0.035 + 0.025 * dry) * k * tone); nor.push(sx * 8, 1, sz * 8); }
    idx.push(i, i + 1, i + 2, i + 1, i + 3, i + 2, i + 2, i + 3, i + 4);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3));
  g.setAttribute('color', new BufferAttribute(new Float32Array(col), 3));
  g.setIndex(idx);
  return g;
}

const GRASSY: ReadonlySet<Ground> = new Set<Ground>(['grass', 'flowers', 'moss']);
/** Tufts to a tile of grass. */
const TUFTS = 9;
export class Growth {
  private readonly grass: InstancedMesh[];
  private readonly small: Record<string, Crowd>;
  private at = '';
  constructor(stage: Group, private readonly cap = 12000) {
    const mat = new MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: DoubleSide, envMapIntensity: 0.2 });
    sway(mat, 0.12);
    // Lit like the ground it stands on, whichever side of a blade is seen.
    const wind = mat.onBeforeCompile;
    mat.onBeforeCompile = (s, r) => { wind(s, r); s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;'); };
    this.grass = [0, 1, 2].map(i => {
      const m = new InstancedMesh(tuft(16, i + 1), mat, Math.ceil(cap / 3));
      m.instanceMatrix.setUsage(DynamicDrawUsage);
      m.receiveShadow = true; m.frustumCulled = false; m.count = 0;
      stage.add(m);
      return m;
    });
    const few = (name: string, shadow = false, tint?: string) => new Crowd(stage, name, { shadow, tint, cut: 0.35 });
    this.small = { fern_a: few('fern_a', true, '#9a9a88'), rock_f: few('rock_f', true, '#7e8da2'), rock_g: few('rock_g', true, '#7e8da2'), branches: few('branches', true), straw_a: few('straw_a', false, '#b8a680'), straw_b: few('straw_b', false, '#b8a680') };
  }
  /** Sow the tiles in view (and a margin), again only when the view has moved a few tiles. */
  sow(f: FrameIn, x: number, z: number, half: number): void {
    const c0 = Math.floor(x / TILE_M / 4) * 4, r0 = Math.floor(z / TILE_M / 4) * 4, at = `${f.level}:${c0},${r0}`;
    if (at === this.at) return;
    this.at = at;
    const n = Math.ceil(half / TILE_M) + 4, lists: Matrix4[][] = [[], [], []], small: Record<string, Matrix4[]> = Object.fromEntries(Object.keys(this.small).map(k => [k, []]));
    let sown = 0;
    for (let r = r0 - n; r <= r0 + n; r++) for (let c = c0 - n; c <= c0 + n; c++) {
      // Only what the slanted view can see: its corners are far off along the tiles.
      if (Math.abs((c - c0) - (r - r0)) > n * 1.25 || Math.abs((c - c0) + (r - r0)) > n * 1.25) continue;
      const g = f.ground(c, r), green = GRASSY.has(g);
      if (!green && g !== 'dirt') continue;
      const patch = 0.5 + 0.5 * Math.sin(c * 0.31 + 1.7 * Math.sin(r * 0.23)) * Math.sin(r * 0.37 + 1.3 * Math.sin(c * 0.19));
      const many = green ? Math.round(TUFTS * (0.45 + 0.75 * patch)) : hash(c, r, 40) < 0.25 ? 1 : 0;
      for (let i = 0; i < many && sown < this.cap - 3; i++, sown++) {
        const px = (c + hash(c, r, 10 + i)) * TILE_M, pz = (r + hash(c, r, 30 + i)) * TILE_M, s = 0.65 + hash(c, r, 50 + i) * 0.7;
        lists[sown % 3].push(place(px, 0, pz, hash(c, r, 70 + i) * 6.283, s, s * (0.7 + 0.6 * patch)));
      }
      const roll = hash(c, r, 90), put = (k: string, s: number, y = 0) => small[k].push(place((c + hash(c, r, 91)) * TILE_M, y, (r + hash(c, r, 92)) * TILE_M, hash(c, r, 93) * 6.283, s));
      if (roll < 0.035) put(roll < 0.018 ? 'rock_f' : 'rock_g', 0.25 + hash(c, r, 94) * 0.35, -0.05);
      else if (roll < 0.055) put('branches', 0.7 + hash(c, r, 94) * 0.5, -0.02);
      else if (green && roll < 0.1) put('fern_a', 0.8 + hash(c, r, 94) * 0.5);
      else if (green && roll < 0.26) put(roll < 0.18 ? 'straw_a' : 'straw_b', 1 + hash(c, r, 94) * 0.7);
    }
    this.grass.forEach((m, k) => { lists[k].forEach((p, i) => m.setMatrixAt(i, p)); m.count = lists[k].length; m.instanceMatrix.needsUpdate = true; });
    for (const [k, c] of Object.entries(this.small)) c.put(small[k]);
  }
}

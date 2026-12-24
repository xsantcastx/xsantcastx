/**
 * gore.ts — what a fight leaves behind: wet blood, scorched ground and the chunks that fly. Two draw calls in all.
 *
 * Marks lie in one instanced mesh over one atlas (assets/warfare/fx/gore.webp and its normals), a ring of MARKS
 * places: the newest takes the oldest's, so a long fight stays painted on the street and costs the same.
 */
import {
  Color, DynamicDrawUsage, IcosahedronGeometry, InstancedBufferAttribute, InstancedMesh, Matrix4, MeshStandardMaterial, PlaneGeometry, Quaternion,
  type Scene, SRGBColorSpace, TextureLoader, Vector2, Vector3,
} from 'three';

/** Cells of gore.webp, in the order scripts/warfare-fx/build.py packs them. Spatter flies along +x. */
export const Mark = { pool: 0, splash: 1, spatter: 2, jet: 3, burst: 4, drag: 5, scorch: 6, crater: 7 } as const;

const MARKS = 260, CHUNKS = 90;
const UP = new Vector3(0, 1, 0);

interface Spread { i: number; x: number; z: number; rot: number; from: number; to: number; age: number; over: number; wide: number }
interface Chunk { x: number; y: number; z: number; vx: number; vy: number; vz: number; size: number; age: number; rot: Quaternion; spin: Vector3; bled: boolean }

export class Gore {
  private readonly marks: InstancedMesh;
  private readonly cells: InstancedBufferAttribute;
  private readonly chunks: InstancedMesh;
  private readonly bits: Chunk[] = [];
  private spreading: Spread[] = [];
  private head = 0;
  private readonly m = new Matrix4();
  private readonly q = new Quaternion();
  private readonly turn = new Quaternion();
  private readonly at = new Vector3();
  private readonly scale = new Vector3();
  private readonly color = new Color();

  constructor(scene: Scene) {
    const load = new TextureLoader(), map = load.load('assets/warfare/fx/gore.webp'), normalMap = load.load('assets/warfare/fx/gore_n.webp');
    map.colorSpace = SRGBColorSpace;
    map.anisotropy = normalMap.anisotropy = 4;
    const geo = new PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.cells = new InstancedBufferAttribute(new Float32Array(MARKS), 1).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
    geo.setAttribute('cell', this.cells);
    // Low roughness over real normals: the torch and the fires glint in it.
    const mat = new MeshStandardMaterial({ map, normalMap, normalScale: new Vector2(0.4, 0.4), roughness: 0.55, metalness: 0, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 });
    mat.onBeforeCompile = s => {
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float cell;')
        .replace('#include <uv_vertex>', `#include <uv_vertex>
          vec2 cellAt = (uv + vec2(mod(cell, 4.0), 1.0 - floor(cell / 4.0))) * vec2(0.25, 0.5);
          vMapUv = cellAt; vNormalMapUv = cellAt;`);
    };
    this.marks = new InstancedMesh(geo, mat, MARKS);
    this.marks.instanceMatrix.setUsage(DynamicDrawUsage);
    this.marks.receiveShadow = true;
    this.marks.renderOrder = 1;
    this.marks.setColorAt(0, this.color.set(0xffffff));
    // Meat: a few faces, dark and wet.
    this.chunks = new InstancedMesh(new IcosahedronGeometry(1, 0), new MeshStandardMaterial({ color: 0xffffff, roughness: 0.75, flatShading: true }), CHUNKS);
    this.chunks.instanceMatrix.setUsage(DynamicDrawUsage);
    this.chunks.castShadow = true;
    this.chunks.setColorAt(0, this.color.set(0x3a0806));
    for (const mesh of [this.marks, this.chunks]) { mesh.count = 0; mesh.frustumCulled = false; scene.add(mesh); }
  }

  /** A mark on the ground (tiles), `rot` = the sim angle it points along. `grow` seconds: it spreads to its size, as a pool does. */
  mark(cell: number, x: number, z: number, size: number, rot: number, o: { grow?: number; wide?: number; tint?: number } = {}): void {
    const i = this.head;
    this.head = (this.head + 1) % MARKS;
    this.marks.count = Math.max(this.marks.count, i + 1);
    this.spreading = this.spreading.filter(s => s.i !== i);
    this.cells.setX(i, cell);
    this.cells.needsUpdate = true;
    this.marks.setColorAt(i, this.color.set(o.tint ?? 0xffffff));
    this.marks.instanceColor!.needsUpdate = true;
    const s = { i, x, z, rot, from: o.grow ? size * 0.25 : size, to: size, age: 0, over: o.grow ?? 0, wide: o.wide ?? 1 };
    if (o.grow) this.spreading.push(s);
    this.lay(s, s.from);
  }

  private lay(s: Spread, size: number): void {
    this.q.setFromAxisAngle(UP, -s.rot);
    // Each a hair over the last, so overlapping pools never flicker.
    this.m.compose(this.at.set(s.x, 0.014 + (s.i % 40) * 0.0004, s.z), this.q, this.scale.set(size, 1, size * s.wide));
    this.marks.setMatrixAt(s.i, this.m);
    this.marks.instanceMatrix.needsUpdate = true;
  }

  /** `n` chunks thrown from (x, z), away along (dx, dz) by `push`. */
  gib(x: number, z: number, n: number, push: number, dx = 0, dz = 0, color = 0x4a0c08, size = 1): void {
    for (let k = 0; k < n; k++) {
      if (this.bits.length >= CHUNKS) this.bits.shift();
      const a = Math.random() * 6.283, v = push * (0.3 + Math.random() * 0.8);
      this.bits.push({
        x, y: 0.4 + Math.random() * 0.7, z, vx: Math.cos(a) * v + dx * push, vy: 1.8 + Math.random() * push, vz: Math.sin(a) * v + dz * push,
        size: (0.025 + Math.random() ** 2 * 0.05) * size, age: 0, rot: new Quaternion().random(), spin: new Vector3().randomDirection().multiplyScalar(6 + Math.random() * 10), bled: false,
      });
    }
    this.bits.forEach((_, i) => { if (i >= this.bits.length - n) this.chunks.setColorAt(i, this.color.set(color).multiplyScalar(0.6 + Math.random() * 0.9)); });
    this.chunks.instanceColor!.needsUpdate = true;
  }

  clear(): void {
    this.marks.count = 0; this.head = 0; this.spreading = []; this.bits.length = 0; this.chunks.count = 0;
  }

  update(dt: number): void {
    for (const s of this.spreading) {
      s.age += dt;
      const k = Math.min(1, s.age / s.over);
      this.lay(s, s.from + (s.to - s.from) * (1 - (1 - k) ** 3));
    }
    this.spreading = this.spreading.filter(s => s.age < s.over);
    if (!this.bits.length && !this.chunks.count) return;
    for (let i = this.bits.length - 1; i >= 0; i--) if (this.bits[i].age > 14) this.bits.splice(i, 1);
    this.bits.forEach((b, i) => {
      b.age += dt;
      const still = b.y <= b.size && Math.abs(b.vy) < 0.4;
      if (!still) {
        b.vy -= 11 * dt; b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
        const w = b.spin.length() * dt;
        b.rot.premultiply(this.turn.setFromAxisAngle(this.at.copy(b.spin).normalize(), w));
        if (b.y < b.size && b.vy < 0) {
          b.y = b.size; b.vy *= -0.28; b.vx *= 0.45; b.vz *= 0.45; b.spin.multiplyScalar(0.4);
          if (!b.bled) { b.bled = true; if (Math.random() < 0.5) this.mark(Mark.spatter, b.x, b.z, 0.35 + b.size * 4, Math.atan2(b.vz, b.vx)); }
        }
      }
      const sink = Math.max(0, b.age - 12.5) * 0.08;
      this.m.compose(this.at.set(b.x, b.y - sink, b.z), b.rot, this.scale.set(b.size * 1.5, b.size * 0.8, b.size));
      this.chunks.setMatrixAt(i, this.m);
    });
    this.chunks.count = this.bits.length;
    this.chunks.instanceMatrix.needsUpdate = true;
  }
}

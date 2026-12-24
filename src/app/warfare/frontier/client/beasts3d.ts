/**
 * beasts3d.ts — the hive's own monsters, grown in code from the flesh and bone of its buildings (tools.ts). The brute
 * is a hunched pair of fists; the behemoth is a walking piece of the hive, its eggs caged in ribs on its back.
 *
 * A body is a list of tapering limbs. They are melted into one skin with no seams (`grow`), teeth, ribs and plates are
 * set into it, and all of it hangs on a small skeleton, so a figure is one mesh per material however many joints move.
 * Shapes are made once per kind; a copy only owns its bones.
 */
import {
  Bone, BufferAttribute, BufferGeometry, CatmullRomCurve3, Color, Float32BufferAttribute, Group, type Material, type Matrix4, Mesh, type MeshStandardMaterial, type Object3D,
  Skeleton, SkinnedMesh, Sphere, SphereGeometry, Uint16BufferAttribute, Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Figure, Pose } from './figures3d';
import { melt } from './parts';
import { F, glow, lump, M, n3, put, reseed, tools, tube, uTime, V } from './tools';

type Xyz = readonly [number, number, number];
/** A limb: the bone it follows, one end and how thick it is there, the other end, and its tint. */
type Limb = readonly [bone: string, a: Xyz, ra: number, b: Xyz, rb: number, tint?: Xyz];
interface Beast {
  tall: number;
  /** Each joint, where it sits at rest, and what it hangs from (parents first). */
  bones: Readonly<Record<string, readonly [parent: string, x: number, y: number, z: number]>>;
  /** Limbs in one list melt together; lists stay apart, as a jaw must from a skull. */
  flesh: readonly (readonly Limb[])[];
  /** Cut out of the first list: the inside of the mouth. */
  hole: readonly Limb[];
  /** Size of the grid the skin is found on, metres. */
  cell: number;
  /** Teeth, horns, plates, eggs and eyes, by the bone that carries them. */
  bits: Readonly<Record<string, (g: Group) => void>>;
  halo: readonly (readonly [bone: string, color: number, size: number, x: number, y: number, z: number, opacity: number])[];
}

const SIDES = [1, -1] as const;
/** The same limb on the left and the right; `~` in a bone's name becomes 1 or 0. */
const pair = (bone: string, a: Xyz, ra: number, b: Xyz, rb: number, tint?: Xyz): Limb[] =>
  SIDES.map(s => [bone.replace('~', s > 0 ? '1' : '0'), [a[0] * s, a[1], a[2]], ra, [b[0] * s, b[1], b[2]], rb, tint]);

// ── Skin ─────────────────────────────────────────────────────────────────────────────────────────────────────────
const MEAT: Xyz = [0.95, 0.72, 0.72], HIDE: Xyz = [0.4, 0.42, 0.46], PALE: Xyz = [1.5, 1.7, 1.45], GULLET: Xyz = [1.4, 0.3, 0.2];

/** How far a point is from a limb's surface; below zero is inside. */
function far(l: Limb, x: number, y: number, z: number): number {
  const a = l[1], b = l[3], dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
  const t = Math.min(1, Math.max(0, ((x - a[0]) * dx + (y - a[1]) * dy + (z - a[2]) * dz) / (dx * dx + dy * dy + dz * dz || 1)));
  const px = x - a[0] - dx * t, py = y - a[1] - dy * t, pz = z - a[2] - dz * t;
  return Math.sqrt(px * px + py * py + pz * pz) - l[2] - (l[4] - l[2]) * t;
}
/** The smaller of two distances, rounded where they meet, so limbs flow into each other. */
const soft = (a: number, b: number, k: number): number => { const h = Math.max(0, k - Math.abs(a - b)) / k; return Math.min(a, b) - h * h * k * 0.25; };

/** One skin around all the limbs: a grid finds the surface, then every point is pulled onto it exactly. */
function grow(limbs: readonly Limb[], hole: readonly Limb[], cell: number, names: readonly string[]): BufferGeometry {
  const k = cell * 1.9;
  const field = (x: number, y: number, z: number): number => {
    let d = 9;
    for (const l of limbs) d = soft(d, far(l, x, y, z), k);
    for (const l of hole) d = -soft(-d, far(l, x, y, z), k * 0.5);
    return d + cell * 0.22 * n3(x * 3.1 / (cell * 6), y * 3.1 / (cell * 6), z * 3.1 / (cell * 6));
  };
  const lo = [9, 9, 9], hi = [-9, -9, -9];
  for (const l of limbs) for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], l[1][i] - l[2], l[3][i] - l[4]); hi[i] = Math.max(hi[i], l[1][i] + l[2], l[3][i] + l[4]); }
  const [nx, ny, nz] = lo.map((v, i) => { lo[i] = v - cell * 1.5; return Math.ceil((hi[i] - lo[i]) / cell) + 3; });
  const at = (x: number, y: number, z: number): number => x + nx * (y + ny * z), d = new Float32Array(nx * ny * nz), who = new Int32Array(d.length).fill(-1);
  for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) d[at(x, y, z)] = field(lo[0] + x * cell, lo[1] + y * cell, lo[2] + z * cell);
  // One point in every cell the surface passes through, in the middle of where it crosses the edges.
  const pos: number[] = [], index: number[] = [], step = [1, nx, nx * ny];
  for (let z = 0; z < nz - 1; z++) for (let y = 0; y < ny - 1; y++) for (let x = 0; x < nx - 1; x++) {
    let n = 0, sx = 0, sy = 0, sz = 0;
    for (let c = 0; c < 8; c++) for (let e = 0; e < 3; e++) {
      if (c & (1 << e)) continue;
      const i = at(x + (c & 1), y + ((c >> 1) & 1), z + (c >> 2)), a = d[i], b = d[i + step[e]];
      if (a < 0 === b < 0) continue;
      const t = a / (a - b);
      sx += (c & 1) + (e === 0 ? t : 0); sy += ((c >> 1) & 1) + (e === 1 ? t : 0); sz += (c >> 2) + (e === 2 ? t : 0); n++;
    }
    if (!n) continue;
    who[at(x, y, z)] = pos.length / 3;
    pos.push(lo[0] + (x + sx / n) * cell, lo[1] + (y + sy / n) * cell, lo[2] + (z + sz / n) * cell);
  }
  // Four of those points around every edge that is crossed make a face.
  for (let z = 1; z < nz - 1; z++) for (let y = 1; y < ny - 1; y++) for (let x = 1; x < nx - 1; x++) for (let e = 0; e < 3; e++) {
    const i = at(x, y, z), u = step[(e + 1) % 3], v = step[(e + 2) % 3], into = d[i] < 0;
    if (into === d[i + step[e]] < 0) continue;
    const p = who[i - u - v], q = who[i - v], r = who[i], s = who[i - u];
    index.push(...(into ? [p, q, r, p, r, s] : [p, r, q, p, s, r]));
  }
  const count = pos.length / 3, normal = new Float32Array(pos.length), color = new Float32Array(pos.length), near = new Float32Array(limbs.length);
  const joint = new Uint16Array(count * 4), pull = new Float32Array(count * 4), sum = new Float32Array(names.length), e = cell * 0.35, g = new Vector3();
  for (let i = 0; i < count; i++) {
    let x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
    for (let turn = 0; turn < 3; turn++) {
      g.set(field(x + e, y, z) - field(x - e, y, z), field(x, y + e, z) - field(x, y - e, z), field(x, y, z + e) - field(x, y, z - e)).normalize();
      if (turn === 2) break;
      const f = Math.max(-cell, Math.min(cell, field(x, y, z))) * 0.8;
      x -= g.x * f; y -= g.y * f; z -= g.z * f;
    }
    pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
    g.toArray(normal, i * 3);
    // Creases are dark and the underside darker: painted on, so it reads from far above.
    const open = (h: number): number => Math.min(1, Math.max(0, field(x + g.x * h, y + g.y * h, z + g.z * h) / h));
    const shade = (0.12 + 0.88 * open(cell * 2.2) * open(cell * 5)) * (0.8 + 0.3 * g.y);
    let best = 9, all = 0, r = 0, gr = 0, b = 0;
    limbs.forEach((l, j) => { near[j] = far(l, x, y, z); best = Math.min(best, near[j]); });
    sum.fill(0);
    limbs.forEach((l, j) => {
      const w = Math.exp((best - near[j]) / (cell * 0.9)), c = l[5] ?? MEAT;
      sum[names.indexOf(l[0])] += w; all += w; r += w * c[0]; gr += w * c[1]; b += w * c[2];
    });
    r /= all; gr /= all; b /= all;
    const wet = hole.length ? Math.max(0, Math.min(1, 1 - Math.min(...hole.map(l => Math.abs(far(l, x, y, z)))) / (cell * 1.2))) : 0;
    color.set([shade * (r + (GULLET[0] - r) * wet), shade * (gr + (GULLET[1] - gr) * wet), shade * (b + (GULLET[2] - b) * wet)], i * 3);
    let total = 0;
    for (let s = 0; s < 4; s++) {
      let m = 0;
      for (let j = 1; j < sum.length; j++) if (sum[j] > sum[m]) m = j;
      joint[i * 4 + s] = m; pull[i * 4 + s] = sum[m]; total += sum[m]; sum[m] = 0;
    }
    for (let s = 0; s < 4; s++) pull[i * 4 + s] /= total;
  }
  const out = new BufferGeometry();
  out.setAttribute('position', new Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new BufferAttribute(normal, 3));
  out.setAttribute('uv', new BufferAttribute(new Float32Array(count * 2), 2));
  out.setAttribute('color', new BufferAttribute(color, 3));
  out.setAttribute('skinIndex', new BufferAttribute(joint, 4));
  out.setAttribute('skinWeight', new BufferAttribute(pull, 4));
  out.setIndex(index);
  return leather(out.toNonIndexed());
}
/** Lay the scanned ground's bumps over the skin, each face from the side it looks to: leather, for nothing. */
function leather(g: BufferGeometry): BufferGeometry {
  const p = g.getAttribute('position'), n = g.getAttribute('normal'), uv = g.getAttribute('uv');
  for (let i = 0; i < p.count; i += 3) {
    const sum = [0, 1, 2].map(a => Math.abs(n.getComponent(i, a) + n.getComponent(i + 1, a) + n.getComponent(i + 2, a))), a = sum.indexOf(Math.max(...sum));
    for (let j = i; j < i + 3; j++) uv.setXY(j, p.getComponent(j, a ? 0 : 2) * 0.42, p.getComponent(j, a === 1 ? 2 : 1) * 0.42);
  }
  return g;
}

// ── Bone, horn and plate ─────────────────────────────────────────────────────────────────────────────────────────
/**
 * A curved edge with a ridge down its middle: a scythe, a claw or a plate of armour. `flat` is the way its broad side
 * faces, `bow` how far the edges bend back from it, to lie over a limb (it is lifted clear by as much), and `saw` how deep the outer edge is notched.
 */
function blade(g: Object3D, mat: Material, pts: readonly Xyz[], wide: number, thick: number, flat: Xyz, seg = 10, bow = mat === F.chitin ? 0.5 : 0, saw = 0): Mesh {
  const path = new CatmullRomCurve3(pts.map(p => V(...p))), f = V(...flat).normalize(), ring: Vector3[][] = [], pos: number[] = [], uv: number[] = [], turn = path.getPointAt(0.5).x < 0 ? -1 : 1;
  for (let i = 0; i <= seg; i++) {
    const t = i / seg, c = path.getPointAt(t), along = path.getTangentAt(t), out = V(0, 0, 0).crossVectors(f, along).normalize().multiplyScalar(turn), up = V(0, 0, 0).crossVectors(out, along).normalize();
    const w = wide * Math.max(0.01, t < 0.4 ? 0.55 + 0.45 * Math.sin((t / 0.4) * 1.5708) : Math.cos(((t - 0.4) / 0.6) * 1.5708)), h = thick * Math.max(0.05, 1 - t);
    c.addScaledVector(up, -turn * wide * bow * 0.7);
    const edge = (k: number): Vector3 => c.clone().addScaledVector(out, w * k).addScaledVector(up, w * bow * turn);
    ring.push([edge(0.62 * (1 + saw * ((i % 3) / 2 - 0.5))), c.clone().addScaledVector(up, h), edge(-0.38), c.clone().addScaledVector(up, -h)]);
  }
  for (let i = 0; i < seg; i++) for (let j = 0; j < 4; j++) {
    const n = (j + 1) % 4;
    for (const [r, s] of [[i, j], [i, n], [i + 1, n], [i, j], [i + 1, n], [i + 1, j]]) { pos.push(...ring[r][s].toArray()); uv.push((r / seg) * (s % 2 ? 0.6 : 1), 0); }
  }
  // How far along is also how pale: the ridge stays dark, the edges shine.
  const e = new BufferGeometry();
  e.setAttribute('position', new Float32BufferAttribute(pos, 3));
  e.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  e.computeVertexNormals();
  // Smooth along its length, sharp at the ridge and the edges.
  const n = e.getAttribute('normal'), side = Array.from({ length: seg + 1 }, () => [0, 1, 2, 3].map(() => V(0, 0, 0))), v = V(0, 0, 0);
  const ends = [0, 0, 1, 0, 1, 1];
  for (const add of [true, false]) for (let i = 0; i < seg * 24; i++) {
    const s = side[Math.floor(i / 24) + ends[i % 6]][Math.floor((i % 24) / 6)];
    if (add) s.add(v.fromBufferAttribute(n, i)); else { v.copy(s).normalize(); n.setXYZ(i, v.x, v.y, v.z); }
  }
  return put(g, e, mat);
}
const spike = (g: Object3D, mat: Material, r: number, pts: readonly Xyz[], seg = 5): Mesh => tube(g, mat, pts.map(p => V(...p)), r, seg);
/** A slit of an eye, slanting down to the nose. */
const eye = (g: Object3D, r: number, x: number, y: number, z: number): void => { put(g, new SphereGeometry(r, 7, 5), M.warm, x, y, z, 0, 0, Math.sign(x) * 0.5).scale.set(1.5, 0.62, 0.8); };

// ── Putting one together ─────────────────────────────────────────────────────────────────────────────────────────
const own = new Map<Material, Material>();
/** The hive's material, painted by the point, with its veins fixed to the body: a building's stay where they are in the world. */
function hide(m: Material): Material {
  let c = own.get(m) as MeshStandardMaterial | undefined;
  if (!c) {
    c = (m as MeshStandardMaterial).clone();
    c.vertexColors = m !== M.warm;
    if (m === M.warm) c.color.set(0xff8a1c);
    else if (m !== F.sac) { c.normalMap = tools.bump.mud; c.normalScale.setScalar(m === F.meat ? 1.3 : 0.7); }
    if (m === F.chitin) c.roughness = 0.6;
    if (m !== M.bone && m !== M.warm) {
      c.onBeforeCompile = (s, gl) => { m.onBeforeCompile(s, gl); if (m !== F.sac) s.uniforms['uG'].value = new Color(m === F.meat ? 0x901206 : 0); s.vertexShader = s.vertexShader.replace('(modelMatrix*vec4(position,1.)).xyz', 'position'); };
      c.customProgramCacheKey = () => `beast ${m.customProgramCacheKey()}`;
    }
    own.set(m, c);
  }
  return c;
}
interface Made { skins: { geo: BufferGeometry; mat: Material }[]; names: string[]; inverse: Matrix4[]; ball: Sphere }

function skeleton(b: Beast): { root: Bone; all: Bone[]; by: Map<string, Bone> } {
  const by = new Map<string, Bone>(), root = new Bone();
  for (const [name, [parent, x, y, z]] of Object.entries(b.bones)) {
    const o = new Bone(), up = b.bones[parent];
    o.name = name;
    o.position.set(x - (up?.[1] ?? 0), y - (up?.[2] ?? 0), z - (up?.[3] ?? 0));
    (by.get(parent) ?? root).add(o);
    by.set(name, o);
  }
  return { root, all: [...by.values()], by };
}
function make(b: Beast): Made {
  const names = Object.keys(b.bones), piles = new Map<Material, BufferGeometry[]>(), cell = b.cell * (tools.lite ? 1.3 : 1);
  reseed(41);
  piles.set(F.meat, b.flesh.map((limbs, i) => grow(limbs, i ? [] : b.hole, cell, names)));
  for (const [bone, build] of Object.entries(b.bits)) {
    const g = new Group(), id = names.indexOf(bone);
    build(g);
    for (const o of melt(g).children) {
      if (!(o instanceof Mesh)) continue;
      const geo = o.geometry as BufferGeometry, mat = o.material as Material, n = geo.getAttribute('position').count, uv = geo.getAttribute('uv'), face = geo.getAttribute('normal'), spot = geo.getAttribute('position');
      const color = new Float32Array(n * 3), joint = new Uint16Array(n * 4), pull = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) {
        // Rooted in dark gum, pale at the point.
        const t = mat === M.bone ? Math.min(1, uv.getX(i) ** 1.2 * 1.25) : mat === F.sac ? 0.5 + 0.5 * face.getY(i) : 1;
        const old = 0.85 + 0.2 * n3(spot.getX(i) * 4, spot.getY(i) * 4, spot.getZ(i) * 4);
        if (mat === F.chitin) color.fill(0.45 + 0.7 * uv.getX(i) ** 2, i * 3, i * 3 + 3);
        else color.set([(0.28 + 0.87 * t) * old, (0.12 + 0.98 * t) * old, (0.09 + 0.93 * t) * old], i * 3);
        joint[i * 4] = id;
        pull[i * 4] = 1;
      }
      geo.setAttribute('color', new BufferAttribute(color, 3));
      geo.setAttribute('skinIndex', new Uint16BufferAttribute(joint, 4));
      geo.setAttribute('skinWeight', new BufferAttribute(pull, 4));
      if (!piles.has(mat)) piles.set(mat, []);
      piles.get(mat)!.push(leather(geo));
    }
  }
  const { root, all } = skeleton(b);
  root.updateMatrixWorld(true);
  return { skins: [...piles].map(([mat, list]) => ({ geo: mergeGeometries(list), mat: hide(mat) })), names, inverse: new Skeleton(all).boneInverses, ball: new Sphere(V(0, b.tall / 2, 0), b.tall * 1.2) };
}

const made = new Map<Beast, Made>();
/** A copy: its own bones, everybody's shape. `move` is handed the bones by name, once, and gives back what poses them. */
function beast(b: Beast, move: (at: (name: string) => Bone) => (t: Stance) => void): Figure {
  let m = made.get(b);
  if (!m) made.set(b, (m = make(b)));
  const o = new Group(), { root, all, by } = skeleton(b), bones = new Skeleton(all, m.inverse);
  let eyes: SkinnedMesh | undefined;
  o.add(root);
  for (const { geo, mat } of m.skins) {
    const s = new SkinnedMesh(geo, mat);
    s.castShadow = s.receiveShadow = mat !== own.get(M.warm);
    if (!s.castShadow) eyes = s;
    s.boundingSphere = m.ball;
    s.bind(bones, o.matrixWorld);
    o.add(s);
  }
  const halos = b.halo.map(([bone, color, size, x, y, z, opacity]) => { const at = b.bones[bone]; return glow(by.get(bone)!, color, size, x - at[1], y - at[2], z - at[3], opacity); });
  const step = move(n => by.get(n)!), t: Stance = { gait: Math.random() * 6, go: 0, breath: 0, hit: 0, look: 0, fall: 0 }, phase = Math.random() * 6;
  let dead = false, since = 0;
  return {
    o, tall: b.tall,
    pose(dt: number, p: Pose) {
      t.gait += p.moving * dt;
      t.go += (Math.min(1, dead ? 0 : p.moving) - t.go) * Math.min(1, dt * 8);
      t.breath = dead ? 0 : Math.sin(uTime.value * 1.7 + phase);
      // Down in a tenth of a second, then a slower heave back up.
      const a = p.shotAge, up = Math.max(0, 1 - (a - 0.1) / 0.4);
      t.hit = dead || a < 0 ? 0 : a < 0.1 ? a * 10 : up * up * (3 - 2 * up);
      t.look += (Math.max(-0.5, Math.min(0.5, dead ? 0 : p.aim)) - t.look) * Math.min(1, dt * 6);
      if (dead) {
        since += dt;
        // It drops, and the ground throws it back a little, once.
        t.fall = since < 0.7 ? (since / 0.7) ** 2 : 1 - 0.06 * Math.max(0, Math.sin(((since - 0.7) / 0.3) * Math.PI)) * (since < 1 ? 1 : 0);
        for (const h of halos) h.visible = t.fall < 0.6;
        if (eyes) eyes.visible = t.fall < 0.6;
      }
      step(t);
    },
    die() { dead = true; return true; },
  };
}
/** What a beast is doing: metres walked, how much it is walking, breathing (-1 to 1), striking, turned to, and fallen (0 to 1). */
interface Stance { gait: number; go: number; breath: number; hit: number; look: number; fall: number }

// ── The behemoth ─────────────────────────────────────────────────────────────────────────────────────────────────
const TEETH = [0, 1, 2, 3, 4, 5];
const BEHEMOTH: Beast = {
  tall: 6,
  cell: 0.17,
  bones: {
    body: ['', 0, 2.6, -0.5],
    eggs: ['body', 0, 3.9, -1.1],
    tail: ['body', 0, 2.6, -2.3],
    head: ['body', 0, 3.2, 0.9],
    jaw: ['head', 0, 2.5, 1],
    arm1: ['body', 1.4, 3.8, 0.3], fore1: ['arm1', 2.45, 4.9, 0.1],
    arm0: ['body', -1.4, 3.8, 0.3], fore0: ['arm0', -2.45, 4.9, 0.1],
    leg0: ['body', 1, 2.5, 0.5], shin0: ['leg0', 1.95, 1.8, 0.9],
    leg1: ['body', -1, 2.5, 0.5], shin1: ['leg1', -1.95, 1.8, 0.9],
    leg2: ['body', -1, 2.4, -1.7], shin2: ['leg2', -1.9, 1.75, -2],
    leg3: ['body', 1, 2.4, -1.7], shin3: ['leg3', 1.9, 1.75, -2],
  },
  flesh: [
    [
      ['body', [0, 2.7, -1.8], 0.92, [0, 3.15, -0.1], 1.15, HIDE],
      ['body', [0, 2, -1.3], 0.75, [0, 2.1, 0.5], 0.8, PALE],
      ...pair('body', [0.55, 3.55, 0.05], 0.72, [1.35, 3.8, 0.2], 0.6),
      ...pair('body', [0.5, 2.6, -1.6], 0.7, [1, 2.5, -1.7], 0.6),
      ...pair('body', [0.95, 2.9, 0.3], 0.34, [0.9, 2.5, -1.3], 0.3),
      ...pair('arm~', [1.45, 3.95, 0.2], 0.5, [2.3, 4.85, 0], 0.3),
      ...pair('arm~', [1.5, 3.5, 0.3], 0.36, [2.35, 4.6, 0.2], 0.22, HIDE),
      ...pair('fore~', [2.45, 4.9, 0], 0.4, [2.55, 4.4, 0.8], 0.42, HIDE),
      ...pair('fore~', [2.55, 4.4, 0.8], 0.4, [2.75, 3.9, 1.4], 0.27),
      ...[0, 1, 2, 3].flatMap((i): Limb[] => {
        const s = i === 0 || i === 3 ? 1 : -1, z = i < 2 ? 1 : -1, o = i < 2 ? 0.5 : -1.7;
        return [
          [`leg${i}`, [s, 2.5, o], 0.68, [s * 1.9, 1.85, o + z * 0.35], 0.42],
          [`leg${i}`, [s * 0.9, 2, o], 0.4, [s * 1.85, 1.6, o + z * 0.3], 0.3, PALE],
          [`shin${i}`, [s * 1.95, 1.85, o + z * 0.4], 0.44, [s * 2, 1.1, o + z * 0.3], 0.38, HIDE],
          [`shin${i}`, [s * 2, 1.1, o + z * 0.35], 0.34, [s * 2.05, 0.4, o + z * 0.5], 0.27, HIDE],
          ...[-0.3, 0.3].map((a): Limb => [`shin${i}`, [s * 2.05 + a * 0.5, 0.28, o + z * 0.45], 0.3, [s * 2.12 + a, 0.2, o + z * 0.5 + 0.45], 0.2, HIDE]),
        ];
      }),
      ['head', [0, 3.35, 0.7], 0.82, [0, 3.5, 1.6], 0.62, HIDE],
      ['head', [0, 3.5, 1.7], 0.5, [0, 3.25, 2.55], 0.4, HIDE],
      ...pair('head', [0.7, 3.15, 1], 0.46, [0.5, 3.1, 2.4], 0.34),
      ...pair('head', [0.62, 3.95, 1], 0.3, [0.42, 3.72, 2.25], 0.24, HIDE),
      ['tail', [0, 2.6, -2.3], 0.62, [0, 1.8, -3.7], 0.24, HIDE],
    ],
    [
      ...pair('jaw', [0.92, 2.4, 0.9], 0.34, [0.74, 1.8, 2.6], 0.34),
      ['jaw', [-0.55, 1.78, 2.8], 0.42, [0.55, 1.78, 2.8], 0.42],
      ['jaw', [0, 2, 1], 0.4, [0, 1.7, 2.4], 0.34, GULLET],
    ],
  ],
  hole: [['head', [0, 2.6, 1], 0.62, [0, 2.6, 2.9], 0.72]],
  bits: {
    head(g) {
      for (const s of SIDES) {
        for (const i of TEETH) { const x = s * (0.8 - i * i * 0.024), z = 1.15 + i * 0.27, l = 0.45 + 0.45 * (i % 2); spike(g, M.bone, 0.12, [[x, 3.05, z], [x * 1.08, 3.05 - l * 0.6, z + 0.14], [x * 0.95, 3.05 - l, z + 0.06]]); }
        eye(g, 0.17, s * 0.44, 3.62, 2.44); eye(g, 0.1, s * 0.78, 3.45, 2.12); eye(g, 0.08, s * 0.88, 3.5, 1.75);
        // Heavy brows, and a crown swept back off them.
        blade(g, F.chitin, [[s * 0.12, 3.72, 2.75], [s * 0.6, 3.98, 2.2], [s * 1.15, 4.3, 1.3]], 0.6, 0.16, [-s * 0.1, 1, 0.45], 7);
        spike(g, M.bone, 0.24, [[s * 0.4, 3.95, 1.3], [s * 0.85, 4.75, 1.2], [s * 0.95, 5.55, 0.5]], 8);
        spike(g, M.bone, 0.2, [[s * 0.8, 3.7, 1.2], [s * 1.45, 4, 1.4], [s * 1.75, 4.6, 1.1]], 8);
      }
      blade(g, F.chitin, [[0, 3.55, 2.85], [0, 4.15, 1.9], [0, 4.5, 0.6]], 0.75, 0.2, [0, 1, 0.4], 7);
      spike(g, M.bone, 0.2, [[0, 3.6, 2.4], [0, 4.1, 2.75], [0, 4.7, 2.6]], 7);
      lump(g, F.sac, 0.5, 0, 2.75, 0.95, 0.9, 0.1, 1);
    },
    jaw(g) {
      for (const s of SIDES) {
        for (const i of TEETH) { const x = s * (0.92 - i * i * 0.01), z = 1.2 + i * 0.27, y = 2.45 - i * 0.09, l = 0.45 + 0.3 * (i % 2); spike(g, M.bone, 0.12, [[x, y, z], [x * 1.12, y + l * 0.6, z + 0.1], [x, y + l, z + 0.05]]); }
        spike(g, M.bone, 0.23, [[s * 0.72, 1.9, 2.58], [s * 0.98, 2.7, 2.85], [s * 0.74, 3.65, 2.95]], 8);
        spike(g, M.bone, 0.13, [[s * 0.25, 1.9, 2.6], [s * 0.28, 2.4, 2.75], [s * 0.2, 2.9, 2.8]]);
      }
    },
    body(g) {
      // The rib crest: a cage over the eggs, open to the sky.
      [0, 1, 2, 3, 4].forEach(i => {
        const z = 0.05 - i * 0.55, h = 5.85 - i * 0.26, w = 1.6 - i * 0.1;
        for (const s of SIDES) spike(g, M.bone, 0.24, [[s * 0.85, 3.3 - i * 0.12, z], [s * w, 4.4 - i * 0.12, z - 0.15], [s * w * 0.8, h - 0.5, z - 0.5], [s * 0.22, h, z - 0.95]], 12);
      });
      // Armour down each flank, one plate over the next.
      for (const s of SIDES) for (const i of [0, 1, 2]) blade(g, F.chitin, [[s * 0.9, 3.9 - i * 0.2, -0.35 - i * 0.7], [s * 1.45, 3.45 - i * 0.2, -0.45 - i * 0.7], [s * 1.75, 2.7 - i * 0.2, -0.75 - i * 0.7]], 0.95, 0.16, [s, 0.7, -0.1], 6);
    },
    eggs(g) {
      for (const [x, y, z, r] of [[0, 4.35, -0.75, 0.72], [0.55, 4, -1.4, 0.55], [-0.6, 3.95, -1.3, 0.58], [0, 3.85, -2.05, 0.52], [0.75, 4, -0.4, 0.42], [-0.8, 4, -0.5, 0.4]]) lump(g, F.sac, r, x, y, z, 1.15, 0.06, 1);
    },
    tail(g) {
      blade(g, M.bone, [[0, 1.95, -3.4], [0, 1.6, -4.2], [0, 2.3, -5]], 0.7, 0.14, [1, 0, 0]);
      for (const i of [0, 1]) blade(g, F.chitin, [[0, 3.2 - i * 0.45, -2.2 - i * 0.6], [0, 2.95 - i * 0.45, -2.9 - i * 0.6], [0, 2.95 - i * 0.45, -3.4 - i * 0.6]], 0.8 - i * 0.2, 0.14, [0, 1, -0.4], 5);
    },
    ...Object.fromEntries(SIDES.flatMap(s => {
      const n = s > 0 ? 1 : 0;
      return [
        [`arm${n}`, (g: Group) => {
          blade(g, F.chitin, [[s * 0.75, 4.35, 0.35], [s * 1.6, 4.65, 0.4], [s * 2.35, 5.5, 0.1]], 1.15, 0.24, [-s * 0.5, 1, 0.5], 8);
          blade(g, F.chitin, [[s * 1.2, 4.1, 0.75], [s * 1.85, 4.25, 0.75], [s * 2.5, 4.75, 0.6]], 0.7, 0.18, [-s * 0.4, 0.5, 1], 6);
        }],
        // The scythe curves out and back in, so its broad side shows from above and in front.
        [`fore${n}`, (g: Group) => {
          blade(g, M.bone, [[s * 2.5, 4.5, 0.75], [s * 3.35, 3.7, 1.75], [s * 3.3, 2.2, 2.9], [s * 1.75, 0.75, 3.7]], 1.1, 0.32, [s * 0.35, 0.6, 1], 18, 0, 0.35);
          spike(g, F.chitin, 0.26, [[s * 2.45, 4.9, 0], [s * 2.65, 5.5, -0.3], [s * 2.55, 6, -0.9]], 7);
        }],
      ];
    })),
    ...Object.fromEntries([0, 1, 2, 3].flatMap(i => {
      const s = i === 0 || i === 3 ? 1 : -1, z = i < 2 ? 1 : -1, o = i < 2 ? 0.5 : -1.7;
      return [
        [`leg${i}`, (g: Group) => blade(g, F.chitin, [[s * 1.25, 3.2, o + z * 0.1], [s * 1.95, 2.7, o + z * 0.4], [s * 2.6, 2.75, o + z * 0.6]], 1.05, 0.2, [s * 0.6, 1, z * 0.4], 6)],
        [`shin${i}`, (g: Group) => {
          blade(g, F.chitin, [[s * 2.25, 2.15, o + z * 0.7], [s * 2.4, 1.4, o + z * 0.7], [s * 2.3, 0.6, o + z * 0.8]], 0.6, 0.14, [s * 0.7, 0.1, z], 5);
          for (const a of [-0.6, 0, 0.6]) { const x = s * 2.1 + a * 0.55, f = o + z * 0.5 + 0.4 - a * a * 0.3; spike(g, M.bone, 0.17, [[x, 0.25, f], [x + a * 0.25, 0.36, f + 0.35], [x + a * 0.45, 0.02, f + 0.75]]); }
        }],
      ];
    })),
  },
  halo: [['eggs', 0xff9a30, 4.6, 0, 4.4, -1, 0.5], ['jaw', 0xff5a18, 2, 0, 2.5, 1.8, 0.4], ['head', 0xff7a18, 1.7, 0, 3.65, 2.7, 0.45]],
};

/** The hive's giant. */
export const behemoth = (): Figure => beast(BEHEMOTH, at => {
  const body = at('body'), eggs = at('eggs'), tail = at('tail'), head = at('head'), jaw = at('jaw'), arms = SIDES.map(s => ({ s, arm: at(s > 0 ? 'arm1' : 'arm0'), fore: at(s > 0 ? 'fore1' : 'fore0') }));
  const legs = [0, 1, 2, 3].map(i => ({ s: i === 0 || i === 3 ? 1 : -1, off: i % 2 ? Math.PI : 0, leg: at(`leg${i}`), shin: at(`shin${i}`), y: at(`leg${i}`).position.y }));
  const high = body.position.y, deep = body.position.z;
  return t => {
    const w = t.gait * 1.9, f = t.fall, live = 1 - f;
    body.position.y = high + 0.05 * t.breath + 0.09 * t.go * Math.sin(w * 2) - 0.25 * t.hit - 1.35 * f;
    body.position.z = deep + 0.45 * t.hit;
    body.rotation.set(0.16 * t.hit + 0.04 * f, 0, 0.05 * t.go * Math.sin(w) + 0.16 * f);
    eggs.scale.setScalar(1 + 0.04 * t.breath * live - 0.3 * f);
    tail.rotation.set(-0.15 * t.hit, 0.22 * Math.sin(w + 1) * t.go + 0.1 * t.breath, 0);
    head.rotation.set(-0.05 * t.breath - 0.25 * t.hit + 0.1 * f, t.look, 0.25 * f);
    jaw.rotation.x = 0.06 * t.breath + 0.5 * t.hit + 0.25 * f;
    for (const { s, arm, fore } of arms) {
      arm.rotation.set(0.04 * t.breath + 0.1 * t.go * Math.sin(w + s) + 0.8 * t.hit + 0.5 * f, 0, s * (0.04 * t.breath - 0.95 * f));
      fore.rotation.set(-0.5 - 0.05 * t.breath - 0.55 * t.hit - 0.45 * f, -s * 0.5 * t.hit, s * 1.1 * f);
    }
    for (const { s, off, leg, shin, y } of legs) {
      const c = Math.sin(w + off), up = Math.max(0, Math.cos(w + off)) * t.go;
      // The body bends over planted feet: a leg takes back what the body did.
      leg.position.y = y + 0.4 * up - (body.position.y - high) * live;
      leg.rotation.set(-0.32 * c * t.go - body.rotation.x * live, 0, -body.rotation.z + s * 1.05 * f);
      shin.rotation.set(0.35 * up, 0, -s * 0.35 * f);
    }
  };
});

// ── The brute ────────────────────────────────────────────────────────────────────────────────────────────────────
const BRUTE: Beast = {
  tall: 3.4,
  cell: 0.135,
  bones: {
    body: ['', 0, 1.6, -0.2],
    head: ['body', 0, 2.1, 0.55],
    jaw: ['head', 0, 1.85, 0.6],
    arm1: ['body', 0.85, 2.45, 0.1], fore1: ['arm1', 1.5, 1.6, 0.15],
    arm0: ['body', -0.85, 2.45, 0.1], fore0: ['arm0', -1.5, 1.6, 0.15],
    leg0: ['body', 0.45, 1.3, -0.45], leg1: ['body', -0.45, 1.3, -0.45],
  },
  flesh: [
    [
      ['body', [0, 1.35, -0.45], 0.5, [0, 2.2, -0.05], 0.72, HIDE],
      ['body', [0, 1.5, 0], 0.45, [0, 1.8, 0.3], 0.5, PALE],
      ...pair('body', [0.4, 2.4, 0], 0.5, [0.85, 2.5, 0.1], 0.45),
      ...pair('arm~', [0.95, 2.45, 0.1], 0.44, [1.45, 1.7, 0.1], 0.27),
      ...pair('fore~', [1.5, 1.6, 0.15], 0.28, [1.48, 0.8, 0.45], 0.46, HIDE),
      ...pair('fore~', [1.46, 0.5, 0.6], 0.48, [1.4, 0.45, 0.78], 0.44, HIDE),
      ...pair('leg~', [0.45, 1.25, -0.45], 0.4, [0.62, 0.75, -0.2], 0.28),
      ...pair('leg~', [0.62, 0.7, -0.2], 0.27, [0.65, 0.2, -0.35], 0.2, HIDE),
      ...pair('leg~', [0.65, 0.18, -0.3], 0.2, [0.7, 0.15, 0], 0.17, HIDE),
      ['head', [0, 2.3, 0.45], 0.42, [0, 2.25, 0.95], 0.38, HIDE],
    ],
    [...pair('jaw', [0.4, 1.8, 0.6], 0.2, [0.3, 1.58, 1.2], 0.2), ['jaw', [0, 1.65, 0.65], 0.2, [0, 1.55, 1.15], 0.2, GULLET]],
  ],
  hole: [],
  bits: {
    head(g) {
      for (const s of SIDES) {
        for (const i of [0, 1, 2]) spike(g, M.bone, 0.06, [[s * (0.3 - i * 0.08), 2.05, 0.85 + i * 0.16], [s * (0.31 - i * 0.08), 1.9, 0.92 + i * 0.16], [s * (0.28 - i * 0.08), 1.75, 0.9 + i * 0.16]], 3);
        eye(g, 0.1, s * 0.2, 2.44, 1.25);
        spike(g, M.bone, 0.12, [[s * 0.3, 2.5, 0.7], [s * 0.7, 2.8, 0.75], [s * 0.75, 3.1, 1.05]], 6);
      }
    },
    jaw(g) { for (const s of SIDES) for (const [x, z, l] of [[0.32, 1.25, 0.65], [0.42, 0.95, 0.35], [0.11, 1.28, 0.3]]) spike(g, M.bone, 0.095, [[s * x, 1.68, z], [s * x * 1.15, 1.7 + l * 0.6, z + 0.08], [s * x, 1.7 + l, z + 0.03]], 4); },
    body(g) {
      lump(g, F.sac, 0.42, 0, 2.7, -0.55, 1, 0.08, 1);
      for (const s of SIDES) for (const i of [0, 1]) spike(g, M.bone, 0.11, [[s * 0.45, 2.55 - i * 0.35, -0.3 - i * 0.3], [s * 0.6, 3.1 - i * 0.35, -0.55 - i * 0.3], [s * 0.2, 3.4 - i * 0.4, -0.85 - i * 0.3]], 7);
    },
    ...Object.fromEntries(SIDES.flatMap(s => {
      const n = s > 0 ? 1 : 0;
      return [
        [`arm${n}`, (g: Group) => blade(g, F.chitin, [[s * 0.4, 2.72, 0.1], [s * 1, 2.82, 0.15], [s * 1.7, 2.35, 0.15]], 1, 0.2, [s * 0.3, 1, 0.2], 6)],
        [`fore${n}`, (g: Group) => { blade(g, F.chitin, [[s * 1.72, 0.35, 0.6], [s * 1.78, 1, 0.4], [s * 1.6, 1.9, 0]], 0.8, 0.16, [s, 0.1, 0.5], 6); for (const i of [0, 1, 2]) { const x = s * (1.2 + i * 0.24); spike(g, M.bone, 0.11, [[x, 0.55, 1], [x, 0.42, 1.3], [x * 0.97, 0.12, 1.4]], 4); } }],
      ];
    })),
  },
  halo: [['body', 0xff9a30, 1.7, 0, 2.75, -0.55, 0.5], ['head', 0xff7a18, 0.9, 0, 2.42, 1.35, 0.45]],
};

/** The hive's heavy fighter: it walks on its fists and hits with both. */
export const brute = (): Figure => beast(BRUTE, at => {
  const body = at('body'), head = at('head'), jaw = at('jaw'), arms = SIDES.map(s => ({ s, arm: at(s > 0 ? 'arm1' : 'arm0'), fore: at(s > 0 ? 'fore1' : 'fore0') })), legs = SIDES.map(s => ({ s, leg: at(s > 0 ? 'leg0' : 'leg1') }));
  const high = body.position.y;
  return t => {
    const w = t.gait * 2.6, f = t.fall, live = 1 - f;
    body.position.y = high + 0.03 * t.breath + 0.07 * t.go * Math.sin(w * 2) - 0.75 * f;
    body.rotation.set(0.05 * t.go + 0.3 * t.hit + 0.55 * f, 0.12 * t.go * Math.sin(w), 0.25 * f);
    head.rotation.set(-0.04 * t.breath - 0.3 * t.hit - 0.2 * f, t.look, 0);
    jaw.rotation.x = 0.05 * t.breath + 0.45 * t.hit + 0.3 * f;
    for (const { s, arm, fore } of arms) {
      arm.rotation.set(-0.45 * s * Math.sin(w) * t.go - 0.9 * t.hit - 1.1 * f, 0, s * (0.04 * t.breath + 0.35 * f));
      fore.rotation.set(-0.3 * Math.max(0, s * Math.cos(w)) * t.go - 0.2 * t.hit, -s * 0.5 * t.hit, 0);
    }
    for (const { s, leg } of legs) leg.rotation.set(0.5 * s * Math.sin(w) * t.go - body.rotation.x * live, 0, s * 0.3 * f);
  };
});

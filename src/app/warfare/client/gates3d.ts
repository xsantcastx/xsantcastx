/**
 * gates3d.ts — the four gates in Haven (sim/places.ts HAVEN_GATES) as you see them: one shape, one thing on top and one
 * colour of light each, so they are told apart across the camp and at night. The posts stand where the sim has them
 * (sim/props.ts 'gate': 0.75 tiles either side), and nothing hangs low in the way through.
 *
 * Built here, with the Forge's concrete posts for the Raid. All four are one mesh of iron and timber, one of what
 * shines, one of halos and one of cloth: five draw calls. Their light on the street is baked with the camp's fires.
 */
import {
  AdditiveBlending, BoxGeometry, BufferAttribute, type BufferGeometry, Color, ConeGeometry, CylinderGeometry, DoubleSide, ExtrudeGeometry, Group, InstancedMesh, Matrix4, Mesh,
  MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, type Scene, Shape, SphereGeometry, type Texture,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { GATES, HAVEN_GATES, type Trip } from '../sim/places';
import { TILE } from '../sim/rules';
import { inkOf } from './battle-view';
import { bakeParts, type Part } from './figures';
import { MODEL_SCALE, type WarModels } from './models';
import { glowTexture } from './textures';
import type { Glow } from './world/light-map';

type V3 = [number, number, number];
interface Halo { at: V3; size: number }
interface Cloth { at: V3; w: number; h: number; color: string }
interface Look { body: Part[]; shine: Part[]; halos: Halo[]; cloth?: Cloth[] }

/** Each gate's own light. */
const LIGHTS: Readonly<Record<Trip, number>> = { raid: 0xa8f03c, siege: 0x6c98ff, base: 0xffa03c, battle: 0xff3a2a };
/** The same for the name over it, light enough to read. */
export const GATE_INK: Readonly<Record<Trip, string>> = { raid: '#cdf08a', siege: '#b4caff', base: '#ffd08a', battle: '#ffab9c' };
/** Where that name hangs (tiles up). */
export const GATE_TOP: Readonly<Record<Trip, number>> = { raid: 3.05, siege: 3.55, base: 3.8, battle: 3.65 };
/** Where the posts stand (tiles from the middle). */
const POST = 0.75;

const box = (w: number, h: number, d: number) => new BoxGeometry(w, h, d);
const cyl = (top: number, foot: number, h: number, n = 8) => new CylinderGeometry(top, foot, h, n);
const ball = (r: number) => new SphereGeometry(r, 12, 9);
const flat: V3 = [0, 0, Math.PI / 2];
const facing: V3 = [Math.PI / 2, 0, 0];

/** Warning stripes on a bar `w` wide, standing just proud of its face at `z`. */
function hazard(w: number, h: number, y: number, z: number): Part[] {
  const out: Part[] = [{ geo: box(w, h, 0.04), color: 0xd8a018, at: [0, y, z] }], n = Math.round(w / 0.24);
  for (let i = 0; i < n; i++) out.push({ geo: box(w / n / 2, h, 0.02).applyMatrix4(new Matrix4().makeShear(0, 0, 0.45, 0, 0, 0)), color: 0x12100e, at: [-w / 2 + (i + 0.5) * w / n, y, z + 0.015] });
  return out;
}

/** The Raid: a steel shutter half up in its concrete frame, warning stripes, and a gas mask on a yellow plate. Low, for the Front stands behind it. */
function raid(): Look {
  const STEEL = 0x4a5054, DARK = 0x23272a, RUBBER = 0x1c1f1c, y = 2.36, z = 0.3;
  const body: Part[] = [
    { geo: box(2.02, 0.36, 0.46), color: STEEL, at: [0, 2.2, 0] }, { geo: box(2.1, 0.06, 0.54), color: DARK, at: [0, 2.4, 0] },
    ...hazard(1.96, 0.2, 2.2, 0.235),
    ...[0, 1, 2, 3].map((i): Part => ({ geo: box(1.08, 0.12, 0.07), color: i % 2 ? 0x596064 : STEEL, at: [0, 1.96 - i * 0.13, 0] })),
    ...hazard(1.08, 0.15, 1.44, 0.03),
    { geo: cyl(0.5, 0.5, 0.06, 20), color: 0xe0aa1c, at: [0, y, z], rot: facing }, { geo: cyl(0.54, 0.54, 0.04, 20), color: DARK, at: [0, y, z - 0.02], rot: facing },
    { geo: ball(0.3), color: RUBBER, at: [0, y + 0.07, z + 0.05], scale: [1, 1.08, 0.7] },
    { geo: ball(0.2), color: RUBBER, at: [0, y - 0.18, z + 0.12], scale: [1, 0.9, 0.8] },
    { geo: cyl(0.12, 0.12, 0.16, 12), color: 0x5c625c, at: [0, y - 0.22, z + 0.28], rot: facing }, { geo: cyl(0.08, 0.08, 0.02, 10), color: 0x0c0c0c, at: [0, y - 0.22, z + 0.37], rot: facing },
    ...[-1, 1].flatMap((s): Part[] => [
      { geo: cyl(0.1, 0.1, 0.14, 10), color: 0x5c625c, at: [s * 0.24, y - 0.2, z + 0.16], rot: [Math.PI / 2, 0, -s * 0.7] },
      { geo: cyl(0.125, 0.125, 0.05, 12), color: 0x767c74, at: [s * 0.125, y + 0.08, z + 0.235], rot: facing },
      { geo: cyl(0.09, 0.11, 0.08, 10), color: DARK, at: [s * 0.86, 2.47, 0] },
    ]),
  ];
  return {
    body,
    shine: [-1, 1].flatMap((s): Part[] => [
      { geo: cyl(0.095, 0.095, 0.02, 12), color: LIGHTS.raid, at: [s * 0.125, y + 0.08, z + 0.262], rot: facing },
      { geo: cyl(0.06, 0.075, 0.14, 10), color: LIGHTS.raid, at: [s * 0.86, 2.58, 0] },
    ]),
    halos: [{ at: [0, y + 0.08, z + 0.3], size: 1 }, { at: [-0.86, 2.58, 0.1], size: 0.9 }, { at: [0.86, 2.58, 0.1], size: 0.9 }],
  };
}

/** The Long Night: a gate of sharpened logs, a skull on its beam under the moon, and cold lanterns. */
function siege(): Look {
  const LOG = 0x54402c, DARK = 0x38291b, TIP = 0x9a8058, BONE = 0xd8ceb0, ROPE = 0x8a7450, y = 2.12;
  const stake = (x: number, z: number, h: number, r: number, lean = 0): Part[] => [
    { geo: cyl(r, r * 1.1, h, 7), color: LOG, at: [x - Math.sin(lean) * h / 2, Math.cos(lean) * h / 2, z], rot: [0, 0, lean], jitter: 0.25 },
    { geo: new ConeGeometry(r, r * 3.2, 7), color: TIP, at: [x - Math.sin(lean) * (h + r * 1.6), Math.cos(lean) * (h + r * 1.6), z], rot: [0, 0, lean], jitter: 0.2 },
  ];
  const moon = new Shape(), R = 0.36, c = 0.17, r = 0.3, cut = Math.acos((R * R + c * c - r * r) / (2 * R * c)), inner = Math.atan2(Math.sin(cut) * R, Math.cos(cut) * R - c);
  moon.absarc(0, 0, R, cut, Math.PI * 2 - cut, false);
  moon.absarc(c, 0, r, -inner, inner, true);
  return {
    body: [
      ...[-1, 1].flatMap(s => [
        ...stake(s * POST, 0, 2.35, 0.13), ...stake(s * (POST + 0.17), 0.08, 1.75, 0.1), ...stake(s * (POST + 0.02), 0.17, 1.35, 0.09),
        { geo: cyl(0.16, 0.16, 0.09, 8), color: ROPE, at: [s * POST, 1.92, 0] as V3 }, { geo: cyl(0.27, 0.27, 0.07, 9), color: ROPE, at: [s * (POST + 0.06), 0.85, 0.06] as V3 },
        // The lantern's cage, hung from the beam.
        { geo: box(0.02, 0.2, 0.02), color: DARK, at: [s * 0.46, 1.72, 0.1] as V3 }, { geo: new ConeGeometry(0.11, 0.08, 6), color: DARK, at: [s * 0.46, 1.62, 0.1] as V3 }, { geo: cyl(0.09, 0.09, 0.03, 6), color: DARK, at: [s * 0.46, 1.38, 0.1] as V3 },
      ]),
      { geo: cyl(0.1, 0.11, 2.1, 7), color: LOG, at: [0, 1.9, 0], rot: flat, jitter: 0.25 },
      ...[-0.5, -0.3, 0.3, 0.5].map((x): Part => ({ geo: new ConeGeometry(0.065, 0.46, 6), color: TIP, at: [x, 2.18, 0], jitter: 0.2 })),
      { geo: ball(0.24), color: BONE, at: [0, y + 0.06, 0.1], scale: [1, 0.95, 0.95], jitter: 0.05 }, { geo: box(0.26, 0.17, 0.2), color: BONE, at: [0, y - 0.16, 0.2], jitter: 0.05 },
      { geo: new ConeGeometry(0.04, 0.08, 3), color: 0x0e0b09, at: [0, y - 0.05, 0.33] },
      ...[-1, 1].map((s): Part => ({ geo: ball(0.075), color: 0x0e0b09, at: [s * 0.1, y + 0.03, 0.285], scale: [1, 1, 0.6] })),
      ...[-2, -1, 0, 1, 2].map((i): Part => ({ geo: box(0.012, 0.1, 0.02), color: 0x0e0b09, at: [i * 0.045, y - 0.19, 0.295] })),
      { geo: cyl(0.025, 0.03, 0.5, 5), color: DARK, at: [0, 2.52, -0.05] },
    ],
    shine: [
      { geo: new ExtrudeGeometry(moon, { depth: 0.05, bevelEnabled: false, curveSegments: 14 }), color: 0xc8d8ff, at: [0, 3.02, -0.07], rot: [0, 0, 0.45] },
      ...[-1, 1].flatMap((s): Part[] => [{ geo: cyl(0.065, 0.065, 0.19, 6), color: LIGHTS.siege, at: [s * 0.46, 1.49, 0.1] }, { geo: ball(0.035), color: LIGHTS.siege, at: [s * 0.1, y + 0.03, 0.33] }]),
    ],
    halos: [{ at: [0, 3.02, 0], size: 1.5 }, { at: [-0.46, 1.49, 0.2], size: 0.9 }, { at: [0.46, 1.49, 0.2], size: 0.9 }],
  };
}

/** Your base: a settler's gate in squared timber, a hammer and an axe crossed over it, your flag, warm lanterns. */
function base(): Look {
  const WOOD = 0x8a6238, WOOD2 = 0x6e4c2a, IRON = 0x8c9296, STONE = 0x6a665e, HAFT = 0xb48850, y = 2.72, tilt = 0.72;
  /** Something fixed to a tool's haft, `up` along it from the crossing. */
  const on = (lean: number, up: number, side = 0): V3 => [-Math.sin(lean) * up + Math.cos(lean) * side, y + Math.cos(lean) * up + Math.sin(lean) * side, lean > 0 ? 0.08 : 0.16];
  const blade = new Shape();
  blade.moveTo(0, -0.08); blade.lineTo(0, 0.08); blade.quadraticCurveTo(0.14, 0.09, 0.27, 0.2); blade.quadraticCurveTo(0.35, 0, 0.27, -0.22); blade.quadraticCurveTo(0.14, -0.09, 0, -0.08);
  return {
    body: [
      ...[-1, 1].flatMap((s): Part[] => [
        { geo: box(0.24, 2.3, 0.24), color: WOOD, at: [s * POST, 1.15, 0], jitter: 0.16 }, { geo: box(0.36, 0.24, 0.36), color: STONE, at: [s * POST, 0.12, 0], jitter: 0.2 },
        { geo: box(0.1, 0.62, 0.1), color: WOOD2, at: [s * 0.52, 1.86, 0], rot: [0, 0, s * 0.8] },
        { geo: box(0.03, 0.03, 0.26), color: 0x2a2622, at: [s * POST, 1.62, 0.22] }, { geo: new ConeGeometry(0.11, 0.08, 6), color: 0x2a2622, at: [s * POST, 1.56, 0.32] }, { geo: cyl(0.09, 0.09, 0.03, 6), color: 0x2a2622, at: [s * POST, 1.32, 0.32] },
      ]),
      { geo: box(2.3, 0.24, 0.28), color: WOOD, at: [0, 2.2, 0], jitter: 0.16 }, { geo: box(2.42, 0.07, 0.4), color: WOOD2, at: [0, 2.35, 0], jitter: 0.2 },
      // The hammer leans left, the axe right.
      { geo: cyl(0.035, 0.04, 1.05, 7), color: HAFT, at: on(tilt, 0), rot: [0, 0, tilt] }, { geo: box(0.38, 0.19, 0.17), color: IRON, at: on(tilt, 0.46), rot: [0, 0, tilt], jitter: 0.06 },
      { geo: cyl(0.035, 0.04, 1.05, 7), color: HAFT, at: on(-tilt, 0), rot: [0, 0, -tilt] },
      { geo: new ExtrudeGeometry(blade, { depth: 0.05, bevelEnabled: false, curveSegments: 5 }), color: IRON, at: on(-tilt, 0.42, 0.02), rot: [0, 0, -tilt], jitter: 0.06 },
      { geo: cyl(0.025, 0.035, 1.35, 6), color: WOOD2, at: [-0.98, 2.95, 0] }, { geo: ball(0.05), color: 0xd8b048, at: [-0.98, 3.65, 0] },
    ],
    shine: [-1, 1].map((s): Part => ({ geo: cyl(0.065, 0.065, 0.19, 6), color: 0xffc060, at: [s * POST, 1.43, 0.32] })),
    halos: [{ at: [-POST, 1.43, 0.42], size: 1.1 }, { at: [POST, 1.43, 0.42], size: 1.1 }],
    cloth: [{ at: [-0.96, 3.38, 0], w: 0.66, h: 0.42, color: '#3fb8a8' }],
  };
}

/** The Front: a checkpoint in red and white, its barrier up, under the flags of the three sides. */
function battle(): Look {
  const RED = 0xb42418, WHITE = 0xd8d2c4, IRON = 0x34383a, from: V3 = [0.62, 0.9, 0.24], lean = 0.95, long = 1.62;
  const pole = (up: number): V3 => [from[0] - Math.sin(lean) * up, from[1] + Math.cos(lean) * up, from[2]];
  const flags = [-0.86, 0, 0.86], tall = [0.85, 1.15, 0.85];
  return {
    body: [
      ...[-1, 1].flatMap(s => Array.from({ length: 6 }, (_, i): Part => ({ geo: box(0.32, 0.36, 0.32), color: i % 2 ? WHITE : RED, at: [s * POST, 0.18 + i * 0.36, 0], jitter: 0.08 }))),
      ...[-1, 1].map((s): Part => ({ geo: box(0.44, 0.14, 0.44), color: 0x5a5852, at: [s * POST, 0.07, 0] })),
      ...[0.1, -0.1].map((d): Part => ({ geo: box(2.02, 0.06, 0.12), color: IRON, at: [0, 2.24 + d, 0] })),
      ...Array.from({ length: 9 }, (_, i): Part => ({ geo: box(0.035, 0.28, 0.05), color: IRON, at: [-0.88 + i * 0.22, 2.24, 0], rot: [0, 0, i % 2 ? 0.8 : -0.8] })),
      // The barrier, up: its weight, its hinge and seven bands.
      { geo: box(0.26, 0.3, 0.2), color: IRON, at: pole(-0.2), rot: [0, 0, lean] }, { geo: cyl(0.1, 0.1, 0.16, 10), color: 0x8a8a84, at: [from[0], from[1], from[2] + 0.08], rot: facing },
      ...Array.from({ length: 7 }, (_, i): Part => ({ geo: box(0.11, long / 7, 0.09), color: i % 2 ? WHITE : RED, at: pole((i + 0.5) * long / 7), rot: [0, 0, lean], jitter: 0.06 })),
      ...flags.flatMap((x, i): Part[] => [{ geo: cyl(0.022, 0.03, tall[i], 6), color: 0x6a6a66, at: [x, 2.35 + tall[i] / 2, 0] }, { geo: ball(0.045), color: 0xc8a850, at: [x, 2.37 + tall[i], 0] }]),
    ],
    shine: [...[-0.43, 0.43].map((x): Part => ({ geo: cyl(0.06, 0.075, 0.14, 10), color: LIGHTS.battle, at: [x, 2.45, 0.02] })), { geo: ball(0.06), color: LIGHTS.battle, at: pole(long + 0.03) }],
    halos: [{ at: [-0.43, 2.45, 0.1], size: 0.9 }, { at: [0.43, 2.45, 0.1], size: 0.9 }, { at: pole(long + 0.03), size: 0.7 }],
    cloth: (['hive', 'humans', 'robots'] as const).map((side, i) => ({ at: [flags[i] + 0.02, 2.33 + tall[i] - 0.23, 0], w: 0.62, h: 0.44, color: inkOf(side, side === 'hive' ? 'humans' : 'hive') })),
  };
}

const LOOKS: Readonly<Record<Trip, () => Look>> = { raid, siege, base, battle };

export class GateArt {
  /** What the gates throw on the street, for the baked light. */
  readonly lights: readonly Glow[] = GATES.map(g => ({ x: g.x / TILE + 0.35, y: g.y / TILE + 0.35, h: 1.5, color: LIGHTS[g.id], power: 9, reach: 5, fire: true }));
  /** Iron, timber and cloth: these take the street's light. */
  readonly materials: readonly MeshStandardMaterial[];
  private readonly group = new Group();
  private readonly halo: Texture = glowTexture(true);

  constructor(scene: Scene) {
    const body: BufferGeometry[] = [], shine: BufferGeometry[] = [], halos: BufferGeometry[] = [], cloth: BufferGeometry[] = [];
    HAVEN_GATES.forEach((g, i) => {
      const look = LOOKS[g.id](), at = this.place(i);
      body.push(bakeParts(look.body, 60 + i, 0.4).applyMatrix4(at));
      shine.push(bakeParts(look.shine.map(p => ({ ...p, jitter: 0 })), 0, 0).applyMatrix4(at));
      const light = new Color(LIGHTS[g.id]);
      for (const h of look.halos) halos.push(paint(new PlaneGeometry(h.size, h.size).translate(...h.at), light).applyMatrix4(at));
      for (const c of look.cloth ?? []) cloth.push(paint(new PlaneGeometry(c.w, c.h, 6, 1).translate(c.at[0] + c.w / 2, c.at[1], c.at[2]), new Color(c.color)).applyMatrix4(at));
    });
    const iron = new MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.8, metalness: 0.1 }), rag = new MeshStandardMaterial({ vertexColors: true, side: DoubleSide, roughness: 0.95 });
    this.materials = [iron, rag];
    const flags = new Mesh(mergeGeometries(cloth), rag), glare = new Mesh(mergeGeometries(halos), new MeshBasicMaterial({ map: this.halo, vertexColors: true, transparent: true, opacity: 0.55, depthWrite: false, blending: AdditiveBlending }));
    const solid = new Mesh(mergeGeometries(body), iron), lamps = new Mesh(mergeGeometries(shine), new MeshBasicMaterial({ vertexColors: true }));
    solid.castShadow = solid.receiveShadow = flags.castShadow = true;
    glare.renderOrder = 3;
    wave(flags);
    this.group.add(solid, lamps, flags, glare);
    scene.add(this.group);
  }

  /** The Raid's frame: two of the city's concrete posts. */
  async furnish(models: WarModels): Promise<void> {
    const post = await models.prop('env/wall_concrete_post'), i = HAVEN_GATES.findIndex(g => g.id === 'raid');
    let from: Mesh | null = null;
    post?.traverse(o => { if ((o as Mesh).isMesh) from ??= o as Mesh; });
    if (!post || !from) return;
    post.updateMatrixWorld(true);
    const { geometry, material, matrixWorld } = from as Mesh, two = new InstancedMesh(geometry, material, 2);
    [-POST, POST].forEach((x, k) => two.setMatrixAt(k, this.place(i).multiply(new Matrix4().makeTranslation(x, 0, 0)).multiply(new Matrix4().makeScale(MODEL_SCALE, MODEL_SCALE, MODEL_SCALE)).multiply(matrixWorld)));
    two.castShadow = two.receiveShadow = true;
    this.group.add(two);
  }

  private place(i: number): Matrix4 { return new Matrix4().makeRotationY(HAVEN_GATES[i].rot).setPosition(GATES[i].x / TILE, 0, GATES[i].y / TILE); }

  /** The scene disposes what is in it (scene3d.ts); the painted halo is ours. */
  dispose(): void { this.halo.dispose(); }
}

/** One colour all over. */
function paint(g: BufferGeometry, c: Color): BufferGeometry {
  const n = g.getAttribute('position').count, rgb = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(rgb, i * 3);
  return g.setAttribute('color', new BufferAttribute(rgb, 3));
}

/** Wind in the flags, worked out only while they are drawn: the pole holds one edge, the other swings to and from the camera. */
function wave(flags: Mesh): void {
  const pos = flags.geometry.getAttribute('position') as BufferAttribute, uv = flags.geometry.getAttribute('uv'), rest = pos.array.slice();
  flags.onBeforeRender = () => {
    const t = performance.now() / 1000;
    for (let i = 0; i < pos.count; i++) {
      const u = uv.getX(i), out = Math.sin(t * 3 - u * 5 + rest[(i - i % 14) * 3] * 3) * 0.09 * u;
      pos.setXYZ(i, rest[i * 3] + out, rest[i * 3 + 1] - 0.05 * u * u, rest[i * 3 + 2] + out);
    }
    pos.needsUpdate = true;
  };
}

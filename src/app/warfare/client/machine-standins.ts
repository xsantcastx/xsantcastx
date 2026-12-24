/**
 * machine-standins.ts — plain shapes for the machines until their models arrive (or if they never do): the same bone
 * names, sizes and outlines, so they are moved by the same code (machines3d.ts). Two draw calls each, steel and light.
 */
import { Bone, BoxGeometry, BufferAttribute, type BufferGeometry, Color, CylinderGeometry, Group, MeshBasicMaterial, MeshStandardMaterial, Skeleton, SkinnedMesh } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Metres, +z ahead. A joint: name, parent, place in the model. A block: joint it hangs on, size, middle, colour. */
type V = readonly [number, number, number];
interface Plan { joints: readonly (readonly [string, string, V])[]; blocks: readonly (readonly [string, V, V, number, 'wheel'?])[] }

const STEEL = 0x3a4048, DARK = 0x1c1f23, PALE = 0x6c747c, EYE = 0xbfe8ff, CORE = 0xff8a30;
const glows = (c: number) => c === EYE || c === CORE;
const four = <T>(f: (i: number, side: number, ahead: number) => T[]): T[] => [[1, 1, 1], [2, -1, 1], [3, 1, -1], [4, -1, -1]].flatMap(([i, s, a]) => f(i, s, a));
type Joints = Plan['joints'][number][];
type Blocks = Plan['blocks'][number][];

const leg = (n: number | string, hip: V, knee: V, foot: V, thick: number): { joints: Joints; blocks: Blocks } => {
  const mid = (a: V, b: V): V => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
  const span = (a: V, b: V, t: number): V => [Math.abs(a[0] - b[0]) + t, Math.abs(a[1] - b[1]) + t, Math.abs(a[2] - b[2]) + t];
  return {
    joints: [[`hip_${n}`, 'body', hip], [`knee_${n}`, `hip_${n}`, knee], [`foot_${n}`, `knee_${n}`, foot]],
    blocks: [[`hip_${n}`, span(hip, knee, thick), mid(hip, knee), STEEL], [`knee_${n}`, span(knee, foot, thick * 0.6), mid(knee, foot), DARK], [`foot_${n}`, [thick * 1.8, foot[1] * 1.6, thick * 2.2], [foot[0], foot[1] * 0.8, foot[2]], PALE]],
  };
};
const quad = [1, 2, 3, 4].map(i => { const s = i % 2 ? 1 : -1, a = i < 3 ? 1 : -1; return leg(i, [0.32 * s, 0.85, 0.36 * a], [0.78 * s, 1.15, 0.72 * a], [0.95 * s, 0.08, 0.98 * a], 0.13); });
const pair = (['l', 'r'] as const).map((n, i) => leg(n, [i ? -0.55 : 0.55, 1.9, 0], [i ? -0.75 : 0.75, 1.15, 0.5], [i ? -0.75 : 0.75, 0.16, 0], 0.34));

const PLANS: Readonly<Record<'drone' | 'sentinel' | 'mender' | 'colossus', Plan>> = {
  drone: {
    joints: [['root', '', [0, 0, 0]], ['body', 'root', [0, 0.15, 0]], ['eye', 'body', [0, 0.1, 0.22]], ...four<Joints[number]>((i, s, a) => [[`rotor_${i}`, 'body', [0.36 * s, 0.24, 0.32 * a]]])],
    blocks: [['body', [0.34, 0.16, 0.5], [0, 0.15, 0], STEEL], ['eye', [0.12, 0.09, 0.08], [0, 0.1, 0.27], EYE], ...four<Blocks[number]>((i, s, a) => [['body', [0.3, 0.04, 0.05], [0.24 * s, 0.17, 0.28 * a], DARK], [`rotor_${i}`, [0.4, 0.015, 0.05], [0.36 * s, 0.24, 0.32 * a], PALE]])],
  },
  sentinel: {
    joints: [['root', '', [0, 0, 0]], ['body', 'root', [0, 0.9, 0]], ['turret', 'body', [0, 1.15, 0]], ['barrel', 'turret', [0, 1.32, 0.2]], ...quad.flatMap(l => l.joints)],
    blocks: [['body', [0.7, 0.34, 0.95], [0, 0.95, 0], STEEL], ['body', [0.3, 0.26, 0.08], [0, 1, -0.5], CORE], ['turret', [0.46, 0.34, 0.6], [0, 1.32, -0.02], PALE], ['turret', [0.22, 0.06, 0.04], [0, 1.4, 0.3], EYE], ['barrel', [0.13, 0.13, 1], [0, 1.32, 0.75], DARK], ...quad.flatMap(l => l.blocks)],
  },
  mender: {
    joints: [
      ['root', '', [0, 0, 0]], ['body', 'root', [0, 0.45, 0]], ['head', 'body', [0, 1.02, 0.12]], ...four<Joints[number]>((i, s, a) => [[`wheel_${i}`, 'root', [0.36 * s, 0.17, 0.3 * a]]]),
      ...([['l', 1], ['r', -1]] as const).flatMap(([n, s]): Joints => [[`arm_${n}`, 'body', [0.32 * s, 0.85, 0.1]], [`elbow_${n}`, `arm_${n}`, [0.5 * s, 0.6, 0.3]], [`tip_${n}`, `elbow_${n}`, [0.36 * s, 0.62, 0.72]]]),
    ],
    blocks: [
      ['body', [0.52, 0.62, 0.6], [0, 0.62, 0], PALE], ['head', [0.26, 0.2, 0.26], [0, 1.12, 0.14], STEEL], ['head', [0.18, 0.06, 0.04], [0, 1.13, 0.28], EYE], ...four<Blocks[number]>((i, s, a) => [[`wheel_${i}`, [0.12, 0.34, 0.34], [0.36 * s, 0.17, 0.3 * a], DARK, 'wheel']]),
      ...([['l', 1], ['r', -1]] as const).flatMap(([n, s]): Blocks => [[`arm_${n}`, [0.12, 0.28, 0.24], [0.42 * s, 0.72, 0.2], STEEL], [`elbow_${n}`, [0.1, 0.08, 0.42], [0.44 * s, 0.61, 0.5], DARK], [`tip_${n}`, [0.05, 0.05, 0.1], [0.36 * s, 0.62, 0.74], EYE]]),
    ],
  },
  colossus: {
    joints: [['root', '', [0, 0, 0]], ['body', 'root', [0, 2, 0]], ['turret', 'body', [0, 2.45, 0]], ['core', 'turret', [0, 2.9, -0.7]], ['cannon_l', 'turret', [0.95, 2.8, 0.1]], ['cannon_r', 'turret', [-0.95, 2.8, 0.1]], ...pair.flatMap(l => l.joints)],
    blocks: [
      ['body', [1, 0.5, 0.8], [0, 2.1, 0], DARK], ['turret', [1.5, 0.95, 1.2], [0, 2.9, 0], STEEL], ['turret', [0.5, 0.1, 0.05], [0, 3.05, 0.62], EYE], ['core', [0.5, 0.5, 0.16], [0, 2.9, -0.66], CORE],
      ['cannon_l', [0.36, 0.4, 1.7], [0.95, 2.8, 0.5], PALE], ['cannon_r', [0.36, 0.4, 1.7], [-0.95, 2.8, 0.5], PALE], ...pair.flatMap(l => l.blocks),
    ],
  },
};

let steel: MeshStandardMaterial | null = null, light: MeshBasicMaterial | null = null;

export function standIn(kind: keyof typeof PLANS): Group {
  steel ??= new MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.4 });
  light ??= new MeshBasicMaterial({ vertexColors: true });
  light.color.setScalar(1.7);
  const plan = PLANS[kind], model = new Group(), bones = new Map<string, Bone>(), place = new Map(plan.joints.map(j => [j[0], j[2]]));
  for (const [name, parent, at] of plan.joints) {
    const b = new Bone(), p = parent ? place.get(parent)! : [0, 0, 0];
    b.name = name;
    b.position.set(at[0] - p[0], at[1] - p[1], at[2] - p[2]);
    (parent ? bones.get(parent)! : model).add(b);
    bones.set(name, b);
  }
  model.updateMatrixWorld(true);
  const list = [...bones.values()], tint = new Color();
  for (const [mat, lit] of [[steel, false], [light, true]] as const) {
    const parts = plan.blocks.filter(b => glows(b[3]) === lit).map(([joint, size, at, color, form]): BufferGeometry => {
      const g: BufferGeometry = form === 'wheel' ? new CylinderGeometry(size[1] / 2, size[1] / 2, size[0], 14).rotateZ(Math.PI / 2) : new BoxGeometry(...size);
      g.translate(...at);
      const n = g.getAttribute('position').count, i = list.indexOf(bones.get(joint)!), skin = new Uint16Array(n * 4), weight = new Float32Array(n * 4), rgb = new Float32Array(n * 3);
      tint.set(color);
      for (let k = 0; k < n; k++) { skin[k * 4] = i; weight[k * 4] = 1; tint.toArray(rgb, k * 3); }
      g.setAttribute('skinIndex', new BufferAttribute(skin, 4)); g.setAttribute('skinWeight', new BufferAttribute(weight, 4)); g.setAttribute('color', new BufferAttribute(rgb, 3));
      return g;
    });
    const mesh = new SkinnedMesh(mergeGeometries(parts), mat);
    mesh.name = lit ? 'lights' : 'steel';
    mesh.bind(new Skeleton(list), mesh.matrixWorld);
    model.add(mesh);
  }
  return model;
}

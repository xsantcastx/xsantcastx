/**
 * skeleton.ts: the risen dead as bare bones. Warfare's walking dead have the moves; this hangs a skeleton on the same
 * rig in place of their flesh: one skinned mesh, each bone of it held by one bone of the rig.
 */
import { BufferAttribute, type BufferGeometry, Color, CylinderGeometry, type Group, Matrix4, MeshStandardMaterial, type Object3D, Quaternion, Skeleton, SkinnedMesh, type Bone, SphereGeometry, TorusGeometry, Vector3 } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { modelRig } from '../../warfare/client/models';
import { edgeLit } from '../../warfare/client/fx/figure-light';

const V = (x: number, y: number, z: number) => new Vector3(x, y, z), Y = V(0, 1, 0);
interface Piece { geo: BufferGeometry; bone: number; tone: number }

/** The rig's joints where the body stands at rest, in the model's own space. */
function joints(model: Object3D, bones: Map<string, Object3D>): Map<string, Vector3> {
  model.updateWorldMatrix(true, true);
  const back = new Matrix4().copy(model.matrixWorld).invert();
  return new Map([...bones].map(([n, b]) => [n, b.getWorldPosition(new Vector3()).applyMatrix4(back)]));
}

function shape(at: Map<string, Vector3>, index: (n: string) => number): BufferGeometry {
  const out: Piece[] = [], put = (geo: BufferGeometry, bone: string, tone = 1) => out.push({ geo, bone: index(bone), tone });
  /** A long bone: a thin shaft between two knuckles. */
  const long = (a: Vector3, b: Vector3, r: number, bone: string, tone = 1) => {
    const d = b.clone().sub(a), L = d.length(), turn = new Quaternion().setFromUnitVectors(Y, d.normalize());
    const g = new CylinderGeometry(r * 0.8, r, L, 6, 3), p = g.attributes['position'];
    for (let i = 0; i < p.count; i++) { const k = Math.abs(p.getY(i)) < L * 0.3 ? 0.72 : 1.35; p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k); }
    put(g.applyQuaternion(turn).translate(...a.clone().lerp(b, 0.5).toArray()), bone, tone);
  };
  const ball = (c: Vector3, rx: number, ry: number, rz: number, bone: string, tone = 1, tilt = 0) => put(new SphereGeometry(1, 9, 7).scale(rx, ry, rz).rotateX(tilt).translate(c.x, c.y, c.z), bone, tone);
  const J = (n: string) => at.get(n)!.clone(), head = J('head'), neck = J('neck'), chest = J('chest'), spine = J('spine'), hips = J('hips');
  for (const s of ['L', 'R']) {
    const sh = J(`upper_arm${s}`), el = J(`forearm${s}`), wr = J(`hand${s}`), hp = J(`thigh${s}`), kn = J(`shin${s}`), an = J(`foot${s}`), toe = J(`toe${s}`), out = s === 'L' ? Math.sign(sh.x) : Math.sign(sh.x);
    long(sh, el, 0.021, `upper_arm${s}`); ball(sh, 0.036, 0.036, 0.036, `upper_arm${s}`);
    const arm = wr.clone().sub(el).normalize(), off = V(0, 0, 1).cross(arm).multiplyScalar(0.013);
    long(el.clone().add(off), wr.clone().add(off), 0.012, `forearm${s}`); long(el.clone().sub(off), wr.clone().sub(off), 0.012, `forearm${s}`, 0.85); ball(el, 0.026, 0.026, 0.026, `forearm${s}`);
    for (let f = -1.5; f <= 1.5; f++) { const a = wr.clone().addScaledVector(arm, 0.02).add(V(0, 0, f * 0.017)), b = wr.clone().addScaledVector(arm, 0.17 - Math.abs(f) * 0.012).add(V(0, 0, f * 0.027)); long(a, b, 0.008, `hand${s}`); }
    long(hp, kn, 0.028, `thigh${s}`); ball(kn.clone().add(V(0, 0, 0.018)), 0.036, 0.036, 0.034, `shin${s}`);
    long(kn, an, 0.021, `shin${s}`); long(kn.clone().add(V(out * 0.025, -0.03, -0.01)), an.clone().add(V(out * 0.02, 0, -0.01)), 0.009, `shin${s}`, 0.85);
    for (let t = -1; t <= 1; t++) long(an.clone().add(V(t * 0.014, -0.02, -0.02)), toe.clone().add(V(t * 0.026, 0, 0.06)), 0.013, `foot${s}`);
    // Collarbone, shoulder blade, the wing of the hip.
    long(V(out * 0.015, neck.y - 0.035, neck.z + 0.055), sh.clone().add(V(-out * 0.02, 0.025, 0.01)), 0.012, 'chest');
    ball(V(sh.x * 0.62, sh.y - 0.07, chest.z - 0.085), 0.05, 0.085, 0.014, 'chest', 0.85);
    put(new SphereGeometry(1, 9, 6, 0, Math.PI * 2, 0, Math.PI * 0.62).scale(0.056, 0.085, 0.03).rotateZ(-out * 0.5).translate(hips.x + out * 0.075, hips.y + 0.015, hips.z - 0.01), 'hips', 0.95);
  }
  // The spine in knuckles, the ribs hung off it, each pair a hoop open at the front, and the breastbone.
  const back = [hips, spine, chest, neck, head];
  for (let i = 0; i < 4; i++) { const a = back[i], b = back[i + 1], n = Math.max(2, Math.round(a.distanceTo(b) / 0.045)), name = ['hips', 'spine', 'chest', 'neck'][i]; for (let k = 0; k < n; k++) ball(a.clone().lerp(b, (k + 0.5) / n).add(V(0, 0, i < 3 ? -0.05 : -0.015)), 0.026, 0.017, 0.03, name, 0.8 + 0.2 * (k % 2)); }
  const top = neck.y - 0.045, low = chest.y - 0.09, ribs = 8;
  for (let i = 0; i < ribs; i++) {
    const t = i / (ribs - 1), y = top + (low - top) * t, w = 0.085 + 0.07 * Math.sin(Math.PI * (0.22 + t * 0.6)), gap = i > 5 ? 1.25 : 0.28;
    put(new TorusGeometry(1, 0.075, 5, 16, Math.PI * 2 - gap).rotateZ(Math.PI / 2 + gap / 2).rotateX(Math.PI / 2 + 0.2).scale(w, 0.11, w * 0.78).translate(chest.x, y, chest.z + 0.012), 'chest', 0.9 + 0.12 * (i % 2));
  }
  ball(V(chest.x, (top + low) / 2 + 0.04, chest.z + 0.125), 0.017, 0.085, 0.01, 'chest', 0.95, -0.14);
  // The skull: a vault, cheeks, a jaw that hangs, and the dark where eyes and nose were.
  const h = head.clone().add(V(0, 0.105, 0.02));
  ball(h, 0.082, 0.096, 0.1, 'head', 1.08); ball(h.clone().add(V(0, -0.06, 0.05)), 0.056, 0.045, 0.05, 'head', 1);
  ball(h.clone().add(V(0, -0.108, 0.05)), 0.05, 0.022, 0.05, 'head', 0.9, 0.22);
  for (const s of [-1, 1]) { ball(h.clone().add(V(s * 0.032, -0.012, 0.088)), 0.022, 0.021, 0.018, 'head', 0.03); ball(h.clone().add(V(s * 0.056, -0.045, 0.058)), 0.018, 0.012, 0.03, 'head', 1.05); }
  ball(h.clone().add(V(0, -0.045, 0.1)), 0.01, 0.015, 0.008, 'head', 0.03); ball(h.clone().add(V(0, -0.086, 0.088)), 0.032, 0.008, 0.014, 'head', 0.12);
  const geos = out.map(({ geo, bone, tone }) => {
    const g = geo.index ? geo.toNonIndexed() : geo, n = g.attributes['position'].count, c = new Float32Array(n * 3), si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) { const dirt = tone * (0.8 + 0.3 * Math.abs(Math.sin(g.attributes['position'].getY(i) * 41 + g.attributes['position'].getX(i) * 67))); c.set([dirt, dirt * 0.97, dirt * 0.9], i * 3); si[i * 4] = bone; sw[i * 4] = 1; }
    g.deleteAttribute('uv');
    g.setAttribute('color', new BufferAttribute(c, 3)); g.setAttribute('skinIndex', new BufferAttribute(si, 4)); g.setAttribute('skinWeight', new BufferAttribute(sw, 4));
    return g;
  });
  return mergeGeometries(geos);
}

let bare: { geo: BufferGeometry; names: string[]; inverses: Matrix4[] } | null = null;
const coats = new Map<string, MeshStandardMaterial>();
function coat(tint: string): MeshStandardMaterial {
  let m = coats.get(tint);
  if (!m) { m = new MeshStandardMaterial({ color: new Color(tint).multiplyScalar(0.62), vertexColors: true, roughness: 0.72, metalness: 0, envMapIntensity: 0.5 }); edgeLit(m, 'undead'); coats.set(tint, m); }
  return m;
}
/** Strip a walking body to its bones. Call before its first step: the rig must stand at rest. */
export function bareBones(fig: Group, tint = '#b9ab8c'): void {
  const rig = modelRig(fig)!, skins: SkinnedMesh[] = [];
  fig.traverse(o => { if ((o as SkinnedMesh).isSkinnedMesh) skins.push(o as SkinnedMesh); });
  // The file's own root: y up, facing +z. The rig inside it lies on its back.
  const model = fig.children[0].children[0];
  fig.updateMatrixWorld(true);
  if (!bare) {
    const names = [...rig.bones.keys()], back = new Matrix4().copy(model.matrixWorld).invert();
    bare = { names, geo: shape(joints(model, rig.bones), n => names.indexOf(n)), inverses: names.map(n => new Matrix4().multiplyMatrices(back, rig.bones.get(n)!.matrixWorld).invert()) };
  }
  const mesh = new SkinnedMesh(bare.geo, coat(tint));
  mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false;
  for (const s of skins) s.removeFromParent();
  model.add(mesh);
  mesh.bind(new Skeleton(bare.names.map(n => rig.bones.get(n) as Bone), bare.inverses), new Matrix4());
}

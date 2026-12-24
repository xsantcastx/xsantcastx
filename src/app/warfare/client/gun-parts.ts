/**
 * gun-parts.ts: puts a gun together from the Forge's files, for the street and for the gun screen. Attachments hang on
 * the gun's sockets. A barrel, stock or grip takes the factory one's place: a gun is one baked mesh, but its parts are
 * loose shells in it, so the shells that lie inside the part's boxes (gun-joints.json, made by the Forge) are left out
 * and the new part goes on at the joint.
 */
import { Box3, type BufferGeometry, Group, Matrix4, type Mesh, type Object3D, Vector3 } from 'three';
import { itemDef, type Mount } from '../sim/items';
import JOINTS from './gun-joints.json';

export type Swap = 'barrel' | 'stock' | 'grip';
interface Joint { at: number[]; boxes: number[][] }
const joints = JOINTS as unknown as Readonly<Record<string, Partial<Record<Swap, Joint>>>>;
const SWAPS: readonly Swap[] = ['barrel', 'stock', 'grip'];

/** How long a barrel is next to the gun's own, from the handguard to the muzzle; the Forge makes them all this long. */
const BARREL: Readonly<Record<string, number>> = { barrel_long: 1.3, barrel_short: 0.55, barrel_heavy: 1.05 };
const BARREL_MADE = 0.2;
/** Slack round a shell, metres: the files are rounded, and the light ones have fewer corners. */
const SLACK = 0.004;

/** Where a part comes off this gun, or undefined when it doesn't (pistols; the Stag's one-piece stock). */
export const jointOf = (weapon: string, part: string): Joint | undefined => joints[weapon]?.[part as Swap];

/**
 * What is drawn of somebody else's gun on a phone. Every part is a draw call, and draw calls are what a phone runs out of
 * first: 24 soldiers with all eight on would cost 192 of the 400 it has. These four change the gun's outline from above.
 */
const OUTLINE: readonly Mount[] = ['optic', 'muzzle', 'barrel', 'stock'];
export const outlineOf = <T extends { id: string }>(atts: readonly T[] = []): T[] => atts.filter(a => OUTLINE.includes(itemDef(a.id)?.attachment?.mount as Mount));

/** The triangles left once every shell inside one of these boxes is gone. `m` takes the file's numbers to metres. */
export function cutShells(geo: BufferGeometry, m: Matrix4, boxes: readonly number[][]): BufferGeometry {
  const pos = geo.getAttribute('position'), index = geo.getIndex()!, n = pos.count;
  const root = new Int32Array(n), first = new Map<string, number>();
  const find = (i: number): number => { while (root[i] !== i) i = root[i] = root[root[i]]; return i; };
  // Corners in the same place are one corner: the file splits them along texture seams.
  for (let i = 0; i < n; i++) {
    const key = `${pos.getX(i).toFixed(5)},${pos.getY(i).toFixed(5)},${pos.getZ(i).toFixed(5)}`, twin = first.get(key);
    if (twin === undefined) first.set(key, i);
    root[i] = twin ?? i;
  }
  for (let t = 0; t < index.count; t += 3) {
    const a = find(index.getX(t));
    root[find(index.getX(t + 1))] = a;
    root[find(index.getX(t + 2))] = a;
  }
  const shells = new Map<number, Box3>(), p = new Vector3();
  for (let i = 0; i < n; i++) {
    const r = find(i);
    let b = shells.get(r);
    if (!b) shells.set(r, b = new Box3());
    b.expandByPoint(p.fromBufferAttribute(pos, i).applyMatrix4(m));
  }
  const holes = boxes.map(([x0, y0, z0, x1, y1, z1]) => new Box3(new Vector3(x0, y0, z0), new Vector3(x1, y1, z1)).expandByScalar(SLACK));
  const off = new Set([...shells].filter(([, b]) => holes.some(h => h.containsBox(b))).map(([r]) => r));
  const keep: number[] = [];
  for (let t = 0; t < index.count; t += 3) {
    if (!off.has(find(index.getX(t)))) keep.push(index.getX(t), index.getX(t + 1), index.getX(t + 2));
  }
  const out = geo.clone();
  out.setIndex(keep);
  return out;
}

const cuts = new WeakMap<BufferGeometry, Map<string, BufferGeometry>>();

/** Fit `atts` (loose copies, used up) to `gun` (a loose copy of the weapon's file). */
export function buildGun(gun: Object3D, weapon: string, atts: Iterable<readonly [Mount, string, Object3D]>): void {
  const list = [...atts], swapped = SWAPS.filter(s => jointOf(weapon, s) && list.some(([mount]) => mount === s));
  if (swapped.length) {
    gun.updateMatrixWorld(true);
    const home = new Matrix4().copy(gun.matrixWorld).invert(), key = swapped.join();
    gun.traverse(o => {
      const mesh = o as Mesh;
      if (!mesh.isMesh) return;
      let made = cuts.get(mesh.geometry);
      if (!made) cuts.set(mesh.geometry, made = new Map());
      let geo = made.get(key);
      if (!geo) made.set(key, geo = cutShells(mesh.geometry, new Matrix4().multiplyMatrices(home, mesh.matrixWorld), swapped.flatMap(s => jointOf(weapon, s)!.boxes)));
      mesh.geometry = geo;
    });
  }
  const muzzle = gun.getObjectByName('socket_muzzle'); // the gun's own: a barrel and a suppressor carry one too
  for (const [mount, id, o] of list) {
    const joint = jointOf(weapon, mount);
    if (!joint) { gun.getObjectByName(`socket_${mount}`)?.add(o); continue; }
    const hold = new Group();
    hold.position.fromArray(joint.at);
    hold.add(o);
    gun.add(hold);
    if (mount !== 'barrel' || !muzzle) continue;
    // Its length follows the gun's own, and whatever is on the muzzle moves with it.
    const long = (muzzle.position.z - joint.at[2]) * (BARREL[id] ?? 1);
    hold.scale.z = long / BARREL_MADE;
    muzzle.position.z = joint.at[2] + long;
  }
}

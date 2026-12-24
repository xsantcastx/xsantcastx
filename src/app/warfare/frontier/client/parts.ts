/**
 * parts.ts — Warfare's own models for the Frontier (soldiers, the dead, sandbags, barrels), and `melt`, which turns a
 * model of a hundred small meshes into one mesh per material so a whole base is cheap to draw.
 */
import { BufferAttribute, type BufferGeometry, Group, type Material, Matrix4, Mesh, type Object3D, Sprite } from 'three';
import { type GLTF, GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { bakedGeometry, loadTwice } from '../../client/city';

const ROOT = 'assets/warfare/models/';
const PROPS = [
  'sandbags', 'sandbags_curved', 'jersey_barrier', 'barrel_fire', 'barrel_rust', 'crate_wood', 'tree_burnt', 'lamp_street', 'car_wreck_burnt',
  'rubble_heap', 'debris_concrete', 'tyre_stack', 'ammo_box',
] as const;
export type Prop = (typeof PROPS)[number];
const BODIES = ['player', 'runner', 'crawler', 'soldier_zombie', 'machine_android', 'machine_drone', 'machine_sentinel', 'machine_colossus'] as const;
export type BodyName = (typeof BODIES)[number];
const CLOTHES = ['jacket_field_urban', 'trousers_cargo_urban', 'boots_combat_black', 'helmet_combat'] as const;

export const props = {} as Record<Prop, Group>;
export const bodies = {} as Record<BodyName, GLTF>;
export const clothes: Group[] = [];
export let rifle: Group;

/** Fetch everything; `on` hears how far it is, 0 to 1. */
export async function loadParts(on: (share: number) => void): Promise<void> {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  let done = 0;
  const all = PROPS.length + BODIES.length + CLOTHES.length + 1;
  const get = async (path: string) => { const g = await loadTwice(loader, `${ROOT}${path}.glb`); on(++done / all); return g; };
  const [, , worn, gun] = await Promise.all([
    Promise.all(PROPS.map(async n => { props[n] = melt((await get(`env/${n}`)).scene); })),
    Promise.all(BODIES.map(async n => { bodies[n] = await get(`characters/${n}_lod1`); })),
    Promise.all(CLOTHES.map(n => get(`items/${n}_lod1`))),
    get('guns/ridgeback_lod1'),
  ]);
  clothes.splice(0, clothes.length, ...worn.map(g => g.scene));
  rifle = melt(gun.scene);
}

export function prop(g: Object3D, n: Prop, x: number, y: number, z: number, turn = 0, size = 1): Object3D {
  const o = props[n].clone();
  o.position.set(x, y, z);
  o.rotation.y = turn;
  o.scale.setScalar(size);
  g.add(o);
  return o;
}

/** Join every still mesh under `g` by material. Named moving parts stay their own group, melted the same way inside. */
export function melt(g: Object3D, moving: ReadonlySet<string> = new Set()): Group {
  g.updateMatrixWorld(true);
  const out = new Group(), home = new Matrix4().copy(g.matrixWorld).invert(), piles = new Map<Material, BufferGeometry[]>();
  const walk = (o: Object3D): void => {
    if (o !== g && moving.has(o.name)) {
      const at = new Matrix4().multiplyMatrices(home, o.matrixWorld), part = o instanceof Mesh && !o.children.length ? new Group().add(new Mesh(o.geometry, o.material)) : melt(o, moving);
      if (o instanceof Mesh) (part.children[0] as Mesh).castShadow = o.castShadow;
      at.decompose(part.position, part.quaternion, part.scale);
      // The size it was given goes into the shape, so whoever animates it can start from 1.
      for (const c of part.children) if (part.scale.x !== 1 || part.scale.y !== 1 || part.scale.z !== 1) { c.scale.multiply(part.scale); c.position.multiply(part.scale); }
      part.scale.set(1, 1, 1);
      part.name = o.name;
      out.add(part);
      return;
    }
    if (o instanceof Sprite) {
      const s = o.clone();
      new Matrix4().multiplyMatrices(home, o.matrixWorld).decompose(s.position, s.quaternion, s.scale);
      out.add(s);
    } else if (o instanceof Mesh) {
      const mat = o.material as Material, geo = plain(bakedGeometry(o).applyMatrix4(home));
      if (!piles.has(mat)) piles.set(mat, []);
      piles.get(mat)!.push(geo);
    }
    for (const c of o.children) walk(c);
  };
  walk(g);
  for (const [mat, list] of piles) {
    const m = new Mesh(mergeGeometries(list), mat);
    m.castShadow = m.receiveShadow = !('isMeshBasicMaterial' in mat);
    out.add(m);
  }
  return out;
}

/** The same three attributes for every piece, or they cannot be joined. */
function plain(geo: BufferGeometry): BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo, n = g.getAttribute('position').count;
  if (!g.getAttribute('normal')) g.computeVertexNormals();
  const uv = new Float32Array(n * 2), had = g.getAttribute('uv');
  if (had) for (let i = 0; i < n; i++) { uv[i * 2] = had.getX(i); uv[i * 2 + 1] = had.getY(i); }
  g.setAttribute('uv', new BufferAttribute(uv, 2));
  for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
  g.morphAttributes = {};
  return g;
}

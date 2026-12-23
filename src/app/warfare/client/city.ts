/**
 * city.ts — Ashfall built from the Forge's city kit (scripts/warfare-forge, specs/env/): brick,
 * plaster and concrete walls that join up at corners, supply crates, burnt-out cars, sandbags and
 * iron street lamps, each one baked GLB drawn as instances.
 *
 * Collision never moves: the sim's tiles (sim/map.ts) and props (sim/props.ts) stay the only truth;
 * this file only decides which kit piece stands on each of them. Until the kit has loaded (or if it
 * fails to), the scene keeps its plain box walls and baked props.
 *
 * Kit pieces are in metres with 2 m to a tile (the Forge's convention), so they are drawn at 0.5.
 * Walls run west to east in the kit; corners, T-junctions and wall ends are a post on the tile centre
 * plus a half-wall arm turned toward each wall neighbour.
 */
import { BufferAttribute, BufferGeometry, Matrix4, Mesh, Quaternion, type Material, Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import type { Field, InstanceFields } from './instance-field';
import { Tile, tileAt, type WarMap } from '../sim/map';
import type { Placed, Props } from '../sim/props';
import { inPit, TILE } from '../sim/rules';
import { districtAt, type WallFamily } from './world/districts';

const KIT = 'assets/warfare/models/env/';
/** Metres to tiles. */
const M = 0.5;
/** Cut-away walls (between the camera and you) drop to this fraction of their height. */
const STUMP = 0.15;

/** One kit piece on the map: asset id, tile centre (x, z), turn about the vertical (radians), scale. */
export interface KitPiece { asset: string; x: number; z: number; rot: number; s: number; tile?: number }

const WALLS: Record<WallFamily, { straight: string[]; broken: string[]; post: string; postBroken: string; arm: string; armBroken: string }> = {
  brick: { straight: ['wall_brick', 'wall_brick_window', 'wall_brick_window'], broken: ['wall_brick_broken', 'wall_brick_window_broken'],
    post: 'wall_brick_post', postBroken: 'wall_brick_post_broken', arm: 'wall_brick_arm', armBroken: 'wall_brick_arm_broken' },
  plaster: { straight: ['wall_plaster', 'wall_plaster_window', 'wall_plaster_window'], broken: ['wall_plaster_broken'],
    post: 'wall_brick_post', postBroken: 'wall_brick_post_broken', arm: 'wall_brick_arm', armBroken: 'wall_brick_arm_broken' },
  concrete: { straight: ['wall_concrete', 'wall_concrete_window'], broken: ['wall_concrete_broken'],
    post: 'wall_concrete_post', postBroken: 'wall_concrete_post_broken', arm: 'wall_concrete_arm', armBroken: 'wall_concrete_arm_broken' },
};

/** A stable 0..1 per tile (and salt), so every client dresses the same wall the same way. */
function hash(x: number, y: number, salt = 0): number {
  let h = Math.imul(x * 374761393 + y * 668265263 + salt * 2246822519, 3266489917) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** What a block's walls are: its district's own (client/world/districts.ts), with now and then the other of brick and plaster. */
export function wallWallFamily(tx: number, ty: number): WallFamily {
  const own = districtAt(Math.floor(tx / 12) * 12 + 7, Math.floor(ty / 12) * 12 + 7).wall;
  return own !== 'concrete' && hash(Math.floor(tx / 12), Math.floor(ty / 12), 1) < 0.3 ? (own === 'brick' ? 'plaster' : 'brick') : own;
}

/**
 * The kit pieces for one wall tile. A straight run (wall to the east and west only, or north and south
 * only) gets a full wall; anything else gets a post plus an arm toward each wall neighbour. Walls beside
 * a shell hole (rubble) show the damage. The houses thread can add Door and Window cases here.
 */
export function wallPieces(map: WarMap, tx: number, ty: number): KitPiece[] {
  const n = map.size;
  const wall = (x: number, y: number) => x >= 0 && y >= 0 && x < n && y < n && tileAt(map, x, y) === Tile.Wall;
  const e = wall(tx + 1, ty), w = wall(tx - 1, ty), no = wall(tx, ty - 1), so = wall(tx, ty + 1);
  const hole = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => tileAt(map, tx + dx, ty + dy) === Tile.Rubble);
  const f = WALLS[wallWallFamily(tx, ty)];
  const broken = hole || hash(tx, ty, 2) < 0.12;
  const x = tx + 0.5, z = ty + 0.5, tile = ty * n + tx;
  // The Arena is kept whole: no windows to shoot through, and a pillar as thick as the tile it stops bullets on.
  if (inPit(x * TILE, z * TILE)) {
    if (!e && !w && !no && !so) return [-0.29, 0, 0.29].flatMap(dx => [-0.29, 0, 0.29].map(dz => ({ asset: f.post, x: x + dx, z: z + dz, rot: 0, s: M, tile })));
    if ((e && w) || (no && so)) return [{ asset: f.straight[0], x, z, rot: e ? 0 : Math.PI / 2, s: M, tile }];
    return [{ asset: f.post, x, z, rot: 0, s: M, tile }, ...([[e, 0], [no, Math.PI / 2], [w, Math.PI], [so, -Math.PI / 2]] as const).filter(([ok]) => ok).map(([, rot]) => ({ asset: f.arm, x, z, rot, s: M, tile }))];
  }
  const pick = (list: string[]) => list[Math.floor(hash(tx, ty, 3) * list.length)];
  if ((e && w && !no && !so) || (no && so && !e && !w)) {
    return [{ asset: pick(broken ? f.broken : f.straight), x, z, rot: e ? 0 : Math.PI / 2, s: M, tile }];
  }
  const out: KitPiece[] = [{ asset: broken && hash(tx, ty, 4) < 0.5 ? f.postBroken : f.post, x, z, rot: 0, s: M, tile }];
  // Kit arms point +X; a turn of a about Y sends +X to (cos a, -sin a) in (x, z): north (−z) is +π/2.
  for (const [ok, rot] of [[e, 0], [no, Math.PI / 2], [w, Math.PI], [so, -Math.PI / 2]] as const) {
    if (ok) out.push({ asset: broken && hash(tx, ty, 5 + Math.round(rot * 2)) < 0.5 ? f.armBroken : f.arm, x, z, rot, s: M, tile });
  }
  return out;
}

/** Every kit piece for the map: walls, crates, and the solid props the sim already placed. */
export function planCity(map: WarMap, props: Props): KitPiece[] {
  const n = map.size, out: KitPiece[] = [];
  const crates = ['crate_wood', 'crate_wood', 'crate_wood_open', 'crate_wood_plain'];
  for (let ty = 0; ty < n; ty++) for (let tx = 0; tx < n; tx++) {
    const t = tileAt(map, tx, ty);
    if (map.houseOf?.[ty * n + tx]) continue; // houses bring their own walls (client/houses3d.ts)
    if (t === Tile.Wall) out.push(...wallPieces(map, tx, ty));
    if (t === Tile.Crate) out.push({ asset: crates[Math.floor(hash(tx, ty, 6) * crates.length)], x: tx + 0.5, z: ty + 0.5, rot: ((tx * 13 + ty * 7) % 7) * 0.08, s: M });
  }
  const cars = ['car_wreck', 'car_wreck_red', 'car_wreck_burnt'];
  const add = (list: Placed[], asset: (p: Placed, i: number) => string, s: number) => list.forEach((p, i) => out.push({ asset: asset(p, i), x: p.x, z: p.z, rot: p.rot, s: s * p.s }));
  add(props.cars, (_, i) => cars[i % cars.length], M);
  add(props.bags, () => 'sandbags', M * 1.5);       // the sim's sandbag cover is 1.5 tiles long
  add(props.lamps, () => 'lamp_street', M * 1.2);   // lantern at the baked glow: 0.42 out, 2.2 up
  return out;
}

export interface CityKit {
  /** Every wall, crate and prop, built hidden: show them once their textures are on the GPU. */
  readonly fields: readonly Field[];
  /** Tiles (ty * size + tx) whose walls should drop to stumps; everything else stands. */
  cut(tiles: Set<number>): void;
}

/**
 * A mesh's shape with its own place in the file baked in. Forge pieces store positions as whole numbers that only reach
 * 1, so they are opened up to real numbers first: baked as they were, every house wall was cut off a metre up.
 */
export function bakedGeometry(mesh: Mesh): BufferGeometry {
  const geo = mesh.geometry.clone();
  for (const name of ['position', 'normal', 'tangent']) {
    const a = geo.getAttribute(name);
    if (!a || (a.array instanceof Float32Array && !(a as { isInterleavedBufferAttribute?: boolean }).isInterleavedBufferAttribute)) continue;
    const out = new BufferAttribute(new Float32Array(a.count * a.itemSize), a.itemSize);
    for (let i = 0; i < a.count; i++) for (let k = 0; k < a.itemSize; k++) out.setComponent(i, k, a.getComponent(i, k));
    geo.setAttribute(name, out);
  }
  return geo.applyMatrix4(mesh.matrixWorld);
}

/** Load a model, asking once more if the first try fails: one lost file would cost the whole city. */
export const loadTwice = (loader: GLTFLoader, url: string) => loader.loadAsync(url).catch(() => loader.loadAsync(url));

/** Load the kit pieces the plan uses and add them to `fields`. Rejects if any piece fails to load. */
export async function buildCity(fields: InstanceFields, map: WarMap, props: Props, extra: KitPiece[] = []): Promise<CityKit> {
  const plan = [...planCity(map, props), ...extra];
  const ids = [...new Set(plan.map(p => p.asset))];
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder); // Forge pieces are meshopt-compressed
  const parts = new Map<string, { geo: BufferGeometry; mat: Material }>();
  await Promise.all(ids.map(async id => {
    const gltf = await loadTwice(loader, KIT + id + '.glb');
    gltf.scene.updateMatrixWorld(true);
    let found: Mesh | null = null;
    gltf.scene.traverse(o => { if (!found && (o as Mesh).isMesh) found = o as Mesh; });
    if (!found) throw new Error(`city kit: ${id} has no mesh`);
    const mesh = found as Mesh;
    parts.set(id, { geo: bakedGeometry(mesh), mat: mesh.material as Material });
  }));

  const byAsset = new Map<string, KitPiece[]>();
  for (const p of plan) {
    if (!byAsset.has(p.asset)) byAsset.set(p.asset, []);
    byAsset.get(p.asset)!.push(p);
  }
  const m = new Matrix4(), q = new Quaternion(), up = new Vector3(0, 1, 0), pos = new Vector3(), scl = new Vector3();
  const place = (p: KitPiece, low: boolean) => m.compose(pos.set(p.x, 0, p.z), q.setFromAxisAngle(up, p.rot), scl.set(p.s, low ? p.s * STUMP : p.s, p.s));
  /** Per wall tile, where its instances live, for the cut-away. */
  const byTile = new Map<number, { field: Field; i: number; p: KitPiece }[]>();
  const made: Field[] = [];
  for (const [id, list] of byAsset) {
    const { geo, mat } = parts.get(id)!;
    const field = fields.add(geo, mat, list.map(p => place(p, false).clone()), { name: 'city:' + id, on: false });
    made.push(field);
    list.forEach((p, i) => {
      if (p.tile === undefined) return;
      if (!byTile.has(p.tile)) byTile.set(p.tile, []);
      byTile.get(p.tile)!.push({ field, i, p });
    });
  }

  let low = new Set<number>();
  return {
    fields: made,
    cut(tiles: Set<number>): void {
      const set = (k: number, down: boolean) => {
        for (const r of byTile.get(k) ?? []) fields.set(r.field, r.i, place(r.p, down));
      };
      for (const k of low) if (!tiles.has(k)) set(k, false);
      for (const k of tiles) if (!low.has(k)) set(k, true);
      low = new Set(tiles);
    },
  };
}

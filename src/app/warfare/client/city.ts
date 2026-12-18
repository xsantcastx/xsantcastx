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
import { BufferGeometry, InstancedMesh, Matrix4, Mesh, Quaternion, type Material, type Scene, Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { Tile, tileAt, type WarMap } from '../sim/map';
import type { Placed, Props } from '../sim/props';

const KIT = 'assets/warfare/models/env/';
/** Metres to tiles. */
const M = 0.5;
/** Cut-away walls (between the camera and you) drop to this fraction of their height. */
const STUMP = 0.15;

/** One kit piece on the map: asset id, tile centre (x, z), turn about the vertical (radians), scale. */
export interface KitPiece { asset: string; x: number; z: number; rot: number; s: number; tile?: number }

type Family = 'brick' | 'plaster' | 'concrete';
const WALLS: Record<Family, { straight: string[]; broken: string[]; post: string; postBroken: string; arm: string; armBroken: string }> = {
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

/** District look by location (the map preview): concrete at the Docks and the Military Base, brick or plaster by block elsewhere. */
export function wallFamily(tx: number, ty: number): Family {
  if ((tx >= 70 && ty >= 30 && ty < 66) || (tx < 26 && ty >= 48 && ty < 72)) return 'concrete';
  return hash(Math.floor(tx / 12), Math.floor(ty / 12), 1) < 0.6 ? 'brick' : 'plaster';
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
  const f = WALLS[wallFamily(tx, ty)];
  const broken = hole || hash(tx, ty, 2) < 0.12;
  const x = tx + 0.5, z = ty + 0.5, tile = ty * n + tx;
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
  /** Tiles (ty * size + tx) whose walls should drop to stumps; everything else stands. */
  cut(tiles: Set<number>): void;
}

/** Load the kit pieces the plan uses and add them to the scene as instances. Rejects if any piece fails to load. */
/** Tiles per side of one culling chunk. */
const CHUNK = 12;

export async function buildCity(scene: Scene, map: WarMap, props: Props, extra: KitPiece[] = []): Promise<CityKit> {
  const plan = [...planCity(map, props), ...extra];
  const ids = [...new Set(plan.map(p => p.asset))];
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder); // Forge pieces are meshopt-compressed
  const parts = new Map<string, { geo: BufferGeometry; mat: Material }>();
  await Promise.all(ids.map(async id => {
    const gltf = await loader.loadAsync(KIT + id + '.glb');
    gltf.scene.updateMatrixWorld(true);
    let found: Mesh | null = null;
    gltf.scene.traverse(o => { if (!found && (o as Mesh).isMesh) found = o as Mesh; });
    if (!found) throw new Error(`city kit: ${id} has no mesh`);
    const mesh = found as Mesh;
    parts.set(id, { geo: mesh.geometry.clone().applyMatrix4(mesh.matrixWorld), mat: mesh.material as Material });
  }));

  // One InstancedMesh per asset per CHUNK x CHUNK tiles, so the camera and the shadow pass can skip
  // what is off screen (one mesh for the whole map draws every wall in Ashfall every frame).
  const byAsset = new Map<string, KitPiece[]>();
  for (const p of plan) {
    const key = p.asset + '@' + Math.floor(p.x / CHUNK) + ',' + Math.floor(p.z / CHUNK);
    if (!byAsset.has(key)) byAsset.set(key, []);
    byAsset.get(key)!.push(p);
  }
  const m = new Matrix4(), q = new Quaternion(), up = new Vector3(0, 1, 0), pos = new Vector3(), scl = new Vector3();
  const place = (p: KitPiece, low: boolean) => m.compose(pos.set(p.x, 0, p.z), q.setFromAxisAngle(up, p.rot), scl.set(p.s, low ? p.s * STUMP : p.s, p.s));
  /** Per wall tile, where its instances live, for the cut-away. */
  const byTile = new Map<number, { mesh: InstancedMesh; i: number; p: KitPiece }[]>();
  for (const [key, list] of byAsset) {
    const id = key.slice(0, key.indexOf('@'));
    const { geo, mat } = parts.get(id)!;
    const mesh = new InstancedMesh(geo, mat, list.length);
    list.forEach((p, i) => {
      mesh.setMatrixAt(i, place(p, false));
      if (p.tile !== undefined) {
        if (!byTile.has(p.tile)) byTile.set(p.tile, []);
        byTile.get(p.tile)!.push({ mesh, i, p });
      }
    });
    mesh.computeBoundingSphere();
    mesh.castShadow = true; mesh.receiveShadow = true;
    mesh.name = 'city:' + key;
    scene.add(mesh);
  }

  let low = new Set<number>();
  return {
    cut(tiles: Set<number>): void {
      const dirty = new Set<InstancedMesh>();
      const set = (k: number, down: boolean) => {
        for (const r of byTile.get(k) ?? []) { r.mesh.setMatrixAt(r.i, place(r.p, down)); dirty.add(r.mesh); }
      };
      for (const k of low) if (!tiles.has(k)) set(k, false);
      for (const k of tiles) if (!low.has(k)) set(k, true);
      low = new Set(tiles);
      for (const mesh of dirty) mesh.instanceMatrix.needsUpdate = true;
    },
  };
}

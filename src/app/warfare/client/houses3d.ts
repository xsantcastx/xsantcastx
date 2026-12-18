/**
 * houses3d.ts — the enterable houses drawn from the Forge's interior kit (scripts/warfare-forge,
 * house.py lays out each prefab; the layouts ship as assets/warfare/prefabs/<id>.json).
 *
 * Three layers, all keyed to the sim's houses (sim/houses.ts):
 *  - statics: floors, walls, furniture and clutter, handed to client/city.ts so they instance and cut
 *    away with the rest of the city;
 *  - openings: each door and window draws the kit piece for its state (closed, open, damaged, broken,
 *    boarded 1-3), swapped when the sim says it changed;
 *  - roofs: one per house, faded out while you are inside it (Project Zomboid's cut-away).
 */
import { BufferGeometry, InstancedMesh, Matrix4, Mesh, type Material, MeshStandardMaterial, Quaternion, type Scene, Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { DOOR_HP, type House, type Opening, WINDOW_HP } from '../sim/houses';
import type { WarMap } from '../sim/map';
import { TILE } from '../sim/rules';
import type { KitPiece } from './city';

const KIT = 'assets/warfare/models/env/';
const PREFABS = 'assets/warfare/prefabs/';
const M = 0.5;
/** Seconds for a roof to fade in or out. */
const FADE_S = 0.35;
/** Roof opacity while you stand just behind the house, so it never hides you. */
const BEHIND = 0.3;

/** A prefab layout as shipped: [asset, tx, ty, rot°, dx, dy, layer] in the unturned plan. */
interface Layout { id: string; size: [number, number]; pieces: [string, number, number, number, number, number, string][] }

/** Where a layout piece lands on the map for a house turned `rot` quarter turns clockwise. */
function placePiece(h: House, size: [number, number], p: Layout['pieces'][number]): { x: number; z: number; rot: number; tx: number; ty: number } {
  let [w, hh] = size;
  let u = p[1] + 0.5 + p[4], v = p[2] + 0.5 + p[5];
  let tx = p[1], ty = p[2];
  for (let k = 0; k < h.rot; k++) {
    [u, v] = [hh - v, u];
    [tx, ty] = [hh - 1 - ty, tx];
    [w, hh] = [hh, w];
  }
  // Clockwise on the map (y down) is clockwise seen from above: the kit's turn goes the other way.
  return { x: h.x0 + u, z: h.y0 + v, rot: ((p[3] - 90 * h.rot) * Math.PI) / 180, tx: h.x0 + tx, ty: h.y0 + ty };
}

/** The kit piece for a door or window in its current state. */
export function openingAsset(o: Opening): string {
  if (o.kind === 'window') {
    if (o.planks) return `window_brick_boarded_${o.planks}`;
    if (o.broken) return 'window_brick_broken';
    return o.hp < WINDOW_HP * 0.5 ? 'window_brick_cracked' : 'window_brick';
  }
  if (o.inner) return o.broken ? 'door_interior_broken' : o.open ? 'door_interior_open' : 'door_interior';
  if (o.planks) return `door_brick_boarded_${o.planks}`;
  if (o.broken) return 'door_brick_broken';
  if (o.open) return 'door_brick_open';
  return o.hp < DOOR_HP * 0.5 ? 'door_brick_damaged' : 'door_brick';
}
const OPENING_ASSETS = [
  'window_brick', 'window_brick_cracked', 'window_brick_broken', 'window_brick_boarded_1', 'window_brick_boarded_2', 'window_brick_boarded_3',
  'door_interior', 'door_interior_open', 'door_interior_broken',
  'door_brick', 'door_brick_open', 'door_brick_damaged', 'door_brick_broken', 'door_brick_boarded_1', 'door_brick_boarded_2', 'door_brick_boarded_3',
];

export interface HousePlan {
  /** Floors, walls, furniture and clutter for client/city.ts (walls carry their tile for the cut-away). */
  statics: KitPiece[];
  /** Per opening tile: where its piece stands. */
  openings: Map<number, { x: number; z: number; rot: number }>;
  roofs: { house: number; piece: KitPiece }[];
}

/** Fetch the prefab layouts the map uses and place every piece. */
export async function planHouses(map: WarMap): Promise<HousePlan> {
  const plan: HousePlan = { statics: [], openings: new Map(), roofs: [] };
  if (!map.houses?.length) return plan;
  const ids = [...new Set(map.houses.map(h => h.prefab))];
  const layouts = new Map<string, Layout>();
  await Promise.all(ids.map(async id => {
    const res = await fetch(PREFABS + id + '.json');
    if (!res.ok) throw new Error(`house layout ${id}: ${res.status}`);
    layouts.set(id, await res.json() as Layout);
  }));
  const n = map.size;
  for (const h of map.houses) {
    const lay = layouts.get(h.prefab)!;
    for (const p of lay.pieces) {
      const at = placePiece(h, lay.size, p);
      const tile = at.ty * n + at.tx;
      const piece: KitPiece = { asset: p[0], x: at.x, z: at.z, rot: at.rot, s: M };
      if (p[6] === 'roof') { plan.roofs.push({ house: h.id, piece }); continue; }
      if (map.openings?.has(tile) && (p[0].startsWith('door_') || p[0].startsWith('window_'))) {
        plan.openings.set(tile, { x: at.x, z: at.z, rot: at.rot });
        continue;
      }
      if (p[6] === 'wall') piece.tile = tile;
      plan.statics.push(piece);
    }
  }
  return plan;
}

export interface HouseArt {
  /** A door or window changed in the sim: redraw it. */
  refresh(tile: number): void;
  /** Each frame: fade the roof of the house you are in (px, py in world pixels; -1 when dead). */
  update(px: number, py: number, dt: number): void;
}

/** Draw the openings and roofs. Rejects if any piece fails to load. */
export async function buildHouseArt(scene: Scene, map: WarMap, plan: HousePlan): Promise<HouseArt> {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder); // Forge pieces are meshopt-compressed
  const parts = new Map<string, { geo: BufferGeometry; mat: Material }>();
  const want = [...new Set([...OPENING_ASSETS, ...plan.roofs.map(r => r.piece.asset)])];
  await Promise.all(want.map(async id => {
    const gltf = await loader.loadAsync(KIT + id + '.glb');
    gltf.scene.updateMatrixWorld(true);
    let found: Mesh | null = null;
    gltf.scene.traverse(o => { if (!found && (o as Mesh).isMesh) found = o as Mesh; });
    if (!found) throw new Error(`house kit: ${id} has no mesh`);
    const mesh = found as Mesh;
    parts.set(id, { geo: mesh.geometry.clone().applyMatrix4(mesh.matrixWorld), mat: mesh.material as Material });
  }));

  // Openings: one InstancedMesh per state piece, a slot per opening; the slot of every state but the
  // current one is scaled to nothing.
  const tiles = [...plan.openings.keys()];
  const slot = new Map(tiles.map((t, i) => [t, i]));
  const meshes = new Map<string, InstancedMesh>();
  const m = new Matrix4(), q = new Quaternion(), up = new Vector3(0, 1, 0), pos = new Vector3(), scl = new Vector3();
  const zero = new Matrix4().makeScale(0, 0, 0);
  for (const id of OPENING_ASSETS) {
    const { geo, mat } = parts.get(id)!;
    const mesh = new InstancedMesh(geo, mat, Math.max(1, tiles.length));
    for (let i = 0; i < mesh.count; i++) mesh.setMatrixAt(i, zero);
    mesh.castShadow = true; mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    mesh.name = 'house:' + id;
    meshes.set(id, mesh);
    scene.add(mesh);
  }
  const shown = new Map<number, string>();
  const refresh = (tile: number) => {
    const o = map.openings?.get(tile), at = plan.openings.get(tile), i = slot.get(tile);
    if (!o || !at || i === undefined) return;
    const id = openingAsset(o);
    const was = shown.get(tile);
    if (was === id) return;
    if (was) { const old = meshes.get(was)!; old.setMatrixAt(i, zero); old.instanceMatrix.needsUpdate = true; }
    const mesh = meshes.get(id)!;
    mesh.setMatrixAt(i, m.compose(pos.set(at.x, 0, at.z), q.setFromAxisAngle(up, at.rot), scl.set(M, M, M)));
    mesh.instanceMatrix.needsUpdate = true;
    shown.set(tile, id);
  };
  for (const t of tiles) refresh(t);

  // Roofs: their own mesh and material each, so one can fade without the others.
  const roofs = plan.roofs.map(r => {
    const { geo, mat } = parts.get(r.piece.asset)!;
    const own = (mat as MeshStandardMaterial).clone();
    own.transparent = true;
    const mesh = new Mesh(geo, own);
    mesh.position.set(r.piece.x, 0, r.piece.z);
    mesh.rotation.y = r.piece.rot;
    mesh.scale.setScalar(r.piece.s);
    mesh.castShadow = true;
    mesh.name = 'roof:' + r.house;
    scene.add(mesh);
    return { house: r.house, mesh, mat: own, a: 1 };
  });

  return {
    refresh,
    update(px: number, py: number, dt: number): void {
      const tx = Math.floor(px / TILE), ty = Math.floor(py / TILE);
      const inside = px >= 0 && map.houseOf && tx >= 0 && ty >= 0 && tx < map.size && ty < map.size ? map.houseOf[ty * map.size + tx] - 1 : -1;
      const k = Math.min(1, dt / FADE_S);
      for (const r of roofs) {
        // Inside: the roof lifts away. Just behind the house (the roof between the camera and you): see-through.
        const h = map.houses![r.house];
        const near = px >= 0 && tx >= h.x0 - 2 && ty >= h.y0 - 2 && tx < h.x0 + h.w + 2 && ty < h.y0 + h.h + 2;
        const behind = near && tx + ty < h.x0 + h.y0 + (h.w + h.h) / 2;
        const target = r.house === inside ? 0 : behind ? BEHIND : 1;
        if (r.a === target) continue;
        r.a = Math.abs(target - r.a) <= k ? target : r.a + Math.sign(target - r.a) * k;
        r.mat.opacity = r.a;
        r.mat.depthWrite = r.a > 0.99;
        r.mesh.visible = r.a > 0.01;
        r.mesh.castShadow = r.a > 0.5;
      }
    },
  };
}

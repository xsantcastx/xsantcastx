/**
 * scenery.ts: what has grown and what was dropped: grass in the seams, ferns, brush, branches, rubbish bags, cartons,
 * tyres, stumps, covers in the road. Real plants and things, scanned (Poly Haven, CC0; scripts/warfare-world/models.mjs).
 *
 * None of it stops anybody, so all of it is low, and the bigger pieces keep to walls and out of the lanes that leave a
 * safe zone and the steps in front of a door.
 */
import { type BufferGeometry, DoubleSide, Matrix4, type Mesh, type MeshStandardMaterial, Quaternion, Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { pitTile, Tile, tileAt, type WarMap } from '../../sim/map';
import { laneDistance, type Lane } from '../../sim/props';
import { EXIT_WIDTH, TILE } from '../../sim/rules';
import type { InstanceFields } from '../instance-field';
import { districtAt } from './districts';
import { hash } from './pile';

type Kind = 'tuft' | 'tuft_low' | 'weed' | 'fern' | 'shrub' | 'branches' | 'trashbag' | 'carton' | 'tyre' | 'manhole' | 'stump';
/** Metres to tiles, times how much bigger than life it is drawn: the soldiers are too. `cast`: throws a shadow. */
const SIZE: Readonly<Record<Kind, readonly [number, boolean]>> = {
  tuft: [2.6, false], tuft_low: [2.4, false], weed: [2.1, false], fern: [1.5, false], shrub: [0.5, true], branches: [1.1, false],
  trashbag: [0.75, true], carton: [0.72, true], tyre: [0.72, false], manhole: [0.95, false], stump: [0.42, true],
};
/** How many of each beside a wall, per tile, and in open ground. */
type Mix = Partial<Record<Kind, readonly [number, number]>>;
const GROWS: Readonly<Record<string, Mix>> = {
  haven: { tuft_low: [0.25, 0.04], branches: [0.04, 0.01] },
  docks: { tuft_low: [0.2, 0.03], carton: [0.12, 0.01], tyre: [0.1, 0.02], trashbag: [0.08, 0] },
  plant: { weed: [0.3, 0.05], tuft_low: [0.2, 0.05], branches: [0.06, 0.03], tyre: [0.05, 0.01] },
  rail: { tuft: [0.35, 0.09], weed: [0.25, 0.05], branches: [0.08, 0.02], tyre: [0.05, 0] },
  woods: { tuft: [0.9, 0.55], tuft_low: [0.6, 0.5], fern: [0.7, 0.28], shrub: [0.38, 0.05], branches: [0.2, 0.12], stump: [0.05, 0.02] },
  base: { tuft_low: [0.3, 0.08], tuft: [0.12, 0.02], tyre: [0.12, 0.01], carton: [0.08, 0] },
  suburbs: { tuft: [0.7, 0.4], tuft_low: [0.4, 0.4], shrub: [0.34, 0.03], weed: [0.2, 0.08], trashbag: [0.1, 0.01], fern: [0.1, 0.03] },
  mall: { trashbag: [0.26, 0.02], carton: [0.22, 0.03], tuft_low: [0.15, 0.03], weed: [0.12, 0.02] },
  hive: { branches: [0.3, 0.1], weed: [0.12, 0.03], stump: [0.05, 0.01] },
  core: {},
  hospital: { tuft: [0.35, 0.12], fern: [0.2, 0.05], shrub: [0.2, 0.02], trashbag: [0.1, 0], weed: [0.2, 0.05] },
};
/** Upright things that would be in the way of a door or a gate. */
const BULKY: readonly Kind[] = ['shrub', 'trashbag', 'carton', 'stump'];

/** Where everything goes: x, z, turn, scale. The same for everyone, though only a picture. */
export function planScenery(map: WarMap, exits: readonly Lane[]): Map<Kind, number[][]> {
  const n = map.size, out = new Map<Kind, number[][]>();
  const put = (k: Kind, x: number, z: number, turn: number, s: number) => { if (!out.has(k)) out.set(k, []); out.get(k)!.push([x, z, turn, s * SIZE[k][0]]); };
  for (let y = 1; y < n - 1; y++) for (let x = 1; x < n - 1; x++) {
    const t = tileAt(map, x, y);
    if ((t !== Tile.Ground && t !== Tile.Road && t !== Tile.Rubble) || pitTile(map, x, y)) continue;
    const d = districtAt(x, y);
    if (t === Tile.Road) {
      if (x % 12 === 1 && y % 12 === 7 && hash(x, y, 101) < 0.7) put('manhole', x + 0.5, y + 0.5, hash(x, y, 102) * 6, 1);
    }
    const sides = [[1, 0], [-1, 0], [0, 1], [0, -1]], wall = sides.find(([dx, dy]) => tileAt(map, x + dx, y + dy) === Tile.Wall);
    const door = [-1, 0, 1].some(i => [-1, 0, 1].some(j => tileAt(map, x + i, y + j) === Tile.Door));
    let salt = 110;
    for (const [kind, [beside, open]] of Object.entries(GROWS[d.id]) as [Kind, readonly [number, number]][]) {
      // In clumps: plenty here, next to nothing round the corner.
      const chance = (wall ? beside : open) * (t === Tile.Road ? 0.35 : 1) * (hash(x >> 1, y >> 1, salt) < 0.45 ? 1.9 : 0.25);
      for (let i = 0; i < 3; i++) {
        salt += 5;
        if (hash(x, y, salt) >= chance) continue;
        // Beside a wall it leans on it; elsewhere it lies anywhere on the tile.
        const off = 0.22 + 0.16 * hash(x, y, salt + 1), along = (hash(x, y, salt + 2) - 0.5) * 0.9;
        const px = x + 0.5 + (wall ? wall[0] * off + (wall[0] ? 0 : along) : along), pz = y + 0.5 + (wall ? wall[1] * off + (wall[1] ? 0 : along) : (hash(x, y, salt + 1) - 0.5) * 0.9);
        if (BULKY.includes(kind) && (door || (t === Tile.Road) || exits.some(e => laneDistance(e, px * TILE, pz * TILE) < EXIT_WIDTH / 2 + 10))) continue;
        put(kind, px, pz, hash(x, y, salt + 3) * 6.28, 0.75 + 0.5 * hash(x, y, salt + 4));
      }
    }
  }
  return out;
}

const PATH = 'assets/warfare/world/';

/** Loads the models and adds them to the fields. `phone` keeps two in three of what grows. */
export async function growScenery(fields: InstanceFields, map: WarMap, exits: readonly Lane[], phone: boolean): Promise<void> {
  const loader = new GLTFLoader(), up = new Vector3(0, 1, 0);
  await Promise.all([...planScenery(map, exits)].map(async ([kind, list]) => {
    const { scene } = await loader.loadAsync(PATH + kind + '.glb');
    scene.updateMatrixWorld(true);
    let mesh: Mesh | undefined;
    scene.traverse(o => { if ((o as Mesh).isMesh) mesh ??= o as Mesh; });
    if (!mesh) return;
    const mat = mesh.material as MeshStandardMaterial, geo = mesh.geometry as BufferGeometry, own = mesh.matrixWorld;
    if (mat.alphaTest || mat.transparent) { mat.alphaTest = 0.4; mat.transparent = false; mat.side = DoubleSide; }
    mat.metalness = 0;
    if (kind === 'carton') mat.color.setHex(0x8f7f6c);
    const kept = phone && mat.alphaTest ? list.filter((_, i) => i % 3) : list;
    fields.add(geo, mat, kept.map(([x, z, turn, s]) => new Matrix4().compose(new Vector3(x, 0, z), new Quaternion().setFromAxisAngle(up, turn), new Vector3(s, s, s)).multiply(own)), { name: 'world:' + kind, cast: SIZE[kind][1] });
  }));
}

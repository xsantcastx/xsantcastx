/**
 * Street furniture and camp props of Ashfall, placed from the map and a seed so every client and the server
 * get the same ones (moved out of client/dressing.ts, 2026-12-18). The renderer draws them; the sim turns
 * the solid ones into low cover (`coverOf`), so nothing that looks solid can be walked or shot through
 * (owner's playtest: zombies walked through the cover he hid behind).
 */
import { rng, Tile, tileAt, type WarMap } from './map';
import { HAVEN_RADIUS, MAP_PX, OUTPOST_RADIUS, OUTPOSTS, TILE } from './rules';

const BLOCK = 12, ROAD = 3;

/** A prop in tile units: centre (x, z), turn about the vertical, scale. */
export interface Placed { x: number; z: number; rot: number; s: number }

/** Haven's fire pit sits this far (in tiles) from the centre, up the screen from where you spawn. */
export const HAVEN_FIRE: readonly [number, number] = [-2.3, -2.3];

export interface Props {
  debris: Placed[]; bones: Placed[]; cars: Placed[]; bags: Placed[]; hogs: Placed[]; lamps: Placed[];
  blood: Placed[]; puddles: Placed[]; scorch: Placed[]; ash: Placed[]; kerbs: Placed[]; camps: Placed[];
  tents: Placed[]; pit: Placed;
  /** The generator, left where placement finished, for anything the renderer still rolls (lamp flicker). */
  r: () => number;
}

export function placeProps(map: WarMap, seed = 7): Props {
  const r = rng(seed);
  const n = map.size;
  const at = (x: number, y: number) => tileAt(map, Math.floor(x), Math.floor(y));
  const nearWall = (tx: number, ty: number) => [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => tileAt(map, tx + dx, ty + dy) === Tile.Wall);

  const debris: Placed[] = [], bones: Placed[] = [], cars: Placed[] = [], bags: Placed[] = [], hogs: Placed[] = [], lamps: Placed[] = [];
  const blood: Placed[] = [], puddles: Placed[] = [], scorch: Placed[] = [], ash: Placed[] = [];
  const jit = (k = 0.3) => (r() - 0.5) * k;

  for (let ty = 1; ty < n - 1; ty++) for (let tx = 1; tx < n - 1; tx++) {
    const t = tileAt(map, tx, ty);
    const cx = tx + 0.5, cz = ty + 0.5;
    if (t === Tile.Rubble && r() < 0.8) debris.push({ x: cx + jit(0.5), z: cz + jit(0.5), rot: r() * 6.3, s: 0.8 + r() * 0.6 });
    if ((t === Tile.Ground || t === Tile.Floor) && nearWall(tx, ty) && r() < 0.14) debris.push({ x: cx + jit(0.4), z: cz + jit(0.4), rot: r() * 6.3, s: 0.6 + r() * 0.4 });
    if ((t === Tile.Ground || t === Tile.Road || t === Tile.Floor) && r() < 0.012) bones.push({ x: cx + jit(), z: cz + jit(), rot: r() * 6.3, s: 0.9 + r() * 0.3 });
    if ((t === Tile.Road || t === Tile.Ground) && r() < 0.025) blood.push({ x: cx + jit(), z: cz + jit(), rot: r() * 6.3, s: 0.8 + r() * 1.2 });
    if (t === Tile.Road && r() < 0.03) puddles.push({ x: cx + jit(), z: cz + jit(), rot: r() * 6.3, s: 1.1 + r() * 1.4 });
    if ((t === Tile.Road || t === Tile.Ground || t === Tile.Rubble) && r() < 0.012) scorch.push({ x: cx + jit(), z: cz + jit(), rot: r() * 6.3, s: 1.4 + r() * 1.4 });
    if (t !== Tile.Wall && t !== Tile.Crate && r() < 0.035) ash.push({ x: cx + jit(), z: cz + jit(), rot: r() * 6.3, s: 1.2 + r() * 1.8 });
  }

  // Street furniture by road segment: a burnt car against one kerb, sometimes a barricade on the other.
  for (let by = 0; by < n; by += BLOCK) for (let bx = 0; bx < n; bx += BLOCK) {
    for (const horizontal of [true, false]) {
      const along = (horizontal ? bx : by) + ROAD + 2 + r() * (BLOCK - ROAD - 4);
      const kerb = r() < 0.5 ? 0.55 : ROAD - 0.55;
      const across = (horizontal ? by : bx) + kerb;
      const x = horizontal ? along : across, z = horizontal ? across : along;
      const rot = (horizontal ? 0 : Math.PI / 2) + (r() < 0.5 ? 0 : Math.PI) + jit(0.4);
      const dx = horizontal ? 1.1 : 0, dz = horizontal ? 0 : 1.1;
      if (r() < 0.55 && [-1, 0, 1].every(k => at(x + dx * k, z + dz * k) === Tile.Road)) cars.push({ x, z, rot, s: 1 });
      if (r() < 0.35) {
        const a2 = (horizontal ? bx : by) + ROAD + 2 + r() * (BLOCK - ROAD - 4);
        const k2 = ROAD - kerb;
        const x2 = horizontal ? a2 : (horizontal ? by : bx) + k2, z2 = horizontal ? (horizontal ? by : bx) + k2 : a2;
        if (at(x2, z2) === Tile.Road) (r() < 0.6 ? bags : hogs).push({ x: x2, z: z2, rot: rot + jit(0.6), s: 1 });
      }
    }
    // A lamp post on the pavement at one corner of each block, its arm out over the road.
    const corner = Math.floor(r() * 4);
    const lx = corner % 2 ? bx + BLOCK - 0.3 : bx + ROAD + 0.3, lz = corner < 2 ? by + ROAD + 0.3 : by + BLOCK - 0.3;
    const road = { x: corner % 2 ? lx + 1 : lx - 1, z: corner < 2 ? lz - 1 : lz + 1 };
    if (at(lx, lz) === Tile.Ground) lamps.push({ x: lx, z: lz, rot: Math.atan2(-(road.z - lz), road.x - lx), s: 1 });
  }

  // Kerbs where a road meets pavement, dirt or rubble.
  const kerbs: Placed[] = [];
  for (let ty = 1; ty < n - 1; ty++) for (let tx = 1; tx < n - 1; tx++) {
    if (tileAt(map, tx, ty) !== Tile.Road) continue;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const o = tileAt(map, tx + dx, ty + dy);
      if (o === Tile.Road || o === Tile.Plaza || o === Tile.Wall) continue;
      kerbs.push({ x: tx + 0.5 + dx * 0.5, z: ty + 0.5 + dy * 0.5, rot: dx ? Math.PI / 2 : 0, s: 1 });
    }
  }
  // Haven and the Outposts: sandbag arcs round the edge with gaps to walk through, and supplies
  // stacked by the braziers.
  const camps: Placed[] = [];
  const ring = (cx: number, cz: number, rad: number, every: number) => {
    const count = Math.round((Math.PI * 2 * rad) / 1.7);
    for (let i = 0; i < count; i++) {
      if (i % every === every - 1) continue;
      const a = (i / count) * Math.PI * 2;
      const x = cx + Math.cos(a) * rad, z = cz + Math.sin(a) * rad;
      if (at(x, z) !== Tile.Plaza) continue;
      bags.push({ x, z, rot: Math.atan2(-Math.cos(a), -Math.sin(a)), s: 1 });
    }
  };
  const hc = MAP_PX / 2 / TILE;
  ring(hc, hc, HAVEN_RADIUS / TILE + 0.55, 4);
  for (const o of OUTPOSTS) ring(o.x / TILE, o.y / TILE, OUTPOST_RADIUS / TILE + 0.55, 3);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.3;
    const rad = HAVEN_RADIUS / TILE - 1.4;
    camps.push({ x: hc + Math.cos(a) * rad, z: hc + Math.sin(a) * rad, rot: -a + Math.PI / 2, s: 1 });
  }

  const tents: Placed[] = [0.95, 2.55, 4.3].map(a => {
    const rad = HAVEN_RADIUS / TILE - 2.6;
    return { x: hc + Math.cos(a) * rad, z: hc + Math.sin(a) * rad, rot: -a, s: 1 };
  });
  const pit: Placed = { x: hc + HAVEN_FIRE[0], z: hc + HAVEN_FIRE[1], rot: 0.4, s: 1 };
  return { debris, bones, cars, bags, hogs, lamps, blood, puddles, scorch, ash, kerbs, camps, tents, pit, r };
}

/** A solid prop as the sim sees it: a circle (map px) and the height of its top in soldier heights. */
export interface Cover { x: number; y: number; r: number; h: number }

/**
 * The solid props as circles: a car is three along its length, a sandbag wall two, a steel hedgehog,
 * lamp post, tent, supply stack and the fire pit one each. Kerbs, debris, bones and decals stay walk-over.
 */
export function coverOf(p: Props): Cover[] {
  const out: Cover[] = [];
  const along = (q: Placed, offsets: number[], r: number, h: number) => {
    // The renderer turns a prop by `rot` about the vertical: its length axis is (cos rot, -sin rot) in (x, z).
    const ax = Math.cos(q.rot), az = -Math.sin(q.rot);
    for (const o of offsets) out.push({ x: (q.x + ax * o * q.s) * TILE, y: (q.z + az * o * q.s) * TILE, r: r * q.s * TILE, h });
  };
  for (const c of p.cars) along(c, [-0.62, 0, 0.62], 0.42, 0.8);
  for (const b of p.bags) along(b, [-0.4, 0.4], 0.36, 0.5);
  for (const g of p.hogs) along(g, [0], 0.34, 0.6);
  for (const l of p.lamps) along(l, [0], 0.13, 2.4);
  for (const t of p.tents) along(t, [-0.4, 0.4], 0.42, 0.65);
  for (const c of p.camps) along(c, [0], 0.3, 0.3);
  along(p.pit, [0], 0.5, 0.3);
  return out;
}

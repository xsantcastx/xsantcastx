/**
 * map.ts — Ashfall, the first Warfare map: a ruined city laid out like a crater, Haven in the middle.
 *
 * Generated from a seed so the server and every client build the same tiles without sending them.
 * Streets run on a 12-tile grid; each block holds a broken building (walls with doors and holes,
 * rubble, supply crates). The Haven square in the centre is open paving.
 */
import type { BattlePlan } from './battle-map';
import type { Cover } from './props';
import { openingBlocksMove, openingBlocksSight, stampHouses, type HouseData } from './houses';
import { CRATE_HEIGHT, HAVEN_RADIUS, inPit, MAP_PX, MAP_TILES, OUTPOST_RADIUS, OUTPOSTS, PIT, TILE } from './rules';

export const Tile = {
  Ground: 0,
  Road: 1,
  Wall: 2,
  Rubble: 3,
  Plaza: 4,
  Crate: 5,
  Floor: 6,
  /** A door or a window of a house (sim/houses.ts): its state is in WarMap.openings. */
  Door: 7,
  Window: 8,
  /** House furniture: low pieces are cover like a crate, tall ones block sight (WarMap.furniture). */
  Furniture: 9,
} as const;
export type Tile = (typeof Tile)[keyof typeof Tile];

export interface WarMap extends Partial<HouseData> {
  size: number;
  tiles: Uint8Array;
  /** The city before the Arena's pit was dug: street furniture is placed from it, so the pit moves nothing elsewhere. */
  undug?: Uint8Array;
  /** The zones, bases and plots of a zone battle (sim/battle-map.ts). Missing on Ashfall, the war's own map. */
  battle?: BattlePlan;
  /** Solid props (sandbags, cars, hedgehogs…) as circles, from sim/props.ts; set by `attachCover`. */
  cover?: Cover[];
  /** Tile index → indexes into `cover` of every circle that reaches into that tile. */
  coverCells?: Map<number, number[]>;
  /** Tiles you can search besides crates: cupboards and fridges in the houses, car wrecks in the streets (sim/props.ts stashesOf). */
  stash?: Map<number, 'home' | 'car'>;
}

/** Index solid props by the tiles they touch, so collision and rays only look at nearby ones. */
export function attachCover(map: WarMap, cover: readonly Cover[]): void {
  map.cover = [];
  map.coverCells = new Map();
  for (const c of cover) addCover(map, c);
}

/** One more solid thing, standing up mid-game (a turret, a wall somebody built). Returns its index in `map.cover`; paths need `replan` (sim/nav.ts) as well. */
export function addCover(map: WarMap, c: Cover): number {
  const cells = (map.coverCells ??= new Map()), i = (map.cover ??= []).push(c) - 1;
  for (let ty = Math.floor((c.y - c.r) / TILE); ty <= Math.floor((c.y + c.r) / TILE); ty++) {
    for (let tx = Math.floor((c.x - c.r) / TILE); tx <= Math.floor((c.x + c.r) / TILE); tx++) {
      const k = ty * map.size + tx, list = cells.get(k);
      if (list) list.push(i); else cells.set(k, [i]);
    }
  }
  return i;
}

/** It is gone again. The others keep their indexes. */
export function dropCover(map: WarMap, i: number): void {
  for (const list of map.coverCells?.values() ?? []) { const at = list.indexOf(i); if (at >= 0) list.splice(at, 1); }
}

/** Small, fast, seedable PRNG (mulberry32). Shared by the map and the sim so a seed replays exactly. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Streets run on a grid of this many tiles, and are this wide. */
export const BLOCK = 12;
export const ROAD = 3;

/**
 * One block of ruins, its streets included, at tile (bx, by).
 *
 * Every block is a terrace of ruined buildings round alleys (2026-12-18, "make the blocks denser":
 * the old one-small-ruin-per-block read as empty lots). The outer tile of each block stays pavement
 * (lamps and kerbs live there); the 7 x 7 core is split into buildings by one of a few plans, each
 * building walled with doors (1 or 2 tiles wide) and shell holes, so every room has a way in.
 */
export function ruinBlock(set: (x: number, y: number, t: Tile) => void, rand: () => number, bx: number, by: number): void {
  const lo = ROAD + 1, hi = BLOCK - 2;          // core: block-local 4..10
  const room = (x0: number, y0: number, x1: number, y1: number, doors: number) => {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) set(x, y, Tile.Floor);
    for (let x = x0; x <= x1; x++) { set(x, y0, Tile.Wall); set(x, y1, Tile.Wall); }
    for (let y = y0; y <= y1; y++) { set(x0, y, Tile.Wall); set(x1, y, Tile.Wall); }
    const first = Math.floor(rand() * 4);
    for (let d = 0; d < doors; d++) {
      const s = (first + d * (1 + Math.floor(rand() * 2))) % 4;
      const span = s < 2 ? x1 - x0 : y1 - y0;
      if (span < 2) continue;
      const wide = span >= 5 ? 2 : 1;
      const along = (s < 2 ? x0 : y0) + 1 + Math.floor(rand() * Math.max(1, span - wide));
      for (let k = 0; k < wide; k++) {
        if (s === 0) set(along + k, y0, Tile.Floor);
        if (s === 1) set(along + k, y1, Tile.Floor);
        if (s === 2) set(x0, along + k, Tile.Floor);
        if (s === 3) set(x1, along + k, Tile.Floor);
      }
    }
    // Shell damage: wall tiles blown out into walk-through rubble.
    const holes = Math.floor(rand() * 3);
    for (let i = 0; i < holes; i++) {
      const onX = rand() < 0.5;
      const x = onX ? x0 + 1 + Math.floor(rand() * Math.max(1, x1 - x0 - 1)) : (rand() < 0.5 ? x0 : x1);
      const y = onX ? (rand() < 0.5 ? y0 : y1) : y0 + 1 + Math.floor(rand() * Math.max(1, y1 - y0 - 1));
      set(x, y, Tile.Rubble);
    }
    // Cover inside rooms big enough to move round it.
    if (x1 - x0 >= 4 && y1 - y0 >= 3 && rand() < 0.8) set(x0 + 2 + Math.floor(rand() * (x1 - x0 - 3)), y0 + 1 + Math.floor(rand() * (y1 - y0 - 1)), Tile.Crate);
  };
  const X = (v: number) => bx + v, Y = (v: number) => by + v;
  const plan = rand();
  if (plan < 0.12) { // an empty lot: rubble, a broken wall stub and a crate or two
    for (let i = 0; i < 8; i++) set(X(lo + Math.floor(rand() * 7)), Y(lo + Math.floor(rand() * 7)), Tile.Rubble);
    const wx = X(lo + 1 + Math.floor(rand() * 3)), wy = Y(lo + 1 + Math.floor(rand() * 5));
    for (let k = 0; k < 3; k++) set(wx + k, wy, Tile.Wall);
    set(X(lo + 1 + Math.floor(rand() * 5)), Y(lo + 1 + Math.floor(rand() * 5)), Tile.Crate);
    if (rand() < 0.5) set(X(lo + 1 + Math.floor(rand() * 5)), Y(lo + 1 + Math.floor(rand() * 5)), Tile.Crate);
  } else if (plan < 0.34) { // two terraces, an alley between (east-west)
    const cut = lo + 3;                                        // alley down the middle
    room(X(lo), Y(lo), X(hi), Y(cut - 1), 2);
    room(X(lo), Y(cut + 1), X(hi), Y(hi), 2);
  } else if (plan < 0.56) { // two terraces, an alley between (north-south)
    const cut = lo + 3;
    room(X(lo), Y(lo), X(cut - 1), Y(hi), 2);
    room(X(cut + 1), Y(lo), X(hi), Y(hi), 2);
  } else if (plan < 0.76) { // an L: a long hall and an annex, a yard in the corner
    const flip = rand() < 0.5;
    if (flip) { room(X(lo), Y(lo), X(hi), Y(lo + 3), 2); room(X(lo), Y(lo + 4), X(lo + 3), Y(hi), 2); }
    else { room(X(lo), Y(lo + 3), X(hi), Y(hi), 2); room(X(lo + 3), Y(lo), X(hi), Y(lo + 2), 1); }
    if (rand() < 0.7) set(X(flip ? hi - 1 : lo + 1), Y(flip ? hi - 1 : lo + 1), Tile.Crate);
  } else { // one big block split by an inner wall with a doorway
    room(X(lo), Y(lo), X(hi), Y(hi), 2);
    const mid = lo + 3, door = lo + 1 + Math.floor(rand() * 4);
    for (let v = lo + 1; v < hi; v++) if (v !== door && v !== door + 1) set(X(mid), Y(v), Tile.Wall);
  }
}

export function buildAshfall(seed: number): WarMap {
  const n = MAP_TILES;
  const tiles = new Uint8Array(n * n);
  const rand = rng(seed);
  const set = (x: number, y: number, t: Tile) => { if (x >= 0 && y >= 0 && x < n && y < n) tiles[y * n + x] = t; };

  // Streets on the grid, ground everywhere else.
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      tiles[y * n + x] = (x % BLOCK < ROAD || y % BLOCK < ROAD) ? Tile.Road : Tile.Ground;
    }
  }

  for (let by = 0; by < n; by += BLOCK) for (let bx = 0; bx < n; bx += BLOCK) ruinBlock(set, rand, bx, by);

  // Enterable houses (sim/houses.ts): a share of blocks swap their ruins for a house, on their own random
  // stream so every other block stays as it was.
  const cores: { x: number; y: number }[] = [];
  for (let by = 0; by < n; by += BLOCK) for (let bx = 0; bx < n; bx += BLOCK) cores.push({ x: bx + ROAD + 1, y: by + ROAD + 1 });
  const houses = stampHouses(n, tiles, cores, seed);

  // Haven and the three Outposts: paved circles (plus a tile of margin).
  const safe = [{ x: MAP_PX / 2, y: MAP_PX / 2, r: HAVEN_RADIUS + TILE }, ...OUTPOSTS.map(o => ({ x: o.x, y: o.y, r: OUTPOST_RADIUS + TILE }))];
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      for (const z of safe) if (Math.hypot((x + 0.5) * TILE - z.x, (y + 0.5) * TILE - z.y) < z.r) tiles[y * n + x] = Tile.Plaza;
    }
  }

  // The city edge: a solid wall all round.
  for (let i = 0; i < n; i++) { set(i, 0, Tile.Wall); set(i, n - 1, Tile.Wall); set(0, i, Tile.Wall); set(n - 1, i, Tile.Wall); }
  const undug = tiles.slice();
  digPit(n, tiles, houses);
  return { size: n, tiles, undug, ...houses };
}

/**
 * The Arena's pit from above, wall and all. Turned half round it is the same, so neither side starts better: W stops shots
 * and eyes, C is low cover, and no line runs from one corner to the other.
 */
const PIT_PLAN = [
  'WWWWWWWWW',
  'W       W',
  'W C   W W',
  'W       W',
  'W  WCW  W',
  'W       W',
  'W W   C W',
  'W       W',
  'WWWWWWWWW',
];

function digPit(n: number, tiles: Uint8Array, houses: HouseData): void {
  PIT_PLAN.forEach((row, dy) => [...row].forEach((c, dx) => {
    const i = (PIT.y + dy) * n + PIT.x + dx;
    tiles[i] = c === 'W' ? Tile.Wall : c === 'C' ? Tile.Crate : Tile.Ground;
    houses.houseOf[i] = 0;
    houses.openings.delete(i);
    houses.furniture.delete(i);
  }));
}

/** Is this tile in the Arena's pit? Only Ashfall has one. */
export const pitTile = (map: WarMap, tx: number, ty: number): boolean => !map.battle && inPit((tx + 0.5) * TILE, (ty + 0.5) * TILE);

/** A crate, cupboard or car somebody can search. The Arena's crates are cover, behind a wall with no door. */
export const holdsLoot = (map: WarMap, i: number): boolean =>
  !!map.stash?.has(i) || map.tiles[i] === Tile.Crate && !pitTile(map, i % map.size, Math.floor(i / map.size));

export function tileAt(map: WarMap, tx: number, ty: number): Tile {
  if (tx < 0 || ty < 0 || tx >= map.size || ty >= map.size) return Tile.Wall;
  return map.tiles[ty * map.size + tx] as Tile;
}

export function isSolid(t: Tile): boolean {
  return t === Tile.Wall || t === Tile.Crate || t === Tile.Furniture;
}

/** Does this tile stop someone walking, counting the state of a door or window on it? */
export function blocksMove(map: WarMap, tx: number, ty: number): boolean {
  const t = tileAt(map, tx, ty);
  if (t === Tile.Door || t === Tile.Window) {
    const o = map.openings?.get(ty * map.size + tx);
    return !o || openingBlocksMove(o);
  }
  return isSolid(t);
}

export function solidAtPx(map: WarMap, x: number, y: number): boolean {
  return blocksMove(map, Math.floor(x / TILE), Math.floor(y / TILE));
}

/** Can a circle of radius r stand at (x, y)? */
export function circleFree(map: WarMap, x: number, y: number, r: number, over = false): boolean {
  const tx0 = Math.floor((x - r) / TILE), tx1 = Math.floor((x + r) / TILE);
  const ty0 = Math.floor((y - r) / TILE), ty1 = Math.floor((y + r) / TILE);
  for (let ty = ty0; ty <= ty1; ty++) {
    for (let tx = tx0; tx <= tx1; tx++) {
      if (!blocksMove(map, tx, ty)) continue;
      const nx = Math.max(tx * TILE, Math.min(x, tx * TILE + TILE));
      const ny = Math.max(ty * TILE, Math.min(y, ty * TILE + TILE));
      if ((x - nx) ** 2 + (y - ny) ** 2 < r * r) return false;
    }
  }
  if (map.coverCells && !over) {
    for (let ty = ty0; ty <= ty1; ty++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        for (const i of map.coverCells.get(ty * map.size + tx) ?? []) {
          const c = map.cover![i];
          if ((x - c.x) ** 2 + (y - c.y) ** 2 < (r + c.r) ** 2) return false;
        }
      }
    }
  }
  return true;
}

/**
 * Distance along a ray until it meets a solid tile (DDA grid walk), capped at maxDist.
 * Bullets and line-of-sight both use it.
 */
export function rayToWall(map: WarMap, x: number, y: number, dx: number, dy: number, maxDist: number, h0?: number, h1?: number): number {
  // With heights (h0 at the start, h1 at maxDist, in soldier heights), a crate only stops the line where the
  // line passes below the crate's top; without them every crate is solid.
  const low = (t: number, top = CRATE_HEIGHT, span = TILE) => {
    if (h0 === undefined) return true;
    const end = h1 ?? h0;
    const at = (d: number) => h0 + (end - h0) * Math.min(1, d / Math.max(1, maxDist));
    return Math.min(at(t), at(t + span)) < top;
  };
  // Solid props in a tile: the nearest one the line meets below its top.
  let best = maxDist;
  const props = (cx: number, cy: number) => {
    for (const i of map.coverCells?.get(cy * map.size + cx) ?? []) {
      const c = map.cover![i];
      const fx = c.x - x, fy = c.y - y;
      const along = fx * dx + fy * dy;
      const d2 = fx * fx + fy * fy - along * along;
      if (d2 > c.r * c.r) continue;
      const t = Math.max(0, along - Math.sqrt(c.r * c.r - d2));
      if (t < best && t < maxDist && along + c.r > 0 && low(t, c.h, c.r * 2)) best = t;
    }
  };
  let tx = Math.floor(x / TILE), ty = Math.floor(y / TILE);
  const stepX = dx > 0 ? 1 : -1, stepY = dy > 0 ? 1 : -1;
  const tDeltaX = dx === 0 ? Infinity : Math.abs(TILE / dx);
  const tDeltaY = dy === 0 ? Infinity : Math.abs(TILE / dy);
  let tMaxX = dx === 0 ? Infinity : ((dx > 0 ? (tx + 1) * TILE - x : x - tx * TILE) / Math.abs(dx));
  let tMaxY = dy === 0 ? Infinity : ((dy > 0 ? (ty + 1) * TILE - y : y - ty * TILE) / Math.abs(dy));
  let t = 0;
  if (map.coverCells) props(tx, ty);
  while (t < maxDist) {
    if (tMaxX < tMaxY) { t = tMaxX; tMaxX += tDeltaX; tx += stepX; }
    else { t = tMaxY; tMaxY += tDeltaY; ty += stepY; }
    if (best <= t) return best;
    if (t >= maxDist) break;
    const tile = tileAt(map, tx, ty);
    if (tile === Tile.Wall || (tile === Tile.Crate && low(t))) return Math.min(t, best);
    if (tile === Tile.Furniture && low(t, map.furniture?.get(ty * map.size + tx) ?? CRATE_HEIGHT)) return Math.min(t, best);
    if (tile === Tile.Door || tile === Tile.Window) {
      const o = map.openings?.get(ty * map.size + tx);
      if (!o || openingBlocksSight(o)) return Math.min(t, best);
    }
    if (map.coverCells) props(tx, ty);
  }
  return Math.min(best, maxDist);
}

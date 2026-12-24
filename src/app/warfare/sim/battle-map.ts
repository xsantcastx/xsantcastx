/**
 * battle-map.ts: the ground for zone battles, almost four times Ashfall: a base for each of three sides, and seven zones
 * to take between them. The war keeps its own map (sim/map.ts buildAshfall).
 *
 * After the shooters it borrows from: Battlefield's Conquest (bases nobody can take, a flag close to each, the rest
 * fought over) and PlanetSide 2 (three sides round a hexagon, so that none is nearer the middle). Here the seven zones are that hexagon and its middle. Its left and right
 * halves are cut from the same ruins, mirrored, so the humans and the hive have the same walk (battle-map.spec.ts
 * measures it).
 *
 * Pure TypeScript, no DOM: the server and every client build the same tiles from the seed.
 */
import { stampHouses } from './houses';
import { attachCover, BLOCK, circleFree, rng, ROAD, ruinBlock, Tile, type WarMap } from './map';
import { coverOf, placeProps, stashesOf } from './props';
import { SOLDIER_RADIUS, TILE } from './rules';

/** 16 blocks and the street that closes them. A soldier crosses it corner to corner in about 50 seconds. */
export const BATTLE_TILES = 16 * BLOCK + ROAD;
/** A zone's circle: a street crossing blown open wide enough for a real fight (a war point is 3.5 tiles). */
const ZONE_RADIUS = 6 * TILE;
const BASE_RADIUS = 9 * TILE;

export type Side = 'humans' | 'hive' | 'robots';
/** A clear spot where whoever holds the ground may build, and which way it looks out (radians). */
export interface Socket { x: number; y: number; aim: number }
export interface ZoneDef { id: string; x: number; y: number; radius: number; /** Zones and bases (by side) next to it. */ links: readonly string[]; sockets: readonly Socket[] }
export interface BaseDef {
  side: Side; x: number; y: number; radius: number;
  /** The main building's middle: solid, see `heart` in sim/props.ts. */
  heart: { x: number; y: number };
  spawns: readonly { x: number; y: number }[];
  sockets: readonly Socket[]; links: readonly string[];
}
/** Open ground kept free of ruins and props for somebody to build on, in tiles, with a street at its gate. */
export interface Plot { id: string; x: number; y: number; w: number; h: number; gate: { x: number; y: number } }
export interface BattlePlan {
  zones: readonly ZoneDef[]; bases: readonly BaseDef[]; plots: readonly Plot[];
  /** The circle that holds all three bases: what a round map shows (two of them stand in the square's corners). */
  round: { x: number; y: number; r: number };
}

/** Every place stands on a street crossing: column and row of the street grid. `middle` is first. */
const ZONES: readonly (readonly [id: string, col: number, row: number, links: readonly string[]])[] = [
  ['middle', 8, 11, ['gate_humans', 'gate_hive', 'gate_robots', 'west', 'east', 'south']],
  ['gate_humans', 5, 13, ['humans', 'middle', 'west', 'south']],
  ['gate_hive', 11, 13, ['hive', 'middle', 'east', 'south']],
  ['gate_robots', 8, 7, ['robots', 'middle', 'west', 'east']],
  ['west', 5, 9, ['gate_humans', 'gate_robots', 'middle']],
  ['east', 11, 9, ['gate_hive', 'gate_robots', 'middle']],
  ['south', 8, 15, ['gate_humans', 'gate_hive', 'middle']],
];
const BASES: readonly (readonly [side: Side, col: number, row: number])[] = [['humans', 1, 15], ['hive', 15, 15], ['robots', 8, 2]];
/** Every zone's name, for checking what comes over the wire. */
export const ZONE_IDS: readonly string[] = ZONES.map(z => z[0]);
/** The block where Ashfall has its Arena (sim/rules.ts PIT). Rules that ask `inPit` must never meet anybody there, so on this map it is walled up. */
const SEALED = { col: 5, row: 3 };

const crossing = (k: number): number => (k * BLOCK + ROAD / 2) * TILE;

/** The safe circle a point is in, whoever's it is. */
export const safeBase = (map: WarMap, x: number, y: number): BaseDef | null =>
  map.battle?.bases.find(b => Math.hypot(b.x - x, b.y - y) < b.radius) ?? null;
export const zoneAt = (map: WarMap, x: number, y: number): ZoneDef | null =>
  map.battle?.zones.find(z => Math.hypot(z.x - x, z.y - y) < z.radius) ?? null;

const round = (x: number, y: number, r: number, angles: readonly number[]): Socket[] =>
  angles.map(aim => ({ x: x + Math.cos(aim) * r, y: y + Math.sin(aim) * r, aim }));

export function buildBattleMap(seed: number, plots: readonly Plot[] = []): { map: WarMap; zones: readonly ZoneDef[]; bases: readonly BaseDef[] } {
  const n = BATTLE_TILES, tiles = new Uint8Array(n * n), rand = rng(seed);
  // The left half, and its mirror image.
  const set = (x: number, y: number, t: Tile) => { tiles[y * n + x] = t; tiles[y * n + n - 1 - x] = t; };
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) tiles[y * n + x] = x % BLOCK < ROAD || y % BLOCK < ROAD ? Tile.Road : Tile.Ground;
  for (let by = 0; by < n - ROAD; by += BLOCK) for (let bx = 0; bx < n / 2 - ROAD; bx += BLOCK) ruinBlock(set, rand, bx, by);

  // Between the crossings, on the diagonal: out of every street that leaves.
  const zones = ZONES.map(([id, col, row, links]): ZoneDef => {
    const x = crossing(col), y = crossing(row);
    return { id, x, y, radius: ZONE_RADIUS, links, sockets: round(x, y, 4.5 * TILE, [1, 3, 5, 7].map(k => k * Math.PI / 4)) };
  });
  const middle = zones[0];
  const bases = BASES.map(([side, col, row]) => {
    const x = crossing(col), y = crossing(row), out = Math.atan2(middle.y - y, middle.x - x);
    return {
      side, x, y, radius: BASE_RADIUS, heart: { x, y }, spawns: [] as { x: number; y: number }[],
      sockets: round(x, y, 7 * TILE, [-65, -25, 25, 65].map(d => out + d * Math.PI / 180)),
      links: ZONES.filter(z => z[3].includes(side)).map(z => z[0]),
    };
  });
  const open = [...zones, ...bases];

  const cores: { x: number; y: number }[] = [];
  const sealed = (bx: number, by: number) => by === SEALED.row * BLOCK && (bx === SEALED.col * BLOCK || bx === (n - ROAD) - (SEALED.col + 1) * BLOCK);
  const kept = (x: number, y: number) => plots.some(p => x + BLOCK - ROAD > p.x && x < p.x + p.w && y + BLOCK - ROAD > p.y && y < p.y + p.h);
  for (let by = 0; by < n - ROAD; by += BLOCK) for (let bx = 0; bx < n - ROAD; bx += BLOCK) {
    if (!kept(bx + ROAD, by + ROAD) && !sealed(bx, by)) cores.push({ x: bx + ROAD + 1, y: by + ROAD + 1 });
  }
  const houses = stampHouses(n, tiles, cores, seed, open.map(p => ({ x: p.x, y: p.y, r: p.radius })));

  const paint = (x: number, y: number, t: Tile) => {
    const i = y * n + x;
    tiles[i] = t; houses.houseOf[i] = 0; houses.openings.delete(i); houses.furniture.delete(i);
  };
  for (const p of open) {
    const r = p.radius / TILE + 1, cx = p.x / TILE, cy = p.y / TILE;
    for (let y = Math.floor(cy - r); y <= cy + r; y++) for (let x = Math.floor(cx - r); x <= cx + r; x++) if (Math.hypot(x + 0.5 - cx, y + 0.5 - cy) < r) paint(x, y, Tile.Plaza);
  }
  for (let y = ROAD; y < BLOCK; y++) for (let x = ROAD; x < BLOCK; x++) {
    const edge = x === ROAD || y === ROAD || x === BLOCK - 1 || y === BLOCK - 1;
    set(SEALED.col * BLOCK + x, SEALED.row * BLOCK + y, edge ? Tile.Wall : Tile.Floor);
  }
  for (const p of plots) for (let y = p.y; y < p.y + p.h; y++) for (let x = p.x; x < p.x + p.w; x++) paint(x, y, Tile.Ground);
  for (let i = 0; i < n; i++) for (const [x, y] of [[i, 0], [i, n - 1], [0, i], [n - 1, i]]) paint(x, y, Tile.Wall);

  // The humans and the hive are as far left as right of the robots, so the circle through all three has one unknown.
  const [left, , top] = bases, midY = ((left.x - top.x) ** 2 + left.y ** 2 - top.y ** 2) / (2 * (left.y - top.y));
  const map: WarMap = { size: n, tiles, ...houses, battle: { zones, bases, plots, round: { x: top.x, y: midY, r: midY - top.y + BASE_RADIUS } } };
  const props = placeProps(map);
  attachCover(map, coverOf(props));
  map.stash = stashesOf(map, props);
  // Spawns once everything solid stands: rings round the heart, wherever there is room.
  for (const b of bases) for (const r of [4, 5.2]) for (let k = 0; k < 8; k++) {
    const a = (k + (r > 5 ? 0.5 : 0)) * Math.PI / 4, x = b.x + Math.cos(a) * r * TILE, y = b.y + Math.sin(a) * r * TILE;
    if (circleFree(map, x, y, SOLDIER_RADIUS + 3)) b.spawns.push({ x, y });
  }
  return { map, zones, bases };
}

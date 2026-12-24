/**
 * nav.ts — finding a way through Ashfall on foot: A* over the tile grid, then the corners cut off the path.
 *
 * The method is the usual one for tile games (A* with a binary heap and octile distance, then "string
 * pulling" by walking tests, as in PathFinding.js, MIT). It is written here on flat typed arrays because that
 * library builds a node object per tile and needs a fresh grid for every search, and because doors, planks,
 * broken glass and the Haven border change what a tile costs from one search to the next.
 *
 * Pure TypeScript, no DOM, no randomness: the server and every client find the same path.
 */
import { openingBlocksMove } from './houses';
import { blocksMove, circleFree, Tile, type WarMap } from './map';
import { SOLDIER_RADIUS, TILE } from './rules';

/** Extra steps a way costs: a shut door has to be opened, a broken window is a slow climb. */
const DOOR_COST = 2, WINDOW_COST = 6;

/** Tiles a soldier can stand in the middle of, whatever the doors do (props and walls never move). */
const standable = new WeakMap<WarMap, Uint8Array>();
function floorOf(map: WarMap): Uint8Array {
  let f = standable.get(map);
  if (!f) {
    const n = map.size;
    f = new Uint8Array(n * n);
    for (let i = 0; i < n * n; i++) f[i] = footing(map, i);
    standable.set(map, f);
  }
  return f;
}

/** 1 = floor to stand on, 2 = a door or window (whatever its state), 0 = neither. */
export const floorKind = (map: WarMap, i: number): number => floorOf(map)[i];

const footing = (map: WarMap, i: number): number => {
  const n = map.size, t = map.tiles[i];
  return t === Tile.Door || t === Tile.Window ? 2 : circleFree(map, (i % n + 0.5) * TILE, (Math.floor(i / n) + 0.5) * TILE, SOLDIER_RADIUS) ? 1 : 0;
};

/** Something solid went up or came down within `r` px of (x, y): paths take it into account from now on. */
export function replan(map: WarMap, x: number, y: number, r: number): void {
  const f = floorOf(map), reach = r + SOLDIER_RADIUS, at = (v: number) => Math.max(0, Math.min(map.size - 1, Math.floor(v / TILE)));
  for (let ty = at(y - reach); ty <= at(y + reach); ty++) for (let tx = at(x - reach); tx <= at(x + reach); tx++) f[ty * map.size + tx] = footing(map, ty * map.size + tx);
}

/** Can a soldier walk through this tile now (opening a shut door on the way)? */
export function walkable(map: WarMap, i: number): boolean {
  const f = floorOf(map)[i];
  if (f !== 2) return f === 1;
  const o = map.openings?.get(i);
  return !!o && (!openingBlocksMove(o) || (o.kind === 'door' && o.planks === 0));
}

export const tileOf = (map: WarMap, x: number, y: number): number => Math.floor(y / TILE) * map.size + Math.floor(x / TILE);
export const centreOf = (map: WarMap, i: number): { x: number; y: number } => ({ x: (i % map.size + 0.5) * TILE, y: (Math.floor(i / map.size) + 0.5) * TILE });

/**
 * Tiles from `from` to `to`, without `from`. `cost(tile)` adds steps to a tile (Infinity shuts it). When there
 * is no way, the path leads to the closest tile that can be reached and `whole` is false.
 */
export function findPath(map: WarMap, from: number, to: number, cost: (i: number) => number = () => 0): { path: number[]; whole: boolean } {
  const n = map.size, size = n * n;
  const g = new Float32Array(size).fill(Infinity), f = new Float32Array(size), prev = new Int32Array(size).fill(-1), done = new Uint8Array(size);
  const tx = to % n, ty = Math.floor(to / n);
  const guess = (i: number) => {
    const dx = Math.abs(i % n - tx), dy = Math.abs(Math.floor(i / n) - ty);
    return Math.max(dx, dy) + 0.4142 * Math.min(dx, dy);
  };
  const heap: number[] = [];
  const push = (i: number) => {
    let k = heap.push(i) - 1;
    while (k) {
      const p = (k - 1) >> 1;
      if (f[heap[p]] <= f[i]) break;
      heap[k] = heap[p]; k = p;
    }
    heap[k] = i;
  };
  const pop = () => {
    const top = heap[0], last = heap.pop()!;
    if (heap.length) {
      let k = 0;
      for (;;) {
        let c = 2 * k + 1;
        if (c >= heap.length) break;
        if (c + 1 < heap.length && f[heap[c + 1]] < f[heap[c]]) c++;
        if (f[heap[c]] >= f[last]) break;
        heap[k] = heap[c]; k = c;
      }
      heap[k] = last;
    }
    return top;
  };
  g[from] = 0; f[from] = guess(from);
  push(from);
  let near = from, nearD = guess(from);
  while (heap.length) {
    const i = pop();
    if (done[i]) continue;
    done[i] = 1;
    const h = guess(i);
    if (h < nearD) { nearD = h; near = i; }
    if (i === to) break;
    const x = i % n;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if ((!dx && !dy) || x + dx < 0 || x + dx >= n) continue;
      const j = i + dy * n + dx;
      if (j < 0 || j >= size || done[j] || !walkable(map, j)) continue;
      const opening = map.tiles[j] === Tile.Door || map.tiles[j] === Tile.Window || map.tiles[i] === Tile.Door || map.tiles[i] === Tile.Window;
      // Corners are not cut, and doors and windows are walked straight through.
      if (dx && dy && (opening || !walkable(map, i + dx) || !walkable(map, i + dy * n))) continue;
      const extra = cost(j) + (map.tiles[j] === Tile.Window ? WINDOW_COST : map.tiles[j] === Tile.Door && blocksMove(map, j % n, Math.floor(j / n)) ? DOOR_COST : 0);
      const d = g[i] + (dx && dy ? 1.4142 : 1) + extra;
      if (d < g[j]) { g[j] = d; f[j] = d + guess(j); prev[j] = i; push(j); }
    }
  }
  const path: number[] = [];
  for (let i = near; i !== from && i >= 0; i = prev[i]) path.push(i);
  return { path: path.reverse(), whole: near === to };
}

/** Can a soldier walk the straight line, brushing nothing? */
export function clearWalk(map: WarMap, x1: number, y1: number, x2: number, y2: number): boolean {
  const d = Math.hypot(x2 - x1, y2 - y1), steps = Math.ceil(d / 8);
  for (let k = 1; k <= steps; k++) if (!circleFree(map, x1 + (x2 - x1) * k / steps, y1 + (y2 - y1) * k / steps, SOLDIER_RADIUS + 1)) return false;
  return true;
}

// ── One search for a whole crowd ("flow field") ────────────────────────────

/** From tile i to its neighbour j for something that breaks what is shut, or Infinity. No cutting corners; doors and windows straight through. */
function crowdStep(map: WarMap, i: number, j: number, dx: number, dy: number): number {
  const kind = floorKind(map, j);
  if (!kind) return Infinity;
  if (dx && dy && (kind === 2 || floorKind(map, i) !== 1 || floorKind(map, i + dx) !== 1 || floorKind(map, i + dy * map.size) !== 1)) return Infinity;
  const o = kind === 2 ? map.openings?.get(j) : undefined;
  return (dx && dy ? 1.4142 : 1) + (o ? (openingBlocksMove(o) ? 5 + 4 * o.planks : o.kind === 'window' ? 3 : 0) : 0);
}

/** Steps to the nearest of `goals` (tiles), for every tile at once, written into `f`. Doors cost what it takes to break them. */
export function flow(map: WarMap, f: Float32Array, goals: readonly number[], within: (tx: number, ty: number) => boolean): Float32Array {
  const n = map.size, line = [...goals];
  f.fill(Infinity);
  for (const i of goals) f[i] = 0;
  for (let k = 0; k < line.length; k++) {
    const i = line[k], x = i % n, y = Math.floor(i / n), d = f[i];
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if ((!dx && !dy) || !within(x + dx, y + dy)) continue;
      const j = i + dy * n + dx, c = d + crowdStep(map, i, j, dx, dy);
      if (c < f[j] - 0.01) { f[j] = c; line.push(j); }
    }
  }
  return f;
}

/** The next place to walk to down a flow field, or null when there is none. */
export function downhill(map: WarMap, f: Float32Array, x: number, y: number): { x: number; y: number } | null {
  const n = map.size, i = tileOf(map, x, y);
  let best = -1, bd = f[i];
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    const j = i + dy * n + dx;
    if ((dx || dy) && f[j] < bd && crowdStep(map, i, j, dx, dy) < Infinity) { bd = f[j]; best = j; }
  }
  return best < 0 ? null : centreOf(map, best);
}

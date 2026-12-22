/** guide-targets.ts — the nearest gate out of Haven, dead body walking, or thing to search, for the guide's arrow. */
import { Tile } from '../sim/map';
import { exitLanes, type Lane } from '../sim/props';
import { TILE } from '../sim/rules';
import type { Soldier, World } from '../sim/world';

interface Point { x: number; y: number }

let gates: { map: World['map']; lanes: Lane[] } | null = null;
let crates: { map: World['map']; at: Point[] } | null = null;

function nearest(me: Point, list: Iterable<Point>): Point | null {
  let best: Point | null = null, bd = Infinity;
  for (const p of list) {
    const d = Math.hypot(p.x - me.x, p.y - me.y);
    if (d < bd) { bd = d; best = { x: p.x, y: p.y }; }
  }
  return best;
}

export function nearestKind(w: World, me: Soldier, kind: 'gate' | 'dead' | 'loot'): Point | null {
  if (kind === 'dead') return nearest(me, w.zombies);
  if (kind === 'gate') {
    if (gates?.map !== w.map) gates = { map: w.map, lanes: exitLanes(w.map).filter(l => l.zone === 0) };
    return nearest(me, gates.lanes.map(l => ({ x: l.x1, y: l.y1 })));
  }
  if (crates?.map !== w.map) {
    const at: Point[] = [], n = w.map.size;
    for (let i = 0; i < w.map.tiles.length; i++) if (w.map.tiles[i] === Tile.Crate) at.push({ x: (i % n + 0.5) * TILE, y: (Math.floor(i / n) + 0.5) * TILE });
    crates = { map: w.map, at };
  }
  const n = w.map.size;
  const full = crates.at.filter(p => (w.loot.crates.get(Math.floor(p.y / TILE) * n + Math.floor(p.x / TILE)) ?? 0) <= w.time);
  return nearest(me, [...full, ...w.loot.piles]);
}

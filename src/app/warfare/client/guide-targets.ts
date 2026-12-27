/** guide-targets.ts — the nearest street out of Haven, dead body walking, or thing to search, for the guide's arrow. */
import { holdsLoot } from '../sim/map';
import { exitLanes, type Lane } from '../sim/props';
import { TILE } from '../sim/rules';
import type { Soldier, World } from '../sim/world';

interface Point { x: number; y: number }

let streets: { map: World['map']; lanes: Lane[] } | null = null;
let crates: { map: World['map']; at: Point[] } | null = null;

function nearest(me: Point, list: Iterable<Point>): Point | null {
  let best: Point | null = null, bd = Infinity;
  for (const p of list) {
    const d = Math.hypot(p.x - me.x, p.y - me.y);
    if (d < bd) { bd = d; best = { x: p.x, y: p.y }; }
  }
  return best;
}

export function nearestKind(w: World, me: Soldier, kind: 'street' | 'dead' | 'loot'): Point | null {
  if (kind === 'dead') return nearest(me, w.zombies);
  if (kind === 'street') {
    if (streets?.map !== w.map) streets = { map: w.map, lanes: exitLanes(w.map).filter(l => l.zone === 0) };
    return nearest(me, streets.lanes.map(l => ({ x: l.x1, y: l.y1 })));
  }
  if (crates?.map !== w.map) {
    const at: Point[] = [], n = w.map.size;
    for (let i = 0; i < w.map.tiles.length; i++) if (holdsLoot(w.map, i)) at.push({ x: (i % n + 0.5) * TILE, y: (Math.floor(i / n) + 0.5) * TILE });
    crates = { map: w.map, at };
  }
  const n = w.map.size;
  const full = crates.at.filter(p => (w.loot.crates.get(Math.floor(p.y / TILE) * n + Math.floor(p.x / TILE)) ?? 0) <= w.time);
  return nearest(me, [...full, ...w.loot.piles]);
}

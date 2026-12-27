/**
 * places.ts — one world, five places. You always begin in the war, in Haven; four gates in its camp lead to the
 * others, and every one of them leads back to Haven. (Owner, 2026-12-27: "why is there 2 type of games? it should only be one".)
 *
 * Each place still runs on a world of its own (sim/world.ts `createWorld` takes a `Mode`; your base is
 * frontier/sim/frontier.ts), but it is the same soldier who walks between them: what a trip pays goes onto the one save
 * (sim/trip.ts). Pure data, no DOM; safe to import from any sim file.
 */
import { MAP_PX, TILE } from './rules';

/** The places that run on the war's world. */
export type Mode = 'war' | 'siege' | 'battle' | 'raid';
export type Place = Mode | 'base';
/** Somewhere a gate leads. */
export type Trip = Exclude<Place, 'war'>;
export const TRIPS: readonly Trip[] = ['raid', 'siege', 'base', 'battle'];

/**
 * The gates, in tiles from Haven's centre: each stands beside the street that leads that way, clear of its exit lane
 * (places.spec.ts) and not in front of one another from the camera, which looks down from +x +y. East the walled-off district, south the fence the dead come to, west the open land, north the front.
 */
export const HAVEN_GATES: readonly { id: Trip; dx: number; dy: number; rot: number }[] = [
  { id: 'raid', dx: 6.6, dy: -2.3, rot: Math.PI / 4 },
  { id: 'siege', dx: 2.2, dy: 5.7, rot: Math.PI / 4 },
  { id: 'base', dx: -5.6, dy: 2.2, rot: Math.PI / 4 },
  { id: 'battle', dx: 3.2, dy: -6.2, rot: Math.PI / 4 },
];
/** The gates on the map (px). */
export const GATES = HAVEN_GATES.map(g => ({ id: g.id, x: MAP_PX / 2 + g.dx * TILE, y: MAP_PX / 2 + g.dy * TILE }));
/** This near, the use key goes through. */
export const GATE_REACH = 1.5 * TILE;

/** The gate you stand at. */
export function gateAt(x: number, y: number): Trip | null {
  let best: Trip | null = null, near = GATE_REACH;
  for (const g of GATES) { const d = Math.hypot(g.x - x, g.y - y); if (d < near) { near = d; best = g.id; } }
  return best;
}

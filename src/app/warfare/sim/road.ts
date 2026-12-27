/**
 * road.ts: the way between the places of the one world (sim/places.ts). Coming home you stand at the gate you left by,
 * looking into the camp; and whoever leaves a world takes everything of theirs along, so nothing is there twice.
 * Offline (client/front-memory.ts) and on a server (game-server/src/front-room.ts) alike. Pure TypeScript, no DOM.
 */
import { leaveBoard } from './bounty';
import { circleFree } from './map';
import { GATES, type Trip } from './places';
import { HAVEN_RADIUS, MAP_PX, SOLDIER_RADIUS, TILE } from './rules';
import type { Soldier, World } from './world';

/** How far from the gate's posts you come out (px): clear of them, near enough to go straight back in. */
const OUT = 1.1 * TILE;

/**
 * Somebody who has only just come into the war's Haven, moved to the gate they came home through. Never for a soldier who
 * was standing there already. False, and nothing changed, anywhere else or when no spot there is free.
 */
export function arriveAt(w: World, s: Soldier, from: Trip | null | undefined): boolean {
  const g = GATES.find(q => q.id === from), c = MAP_PX / 2;
  if (!g || w.siege || w.battle || w.raid || !s.alive || s.risen || Math.hypot(s.x - c, s.y - c) > HAVEN_RADIUS) return false;
  const home = Math.atan2(c - g.y, c - g.x), turns = Array.from({ length: 16 }, (_, k) => (k % 2 ? -1 : 1) * Math.ceil(k / 2) * Math.PI / 8);
  const spots = turns.map(a => ({ x: g.x + Math.cos(home + a) * OUT, y: g.y + Math.sin(home + a) * OUT }))
    .filter(p => circleFree(w.map, p.x, p.y, SOLDIER_RADIUS) && Math.hypot(p.x - c, p.y - c) < HAVEN_RADIUS - SOLDIER_RADIUS);
  // The one nearest the camp; the next when a friend stands on it.
  const at = spots.find(p => ![...w.soldiers.values()].some(o => o !== s && o.alive && Math.hypot(o.x - p.x, o.y - p.y) < SOLDIER_RADIUS * 2)) ?? spots[0];
  if (!at) return false;
  Object.assign(s, at, { aim: Math.atan2(c - at.y, c - at.x), inSafe: true });
  return true;
}

/** A soldier who has been written down (sim/save.ts) leaves this world with everything that is theirs: it comes back with them, so none of it may stay behind. `kept`: they are saved at all. */
export function takeOff(w: World, s: Soldier, kept = true): void {
  if (kept) leaveBoard(w, s.id);
  for (const i of s.inv.items.values()) if (i.head !== undefined) w.bounties.heads.delete(i.head);
  for (const g of [...w.armory.guns.values()]) if (g.holder === s.id || [...s.inv.items.values()].some(i => i.serial === g.serial)) w.armory.guns.delete(g.serial);
  w.arms.live = w.arms.live.filter(t => t.by !== s.id);
  w.soldiers.delete(s.id);
}

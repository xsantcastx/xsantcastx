/**
 * openings.ts — what soldiers and the dead do to doors and windows (sim/houses.ts has the rules).
 *
 * Soldiers: `use` opens or shuts the nearest door; holding `barricade` nails planks over the nearest
 * door or window. The dead: a zombie whose goal is inside a house walks to the nearest way in and
 * batters whatever is shut there; anything that blocks its step toward a goal gets the same.
 * Every change is a WarEvent 'opening' with the packed state, so clients and the server agree.
 *
 * Pure TypeScript with no DOM, like the rest of sim/. Only types come from world.ts.
 */
import { record } from './ledger';
import { Tile, tileAt } from './map';
import {
  BARRICADE_S, BASH_NOISE, DOOR_BREAK_NOISE, GLASS_NOISE, MAX_PLANKS, type Opening, openingBlocksMove, openingState,
  PLANK_HP, PLANKS_CARRIED, REACH,
} from './houses';
import { SOLDIER_RADIUS, TILE, ZOMBIE_RADIUS } from './rules';
import type { Soldier, World, Zombie } from './world';
import { makeNoise } from './zombies';

const centre = (w: World, i: number) => ({ x: ((i % w.map.size) + 0.5) * TILE, y: (Math.floor(i / w.map.size) + 0.5) * TILE });

function changed(w: World, o: Opening, why: 'open' | 'close' | 'plank' | 'unplank' | 'break' | 'damage', actor: string): void {
  w.events.push({ type: 'opening', i: o.i, s: openingState(o), why });
  const c = centre(w, o.i);
  record(w.ledger, { t: w.time, kind: 'opening', actor, x: c.x, y: c.y, name: `${o.kind}:${why}`, n: o.planks });
}

/** The nearest opening whose centre is within REACH of (x, y), optionally filtered. */
export function nearestOpening(w: World, x: number, y: number, ok: (o: Opening) => boolean = () => true): Opening | null {
  const ops = w.map.openings;
  if (!ops) return null;
  const tx = Math.floor(x / TILE), ty = Math.floor(y / TILE);
  let best: Opening | null = null, bd = REACH;
  for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
    const o = ops.get((ty + dy) * w.map.size + tx + dx);
    if (!o || !ok(o)) continue;
    const c = centre(w, o.i);
    const d = Math.hypot(c.x - x, c.y - y);
    if (d < bd) { bd = d; best = o; }
  }
  return best;
}

/** Is any soldier or zombie standing in this tile (a door cannot shut on someone)? */
function occupied(w: World, i: number): boolean {
  const c = centre(w, i), half = TILE / 2;
  const hit = (x: number, y: number, r: number) => Math.abs(x - c.x) < half + r && Math.abs(y - c.y) < half + r;
  for (const s of w.soldiers.values()) if (s.alive && hit(s.x, s.y, SOLDIER_RADIUS)) return true;
  return w.zombies.some(z => hit(z.x, z.y, ZOMBIE_RADIUS));
}

/** Open or shut a door. Returns whether anything changed. */
export function toggleDoor(w: World, o: Opening, actor: string): boolean {
  if (o.kind !== 'door' || o.broken || o.planks > 0) return false;
  if (o.open && occupied(w, o.i)) return false;
  o.open = !o.open;
  changed(w, o, o.open ? 'open' : 'close', actor);
  return true;
}

/** Can a plank go on this opening? Any shut or broken door, any window, up to MAX_PLANKS. */
export const canBoard = (o: Opening): boolean => o.planks < MAX_PLANKS && !(o.kind === 'door' && o.open && !o.broken);

/** One soldier's door and plank handling for this step (after moving). */
export function soldierOpenings(w: World, s: Soldier, dt: number): void {
  const inp = s.input;
  const usePressed = !!inp.use && !s.usePressed;
  s.usePressed = !!inp.use;
  if (s.inSafe) s.planks = PLANKS_CARRIED;
  if (usePressed) {
    const o = nearestOpening(w, s.x, s.y, d => d.kind === 'door' && !d.broken && d.planks === 0);
    if (o) toggleDoor(w, o, s.id);
  }
  if (!inp.barricade || s.planks <= 0 || s.beast?.on) { s.boarding = 0; return; }
  const o = nearestOpening(w, s.x, s.y, canBoard);
  if (!o || occupied(w, o.i)) { s.boarding = 0; return; }
  s.boarding += dt;
  if (s.boarding < BARRICADE_S) return;
  s.boarding = 0;
  s.planks--;
  if (o.kind === 'door' && o.open) o.open = false;
  o.planks++;
  o.plankHp = PLANK_HP;
  changed(w, o, 'plank', s.id);
}

/** A zombie hits an opening for `dmg`: planks first, then the door or the glass. */
/** `by` is the ledger id of whoever hits it: `z:<id>` for a zombie, a soldier's id for a risen soldier. */
export function batter(w: World, zid: string, o: Opening, dmg: number): void {
  const c = centre(w, o.i);
  if (o.planks > 0) {
    o.plankHp -= dmg;
    makeNoise(w, c.x, c.y, BASH_NOISE);
    if (o.plankHp > 0) return;
    o.planks--;
    o.plankHp = o.planks > 0 ? PLANK_HP : 0;
    changed(w, o, 'unplank', zid);
    return;
  }
  const wasDamaged = openingState(o) & 16;
  o.hp -= dmg;
  if (o.kind === 'door') makeNoise(w, c.x, c.y, BASH_NOISE);
  if (o.hp > 0) {
    if (!wasDamaged && openingState(o) & 16) changed(w, o, 'damage', zid);
    return;
  }
  o.hp = 0;
  o.broken = true;
  o.open = false;
  makeNoise(w, c.x, c.y, o.kind === 'door' ? DOOR_BREAK_NOISE : GLASS_NOISE);
  changed(w, o, 'break', zid);
}

/** A bullet flew from (x, y) along (dx, dy) for `dist`: every intact window it crossed shatters. */
export function shatterAlong(w: World, x: number, y: number, dx: number, dy: number, dist: number, by: string): void {
  if (!w.map.openings?.size) return;
  for (let t = TILE / 2; t < dist + TILE / 2; t += TILE / 4) {
    const tx = Math.floor((x + dx * t) / TILE), ty = Math.floor((y + dy * t) / TILE);
    if (tileAt(w.map, tx, ty) !== Tile.Window) continue;
    const o = w.map.openings.get(ty * w.map.size + tx);
    if (!o || o.broken || o.planks > 0) continue;
    o.hp = 0; o.broken = true;
    makeNoise(w, (tx + 0.5) * TILE, (ty + 0.5) * TILE, GLASS_NOISE);
    changed(w, o, 'break', by);
  }
}

/** House id + 1 at a pixel, 0 outside every house. */
export function houseAtPx(w: World, x: number, y: number): number {
  const m = w.map;
  if (!m.houseOf) return 0;
  const tx = Math.floor(x / TILE), ty = Math.floor(y / TILE);
  return tx < 0 || ty < 0 || tx >= m.size || ty >= m.size ? 0 : m.houseOf[ty * m.size + tx];
}

/**
 * Where a zombie should walk to reach (gx, gy): straight there, unless the goal is inside a house it is
 * not in yet, in which case the nearest way in (a step outside it, then the opening itself).
 */
export function zombieWaypoint(w: World, z: Zombie, gx: number, gy: number): { x: number; y: number } {
  const hg = houseAtPx(w, gx, gy), hz = houseAtPx(w, z.x, z.y);
  if (hz === hg) return { x: gx, y: gy };
  // Inside a house and the goal is not: out through the nearest way that is not shut.
  if (hz) {
    let out: { x: number; y: number } | null = null, od = Infinity;
    for (const i of w.map.houses![hz - 1].ways) {
      const o = w.map.openings!.get(i)!, c = centre(w, i);
      const d = Math.hypot(c.x - z.x, c.y - z.y) * (openingBlocksMove(o) ? 3 : 1);
      if (d < od) { od = d; out = od < TILE * 0.7 ? { x: c.x + o.ox * TILE, y: c.y + o.oy * TILE } : c; }
    }
    if (out) return out;
  }
  if (!hg) return { x: gx, y: gy };
  const house = w.map.houses![hg - 1];
  let best = -1, bd = Infinity;
  for (const i of house.ways) {
    const c = centre(w, i);
    // Prefer what is already open: a broken way in counts as a third of the distance.
    const o = w.map.openings!.get(i)!;
    const d = Math.hypot(c.x - z.x, c.y - z.y) * (openingBlocksMove(o) ? 1 : 0.33);
    if (d < bd) { bd = d; best = i; }
  }
  if (best < 0) return { x: gx, y: gy };
  const o = w.map.openings!.get(best)!, c = centre(w, best);
  const out = { x: c.x + o.ox * TILE, y: c.y + o.oy * TILE };
  return Math.hypot(out.x - z.x, out.y - z.y) < TILE * 0.7 ? { x: c.x, y: c.y } : out;
}

/** The opening that blocks a zombie stepping toward angle `a`, if any. */
export function blockingOpening(w: World, z: { x: number; y: number }, a: number): Opening | null {
  const ops = w.map.openings;
  if (!ops?.size) return null;
  const reach = ZOMBIE_RADIUS + TILE * 0.45;
  for (const k of [0.5, 1]) {
    const tx = Math.floor((z.x + Math.cos(a) * reach * k) / TILE), ty = Math.floor((z.y + Math.sin(a) * reach * k) / TILE);
    const o = ops.get(ty * w.map.size + tx);
    if (o && openingBlocksMove(o)) return o;
  }
  return null;
}

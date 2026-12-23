/**
 * supply.ts — supply drops: every ten minutes a plane drops one crate in the hot outer streets, everyone is told
 * where, and whoever pries it open carries the haul home with the whole front after them.
 *
 * The airdrop as Rust and PUBG proved it (researched 2026-12-22): called out well before it lands, a crate you
 * must stand at to open, and loot better than any walk through the ruins. The owner's addition (2026-12-18) is
 * the mark: whoever takes it shows on everyone's map for a minute, and no safe zone lets them in until it is over.
 *
 * Every drop, landing, opening and getaway is a ledger row. Pure TypeScript, no DOM: the server runs it too.
 * Only types come from world.ts (no import cycle).
 */
import { record } from './ledger';
import { type Drop, LOOT_REACH, materialise, rollTable, spill, takeFromPile } from './loot';
import { attachCover, circleFree, Tile, tileAt } from './map';
import type { Cover } from './props';
import { heatAt, SOLDIER_RADIUS, TILE, ZOMBIE_RADIUS } from './rules';
import type { Soldier, World } from './world';
import { makeNoise } from './zombies';

export const SUPPLY = {
  /** One drop every ten minutes of world time (design doc), so every player on a front waits for the same plane. */
  every: 600,
  /** Called out this long before it lands: time to finish a fight, reload and cross the map (15 s at a run). */
  warn: 60,
  /** Unopened, it is gone after eight minutes, a clear minute before the next plane. */
  stay: 480,
  /** Prying it open: long enough to be shot at, short enough to dare. */
  open: 3,
  /** How long whoever opened it is marked for everyone and shut out of the safe zones (owner: 60 s). */
  mark: 60,
  /** The landing is heard as far as a Bloater's burst: the dead come too. */
  noise: 600,
  /** Only where it is hot. */
  heat: 4,
  /** How many bots go for it: company at the crate, not the whole front. */
  bots: 3,
  /** The crate itself: solid, and low cover like any other crate (half its length, in px; top in soldier heights). */
  radius: 0.45 * TILE,
  height: 0.6,
} as const;

/** What is inside, one roll of each table: a gun or a top attachment for sure, then supplies for the way home. */
export const SUPPLY_LOOT = ['supplyPrize', 'attachRare', 'gearGood', 'meds', 'ammo', 'supplyScrap'] as const;

export interface SupplyDrop {
  x: number; y: number;
  /** World time it touches the ground, and when it is gone if nobody opens it. */
  lands: number; until: number;
  /** Its collision once it has landed. */
  solid: Cover | null;
  /** The bots going for it. */
  hunters: string[];
}

export interface SupplyState {
  /** The ten-minute turn last dealt with; a front that starts mid-turn waits for the next plane. */
  turn: number;
  drop: SupplyDrop | null;
  /** Who opened the last one, marked until then, and the bots after them. */
  mark: { id: string; until: number; hunters: string[] } | null;
}
export const createSupply = (t: number): SupplyState => ({ turn: Math.floor(t / SUPPLY.every), drop: null, mark: null });

/** Seconds until the next plane is called. */
export const nextSupplyIn = (t: number): number => (Math.floor(t / SUPPLY.every) + 1) * SUPPLY.every - t;

/** Each step: call the plane, land the crate, let it go, and keep the mark. */
export function supplyTick(w: World): void {
  const st = w.supply;
  const turn = Math.floor(w.time / SUPPLY.every);
  if (turn !== st.turn) {
    st.turn = turn;
    if (st.drop) remove(w, st.drop);
    const at = dropSpot(w);
    if (at) {
      st.drop = { ...at, lands: w.time + SUPPLY.warn, until: w.time + SUPPLY.warn + SUPPLY.stay, solid: null, hunters: [] };
      tell(w, 'inbound', st.drop);
    }
  }
  const d = st.drop;
  if (d && !d.solid && w.time >= d.lands) land(w, d);
  else if (d && w.time >= d.until) { remove(w, d); tell(w, 'gone', d); }

  const m = st.mark;
  if (!m) return;
  const s = w.soldiers.get(m.id);
  if (!s || !s.alive || s.risen) { st.mark = null; if (s) tell(w, 'lost', s, s); return; }
  // An Outpost can open round them as the hour turns: inside a safe zone the chase is over.
  if (w.time >= m.until || s.inSafe) { st.mark = null; tell(w, 'kept', s, s); return; }
  s.combatUntil = Math.max(s.combatUntil, m.until);
}

/** Standing at the crate with the use key held. True while it is being pried, so the key does nothing else. */
export function pryCrate(w: World, s: Soldier, dt: number): boolean {
  const d = w.supply.drop;
  // On a phone a held Use button arrives as `barricade` (client/game.ts holdUse).
  if (!d?.solid || !(s.input.use || s.input.barricade) || s.input.fire || !atCrate(w, s)) { s.prying = 0; return false; }
  s.usePressed = true;
  s.prying = (s.prying ?? 0) + dt;
  if (s.prying < SUPPLY.open) return true;
  s.prying = 0;
  const drops: Drop[] = SUPPLY_LOOT.flatMap(t => rollTable(w.rand, t).drops);
  remove(w, d);
  // Straight into the bag, so a phone needs no second press; what has no room lies at their feet.
  const pile = spill(w, s.x, s.y, materialise(w, drops, d));
  if (pile) takeFromPile(w, s, pile);
  s.invRev = (s.invRev ?? 0) + 1;
  s.combatUntil = w.time + SUPPLY.mark;
  w.supply.mark = { id: s.id, until: w.time + SUPPLY.mark, hunters: nearestBots(w, s, s.id) };
  tell(w, 'opened', d, s, drops);
  return true;
}

export function atCrate(w: World, s: Soldier): boolean {
  const d = w.supply.drop;
  return !!d?.solid && Math.hypot(d.x - s.x, d.y - s.y) < LOOT_REACH;
}

/** Where a bot in the hunt should head, and whether it is there and should pry; null for everyone else. */
export function supplyGoal(w: World, s: Soldier): { x: number; y: number; pry: boolean } | null {
  const { drop, mark } = w.supply;
  if (mark?.hunters.includes(s.id)) {
    const prey = w.soldiers.get(mark.id);
    if (prey) return { x: prey.x, y: prey.y, pry: false };
  }
  return drop?.solid && drop.hunters.includes(s.id) ? { x: drop.x, y: drop.y, pry: atCrate(w, s) } : null;
}

// ── The crate ──────────────────────────────────────────────────────────────

/** A clear stretch of street in the hot outer ring, outside every safe zone's reach. */
function dropSpot(w: World): { x: number; y: number } | null {
  const n = w.map.size;
  for (let tries = 0; tries < 400; tries++) {
    const tx = Math.floor(w.rand() * n), ty = Math.floor(w.rand() * n);
    const x = (tx + 0.5) * TILE, y = (ty + 0.5) * TILE;
    // Room to walk all the way round it.
    if (tileAt(w.map, tx, ty) === Tile.Road && heatAt(x, y) >= SUPPLY.heat && circleFree(w.map, x, y, SUPPLY.radius + SOLDIER_RADIUS * 2)) return { x, y };
  }
  return null;
}

function land(w: World, d: SupplyDrop): void {
  d.solid = { x: d.x, y: d.y, r: SUPPLY.radius, h: SUPPLY.height };
  attachCover(w.map, [...(w.map.cover ?? []), d.solid]);
  // Nobody ends up inside it: whoever stood there is shoved clear.
  for (const s of w.soldiers.values()) shove(w, d, s, SOLDIER_RADIUS);
  for (const z of w.zombies) shove(w, d, z, ZOMBIE_RADIUS);
  d.hunters = nearestBots(w, d);
  makeNoise(w, d.x, d.y, SUPPLY.noise);
  tell(w, 'landed', d);
}

function remove(w: World, d: SupplyDrop): void {
  if (d.solid) attachCover(w.map, w.map.cover!.filter(c => c !== d.solid));
  w.supply.drop = null;
}

function shove(w: World, d: SupplyDrop, b: { x: number; y: number }, r: number): void {
  const clear = SUPPLY.radius + r + 1;
  if (Math.hypot(b.x - d.x, b.y - d.y) >= clear) return;
  const away = Math.atan2(b.y - d.y, b.x - d.x);
  for (let i = 0; i < 16; i++) {
    const a = away + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * (Math.PI / 8);
    const x = d.x + Math.cos(a) * clear, y = d.y + Math.sin(a) * clear;
    if (circleFree(w.map, x, y, r)) { b.x = x; b.y = y; return; }
  }
}

function nearestBots(w: World, at: { x: number; y: number }, not?: string): string[] {
  return [...w.soldiers.values()].filter(s => s.bot && s.alive && !s.risen && s.id !== not)
    .sort((a, b) => Math.hypot(a.x - at.x, a.y - at.y) - Math.hypot(b.x - at.x, b.y - at.y))
    .slice(0, SUPPLY.bots).map(s => s.id);
}

export type SupplyNews = 'inbound' | 'landed' | 'opened' | 'gone' | 'kept' | 'lost';

function tell(w: World, what: SupplyNews, at: { x: number; y: number }, s?: Soldier, got?: Drop[]): void {
  w.events.push({ type: 'supply', what, x: at.x, y: at.y, ...(s ? { by: s.id, byName: s.name } : {}), ...(got ? { got: got.map(g => g.id) } : {}) });
  record(w.ledger, { t: w.time, kind: 'supplyDrop', actor: s?.id ?? 'world', name: what, x: at.x, y: at.y, ...(got ? { n: got.length } : {}) });
}

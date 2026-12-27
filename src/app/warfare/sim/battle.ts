/**
 * battle.ts: the zone battle, which players know as the Front, through Haven's north gate (sim/places.ts): humans, the hive and the robots on the big map (sim/battle-map.ts).
 *
 * Three sides of six, bots in the empty places. Stand in a zone to take it; hold all seven and you win on the spot, hold
 * more than the others when the clock runs out and you win too. Each side starts in a base the others cannot enter, and
 * comes back at a zone it holds near where it fell. Zones pay Power, and so does everything useful; Power puts up
 * buildings (sim/buildings.ts) and makes you stronger until the battle is over.
 *
 * The hive's nests hatch monsters and the robots' assemblers build machines (sim/machines.ts). They belong to whoever
 * built the nest and do what that player says: attack a zone,
 * come with me, or stay and guard. One order for all of them, so it is one press.
 *
 * It runs on the war's own world, like the quick rounds (sim/siege.ts): `World.battle` is set and world.ts leaves the
 * war's clockwork out. Nothing here is saved or taken home; what a battle pays your soldier is in sim/trip.ts.
 */
import { safeBase, type BattlePlan, type Side, type Socket, type ZoneDef } from './battle-map';
import { type Building, BUILDING, BUILDS, type BuildKind, buildingsTick, type BuildHooks, type Buildings, createBuildings, kindsOf, place, solids, upgrade, upgradeCost } from './buildings';
import { ammoFor } from './items';
import { addToBag } from './inventory';
import { type Kills, killsOf, record, rowsAfter, statsOf } from './ledger';
import { sizer } from './loot';
import { type MachineKind, type MachineOrder, MACHINES } from './machines';
import { circleFree, type WarMap } from './map';
import { clearWalk, downhill, flow, replan, tileOf } from './nav';
import { SOLDIER_HP, SOLDIER_RADIUS, TILE, WEAPONS } from './rules';
import { skyOfTurn, WEATHER } from './weather';
import type { Soldier, World, Zombie } from './world';
import { DAY_CYCLE_S, NIGHT_S, rise } from './zombies';

// ── Numbers ────────────────────────────────────────────────────────────────

export const BATTLE = {
  /** Soldiers a side, players and bots. */
  team: 6,
  readyS: 20, lengthS: 12 * 60, overS: 25,
  /** Level at the end: they fight on for this long at most, and the next zone decides (s). */
  extraS: 90,
  /** Seconds for one more of yours than of theirs to empty or fill a zone; up to `most` more count. */
  takeS: 9, most: 3,
  /** What one of the hive's monsters counts for in a circle: they help, but somebody has to be there. */
  monster: 0.4, machine: 0.3,
  againS: 6,
  /** Safe for this long where you come back (s). */
  shieldS: 3,
  /** Power: to start with; what your side's zones pay every `payS`, each; and for what you do. */
  power: 100, payS: 5, zonePay: 3, killPay: 15, monsterPay: 1, takePay: 30, razePay: 25, most_: 999,
  /** How near you must stand to a spot to build on it (px). */
  reach: 2.6 * TILE,
  /** Stronger: price of each step, how many, and what each adds. */
  boostCost: 90, boosts: 4, boostDmg: 0.15, boostHp: 25,
  /** Health of a player of the hive, and what their claws take. */
  hiveHp: 140, bite: 24,
  /** Humans mend by themselves after this long without a scratch, this fast. */
  restS: 6, healPerS: 8,
  /** A robot mends itself more slowly: it has relays for that. */
  robotHealPerS: 3,
  magazines: 5,
  /** Never more monsters than this at once: phones draw them all. */
  crowd: 44, machines: 7,
  /** A machine's health and blows in a battle, of what they are in the war: here one side sends seven at once, against people. */
  machineHp: 0.55, machineDmg: 0.4,
} as const;

// ── State ──────────────────────────────────────────────────────────────────

/** The order of `Hold.heads`, of the picker, and of who gets the next place. */
export const SIDES: readonly Side[] = ['humans', 'hive', 'robots'];
/** Everybody's places. */
export const SEATS = BATTLE.team * SIDES.length;
export type BattlePhase = 'ready' | 'fight' | 'over';
export type OrderKind = 'attack' | 'follow' | 'guard';
export interface Order { do: OrderKind; /** Which zone to attack; missing = the nearest that is not ours. */ zone?: string }
export interface Hold { id: string; owner: Side | null; /** Who is taking it, and how far (0 to 1); while it is theirs still, 1 is all theirs. */ by: Side | null; t: number; heads: readonly number[] }
/** One line of the result: [id, name, side, kills, zones taken, built]. */
export type BattleRow = [string, string, Side, number, number, number];

export interface Battle {
  round: number;
  phase: BattlePhase;
  until: number;
  zones: Hold[];
  side: Map<string, Side>;
  power: Map<string, number>;
  boost: Map<string, number>;
  orders: Map<string, Order>;
  taken: Map<string, number>;
  before: Map<string, readonly [number, number, Kills]>;
  buildings: Buildings;
  payAt: number;
  win?: Side | null;
  board?: BattleRow[];
  /** Steps to every zone and base from every tile. */
  fields: Map<string, Float32Array>;
  /** Ledger rows already paid for. */
  seen: number;
  thinkAt: number;
  /** Online: what the server said. */
  told?: BattleView;
}

/** What a player may know: the same offline and over the wire. */
export interface BattleView {
  phase: BattlePhase;
  until: number;
  side: Side;
  zones: Hold[];
  power: number;
  boost: number;
  order: Order;
  /** Their own monsters up now. */
  brood: number;
  buildings: Building[];
  win?: Side | null;
  board?: BattleRow[];
}

export type BattleOp =
  | { op: 'battle'; do: 'side'; side: Side }
  | { op: 'battle'; do: 'build'; at: string; kind: BuildKind }
  | { op: 'battle'; do: 'better'; id: number }
  | { op: 'battle'; do: 'boost' }
  | { op: 'battle'; do: 'order'; order: OrderKind; zone?: string }
  | { op: 'battle'; do: 'again' };

export type BattleNews = 'start' | 'extra' | 'taken' | 'lost' | 'over';
export interface BattleHooks extends BuildHooks {
  /** Back to the start kit, alive and human. */
  fresh: (w: World, s: Soldier) => void;
  bot: (w: World) => void;
}

const plan = (w: World): BattlePlan => w.map.battle!;
export const sideIn = (w: World, id: string): Side => w.battle?.side.get(id) ?? 'humans';
/** Whose one of the monsters or machines is. */
export const crowdSide = (z: Pick<Zombie, 'side'>): Side => z.side ?? 'hive';
/** Nobody hurts their own side's. */
export const ownCrowd = (w: World, s: { id: string }, z: Pick<Zombie, 'side'>): boolean => !!w.battle && sideIn(w, s.id) === crowdSide(z);
const far = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);
/** Steps to every zone and base from every tile: made before anybody moves, because it is too much for one frame. */
export const createBattle = (time: number, w: Pick<World, 'map'>, fields?: Map<string, Float32Array>): Battle => ({
  round: 1, phase: 'ready', until: time + BATTLE.readyS, side: new Map(), power: new Map(), boost: new Map(), orders: new Map(), taken: new Map(), before: new Map(),
  zones: w.map.battle!.zones.map(z => ({ id: z.id, owner: null, by: null, t: 0, heads: [0, 0, 0] })),
  buildings: createBuildings(w.map), payAt: 0, fields: fields ?? ways(w.map), seen: 0, thinkAt: 0,
});

/** World time of a battle that starts about now: a clear morning, so nobody fights the dark or the fog. */
export function battleStart(now: number): number {
  let day = Math.floor(now / DAY_CYCLE_S);
  const clear = (d: number) => [0, 1, 2, 3].every(k => !['fog', 'storm'].includes(skyOfTurn(Math.floor((d * DAY_CYCLE_S + 300 + k * 300) / WEATHER.every))));
  for (let k = 0; k < 30 && !clear(day); k++) day--;
  return day * DAY_CYCLE_S + Math.min(300, DAY_CYCLE_S - NIGHT_S - BATTLE.lengthS);
}

// ── Money ──────────────────────────────────────────────────────────────────

function pay(b: Battle, id: string, n: number): void { b.power.set(id, Math.min(BATTLE.most_, (b.power.get(id) ?? 0) + n)); }
function spend(b: Battle, id: string, n: number): boolean {
  const have = b.power.get(id) ?? 0;
  if (have < n) return false;
  b.power.set(id, have - n);
  return true;
}
export const boostCostOf = (n: number): number => BATTLE.boostCost * (n + 1);
/** What this soldier's own hits are multiplied by. */
export const boostOf = (w: World, id: string): number => (w.battle ? 1 + BATTLE.boostDmg * (w.battle.boost.get(id) ?? 0) : 1);
export const hiveHp = (w: World, id: string): number => BATTLE.hiveHp + BATTLE.boostHp * (w.battle?.boost.get(id) ?? 0);

/** Pay for what the ledger says happened since the last look. */
function payDay(w: World, b: Battle): void {
  for (const e of rowsAfter(w.ledger, b.seen)) {
    b.seen = e.seq;
    if (e.kind === 'kill') pay(b, e.actor, BATTLE.killPay);
    else if (e.kind === 'zombieKill') pay(b, e.actor, e.target && w.soldiers.has(e.target) ? BATTLE.killPay : BATTLE.monsterPay);
    else if (e.kind === 'machineKill') pay(b, e.actor, BATTLE.monsterPay * MACHINES[e.zombieType as MachineKind].worth);
    else if (e.kind === 'razed') pay(b, e.actor, BATTLE.razePay);
  }
  if (w.time < b.payAt) return;
  b.payAt = w.time + BATTLE.payS;
  for (const id of w.soldiers.keys()) pay(b, id, BATTLE.zonePay * b.zones.filter(z => z.owner === sideIn(w, id)).length + 2);
}

// ── Places ─────────────────────────────────────────────────────────────────

/** Every spot to build on, named: `<zone or side>:<n>`. */
export function socketAt(w: World, at: string): (Socket & { zone: string }) | null {
  const [zone, k] = at.split(':'), of = plan(w).zones.find(z => z.id === zone) ?? plan(w).bases.find(q => q.side === zone);
  const s = of?.sockets[Number(k)];
  return s ? { ...s, zone } : null;
}
export const buildingAt = (b: Battle, s: { x: number; y: number }): Building | null => b.buildings.list.find(q => far(q, s) < 4) ?? null;
/** May this side build there: a zone it holds, or its own base. */
export const mayBuild = (b: Battle, side: Side, zone: string): boolean => zone === side || b.zones.find(z => z.id === zone)?.owner === side;

/** The spot in reach of this soldier, for the button: free, or with something of theirs on it to make better. */
export function socketNear(w: World, s: { id?: string; x: number; y: number }, side: Side): { at: string; x: number; y: number; building: Building | null } | null {
  const b = w.battle!;
  let best: ReturnType<typeof socketNear> = null, bd: number = BATTLE.reach;
  for (const p of [...plan(w).zones, ...plan(w).bases]) {
    const zone = 'id' in p ? p.id : p.side;
    if (!mayBuild(b, side, zone) || far(p, s) > p.radius + BATTLE.reach) continue;
    p.sockets.forEach((q, k) => { const d = far(q, s); if (d < bd) { bd = d; best = { at: `${zone}:${k}`, x: q.x, y: q.y, building: buildingAt(b, q) }; } });
  }
  return best;
}

/** The way to every zone and base from anywhere: the streets do not move. */
function ways(map: WarMap): Map<string, Float32Array> {
  const n = map.size, r = map.battle!;
  return new Map([...r.zones, ...r.bases].map(z => {
    // Anywhere well inside the circle: its middle can be solid.
    const goals: number[] = [], k = Math.floor(z.radius / TILE / 2);
    for (let dy = -k; dy <= k; dy++) for (let dx = -k; dx <= k; dx++) goals.push(tileOf(map, z.x + dx * TILE, z.y + dy * TILE));
    return ['id' in z ? z.id : z.side, flow(map, new Float32Array(n * n), goals, (x, y) => x > 0 && y > 0 && x < n - 1 && y < n - 1)];
  }));
}
export function wayTo(w: World, id: string, at: { x: number; y: number }): { x: number; y: number } | null {
  const f = w.battle!.fields.get(id);
  return f ? downhill(w.map, f, at.x, at.y) : null;
}
export const zoneDef = (w: World, id: string): ZoneDef | undefined => plan(w).zones.find(z => z.id === id);

/** The zone to go for from here: one being taken from us first, then the nearest not ours. All ours: the nearest. */
export function wanted(w: World, side: Side, at: { x: number; y: number }, spread = 0): string {
  const b = w.battle!;
  let best = b.zones[0].id, bd = Infinity;
  for (const z of b.zones) {
    const def = zoneDef(w, z.id)!, d = far(def, at) / TILE;
    const score = d + (z.owner === side ? (z.by && z.by !== side ? -4 : 200) : 0) + ((spread * 31 + z.id.length * 17 + def.x) % 13);
    if (score < bd) { bd = score; best = z.id; }
  }
  return best;
}

// ── Coming in ──────────────────────────────────────────────────────────────

/** Onto the field: at a zone of ours nobody is fighting over, near where they fell, or in the base. */
function putDown(w: World, s: Soldier, home: boolean): void {
  const b = w.battle!, side = sideIn(w, s.id), base = plan(w).bases.find(q => q.side === side)!;
  const near = home ? undefined : b.zones.filter(z => z.owner === side && !z.by && z.heads.every((n, k) => !n || SIDES[k] === side)).map(z => zoneDef(w, z.id)!).sort((p, q) => far(p, s) - far(q, s))[0];
  const at = near ?? base;
  let spot: { x: number; y: number } = base.spawns[Math.floor(w.rand() * base.spawns.length)] ?? base;
  if (near) for (let k = 0; k < 30; k++) {
    const a = w.rand() * Math.PI * 2, r = w.rand() * 3 * TILE, x = at.x + Math.cos(a) * r, y = at.y + Math.sin(a) * r;
    if (circleFree(w.map, x, y, SOLDIER_RADIUS + 1)) { spot = { x, y }; break; }
  }
  s.x = spot.x; s.y = spot.y;
  s.inSafe = safeBase(w.map, s.x, s.y)?.side === side;
  s.shieldUntil = w.time + BATTLE.shieldS;
  const to = zoneDef(w, 'middle')!;
  s.aim = s.input.aim = Math.atan2(to.y - s.y, to.x - s.x);
}

const emptiest = (sides: readonly Side[], n: (side: Side) => number): Side => sides.reduce((a, q) => (n(q) < n(a) ? q : a));

/** A fresh soldier of any side: the start kit for a human or a robot, claws for the hive. Called by world.ts when it made one new. */
export function battleKit(w: World, s: Soldier): void {
  const b = w.battle!;
  if (!b.side.has(s.id)) {
    const n = (side: Side) => [...b.side].filter(([id, q]) => q === side && w.soldiers.has(id)).length;
    b.side.set(s.id, emptiest(s.bot ? [...SIDES].reverse() : SIDES, n)); // bots fill the humans last: whoever plays for the first time finds the place with the guns
    b.power.set(s.id, BATTLE.power);
  }
  putDown(w, s, b.phase === 'ready' || !b.taken.has(s.id) && b.phase !== 'fight');
  if (b.side.get(s.id) === 'hive') claws(w, s);
  else topUp(w, s);
}
function claws(w: World, s: Soldier): void {
  const { shieldUntil, inSafe } = s;
  rise(w, s, 'hive', 'risen', true);
  s.hp = hiveHp(w, s.id);
  s.shieldUntil = shieldUntil; s.inSafe = inSafe;
}

/** Rounds for both guns up to BATTLE.magazines each. */
export function topUp(w: World, s: Soldier): void {
  if (s.bot) return;
  for (const g of s.guns) {
    const id = ammoFor(g.id);
    let have = 0;
    for (const p of s.inv.bag) { const it = s.inv.items.get(p.uid)!; if (it.id === id) have += it.qty; }
    const short = WEAPONS[g.id].magazine * BATTLE.magazines - have;
    if (short > 0) addToBag(s.inv, sizer(w), id, short);
  }
  s.invRev = (s.invRev ?? 0) + 1;
}

/** Down and back again. */
export function battleAgain(w: World, s: Soldier, hooks: BattleHooks): void {
  if (sideIn(w, s.id) !== 'hive') { hooks.fresh(w, s); return; }
  putDown(w, s, false);
  claws(w, s);
}

/** A player comes in: beside a friend (`who`: themselves, and the friend's side) while a bot holds a place there, else on the side with fewer players; in a bot's place when the battle is full. */
export function battleSeat(w: World, enter: () => Soldier, who?: { id: string; side: Side }): Soldier | null {
  const b = w.battle!, all = [...w.soldiers.values()], people = (side: Side) => all.filter(s => !s.bot && sideIn(w, s.id) === side).length;
  const friend = !!who && people(who.side) < SEATS / SIDES.length, side = friend ? who.side : emptiest(SIDES, people);
  const bots = all.filter(s => s.bot), bot = bots.find(s => sideIn(w, s.id) === side) ?? bots[0];
  if (w.soldiers.size >= SEATS || (friend && all.filter(s => sideIn(w, s.id) === side).length >= SEATS / SIDES.length)) {
    if (!bot) return null;
    w.soldiers.delete(bot.id);
  }
  for (const id of b.side.keys()) if (!w.soldiers.has(id)) b.side.delete(id); // whoever left is forgotten, and may come back on the other side
  if (friend) { b.side.set(who.id, side); b.power.set(who.id, BATTLE.power); }
  return enter();
}

function swapSides(w: World, s: Soldier, to: Side, hooks: BattleHooks): boolean {
  const b = w.battle!, from = sideIn(w, s.id);
  if (b.phase !== 'ready' || from === to) return false;
  const bot = [...w.soldiers.values()].find(o => o.bot && sideIn(w, o.id) === to);
  if (!bot) return false; // that side is full of people
  b.side.set(bot.id, from);
  b.side.set(s.id, to);
  for (const o of [bot, s]) hooks.fresh(w, o);
  return true;
}

// ── What a player may ask ──────────────────────────────────────────────────

export function battleOp(w: World, s: Soldier, op: BattleOp, hooks: BattleHooks): boolean {
  const b = w.battle;
  if (!b) return false;
  const side = sideIn(w, s.id);
  if (op.do === 'again') {
    if (b.phase !== 'over' || [...w.soldiers.values()].some(o => !o.bot && o !== s)) return false;
    b.until = w.time;
    return true;
  }
  if (op.do === 'side') return swapSides(w, s, op.side, hooks);
  if (b.phase === 'over') return false;
  if (op.do === 'order') {
    if (side === 'humans' || (op.zone && !zoneDef(w, op.zone))) return false;
    b.orders.set(s.id, { do: op.order, ...(op.zone ? { zone: op.zone } : {}) }); commandMachines(w, b);
    return true;
  }
  if (!s.alive) return false;
  if (op.do === 'boost') {
    const n = b.boost.get(s.id) ?? 0;
    if (n >= BATTLE.boosts || !spend(b, s.id, boostCostOf(n))) return false;
    b.boost.set(s.id, n + 1);
    if (s.risen) s.hp += BATTLE.boostHp;
    record(w.ledger, { t: w.time, kind: 'build', actor: s.id, name: 'boost', n: n + 1, x: s.x, y: s.y });
    return true;
  }
  if (op.do === 'better') {
    const it = b.buildings.list.find(q => q.id === op.id);
    if (!it || it.side !== side || it.level >= BUILDING.levels || far(it, s) > BATTLE.reach + TILE || !spend(b, s.id, upgradeCost(it))) return false;
    upgrade(w, it, s.id);
    return true;
  }
  return build(w, b, s, op.at, op.kind, BATTLE.reach + TILE);
}

function build(w: World, b: Battle, s: Soldier, at: string, kind: BuildKind, reach: number): boolean {
  const side = sideIn(w, s.id), spot = socketAt(w, at), def = BUILDS[kind];
  if (!spot || def.side !== side || !mayBuild(b, side, spot.zone) || far(spot, s) > reach || buildingAt(b, spot) || !spend(b, s.id, def.cost)) return false;
  place(w, b.buildings, s.id, kind, spot.x, spot.y, spot.aim);
  return true;
}

// ── Monsters and machines ────────────────────────────────────────────────────

export function broodOf(w: World, id: string): Zombie[] {
  const mine = new Set(w.battle!.buildings.list.filter(b => b.owner === id).map(b => b.id));
  return w.zombies.filter(z => z.nest !== undefined && mine.has(z.nest));
}

/** One of them killed somebody: its owner's kill. */
export function broodKill(w: World, z: Zombie, s: Soldier): void {
  const by = w.soldiers.get(w.battle!.buildings.list.find(q => q.id === z.nest)?.owner ?? '');
  if (!by) return;
  w.events.push({ type: 'kill', killer: by.id, killerName: by.name, victim: s.id, victimName: s.name, weapon: 'ridgeback', ...(z.side === 'robots' ? { tool: z.kind } : { asZombie: true }) });
  record(w.ledger, { t: w.time, kind: 'kill', actor: by.id, target: s.id, x: s.x, y: s.y, ...(z.side === 'robots' ? { name: z.kind } : { asZombie: true }), zombieType: z.kind });
}

/** Where one of them walks when nothing to eat is near: what its owner said. */
export function broodWay(w: World, z: Zombie): { x: number; y: number } | null {
  const b = w.battle!, nest = b.buildings.list.find(q => q.id === z.nest), boss = nest && w.soldiers.get(nest.owner);
  const order: Order = (nest && b.orders.get(nest.owner)) ?? { do: 'attack' };
  if (order.do === 'guard' && nest) return far(z, nest) > 4 * TILE ? (clearWalk(w.map, z.x, z.y, nest.x, nest.y) ? nest : homeward(w, z, nest)) : null;
  if (order.do === 'follow' && boss?.alive) {
    if (far(z, boss) < 2.5 * TILE) return null;
    if (far(z, boss) < 12 * TILE && clearWalk(w.map, z.x, z.y, boss.x, boss.y)) return boss;
    return trail(w, boss, z);
  }
  const zone = order.do === 'attack' && order.zone && b.zones.find(q => q.id === order.zone)?.owner !== 'hive' ? order.zone : wanted(w, 'hive', z, z.id);
  return wayTo(w, zone, z);
}
const homeward = (w: World, z: Zombie, nest: Building) => {
  const at = [...plan(w).zones, ...plan(w).bases].sort((p, q) => far(p, nest) - far(q, nest))[0];
  return wayTo(w, 'id' in at ? at.id : at.side, z);
};

/** To somebody who moves: a field of their own, made again every second or so. */
const trails = new WeakMap<Soldier, { f: Float32Array; at: number }>();
function trail(w: World, s: Soldier, z: { x: number; y: number }): { x: number; y: number } | null {
  let t = trails.get(s);
  if (!t || w.time - t.at > 1.5 || w.time < t.at) {
    const n = w.map.size, f = t?.f ?? new Float32Array(n * n), cx = Math.floor(s.x / TILE), cy = Math.floor(s.y / TILE);
    flow(w.map, f, [tileOf(w.map, s.x, s.y)], (x, y) => x > 0 && y > 0 && x < n - 1 && y < n - 1 && Math.abs(x - cx) < 40 && Math.abs(y - cy) < 40);
    trails.set(s, t = { f, at: w.time });
  }
  return downhill(w.map, t.f, z.x, z.y) ?? wayTo(w, wanted(w, 'hive', s), z);
}

/** What the machines are told (sim/machines.ts): their builder's order, one goal for all that came from one assembler, so they walk as a squad. */
function commandMachines(w: World, b: Battle): void {
  const goal = new Map<number, string>();
  for (const z of w.zombies) {
    if (z.side !== 'robots' || z.nest === undefined) continue;
    const nest = b.buildings.list.find(q => q.id === z.nest);
    if (!nest) { // broken: they fight on by themselves
      const zone = goal.get(z.nest) ?? wanted(w, 'robots', z, z.nest); goal.set(z.nest, zone);
      z.order = toZone(w, zone, z.order);
      continue;
    }
    const o: Order = b.orders.get(nest.owner) ?? { do: 'attack' }, boss = w.soldiers.get(nest.owner);
    if (o.do === 'guard') { if (z.order?.do !== 'guard') z.order = { do: 'guard', x: nest.x, y: nest.y }; continue; }
    if (o.do === 'follow' && boss?.alive) { if (z.order?.do !== 'follow') z.order = { do: 'follow', id: boss.id }; continue; }
    if (o.do === 'follow') continue; // they wait where they last had them
    const zone = goal.get(z.nest) ?? (o.zone && b.zones.find(q => q.id === o.zone)?.owner !== 'robots' ? o.zone : wanted(w, 'robots', z, z.nest));
    goal.set(z.nest, zone);
    z.order = toZone(w, zone, z.order);
  }
}
const toZone = (w: World, zone: string, had?: MachineOrder): MachineOrder => {
  if (had?.do === 'attack' && had.zone === zone) return had;
  const { x, y } = zoneDef(w, zone)!;
  return { do: 'attack', x, y, zone };
};
/** The next step to a zone, and how many are left: made once for the whole battle, so a machine need not search. */
export function stepsTo(w: World, zone: string, at: { x: number; y: number }): { x: number; y: number; left: number } | null {
  const f = w.battle?.fields.get(zone), to = f && downhill(w.map, f, at.x, at.y);
  return to ? { ...to, left: f[tileOf(w.map, at.x, at.y)] } : null;
}

/** The nearest building of theirs in reach of claws, if any. */
export const buildingInReach = (w: World, side: Side, x: number, y: number, reach: number): Building | null => {
  let best: Building | null = null, bd = reach + BUILDING.radius;
  for (const b of w.battle?.buildings.list ?? []) { const d = far(b, { x, y }); if (b.side !== side && d < bd) { bd = d; best = b; } }
  return best;
};

// ── Bots ───────────────────────────────────────────────────────────────────

/** Where a bot goes when there is nobody to fight: a zone each, so they do not all run after the same one. */
export function battleGoal(w: World, s: Soldier): { x: number; y: number; radius: number; id: string } {
  const id = wanted(w, sideIn(w, s.id), s, Number(/\d+$/.exec(s.id)?.[0] ?? 0)), z = zoneDef(w, id)!;
  return { x: z.x, y: z.y, radius: z.radius, id };
}

/** A bot with money and a free spot about it builds; one with neither gets stronger. */
function botsThink(w: World, b: Battle, hooks: BattleHooks): void {
  if (w.time < b.thinkAt) return;
  b.thinkAt = w.time + 1;
  commandMachines(w, b);
  if (w.soldiers.size < SEATS) hooks.bot(w); // somebody left
  for (const s of w.soldiers.values()) {
    if (!s.bot || !s.alive || w.rand() > 0.3) continue;
    const side = sideIn(w, s.id), have = b.power.get(s.id) ?? 0;
    const here = [...plan(w).zones, ...plan(w).bases].find(p => far(p, s) < p.radius);
    const zone = here && ('id' in here ? here.id : here.side);
    if (here && zone && mayBuild(b, side, zone)) {
      const free = here.sockets.map((q, k) => ({ q, k })).filter(({ q }) => !buildingAt(b, q));
      // One of each, what fights or hatches first and what heals last, and they save up for it. In the base only what works
      // from there: nests. A turret in a place nobody may enter shoots at nothing.
      const count = (k: BuildKind) => here.sockets.filter(q => buildingAt(b, q)?.kind === k).length;
      const use = kindsOf(side).filter(k => (zone === side ? BUILDS[k].does.as === 'hatch' : BUILDS[k].does.as !== 'heal' || !count(k))).sort((x, y) => count(x) - count(y))[0];
      if (free.length && use) { if (BUILDS[use].cost <= have) build(w, b, s, `${zone}:${free[Math.floor(w.rand() * free.length)].k}`, use, here.radius * 2); continue; }
      const old = here.sockets.map(q => buildingAt(b, q)).find(q => q && q.side === side && q.level < BUILDING.levels && upgradeCost(q) <= have);
      if (old) { if (spend(b, s.id, upgradeCost(old))) upgrade(w, old, s.id); continue; }
    }
    if (have > boostCostOf(b.boost.get(s.id) ?? 0) + 80) battleOp(w, s, { op: 'battle', do: 'boost' }, hooks);
  }
}

// ── The battle ─────────────────────────────────────────────────────────────

function tell(w: World, what: BattleNews, more: { zone?: string; side?: Side; n?: number } = {}): void {
  w.events.push({ type: 'battle', what, ...more });
  record(w.ledger, { t: w.time, kind: 'battle', actor: 'world', name: [what, more.zone, more.side].filter(Boolean).join(':'), n: more.n ?? 0, x: 0, y: 0 });
}

function zonesTick(w: World, b: Battle, dt: number): void {
  for (const z of b.zones) {
    const def = zoneDef(w, z.id)!, heads = SIDES.map(() => 0), who: Soldier[] = [];
    for (const s of w.soldiers.values()) if (s.alive && far(s, def) < def.radius) { heads[SIDES.indexOf(sideIn(w, s.id))]++; who.push(s); }
    for (const q of w.zombies) if (far(q, def) < def.radius) heads[SIDES.indexOf(crowdSide(q))] += q.side === 'robots' ? BATTLE.machine : BATTLE.monster;
    z.heads = heads.map(n => Math.round(n * 4) / 4);
    // Whoever has the most, by one more than the next: two sides that fight over it leave it to neither.
    const [first, next] = [...heads].sort((p, q) => q - p), lead = first - next, side: Side | null = lead >= 1 ? SIDES[heads.indexOf(first)] : null;
    const pace = Math.min(BATTLE.most, lead) * dt / BATTLE.takeS;
    if (!side) {
      // Nobody ahead: a zone left alone goes back to how it was, one fought over waits.
      if (!first && z.by) { z.t -= dt / BATTLE.takeS; if (z.t <= 0) { z.t = 0; z.by = null; } }
      continue;
    }
    if (z.owner === side) { if (z.by) { z.t -= pace; if (z.t <= 0) { z.t = 0; z.by = null; } } continue; }
    if (z.by && z.by !== side) { z.t -= pace; if (z.t <= 0) { z.t = 0; z.by = null; } continue; }
    z.by = side; z.t += pace;
    if (z.t < 1) continue;
    z.t = 0; z.by = null;
    if (z.owner) { z.owner = null; tell(w, 'lost', { zone: z.id, side }); continue; } // first it is nobody's, then it is ours
    z.owner = side;
    for (const s of who) if (sideIn(w, s.id) === side) { pay(b, s.id, BATTLE.takePay); b.taken.set(s.id, (b.taken.get(s.id) ?? 0) + 1); }
    tell(w, 'taken', { zone: z.id, side, n: b.zones.filter(q => q.owner === side).length });
  }
}

export function battleTick(w: World, dt: number, hooks: BattleHooks): void {
  const b = w.battle!;
  if (b.phase === 'over') { if (w.time >= b.until) anew(w, b, hooks); return; }
  for (const s of w.soldiers.values()) {
    if (!s.alive) { s.healed = 0; continue; }
    const side = sideIn(w, s.id), top = side === 'hive' ? hiveHp(w, s.id) : SOLDIER_HP;
    s.inSafe = safeBase(w.map, s.x, s.y)?.side === side;
    const mend = (s.healed ?? 0) + (s.inSafe ? 30 : side !== 'hive' && w.time - (s.hurtAt ?? 0) > BATTLE.restS ? side === 'robots' ? BATTLE.robotHealPerS : BATTLE.healPerS : 0);
    if (s.hp < top) s.hp = Math.min(top, s.hp + mend * dt);
    if (s.healed) s.healed = Math.max(0, s.healed - 12 * dt);
    if (s.inSafe && side !== 'hive' && !s.bot && Math.floor(w.time) !== Math.floor(w.time - dt)) topUp(w, s);
  }
  if (b.phase === 'ready') {
    if (w.time < b.until) return;
    b.phase = 'fight';
    b.until = w.time + BATTLE.lengthS;
    b.payAt = w.time + BATTLE.payS;
    tell(w, 'start');
    return;
  }
  zonesTick(w, b, dt);
  buildingsTick(w, b.buildings, hooks);
  botsThink(w, b, hooks);
  payDay(w, b);
  const held = SIDES.map(side => b.zones.filter(z => z.owner === side).length), top = Math.max(...held), level = held.filter(n => n === top).length > 1;
  if (top === b.zones.length || w.time >= b.until + (level ? BATTLE.extraS : 0)) finish(w, b, level ? null : SIDES[held.indexOf(top)]);
  else if (w.time >= b.until && w.time - dt < b.until) tell(w, 'extra');
}

function finish(w: World, b: Battle, win: Side | null): void {
  b.phase = 'over';
  b.until = w.time + BATTLE.overS;
  b.win = win;
  b.board = [...w.soldiers.values()].map((s): BattleRow => {
    const st = statsOf(w.ledger, s.id), [k, r] = b.before.get(s.id) ?? [0, 0], side = sideIn(w, s.id);
    return [s.id, s.name, side, st.kills + st.zombieKills + st.risenKills - k, b.taken.get(s.id) ?? 0, (st.built ?? 0) - r];
  }).sort((a, c) => c[3] + c[4] * 4 + c[5] * 2 - a[3] - a[4] * 4 - a[5] * 2);
  tell(w, 'over', win ? { side: win } : {});
}

/** The next battle, on the same field, with the same people. */
function anew(w: World, old: Battle, hooks: BattleHooks): void {
  let start = battleStart(w.time);
  for (let d = 1; start <= w.time; d++) start = battleStart(w.time + d * DAY_CYCLE_S);
  w.time = start;
  w.zombies.length = 0;
  w.machines = undefined;
  w.arms.live = [];
  w.loot.piles = [];
  w.loot.crates.clear();
  w.loot.rev++;
  const gone = old.buildings.list;
  old.buildings.list = [];
  solids(w, old.buildings);
  for (const g of gone) replan(w.map, g.x, g.y, BUILDING.radius);
  const b = w.battle = { ...createBattle(w.time, w, old.fields), round: old.round + 1, seen: w.ledger.nextSeq - 1 };
  b.side = old.side;
  w.armory.guns.clear();
  for (const id of b.side.keys()) if (!w.soldiers.has(id)) b.side.delete(id);
  while (w.soldiers.size < SEATS) hooks.bot(w);
  for (const s of w.soldiers.values()) {
    const st = statsOf(w.ledger, s.id);
    b.before.set(s.id, [st.kills + st.zombieKills + st.risenKills, st.built ?? 0, killsOf(st)]);
    b.power.set(s.id, BATTLE.power);
    hooks.fresh(w, s);
  }
}

/** The battle as `id` may know it. Zones and buildings are for everyone: that is what the map is for. */
export function battleView(w: World, id: string): BattleView | null {
  const b = w.battle;
  if (!b) return null;
  if (b.told) return b.told;
  return {
    phase: b.phase, until: b.until, side: sideIn(w, id), zones: b.zones.map(z => ({ ...z, t: Math.round(z.t * 100) / 100 })), power: Math.floor(b.power.get(id) ?? 0), boost: b.boost.get(id) ?? 0,
    order: b.orders.get(id) ?? { do: 'attack' }, brood: broodOf(w, id).length,
    buildings: b.buildings.list.map(q => ({ ...q, x: Math.round(q.x), y: Math.round(q.y), rot: Math.round(q.rot * 100) / 100, hp: Math.ceil(q.hp), nextAt: 0 })),
    ...(b.phase === 'over' ? { win: b.win ?? null, board: b.board } : {}),
  };
}

/**
 * frontier.ts — the rules of the Frontier: claim a spot, build a base, make an army, raid a neighbour.
 *
 * Pure TypeScript with no DOM, like sim/world.ts, so the same file can run in the browser (you against bot
 * neighbours, today) and on the game server later. Everything a base is made of is plain data with "done at" times,
 * so it saves as JSON and catches up after you were away.
 *
 *   const w = createFrontier(7);
 *   claim(w, 'hive', 0);                       // your heart lands
 *   place(w, ME, 'hatchery', x, y, 0);         // a building, or the reason it cannot go there
 *   make(w, ME, 'runner');  raid(w, 'b1');     // an army, and someone to use it on
 *   step(w, 1 / 30);                           // fixed steps; w.events holds what happened since the last drain
 */
import {
  BALANCE, BUILDINGS, type BuildingKind, type Combo, comboOn, combosOf, HALF, has, heroGain, kindFor, kindsOf, type Mutation, MUTATION_MAX, type Mutations,
  MUTATIONS, type Side, SIDES, TILE, TITAN, type UnitKind, UNITS,
} from './kit';
import { type BaseCopy, levelOf, type Plan, readCopy, writeCopy } from './copy';

export const ME = 'me';
export type Order = 'follow' | 'guard' | 'attack';

/** Anything that can be hurt. */
interface Body {
  id: number;
  /** Whose it is: a base's id. */
  owner: string;
  side: Side;
  x: number;
  y: number;
  hp: number;
  max: number;
  /** On fire until then, for this much a second; slowed until then, to this share of its speed. */
  burnUntil?: number;
  burn?: number;
  slowUntil?: number;
  slow?: number;
  hurtAt?: number;
}
export interface Building extends Body {
  kind: BuildingKind;
  rot: number;
  level: number;
  /** Going up until then. */
  doneAt: number;
  cool: number;
  aim?: number;
}
export interface Unit extends Body {
  kind: UnitKind;
  /** The building it came from (0: it was there from the start). */
  from: number;
  order: Order;
  /** Where it stands guard, or what it was sent to. */
  px: number;
  py: number;
  face: number;
  moving: number;
  cool: number;
  shotAt: number;
  /** A small copy: half the body, and no room taken. */
  mini?: boolean;
  /** It stood up again once already. */
  rose?: boolean;
  target?: number;
  lookAt?: number;
  /** Where it was a second ago, and for how many seconds it has been stuck there. */
  wayAt?: number;
  wayX?: number;
  wayY?: number;
  pinned?: number;
  /** On a raid against this base. */
  raid?: string;
}
export interface Land { id: number; x: number; y: number }
export interface Base {
  id: string;
  side: Side;
  land: number;
  salvage: number;
  /** A bot's strength; 1 for you. */
  level: number;
  mutations: Mutations;
  shieldUntil: number;
  /** Bots: waiting to be put back together. */
  beaten?: boolean;
  /** A real player's base, as they last shared it. It is fought here and nowhere else: theirs is never touched. */
  copy?: BaseCopy;
}
export interface Job { owner: string; from: number; kind: UnitKind; doneAt: number; time: number }
export interface Raid { by: string; on: string; at: number; loud?: boolean }

export type FrontierEvent =
  | { type: 'shot'; x1: number; y1: number; x2: number; y2: number; by: UnitKind | BuildingKind; side: Side; mine: boolean }
  | { type: 'hit'; x: number; y: number; mine: boolean }
  | { type: 'boom'; x: number; y: number; r: number; fire?: boolean }
  | { type: 'zap'; x1: number; y1: number; x2: number; y2: number }
  | { type: 'die'; id: number; kind: UnitKind; x: number; y: number; mine: boolean }
  | { type: 'rise'; id: number; x: number; y: number }
  | { type: 'built'; id: number; mine: boolean }
  | { type: 'fell'; id: number; kind: BuildingKind; x: number; y: number; mine: boolean }
  | { type: 'made'; id: number; kind: UnitKind }
  | { type: 'warning'; by: string }
  | { type: 'won'; on: string; loot: number }
  | { type: 'lostRaid'; on: string }
  | { type: 'held'; by: string; loot: number }
  | { type: 'robbed'; by: string; loss: number }
  | { type: 'heroDown' }
  | { type: 'form'; on: boolean };

export interface Frontier {
  time: number;
  seed: number;
  next: number;
  lands: Land[];
  bases: Base[];
  buildings: Building[];
  units: Unit[];
  jobs: Job[];
  raids: Raid[];
  events: FrontierEvent[];
  /** You: walking with keys or a stick (−1..1), or toward a tapped spot. */
  steer: { x: number; y: number };
  goal: { x: number; y: number } | null;
  heroBackAt: number;
  formReadyAt: number;
  formUntil: number;
  /** Your level in the war (kit.ts `heroGain`); 1 until `grown` says so. */
  level?: number;
  wins: number;
  /** The three cards a won raid put on the table; nothing else is dealt until one is taken. */
  draft: Mutation[] | null;
  nextRaidAt: number;
  warned: boolean;
}

const rand = (w: Frontier): number => {
  w.seed = (w.seed + 0x6d2b79f5) | 0;
  let t = Math.imul(w.seed ^ (w.seed >>> 15), w.seed | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const dist = (a: { x: number; y: number }, b: { x: number; y: number }): number => Math.hypot(a.x - b.x, a.y - b.y);

/** Seven plots, one in the middle: metres between the middles of two neighbours. */
const APART = 50;
export const LAND_EDGE = APART + HALF + 14;
/** Where the first four neighbours live; the other three plots are free to claim. */
const NEIGHBOURS: readonly { land: number; side: Side; level: number }[] = [
  { land: 1, side: 'hive', level: 1 }, { land: 3, side: 'human', level: 2 }, { land: 4, side: 'machine', level: 3 }, { land: 6, side: 'hive', level: 5 },
];

export function createFrontier(seed: number): Frontier {
  const lands: Land[] = [{ id: 0, x: 0, y: 0 }];
  for (let i = 0; i < 6; i++) lands.push({ id: i + 1, x: Math.round(Math.cos((i * Math.PI) / 3) * APART), y: Math.round(Math.sin((i * Math.PI) / 3) * APART) });
  const w: Frontier = {
    time: 0, seed, next: 1, lands, bases: [], buildings: [], units: [], jobs: [], raids: [], events: [], steer: { x: 0, y: 0 }, goal: null,
    heroBackAt: 0, formReadyAt: BALANCE.formWait / 3, formUntil: 0, wins: 0, draft: null, nextRaidAt: BALANCE.raidEvery, warned: false,
  };
  NEIGHBOURS.forEach((n, i) => {
    w.bases.push({ id: `b${i + 1}`, side: n.side, land: n.land, salvage: 200 + 150 * n.level, level: n.level, mutations: {}, shieldUntil: 0 });
    furnish(w, w.bases[i]);
  });
  return w;
}

export const baseOf = (w: Frontier, id: string): Base | undefined => w.bases.find(b => b.id === id);
export const heartOf = (w: Frontier, id: string): Building | undefined => w.buildings.find(b => b.owner === id && BUILDINGS[b.kind].job === 'heart');
export const hero = (w: Frontier): Unit | undefined => w.units.find(u => u.owner === ME && u.kind === 'hero');
export const freeLands = (w: Frontier): Land[] => w.lands.filter(l => !w.bases.some(b => b.land === l.id));
export const landOf = (w: Frontier, id: string): Land => w.lands[baseOf(w, id)!.land];
/** The middle of the tile a building of this size stands on, in the plot around (x, y). */
export function snap(land: Land, size: number, x: number, y: number): { x: number; y: number } {
  const one = (at: number, mid: number) => {
    const t = Math.round((at - mid + HALF) / TILE - size / 2);
    return mid - HALF + (Math.max(0, Math.min((HALF * 2) / TILE - size, t)) + size / 2) * TILE;
  };
  return { x: one(x, land.x), y: one(y, land.y) };
}

// ── A bot's base ──────────────────────────────────────────────────────────────────────────────────────────────────
/** Where a neighbour puts things, best first: job, and metres from the middle. */
const PLAN: readonly (readonly [Parameters<typeof kindFor>[1], number, number])[] = [
  ['mine', 9, -8], ['small', -8, 5], ['gun', -1, 11], ['gun', 11, 7], ['helper', -9, -8], ['gun', -11, 11], ['big', 1, -10], ['gun', 13, -1], ['mine', -10, -1], ['gun', -13, -13], ['gun', 13, -13],
];
/** Mutations a neighbour picked up on the way: more the stronger it is, always the same ones for the same base. */
const TASTES: Readonly<Record<string, readonly Mutation[]>> = { b1: ['fast', 'boom', 'split'], b2: ['fire', 'giant', 'spikes'], b3: ['zap', 'ice', 'undead'], b4: ['twins', 'boom', 'vampire'] };

/** Build a neighbour up to its level: more guns, more guards, and a mutation from level 3 on. */
function furnish(w: Frontier, base: Base): void {
  const land = w.lands[base.land], want = Math.min(PLAN.length, 2 + base.level * 2);
  w.buildings = w.buildings.filter(b => b.owner !== base.id);
  w.units = w.units.filter(u => u.owner !== base.id || u.raid);
  base.beaten = false;
  const plan = base.copy && readCopy(base.copy);
  if (plan) return standUp(w, base, plan);
  base.mutations = {};
  for (let i = 0; i < Math.min(9, base.level - 2); i++) { const m = (TASTES[base.id] ?? MUTATIONS)[i % 3]; base.mutations[m] = has(base.mutations, m) + 1; }
  raise(w, base, kindFor(base.side, 'heart'), land.x, land.y, Math.min(BALANCE.maxLevel, 1 + Math.floor(base.level / 3)));
  for (const [job, x, y] of PLAN.slice(0, want)) {
    const kind = kindFor(base.side, job), at = snap(land, BUILDINGS[kind].size, land.x + x, land.y + y);
    raise(w, base, kind, at.x, at.y, Math.min(BALANCE.maxLevel, 1 + Math.floor(base.level / 4)));
  }
  const small = BUILDINGS[kindFor(base.side, 'small')].makes!, big = BUILDINGS[kindFor(base.side, 'big')].makes!;
  const n = Math.min(9, 1 + base.level * (UNITS[small].batch + 1) / 2);
  for (let i = 0; i < n; i++) spawn(w, base, small, land.x - 7 + (i % 5) * 3.4, land.y + 13.5 - Math.floor(i / 5) * 2);
  for (let i = 0; i < Math.min(3, Math.floor(base.level / 2)); i++) spawn(w, base, big, land.x + 5 + i * 3, land.y + 10);
  if (base.level >= 5) spawn(w, base, TITAN[base.side], land.x + 7, land.y + 1);
}

/** A real player's base, stood up as they shared it. */
function standUp(w: Frontier, base: Base, p: Plan): void {
  const land = w.lands[base.land];
  base.mutations = p.mutations;
  raise(w, base, kindFor(p.side, 'heart'), land.x, land.y, p.heart);
  for (const x of p.pieces) raise(w, base, x.kind, land.x + x.dx, land.y + x.dy, x.level);
  let i = 0;
  for (const u of p.units) for (let n = 0; n < u.n; n++) {
    const at = post(w, base.id, i++);
    spawn(w, base, u.kind, at.x, at.y);
    for (let c = 0; c < has(p.mutations, 'twins'); c++) spawn(w, base, u.kind, at.x + 1 + c, at.y - 1, 0, true);
  }
}

export interface Visitor { id: string; copy: BaseCopy }
/** Your base as others will find it, or null while there is none. */
export function shareCopy(w: Frontier): BaseCopy | null {
  const me = baseOf(w, ME), heart = heartOf(w, ME);
  if (!me || !heart) return null;
  const l = w.lands[me.land], count = new Map<UnitKind, number>();
  for (const u of w.units) if (u.owner === ME && u.kind !== 'hero' && !u.mini) count.set(u.kind, (count.get(u.kind) ?? 0) + 1);
  return writeCopy({
    side: me.side, heart: heart.level, mutations: me.mutations, units: [...count].map(([kind, n]) => ({ kind, n })),
    pieces: w.buildings.filter(b => b.owner === ME && b !== heart).map(b => ({ kind: b.kind, dx: b.x - l.x, dy: b.y - l.y, level: b.level })),
  });
}

/**
 * Real players move onto the plots nobody claimed, the bots stay where they are. Whoever is already here and not
 * beaten keeps the place; a base in the middle of a raid is never swapped. Returns who came.
 */
export function welcome(w: Frontier, visitors: readonly Visitor[]): string[] {
  if (!baseOf(w, ME)) return [];
  const busy = (id: string) => w.raids.some(r => r.on === id || r.by === id), came: string[] = [];
  for (const v of visitors) {
    const plan = readCopy(v.copy);
    if (!plan || baseOf(w, v.id)) continue;
    const old = freeLands(w).length ? undefined : w.bases.find(b => b.copy && b.beaten && !busy(b.id));
    if (old) clear(w, old.id);
    const land = freeLands(w)[0];
    if (!land) break;
    const base: Base = { id: v.id, side: plan.side, land: land.id, salvage: 0, level: levelOf(plan), mutations: {}, shieldUntil: 0, copy: { side: plan.side, b: v.copy.b, m: v.copy.m, u: v.copy.u } };
    w.bases.push(base);
    furnish(w, base);
    came.push(v.id);
  }
  return came;
}
/** A visitor leaves, with everything they had. */
export function clear(w: Frontier, id: string): void {
  if (!baseOf(w, id)?.copy) return;
  w.bases = w.bases.filter(b => b.id !== id);
  w.buildings = w.buildings.filter(b => b.owner !== id);
  w.units = w.units.filter(u => u.owner !== id);
}

function raise(w: Frontier, base: Base, kind: BuildingKind, x: number, y: number, level = 1, rot = 0, time = 0): Building {
  const max = BUILDINGS[kind].hp * strength(level) * tougher(base);
  const b: Building = { id: w.next++, kind, owner: base.id, side: base.side, x, y, rot, hp: max, max, level, doneAt: w.time + time, cool: 0 };
  w.buildings.push(b);
  return b;
}
/** A strong bot has more health than its buildings would give it. A player's base is worth exactly what they built. */
const tougher = (base: Base): number => (base.copy ? 1 : 1 + BALANCE.perThem * Math.max(0, base.level - 2));
const strength = (level: number): number => 1 + (level - 1) * BALANCE.perLevel;

// ── What you do ───────────────────────────────────────────────────────────────────────────────────────────────────
export function claim(w: Frontier, side: Side, land: number): Base | null {
  if (baseOf(w, ME) || !freeLands(w).some(l => l.id === land)) return null;
  const base: Base = { id: ME, side, land, salvage: BALANCE.start, level: 1, mutations: {}, shieldUntil: 0 };
  w.bases.push(base);
  raise(w, base, kindFor(side, 'heart'), w.lands[land].x, w.lands[land].y, 1, 0, BUILDINGS[kindFor(side, 'heart')].time);
  w.nextRaidAt = w.time + BALANCE.raidEvery;
  heroHome(w, base);
  return base;
}

export type Refusal = 'poor' | 'room' | 'outside' | 'kind' | 'maker' | 'army' | 'wins' | 'shield' | 'noArmy' | 'busy' | 'max';

/** May this go here? The spot is snapped to the plot's tiles first. */
export function canPlace(w: Frontier, owner: string, kind: BuildingKind, x: number, y: number): Refusal | null {
  const base = baseOf(w, owner), d = BUILDINGS[kind];
  if (!base || !d || d.side !== base.side || d.job === 'heart') return 'kind';
  if (base.salvage < d.cost) return 'poor';
  const land = w.lands[base.land], r = (d.size * TILE) / 2;
  if (Math.max(Math.abs(x - land.x), Math.abs(y - land.y)) + r > HALF + 0.01) return 'outside';
  const near = w.buildings.some(b => { const gap = r + (BUILDINGS[b.kind].size * TILE) / 2 - 0.01; return Math.abs(b.x - x) < gap && Math.abs(b.y - y) < gap; });
  return near ? 'room' : null;
}

/** A good free spot for it, so nobody has to know where things go: the neighbours' plan first, then whatever is nearest the heart. */
export function suggest(w: Frontier, owner: string, kind: BuildingKind): { x: number; y: number } | null {
  const l = landOf(w, owner), d = BUILDINGS[kind], fits = (x: number, y: number) => { const at = snap(l, d.size, x, y), no = canPlace(w, owner, kind, at.x, at.y); return !no || no === 'poor' ? at : null; };
  for (const [job, x, y] of PLAN) if (job === d.job) { const at = fits(l.x + x, l.y + y); if (at) return at; }
  for (let r = 6; r < HALF + 4; r += 2) for (let a = 0; a < 16; a++) { const at = fits(l.x + Math.cos(a * 0.393 + 0.8) * r, l.y + Math.sin(a * 0.393 + 0.8) * r); if (at) return at; }
  return null;
}

export function place(w: Frontier, owner: string, kind: BuildingKind, x: number, y: number, rot = 0): Building | Refusal {
  const base = baseOf(w, owner), d = BUILDINGS[kind];
  if (!base || !d) return 'kind';
  const at = snap(w.lands[base.land], d.size, x, y), no = canPlace(w, owner, kind, at.x, at.y);
  if (no) return no;
  base.salvage -= d.cost;
  return raise(w, base, kind, at.x, at.y, 1, rot, d.time);
}

export const upgradeCost = (b: Building): number => (BUILDINGS[b.kind].job === 'heart' ? 250 : BUILDINGS[b.kind].cost) * b.level;

export function upgrade(w: Frontier, id: number): Refusal | null {
  const b = w.buildings.find(x => x.id === id && x.owner === ME), base = baseOf(w, ME);
  if (!b || !base) return 'kind';
  if (b.level >= BALANCE.maxLevel) return 'max';
  if (b.doneAt > w.time) return 'busy';
  if (base.salvage < upgradeCost(b)) return 'poor';
  base.salvage -= upgradeCost(b);
  b.level++;
  b.max = BUILDINGS[b.kind].hp * strength(b.level);
  b.hp = b.max;
  b.doneAt = w.time + BUILDINGS[b.kind].time;
  return null;
}

/** Take a building down for half of what it cost. */
export function recycle(w: Frontier, id: number): boolean {
  const b = w.buildings.find(x => x.id === id && x.owner === ME), base = baseOf(w, ME);
  if (!b || !base || BUILDINGS[b.kind].job === 'heart') return false;
  base.salvage += Math.floor((BUILDINGS[b.kind].cost * b.level) / 2);
  w.buildings = w.buildings.filter(x => x !== b);
  w.jobs = w.jobs.filter(j => j.from !== id);
  return true;
}

/** Room for this many in the army, and how much of it is taken (units being made count). */
export function army(w: Frontier, owner: string): { used: number; room: number } {
  let used = 0;
  for (const u of w.units) if (u.owner === owner && !u.mini) used += UNITS[u.kind].room;
  for (const j of w.jobs) if (j.owner === owner) used += UNITS[j.kind].room * UNITS[j.kind].batch;
  return { used, room: BALANCE.army + ((heartOf(w, owner)?.level ?? 1) - 1) * BALANCE.armyPerLevel };
}

/** Which building would make this unit: the giant comes out of the heart. */
export function makerOf(w: Frontier, owner: string, kind: UnitKind): Building | undefined {
  const mine = w.buildings.filter(b => b.owner === owner && b.doneAt <= w.time && (BUILDINGS[b.kind].makes === kind || (BUILDINGS[b.kind].job === 'heart' && TITAN[b.side] === kind)));
  const wait = (b: Building) => Math.max(0, ...w.jobs.filter(j => j.from === b.id).map(j => j.doneAt));
  return mine.sort((a, b) => wait(a) - wait(b))[0];
}

export function make(w: Frontier, owner: string, kind: UnitKind): Refusal | null {
  const base = baseOf(w, owner), d = UNITS[kind];
  if (!base || d.side !== base.side) return 'kind';
  if (kind === TITAN[base.side] && w.wins < BALANCE.titanWins) return 'wins';
  const from = makerOf(w, owner, kind);
  if (!from) return 'maker';
  if (base.salvage < d.cost) return 'poor';
  const a = army(w, owner);
  if (a.used + d.room * d.batch > a.room) return 'army';
  base.salvage -= d.cost;
  const free = Math.max(w.time, ...w.jobs.filter(j => j.from === from.id).map(j => j.doneAt)), time = d.time / strength(from.level);
  w.jobs.push({ owner, from: from.id, kind, doneAt: free + time, time });
  return null;
}

/** One order for the whole army, given with one button. */
export function order(w: Frontier, o: Exclude<Order, 'attack'>): void {
  const h = hero(w);
  w.raids = w.raids.filter(r => { if (r.by === ME) w.events.push({ type: 'lostRaid', on: r.on }); return r.by !== ME; });
  const mine = w.units.filter(u => u.owner === ME && u.kind !== 'hero');
  mine.forEach((u, i) => {
    u.order = o;
    u.raid = undefined;
    u.target = undefined;
    if (o === 'guard') { const at = post(w, ME, i); u.px = at.x; u.py = at.y; }
  });
  if (o === 'guard' && h) { const l = landOf(w, ME); w.goal = { x: l.x, y: l.y + 5 }; }
}
/** Where the i-th guard stands: a line across the front of the base. */
function post(w: Frontier, owner: string, i: number): { x: number; y: number } {
  const l = landOf(w, owner);
  return { x: l.x - 9 + (i % 7) * 3, y: l.y + 14 - Math.floor(i / 7) * 1.8 };
}

/** Send everybody, you included, at a neighbour. */
export function raid(w: Frontier, on: string): Refusal | null {
  const them = baseOf(w, on), h = hero(w);
  if (!them || on === ME) return 'kind';
  if (them.shieldUntil > w.time || them.beaten) return 'shield';
  if (w.draft) return 'busy';
  if (!w.units.some(u => u.owner === ME && u.kind !== 'hero')) return 'noArmy';
  w.raids = w.raids.filter(r => r.by !== ME);
  w.raids.push({ by: ME, on, at: w.time });
  for (const u of w.units) if (u.owner === ME && u.kind !== 'hero') { u.order = 'attack'; u.raid = on; u.target = undefined; }
  const heart = heartOf(w, on)!, me = h ?? heartOf(w, ME)!, d = dist(me, heart) || 1;
  // You stop where your gun reaches the first buildings, not in the middle of them.
  w.goal = { x: heart.x + ((me.x - heart.x) / d) * 12, y: heart.y + ((me.y - heart.y) / d) * 12 };
  return null;
}

export function pick(w: Frontier, m: Mutation): boolean {
  const base = baseOf(w, ME);
  if (!base || !w.draft?.includes(m)) return false;
  w.draft = null;
  base.mutations[m] = Math.min(MUTATION_MAX, has(base.mutations, m) + 1);
  if (m === 'giant') for (const u of w.units) if (u.owner === ME && !(u.kind === 'hero' && w.formUntil > w.time)) grow(w, u, base);
  return true;
}

/** Become your side's giant for a while. */
export function transform(w: Frontier): boolean {
  const h = hero(w), base = baseOf(w, ME);
  if (!h || !base || w.formUntil > w.time || w.formReadyAt > w.time) return false;
  w.formUntil = w.time + BALANCE.formTime;
  h.max = UNITS[TITAN[base.side]].hp;
  h.hp = h.max;
  w.events.push({ type: 'form', on: true });
  blast(w, h, 5, 60);
  return true;
}
/** Back to your own body. */
function unform(w: Frontier, h: Unit, base: Base): void {
  w.formUntil = 0;
  w.formReadyAt = w.time + BALANCE.formWait;
  const share = h.hp / h.max;
  h.max = UNITS.hero.hp;
  grow(w, h, base);
  h.hp = h.max * Math.max(0.5, share);
}
export const formOf = (w: Frontier, u: Unit): UnitKind => (u.kind === 'hero' && w.formUntil > w.time ? TITAN[u.side] : u.kind);

// ── Units ─────────────────────────────────────────────────────────────────────────────────────────────────────────
function heroHome(w: Frontier, base: Base): void {
  const l = w.lands[base.land], max = heroHp(w, base.side);
  const u: Unit = { id: w.next++, kind: 'hero', owner: base.id, side: base.side, from: 0, x: l.x, y: l.y + 5.5, hp: max, max, order: 'follow', px: 0, py: 0, face: Math.PI / 2, moving: 0, cool: 0, shotAt: -9 };
  grow(w, u, base);
  w.units.push(u);
  w.goal = null;
}
const bigger = (m: Mutations): number => 1 + 0.45 * has(m, 'giant');
/** Yours, in your own body: the hive's claws have to get close, so there is more of you; and what you grew in the war. */
const heroHp = (w: Frontier, side: Side): number => UNITS.hero.hp * (side === 'hive' ? 1.4 : 1) * heroGain(w.level ?? 1);
/** The level you come to your base with. */
export function grown(w: Frontier, level: number): void {
  const h = hero(w), base = baseOf(w, ME);
  w.level = level;
  if (h && base && w.formUntil <= w.time) grow(w, h, base);
}
function grow(w: Frontier, u: Unit, base: Base): void {
  const max = (u.kind === 'hero' ? heroHp(w, u.side) : UNITS[u.kind].hp) * bigger(base.mutations) * (u.mini ? 0.45 : 1) * tougher(base);
  u.hp = (u.hp / u.max) * max;
  u.max = max;
}
/** How large it is drawn, and how far it keeps others off. */
export const sizeOf = (w: Frontier, u: Unit): number => (u.mini ? 0.62 : 1) * (1 + 0.16 * has(baseOf(w, u.owner)?.mutations ?? {}, 'giant'));

function spawn(w: Frontier, base: Base, kind: UnitKind, x: number, y: number, from = 0, mini = false): Unit | null {
  if (w.units.reduce((n, u) => n + (u.owner === base.id ? 1 : 0), 0) >= BALANCE.bodies) {
    // A full field: a unit somebody paid for takes the place of a free copy.
    const copy = mini ? undefined : w.units.find(u => u.owner === base.id && u.mini);
    if (!copy) return null;
    w.units = w.units.filter(u => u !== copy);
  }
  const u: Unit = { id: w.next++, kind, owner: base.id, side: base.side, from, x, y, hp: 1, max: 1, order: 'guard', px: x, py: y, face: Math.PI / 2, moving: 0, cool: rand(w) * 0.5, shotAt: -9 };
  if (mini) u.mini = true;
  grow(w, u, base);
  w.units.push(u);
  return u;
}

const hostile = (a: { owner: string }, b: { owner: string }): boolean => a.owner !== b.owner;

/** Everything a hit does, mutations and all. `by` is whoever swung or fired; `echo` marks what must not set off more. */
function hit(w: Frontier, by: Body, at: Body, dmg: number, echo = false): void {
  const m = baseOf(w, by.owner)?.mutations ?? {}, unit = 'order' in at;
  if (at.burnUntil && at.burnUntil > w.time && at.slowUntil && at.slowUntil > w.time && comboOn(m, 'steam')) dmg *= 1.4;
  if (!unit && shielded(w, at)) dmg *= 0.7;
  const touch = !echo || comboOn(m, 'storm');
  if (has(m, 'fire') && !echo) { at.burnUntil = w.time + 3; at.burn = Math.max(at.burn ?? 0, 5 * has(m, 'fire')); }
  if (has(m, 'ice') && unit && touch) { at.slowUntil = w.time + 1.5; at.slow = 1 - 0.22 * has(m, 'ice'); }
  if (has(m, 'vampire') && !echo && 'order' in by && by.hp > 0) by.hp = Math.min(by.max, by.hp + dmg * 0.18 * has(m, 'vampire') * (comboOn(m, 'frenzy') ? 2 : 1));
  if (has(m, 'zap') && !echo) {
    let from: Body = at;
    const seen = new Set([at.id]);
    for (let i = 0; i < has(m, 'zap'); i++) {
      const next = nearest(w, from, 5, x => hostile(by, x) && !seen.has(x.id));
      if (!next) break;
      seen.add(next.id);
      w.events.push({ type: 'zap', x1: from.x, y1: from.y, x2: next.x, y2: next.y });
      hit(w, by, next, dmg * 0.5, true);
      from = next;
    }
  }
  wound(w, at, dmg, by);
  const spikes = has(baseOf(w, at.owner)?.mutations ?? {}, 'spikes');
  if (spikes && unit && !echo && dist(by, at) < 4) hit(w, at, by, dmg * 0.3 * spikes * (comboOn(baseOf(w, at.owner)!.mutations, 'fortress') ? 2 : 1), true);
}
const shielded = (w: Frontier, b: Body): boolean => b.side === 'machine' && helped(w, b);
/** A finished helper of the same base stands near. */
const helped = (w: Frontier, b: { owner: string; x: number; y: number }): boolean =>
  w.buildings.some(h => h.owner === b.owner && BUILDINGS[h.kind].job === 'helper' && h.hp > 0 && h.doneAt <= w.time && dist(h, b) < BALANCE.helperReach * strength(h.level));

function nearest(w: Frontier, from: { x: number; y: number }, reach: number, ok: (u: Unit) => boolean): Unit | undefined {
  let best: Unit | undefined, d = reach;
  for (const u of w.units) if (u.hp > 0 && ok(u)) { const q = dist(from, u); if (q < d) { d = q; best = u; } }
  return best;
}

function wound(w: Frontier, at: Body, dmg: number, by?: Body): void {
  if (at.hp <= 0) return;
  at.hp -= dmg;
  at.hurtAt = w.time;
  if (at.hp > 0) return;
  at.hp = 0;
  if ('order' in at) fallen(w, at as Unit, by); else ruined(w, at as Building);
}

function blast(w: Frontier, by: Body, r: number, dmg: number, fire = false): void {
  w.events.push({ type: 'boom', x: by.x, y: by.y, r, fire });
  for (const u of w.units.slice()) if (u.hp > 0 && hostile(by, u) && dist(by, u) < r + UNITS[u.kind].r) { wound(w, u, dmg, by); if (fire) { u.burnUntil = w.time + 3; u.burn = 8; } }
  for (const b of w.buildings.slice()) if (b.hp > 0 && hostile(by, b) && dist(by, b) < r + BUILDINGS[b.kind].size) { wound(w, b, dmg, by); if (fire) { b.burnUntil = w.time + 3; b.burn = 8; } }
}

function fallen(w: Frontier, u: Unit, by?: Body): void {
  const base = baseOf(w, u.owner), m = base?.mutations ?? {};
  w.events.push({ type: 'die', id: u.id, kind: u.kind, x: u.x, y: u.y, mine: u.owner === ME });
  if (by?.owner === ME && u.owner !== ME) {
    const me = baseOf(w, ME)!;
    me.salvage += (u.mini ? 1 : 3) * (comboOn(me.mutations, 'jackpot') ? 3 : 1);
    w.formReadyAt -= BALANCE.formKill;
  }
  if (u.kind === 'hero') { w.heroBackAt = w.time + BALANCE.heroBack; if (w.formUntil) w.formReadyAt = w.time + BALANCE.formWait; w.formUntil = 0; w.goal = null; w.events.push({ type: 'heroDown' }); return; }
  if (has(m, 'undead') && !u.rose && rand(w) < 0.34 * has(m, 'undead')) {
    u.rose = true;
    u.hp = u.max * (comboOn(m, 'deathless') ? 1 : 0.5);
    u.burnUntil = u.slowUntil = 0;
    w.events.push({ type: 'rise', id: u.id, x: u.x, y: u.y });
    return;
  }
  if (has(m, 'boom')) blast(w, u, 2.4 + 0.5 * has(m, 'boom'), (u.mini ? 12 : 22) * has(m, 'boom') * (UNITS[u.kind].room > 1 ? 2 : 1), comboOn(m, 'bombs'));
  // A mini never splits, except in a swarm, and what falls out of a mini is the end of the line (`rose` marks it).
  if (has(m, 'split') && base && (!u.mini || (comboOn(m, 'swarm') && !u.rose))) for (let i = 0; i <= has(m, 'split'); i++) {
    const k = BUILDINGS[kindFor(u.side, 'small')].makes!, c = spawn(w, base, k, u.x + (i - 0.5) * 0.9, u.y + rand(w) - 0.5, u.from, true);
    if (c) { c.order = u.order; c.raid = u.raid; c.px = u.px; c.py = u.py; c.rose = u.mini; }
  }
}

function ruined(w: Frontier, b: Building): void {
  w.events.push({ type: 'fell', id: b.id, kind: b.kind, x: b.x, y: b.y, mine: b.owner === ME });
  w.jobs = w.jobs.filter(j => j.from !== b.id);
  if (BUILDINGS[b.kind].job !== 'heart') return;
  if (b.owner === ME) robbed(w); else beaten(w, baseOf(w, b.owner)!);
}

/** Your raid got their heart. */
function beaten(w: Frontier, them: Base): void {
  const me = baseOf(w, ME);
  them.beaten = true;
  them.shieldUntil = w.time + BALANCE.shieldThem;
  if (me && w.raids.some(r => r.by === them.id && r.on === ME)) { mend(w); calm(w); }
  w.raids = w.raids.filter(r => r.on !== them.id && r.by !== them.id);
  for (const u of w.units) if (u.owner === them.id) { u.hp = 0; w.events.push({ type: 'die', id: u.id, kind: u.kind, x: u.x, y: u.y, mine: false }); }
  for (const b of w.buildings) if (b.owner === them.id && b.hp > 0) { b.hp = 0; w.events.push({ type: 'fell', id: b.id, kind: b.kind, x: b.x, y: b.y, mine: false }); }
  if (!me) return;
  const loot = Math.round((them.salvage * 0.2 + 70 + 50 * them.level) * (1 + 0.4 * has(me.mutations, 'gold')));
  me.salvage += loot;
  if (!them.copy) them.salvage = Math.round(them.salvage * 0.8) + 60;
  if (!them.copy) them.level++;
  w.wins++;
  w.draft = deal(w, me.mutations);
  for (const u of w.units) if (u.owner === ME) { u.order = 'follow'; u.raid = undefined; u.target = undefined; }
  w.events.push({ type: 'won', on: them.id, loot });
}

/** Three different cards that are not full yet; one completes a combo when there is one to complete. */
function deal(w: Frontier, m: Mutations): Mutation[] | null {
  const open = MUTATIONS.filter(x => has(m, x) < MUTATION_MAX);
  const near = open.filter(x => !has(m, x) && combosOf({ ...m, [x]: 1 }).length > combosOf(m).length);
  const out: Mutation[] = [];
  if (near.length) out.push(near[Math.floor(rand(w) * near.length)]);
  while (out.length < 3 && out.length < open.length) { const x = open[Math.floor(rand(w) * open.length)]; if (!out.includes(x)) out.push(x); }
  return out.length ? out : null;
}

/** They got your heart: a share of the salvage is gone, everything stands again, and you are left alone for a while. */
function robbed(w: Frontier): void {
  const me = baseOf(w, ME)!, by = w.raids.find(r => r.on === ME)?.by ?? 'b1', loss = Math.floor(me.salvage * BALANCE.loss);
  me.salvage -= loss;
  const thief = baseOf(w, by);
  if (thief) thief.salvage += loss;
  mend(w);
  calm(w);
  w.events.push({ type: 'robbed', by, loss });
}
function mend(w: Frontier): void {
  for (const b of w.buildings) if (b.owner === ME) { b.hp = b.max; b.burnUntil = 0; }
}
/** A raid on you is over. */
function calm(w: Frontier): void {
  w.raids = w.raids.filter(r => r.on !== ME);
  w.units = w.units.filter(u => u.raid !== ME);
  baseOf(w, ME)!.shieldUntil = w.time + BALANCE.shieldYou;
  w.nextRaidAt = w.time + BALANCE.shieldYou + BALANCE.raidEvery * (0.6 + 0.6 * rand(w));
  w.warned = false;
}

// ── Neighbours come to you ────────────────────────────────────────────────────────────────────────────────────────
/** How many come: a match for a base that kept building, never more than the guns and guards of this many wins can hold. */
function sendRaid(w: Frontier): void {
  const all = w.bases.filter(b => b.id !== ME && !b.copy && !b.beaten && b.shieldUntil <= w.time && !w.raids.some(r => r.on === b.id));
  if (!all.length) { w.nextRaidAt = w.time + 30; return; }
  const from = all[Math.floor(rand(w) * all.length)], l = w.lands[from.land], strong = Math.min(8, 1 + w.wins);
  const small = BUILDINGS[kindFor(from.side, 'small')].makes!, big = BUILDINGS[kindFor(from.side, 'big')].makes!;
  const go = (kind: UnitKind, i: number) => { const u = spawn(w, from, kind, l.x - 4 + (i % 5) * 2, l.y + (i % 3) * 2, 0); if (u) { u.order = 'attack'; u.raid = ME; } };
  const n = Math.round((2 + strong) * (UNITS[small].batch > 1 ? 1.6 : 1));
  for (let i = 0; i < n; i++) go(small, i);
  for (let i = 0; i < Math.floor(strong / 3); i++) go(big, i);
  w.raids.push({ by: from.id, on: ME, at: w.time });
  w.warned = false;
  w.nextRaidAt = Infinity;
}

// ── One step ──────────────────────────────────────────────────────────────────────────────────────────────────────
export function step(w: Frontier, dt: number): void {
  w.time += dt;
  const me = baseOf(w, ME);
  if (me) {
    const h = hero(w);
    if (!h && w.heroBackAt <= w.time) heroHome(w, me);
    if (h && w.formUntil && w.formUntil <= w.time) {
      unform(w, h, me);
      w.events.push({ type: 'form', on: false });
    }
    if (w.wins > 0 && !w.draft && w.nextRaidAt - BALANCE.raidWarning <= w.time && !w.raids.length) {
      if (!w.warned) { w.warned = true; w.events.push({ type: 'warning', by: '' }); }
      if (w.nextRaidAt <= w.time) sendRaid(w);
    } else if (w.nextRaidAt < w.time + BALANCE.raidWarning) w.nextRaidAt = w.time + BALANCE.raidWarning + 5;
  }
  for (const base of w.bases) if (base.beaten && base.shieldUntil <= w.time) furnish(w, base);
  buildingsTick(w, dt);
  for (const j of w.jobs.slice()) if (j.doneAt <= w.time) hatch(w, j);
  for (const u of w.units.slice()) if (u.hp > 0) unitTick(w, u, dt);
  w.units = w.units.filter(u => u.hp > 0);
  w.buildings = w.buildings.filter(b => b.hp > 0 || b.owner === ME);
  raidsTick(w);
}

function raidsTick(w: Frontier): void {
  for (const r of w.raids.slice()) {
    // Yours goes on while anyone you sent still stands, or you are there yourself.
    const there = landOf(w, r.on);
    if (w.time - r.at < 1 || w.units.some(u => u.owner === r.by && (u.raid === r.on || (r.by === ME && u.kind === 'hero' && (w.time - r.at < 12 || dist(u, there) < HALF + 12))))) continue;
    if (r.by === ME) { w.raids = w.raids.filter(x => x !== r); w.events.push({ type: 'lostRaid', on: r.on }); continue; }
    const loot = 40 + 15 * w.wins;
    baseOf(w, ME)!.salvage += loot;
    mend(w);
    calm(w);
    w.events.push({ type: 'held', by: r.by, loot });
  }
}

function hatch(w: Frontier, j: Job): void {
  w.jobs = w.jobs.filter(x => x !== j);
  const base = baseOf(w, j.owner), from = w.buildings.find(b => b.id === j.from);
  if (!base || !from) return;
  const lead = w.units.find(u => u.owner === j.owner && u.kind !== 'hero');
  const n = UNITS[j.kind].batch + has(base.mutations, 'twins') * UNITS[j.kind].batch;
  for (let i = 0; i < n; i++) {
    const u = spawn(w, base, j.kind, from.x + 0.5 + (i % 3) * 0.8, from.y + BUILDINGS[from.kind].size + 0.6 + Math.floor(i / 3) * 0.8, from.id, i >= UNITS[j.kind].batch);
    if (!u) break;
    const at = post(w, j.owner, w.units.filter(x => x.owner === j.owner).length);
    u.px = at.x;
    u.py = at.y;
    // Newcomers do what the rest are doing, and run after a raid that is under way.
    const out = w.raids.find(r => r.by === j.owner);
    u.order = out ? 'attack' : lead?.order ?? 'guard';
    u.raid = out?.on;
    if (i === 0) w.events.push({ type: 'made', id: u.id, kind: j.kind });
  }
}

function buildingsTick(w: Frontier, dt: number): void {
  for (const b of w.buildings.slice()) {
    if (b.hp <= 0) continue;
    const d = BUILDINGS[b.kind], base = baseOf(w, b.owner)!;
    if (b.burnUntil && b.burnUntil > w.time) wound(w, b, (b.burn ?? 0) * 0.6 * dt);
    if (b.doneAt > w.time) continue;
    if (b.doneAt > w.time - dt) w.events.push({ type: 'built', id: b.id, mine: b.owner === ME });
    if (d.job === 'mine') base.salvage += BALANCE.mine * strength(b.level) * (1 + 0.4 * has(base.mutations, 'gold')) * dt * (b.owner === ME ? 1 : 0.1);
    // The heart itself brings in a little, so nobody is ever broke with no way out.
    if (d.job === 'heart' && b.owner === ME) base.salvage += BALANCE.heart * dt;
    // The hive's helper heals what stands near it.
    if (b.side === 'hive' && b.hp < b.max && helped(w, b)) b.hp = Math.min(b.max, b.hp + 6 * dt);
    if (!d.gun) continue;
    b.cool -= dt * (b.side === 'human' && helped(w, b) ? 1.4 : 1);
    if (b.cool > 0) continue;
    const foe = nearest(w, b, d.gun.range, u => hostile(b, u) && (u.raid === b.owner || dist(u, w.lands[base.land]) < HALF + 14));
    if (!foe) { b.cool = 0.2; continue; }
    b.cool = d.gun.every;
    b.aim = Math.atan2(foe.y - b.y, foe.x - b.x);
    fire(w, b, foe, d.gun.dmg * strength(b.level), d.gun.splash ?? 0, b.kind);
  }
}

function fire(w: Frontier, by: Body, at: Body, dmg: number, splash: number, kind: UnitKind | BuildingKind): void {
  w.events.push({ type: 'shot', x1: by.x, y1: by.y, x2: at.x, y2: at.y, by: kind, side: by.side, mine: by.owner === ME });
  hit(w, by, at, dmg);
  if (splash) for (const u of w.units.slice()) if (u !== at && u.hp > 0 && hostile(by, u) && dist(u, at) < splash) hit(w, by, u, dmg * 0.5, true);
}

/** Room a body needs around a building. */
const wide = (b: Building): number => BUILDINGS[b.kind].size * 0.95;

function unitTick(w: Frontier, u: Unit, dt: number): void {
  const you = u.kind === 'hero', d = UNITS[formOf(w, u)], base = baseOf(w, u.owner)!, m = base.mutations;
  if (u.burnUntil && u.burnUntil > w.time) { wound(w, u, (u.burn ?? 0) * dt); if (u.hp <= 0) return; }
  if (u.owner === ME && u.hp < u.max && w.time - (u.hurtAt ?? -99) > 4) u.hp = Math.min(u.max, u.hp + u.max * (helped(w, u) && u.side === 'hive' ? 0.16 : 0.07) * dt);
  u.cool -= dt;
  const reach = you && u.side === 'hive' && !w.formUntil ? 2.2 : d.range;
  // Look around five times a second; remember who it was in between.
  let foe: Body | undefined = u.target ? w.units.find(x => x.id === u.target && x.hp > 0) ?? w.buildings.find(x => x.id === u.target && x.hp > 0) : undefined;
  if ((u.lookAt ?? 0) <= w.time || !foe) {
    u.lookAt = w.time + 0.2;
    foe = look(w, u, you ? Math.max(reach, 4) : Math.max(reach + 1, 9));
    u.target = foe?.id;
  }

  // Where to?
  let gx = u.x, gy = u.y, going = false;
  if (you) {
    if (w.steer.x || w.steer.y) { w.goal = null; gx = u.x + w.steer.x * 5; gy = u.y + w.steer.y * 5; going = true; } else if (w.goal) { gx = w.goal.x; gy = w.goal.y; going = true; } else {
      // On a raid with nothing in reach: up to whoever is near, or on to their heart, without being told.
      const on = w.raids.find(r => r.by === ME)?.on, brave = reach < 4 || w.time - (u.hurtAt ?? -9) > 1;
      const next = on && brave ? (!foe ? heartOf(w, on) : dist(u, foe) - ('order' in foe ? UNITS[(foe as Unit).kind].r : wide(foe as Building)) > reach ? foe : undefined) : undefined;
      if (next && dist(u, next) < HALF * 2) { gx = next.x; gy = next.y; going = true; }
    }
  } else if (u.order === 'follow') {
    const h = hero(w) ?? heartOf(w, u.owner);
    if (h) { const a = u.id * 2.4, r = 2 + (u.id % 5) * 0.9; gx = h.x + Math.cos(a) * r; gy = h.y + Math.sin(a) * r; going = dist(u, { x: gx, y: gy }) > 0.8; }
  } else if (u.order === 'attack' && u.raid) {
    const heart = heartOf(w, u.raid);
    if (heart) { gx = heart.x; gy = heart.y; going = true; }
  } else { gx = u.px; gy = u.py; going = dist(u, { x: gx, y: gy }) > 0.6; }

  let busy = false;
  if (foe) {
    const gap = dist(u, foe) - ('order' in foe ? UNITS[(foe as Unit).kind].r : wide(foe as Building));
    if (gap <= reach) {
      busy = true;
      if (u.cool <= 0) {
        u.cool = d.every / (1 + 0.2 * has(m, 'fast'));
        u.shotAt = w.time;
        const dmg = (you && u.side === 'hive' && !w.formUntil ? 24 : d.dmg) * (you && !w.formUntil ? heroGain(w.level ?? 1) : 1) * (u.mini ? 0.5 : 1) * (1 + 0.3 * has(m, 'giant'));
        if (reach > 4) fire(w, u, foe, dmg, d.splash ?? 0, formOf(w, u)); else {
          w.events.push({ type: 'hit', x: foe.x, y: foe.y, mine: foe.owner === ME });
          hit(w, u, foe, dmg);
          if (d.splash) for (const x of w.units.slice()) if (x !== foe && x.hp > 0 && hostile(u, x) && dist(x, u) < d.splash + 1.4) hit(w, u, x, dmg * 0.5, true);
        }
        if (u.hp <= 0) return;
      }
      if (!you && u.order !== 'follow') going = false;
      if (!going) turn(u, foe.x - u.x, foe.y - u.y, dt);
    } else if (!you && (u.order !== 'follow' || gap < 7)) { gx = foe.x; gy = foe.y; going = true; }
  }
  u.moving = 0;
  if (!going) return;
  let dx = gx - u.x, dy = gy - u.y;
  const far = Math.hypot(dx, dy);
  if (far < 0.3) { if (you) w.goal = null; return; }
  // Around the first building in the way, on the side it is easier to pass; pinned down for a while, straight through.
  if (w.time - (u.wayAt ?? -9) > 1) {
    u.pinned = u.wayAt !== undefined && w.time - u.wayAt < 1.2 && Math.hypot(u.x - (u.wayX ?? 0), u.y - (u.wayY ?? 0)) < 0.5 ? (u.pinned ?? 0) + 1 : 0;
    u.wayAt = w.time;
    u.wayX = u.x;
    u.wayY = u.y;
  }
  const way = (u.pinned ?? 0) > 1 ? null : around(w, u, gx, gy, d.r);
  if (way) { dx = way.x - u.x; dy = way.y - u.y; }
  const len = Math.hypot(dx, dy) || 1;
  dx /= len;
  dy /= len;
  for (const o of w.units) {
    if (o === u || o.hp <= 0) continue;
    const ox = u.x - o.x, oy = u.y - o.y, q = Math.hypot(ox, oy), r = d.r + UNITS[o.kind].r;
    if (q < r && q > 0) { dx += (ox / q) * 0.6; dy += (oy / q) * 0.6; }
  }
  const l = Math.hypot(dx, dy) || 1, slow = u.slowUntil && u.slowUntil > w.time ? u.slow ?? 1 : 1;
  const fast = (you && w.formUntil ? 6 : d.speed) * (1 + 0.2 * has(m, 'fast')) * (1 - 0.08 * has(m, 'giant')) * slow;
  // Whoever walks with you keeps up with you; a raid stays together.
  const v = Math.min(u.order === 'follow' && !you ? Math.max(fast, 5.5) : fast, far * 4);
  u.x = Math.max(-LAND_EDGE, Math.min(LAND_EDGE, u.x + (dx / l) * v * dt));
  u.y = Math.max(-LAND_EDGE, Math.min(LAND_EDGE, u.y + (dy / l) * v * dt));
  u.moving = v;
  if (!busy || you) turn(u, busy && foe ? foe.x - u.x : dx, busy && foe ? foe.y - u.y : dy, dt);
}
/** Where to step to pass the nearest building between a unit and its goal; null when the way is clear. */
function around(w: Frontier, u: Unit, gx: number, gy: number, r0: number): { x: number; y: number } | null {
  const dx = gx - u.x, dy = gy - u.y, far = Math.hypot(dx, dy), nx = dx / far, ny = dy / far;
  let first: { x: number; y: number } | null = null, at = Math.min(far, 14);
  for (const b of w.buildings) {
    if (b.hp <= 0) continue;
    const bx = b.x - u.x, by = b.y - u.y, r = wide(b) + r0 * 0.7, along = bx * nx + by * ny, side = bx * ny - by * nx;
    if (along <= 0 || along - r >= at || Math.abs(side) >= r || Math.hypot(gx - b.x, gy - b.y) < r) continue;
    at = along - r;
    const s = side > 0 ? -1 : side < 0 ? 1 : u.id % 2 ? 1 : -1;
    first = { x: b.x + ny * s * (r + 0.4), y: b.y - nx * s * (r + 0.4) };
  }
  return first;
}
function turn(u: Unit, dx: number, dy: number, dt: number): void {
  const f = Math.atan2(dy, dx);
  u.face += Math.atan2(Math.sin(f - u.face), Math.cos(f - u.face)) * Math.min(1, dt * 10);
}

/** Who to fight: bodies first, then guns, then whatever a raid came for. Guards never chase out of their own land. */
function look(w: Frontier, u: Unit, reach: number): Body | undefined {
  const guard = u.order === 'guard' && u.kind !== 'hero', l = w.lands[baseOf(w, u.owner)!.land];
  const body = nearest(w, u, reach, x => hostile(u, x) && (!guard || dist(x, l) < HALF + 13));
  if (body) return body;
  // Guards come from the far side of the base for whoever is raiding it.
  if (guard) return nearest(w, u, HALF * 3, x => x.raid === u.owner && dist(x, l) < HALF + 6);
  const on = u.raid ?? (u.kind === 'hero' ? w.raids.find(r => r.by === ME)?.on : undefined);
  let best: Building | undefined, d = Infinity;
  for (const b of w.buildings) {
    if (b.hp <= 0 || !hostile(u, b) || (on ? b.owner !== on : dist(b, u) > reach)) continue;
    const job = BUILDINGS[b.kind].job, q = dist(u, b) - wide(b);
    if (q > (job === 'heart' && u.kind !== 'hero' ? 99 : reach + 2)) continue;
    const score = q + (job === 'gun' ? 0 : job === 'heart' ? 5 : 9);
    if (score < d) { d = score; best = b; }
  }
  return best;
}

// ── Away and back ─────────────────────────────────────────────────────────────────────────────────────────────────
export interface AwayReport { hours: number; mined: number; raid: { by: string; held: boolean; loss: number } | null }

/**
 * You were gone this many seconds. Mines filled up (a night's worth at most), whatever was being built is done, and
 * after an hour one neighbour tried your guns and guards: the same rules, run without anyone watching.
 */
export function away(w: Frontier, seconds: number): AwayReport | null {
  const me = baseOf(w, ME);
  if (!me || seconds < 300) {
    w.time += Math.max(0, seconds);
    // A walk to Haven and back: whoever set out meanwhile is still announced, never already at your gate.
    if (me && !w.raids.length && w.nextRaidAt < w.time + BALANCE.raidWarning) { w.nextRaidAt = w.time + BALANCE.raidWarning; w.warned = false; }
    return null;
  }
  w.raids = [];
  w.units = w.units.filter(u => u.raid !== ME);
  const you = hero(w);
  if (w.formUntil && you) unform(w, you, me);
  w.time += seconds;
  w.nextRaidAt = Infinity; // the one below is the only one
  for (const j of w.jobs) j.doneAt = Math.min(j.doneAt, w.time);
  order(w, 'guard');
  for (const u of w.units) if (u.owner === ME) { u.hp = u.max; if (u.kind !== 'hero') { u.x = u.px; u.y = u.py; } }
  mend(w);
  const hours = seconds / 3600, mines = w.buildings.filter(b => b.owner === ME && BUILDINGS[b.kind].job === 'mine');
  const mined = Math.round(mines.reduce((n, b) => n + strength(b.level), 0) * BALANCE.awayPerHour * Math.min(BALANCE.awayHours, hours));
  let report: AwayReport['raid'] = null;
  if (hours >= 1 && w.wins > 0) {
    step(w, 1 / 30);
    // You are not there to help: the hero sits this one out.
    w.units = w.units.filter(u => u.kind !== 'hero' || u.owner !== ME);
    w.heroBackAt = Infinity;
    sendRaid(w);
    const by = w.raids.find(r => r.on === ME)?.by;
    w.events = [];
    for (let t = 0; by && t < 150 && !report; t += 1 / 15) {
      step(w, 1 / 15);
      const end = w.events.find(e => e.type === 'held' || e.type === 'robbed');
      if (end) report = { by, held: end.type === 'held', loss: end.type === 'robbed' ? end.loss : 0 };
      w.events = [];
    }
    if (by && !report) { calm(w); mend(w); report = { by, held: true, loss: 0 }; }
    w.heroBackAt = 0;
  }
  me.salvage += mined;
  w.nextRaidAt = Math.max(Number.isFinite(w.nextRaidAt) ? w.nextRaidAt : 0, w.time + BALANCE.raidEvery);
  w.events = [];
  return { hours, mined, raid: report };
}

export const FRONTIER_SAVE = 1;
export interface FrontierSave { v: number; at: number; w: Omit<Frontier, 'events' | 'steer' | 'goal'> }

export function save(w: Frontier, now: number): FrontierSave {
  const { events: _e, steer: _s, goal: _g, ...rest } = w;
  // JSON has no Infinity: a raid on its way is written as "soon".
  return { v: FRONTIER_SAVE, at: now, w: { ...rest, nextRaidAt: Number.isFinite(rest.nextRaidAt) ? rest.nextRaidAt : rest.time + 60 } };
}

/** A saved Frontier, or null when it is not one we can read. */
export function load(s: unknown): { w: Frontier; at: number } | null {
  const d = s as FrontierSave | null;
  if (d?.v !== FRONTIER_SAVE || !Number.isFinite(d.at) || !d.w || !Number.isFinite(d.w.time)) return null;
  const { bases, buildings, units, lands } = d.w;
  if (![bases, buildings, units, lands, d.w.jobs, d.w.raids].every(Array.isArray)) return null;
  if (!bases.every(b => SIDES.includes(b.side) && lands[b.land]) || !buildings.every(b => BUILDINGS[b.kind]) || !units.every(u => UNITS[u.kind])) return null;
  const mine = bases.find(b => b.id === ME);
  if (mine && !buildings.some(b => b.owner === ME && BUILDINGS[b.kind].job === 'heart')) return null;
  return { w: { ...d.w, events: [], steer: { x: 0, y: 0 }, goal: null }, at: d.at };
}

export type { Combo };
export { kindsOf };

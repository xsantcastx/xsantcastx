/**
 * arena.ts — the Haven Arena: duels in a walled pit beside Haven with guns the house hands out, and Scrap on the winner.
 *
 * How others do it (researched 2026-12-23): the fight is Warzone's Gulag and Fortnite's box fights, a small room, equal
 * guns, over in a minute; the betting is Salty Bet's, one pool, the winners share it, and the screen is just two names,
 * two odds and two buttons. RuneScape's Duel Arena is the warning: what you own could be staked without a limit, people
 * sold the winnings for money, and it was closed. Here only Scrap goes in, 100 of it at most, and Scrap cannot be bought.
 *
 * Whoever fights is lifted out of the war: `Soldier.pit` keeps what they had (sim/save.ts writes that down, not the lent
 * guns), nothing in the pit counts as a kill, a death or a bounty, and it all comes back when the fight ends. The house's
 * own fighters live in `Arena.house`, outside `World.soldiers`, so no other rule ever meets them.
 *
 * It stands still unless somebody is with Lucky. Pure TypeScript, no DOM.
 */
import { dealt } from './arms';
import { dayOf } from './challenges';
import { leaveBeast } from './forms';
import { createInventory, equipped, type Inventory } from './inventory';
import { GEAR_SLOTS, gunStats, type EquipSlot } from './items';
import { record } from './ledger';
import { circleFree, rayToWall } from './map';
import { centreOf, clearWalk, findPath, tileOf } from './nav';
import { partyOf } from './party';
import { inPit, PIT, SOLDIER_HP, SOLDIER_RADIUS, STANCES, SWAP_S, TILE, WEAPONS, type WeaponId } from './rules';
import { canTrade } from './shop';
import { idleInput, moveSoldier, rayCircle, type Soldier, type World } from './world';

export const ARENA = {
  /** Long enough to read two names and press once; a fighter nobody else is watching waits only a breath. */
  bets: 20, betsCrowd: 15, betsAlone: 4,
  /** Three, two, one. */
  ready: 3,
  /** A round nobody ends goes to whoever has more left. */
  round: 40, between: 2.5, result: 6,
  /** Best of three: one lucky round is not the fight. */
  wins: 2,
  armour: 100,
  /** The Arena's cut (design doc). It leaves the game. */
  keep: 0.05,
  /** Most Scrap one soldier can have on one fight: about one supply crate, and less than a trip home. */
  cap: 100,
  chips: [10, 25, 50, 100],
  /** What the crowd of Haven puts on a fight between two of the house's, shared out by how often each of them wins. */
  crowdLeast: 300, crowdMore: 300,
  /** Beating the house pays this, for the first few wins of a day: the reason to fight, not a wage. */
  prize: 25, prizes: 3,
} as const;

export const ARENA_GUNS: readonly WeaponId[] = ['ridgeback', 'hornet', 'mule12'];

interface Gladiator { name: string; /** How far off they aim (radians). */ off: number; react: number; turn: number; /** Seconds between changes of step. */ dodge: number; /** What they are drawn in (item ids); it changes nothing in the fight. */ worn: readonly string[] }
/** The house's fighters, weakest first. Close enough that the weakest beats the best about one fight in five: a sure thing is no bet. */
export const GLADIATORS: readonly Gladiator[] = [
  { name: 'Brick', off: 0.295, react: 0.56, turn: 6, dodge: 1.05, worn: ['beanie_red', 'tshirt_bloodied', 'trousers_cargo_desert', 'knee_pads', 'boots_combat'] },
  { name: 'Nettle', off: 0.28, react: 0.53, turn: 6.4, dodge: 0.95, worn: ['mask_shemagh', 'jacket_field', 'trousers_cargo', 'gloves_tactical', 'boots_combat_black'] },
  { name: 'Nine', off: 0.265, react: 0.5, turn: 6.8, dodge: 0.87, worn: ['helmet_bump_black', 'goggles', 'tshirt_black', 'vest_soft_black', 'trousers_cargo_urban', 'boots_combat_black'] },
  { name: 'Halo', off: 0.25, react: 0.47, turn: 7.2, dodge: 0.8, worn: ['helmet_combat_tan', 'smock_padded_urban', 'plate_carrier', 'trousers_armoured_urban', 'boots_combat'] },
  { name: 'Grave', off: 0.235, react: 0.44, turn: 7.6, dodge: 0.74, worn: ['helmet_heavy_black', 'mask_shemagh_black', 'shirt_ballistic_black', 'plate_heavy_black', 'legs_heavy_black', 'boots_combat_black'] },
];
/** Against soldiers the house goes easy at first: this much wider and slower, by the wins they have today. */
const EASE = [1.7, 1.35, 1.1, 1] as const;

/**
 * How often the first beats the second, by gun, measured by `npm run studio -- economy arena` (each cell is forty thousand
 * rounds, made into a best of three). The crowd bets by it, so no fighter is ever a bargain: a gate measures it again.
 */
export const ARENA_ODDS: Readonly<Record<string, readonly number[]>> = {
  ridgeback: [0.39, 0.301, 0.216, 0.128, 0.401, 0.3, 0.203, 0.377, 0.274, 0.365],
  hornet: [0.388, 0.295, 0.201, 0.124, 0.401, 0.293, 0.187, 0.37, 0.257, 0.363],
  mule12: [0.343, 0.267, 0.206, 0.153, 0.348, 0.255, 0.189, 0.303, 0.233, 0.288],
};
/** Every pair once, the weaker first: 0-1, 0-2 … 3-4. */
export const PAIRS: readonly (readonly [number, number])[] = GLADIATORS.flatMap((_, a) => GLADIATORS.slice(a + 1).map((_g, k) => [a, a + 1 + k] as const));
export function winChance(gun: WeaponId, a: number, b: number): number {
  const at = PAIRS.findIndex(([p, q]) => p === Math.min(a, b) && q === Math.max(a, b)), p = ARENA_ODDS[gun]?.[at] ?? 0.5;
  return a < b ? p : 1 - p;
}

export type Side = 0 | 1;
export interface Seat { id: string; name: string; /** Which of the house's fighters; missing for a soldier. */ house?: number }
export interface Bet { id: string; name: string; side: Side; n: number }
export type ArenaPhase = 'idle' | 'bets' | 'fight' | 'result';

export interface Arena {
  phase: ArenaPhase;
  /** When the betting or the result ends. */
  until: number;
  n: number;
  gun: WeaponId;
  /** Red, then blue. */
  sides: [Seat[], Seat[]];
  wins: [number, number];
  /** Shots count from here; the round is over by itself at `ends`; the next begins at `next` (0 = this one is still on). */
  goAt: number;
  ends: number;
  next: number;
  winner: Side | null;
  crowd: [number, number];
  bets: Bet[];
  /** Who is waiting for the next fight, and how many a side they want. */
  queue: { id: string; size: 1 | 2 }[];
  /** Who stands with Lucky and sees the pit. */
  watching: Set<string>;
  /** The house's fighters while they are in the pit. */
  house: Soldier[];
  brains: Map<string, Brain>;
  /** How easy the house goes on whoever set this fight up (1 = not at all). */
  ease: number;
  /** Online only: what the server last said. */
  told?: ArenaMsg;
}
interface Brain { off: number; offAt: number; seenAt: number; seen: boolean; step: number; stepAt: number; path: number[]; pathAt: number; pulled: boolean }

export const createArena = (): Arena => ({
  phase: 'idle', until: 0, n: 0, gun: 'ridgeback', sides: [[], []], wins: [0, 0], goAt: 0, ends: 0, next: 0, winner: null, crowd: [0, 0], bets: [], queue: [],
  watching: new Set(), house: [], brains: new Map(), ease: 1,
});

/** What a fighter had when they went in, put back when they come out. */
export type PitStash = Pick<Soldier, 'x' | 'y' | 'aim' | 'hp' | 'armour' | 'maxArmour' | 'guns' | 'active' | 'inv' | 'stance' | 'inSafe' | 'nextShotAt' | 'reloadUntil'>;

export type ArenaOp = { op: 'arena'; do: 'watch' | 'leave' } | { op: 'arena'; do: 'fight'; size: 1 | 2 } | { op: 'arena'; do: 'bet'; side: Side; pay: number };

/** Wins against the house today that paid. */
export interface PitDay { day: number; wins: number }
export const pitDay = (w: World, s: Soldier): PitDay => (s.pitDay?.day === dayOf(w.time) ? s.pitDay : { day: dayOf(w.time), wins: 0 });
export function readPitDay(raw: unknown): PitDay | undefined {
  const m = raw as PitDay | null;
  return m && Number.isInteger(m.day) && Number.isInteger(m.wins) && m.wins >= 0 ? { day: m.day, wins: Math.min(m.wins, ARENA.prizes) } : undefined;
}

// ── The pool ───────────────────────────────────────────────────────────────

const other = (s: Side): Side => (s ? 0 : 1);
export const seatOf = (a: Arena, id: string): Side | null => (a.sides[0].some(q => q.id === id) ? 0 : a.sides[1].some(q => q.id === id) ? 1 : null);
export const poolOf = (a: Pick<Arena, 'crowd' | 'bets'>, side: Side): number => a.bets.reduce((n, b) => n + (b.side === side ? b.n : 0), a.crowd[side]);
const humans = (a: Arena): Seat[] => a.sides.flat().filter(q => q.house === undefined);
/** What comes back if this side wins and nobody else bets: `stake` already in the pool, `more` about to be put on top. */
export function pays(a: Pick<Arena, 'crowd' | 'bets'>, side: Side, stake: number, more = 0): number {
  const mine = poolOf(a, side) + more, all = mine + poolOf(a, other(side));
  // A winner never gets back less than they put down: the cut gives way first.
  return mine ? Math.max(stake + more, Math.floor((stake + more) * all * (1 - ARENA.keep) / mine)) : 0;
}
/** Which sides this soldier may bet on: a fighter on themselves only, their party with them, everyone else on either. */
export function mayBet(w: World, id: string, side: Side): boolean {
  const a = w.arena, own = seatOf(a, id);
  if (own !== null) return own === side;
  const mates = partyOf(w, id)?.members ?? [], of = ([0, 1] as const).filter(k => a.sides[k].some(q => mates.includes(q.id)));
  return of.length !== 1 || of[0] === side;
}

function bet(w: World, s: Soldier, side: Side, pay: number): boolean {
  const a = w.arena, had = a.bets.find(b => b.id === s.id);
  if (a.phase !== 'bets' || w.time >= a.until || !a.watching.has(s.id) || !mayBet(w, s.id, side) || (had && had.side !== side)) return false;
  if (!(ARENA.chips as readonly number[]).includes(pay) || (had?.n ?? 0) + pay > ARENA.cap || (s.scrap ?? 0) < pay) return false;
  s.scrap = (s.scrap ?? 0) - pay;
  if (had) had.n += pay; else a.bets.push({ id: s.id, name: s.name, side, n: pay });
  record(w.ledger, { t: w.time, kind: 'arenaBet', actor: s.id, name: a.sides[side].map(q => q.name).join(' + '), n: pay, x: s.x, y: s.y });
  return true;
}

function give(w: World, b: Bet, n: number, kind: 'arenaPaid' | 'arenaBack'): void {
  const s = w.soldiers.get(b.id);
  if (!s) return;
  s.scrap = (s.scrap ?? 0) + n;
  record(w.ledger, { t: w.time, kind, actor: s.id, n, x: s.x, y: s.y });
}
/** Every bet back, and whoever made one is told why: `moved` = the fighters changed, else nobody bet against them. */
function handBack(w: World, moved = true): void {
  for (const b of w.arena.bets.splice(0)) {
    give(w, b, b.n, 'arenaBack');
    w.events.push({ type: 'arena', what: 'back', who: b.id, n: b.n, side: b.side, moved });
  }
}

/** Scrap this soldier could still take back: a save writes it down as theirs. Once the fight is on it is at stake. */
export const openStake = (w: World, id: string): number => (w.arena.phase === 'bets' ? w.arena.bets.find(b => b.id === id)?.n ?? 0 : 0);
/** Does a bet or a fight still hold this soldier here? */
export const inArena = (w: World, id: string): boolean => w.arena.phase === 'fight' && (seatOf(w.arena, id) !== null || w.arena.bets.some(b => b.id === id));

// ── Seats ──────────────────────────────────────────────────────────────────

const house = (k: number, at: number): Seat => ({ id: `pit-${at}`, name: GLADIATORS[k].name, house: k });

/** The next fight: two of the house's, until a soldier takes a place. */
function open(w: World): void {
  const a = w.arena, first = a.queue[0]?.size ?? 1;
  a.n++; a.phase = 'bets'; a.ease = 1; a.wins = [0, 0]; a.winner = null; a.bets = []; a.house = []; a.next = 0;
  a.gun = ARENA_GUNS[Math.floor(w.rand() * ARENA_GUNS.length)];
  const pair = PAIRS[Math.floor(w.rand() * PAIRS.length)], [x, y] = w.rand() < 0.5 ? pair : [pair[1], pair[0]];
  a.sides = [[house(x, 0)], [house(y, 1)]];
  a.until = w.time + ARENA.bets;
  crowdIn(w);
  for (const q of a.queue.splice(0)) if (q.size !== first || !seat(w, q.id, q.size)) a.queue.push(q);
}

function crowdIn(w: World): void {
  const a = w.arena, [x, y] = [a.sides[0][0].house, a.sides[1][0].house];
  if (humans(a).length || x === undefined || y === undefined) { a.crowd = [0, 0]; return; }
  const all = ARENA.crowdLeast + Math.floor(w.rand() * ARENA.crowdMore), red = Math.round(all * winChance(a.gun, x, y));
  a.crowd = [red, all - red];
}

/** Somebody of this soldier's party who has a place in the two-a-side fight being set up. */
function mateIn(w: World, id: string): { side: Side; name: string } | null {
  const a = w.arena, mates = partyOf(w, id)?.members ?? [];
  if (a.phase !== 'bets' || a.sides[0].length !== 2) return null;
  for (const side of [0, 1] as const) { const q = a.sides[side].find(m => m.id !== id && mates.includes(m.id)); if (q) return { side, name: q.name }; }
  return null;
}
/** Whose side a press of 2v2 would put this soldier on, while there is a place beside them. */
export function joins(w: World, id: string): string | null {
  const mate = seatOf(w.arena, id) === null ? mateIn(w, id) : null;
  return mate && w.arena.sides[mate.side].some(q => q.house !== undefined) ? mate.name : null;
}

/** Give this soldier a place in the fight being set up. Everybody gets their bet back: it is another fight now. */
function seat(w: World, id: string, size: 1 | 2): boolean {
  const a = w.arena, s = w.soldiers.get(id);
  if (!s || a.phase !== 'bets') return false;
  const there = humans(a);
  if (!there.length) {
    // Theirs to set up: the house fills it, and who they meet grows with the wins they have today.
    const { wins } = pitDay(w, s), foe = wins + 1;
    a.ease = EASE[wins];
    a.sides = [[{ id, name: s.name }, ...(size === 2 ? [house(2, 2)] : [])], [house(foe, 1), ...(size === 2 ? [house(foe - 1, 3)] : [])]];
  } else {
    if (a.sides[0].length !== size) return false;
    // Alone against alone faces you; two a side puts your party beside you first.
    const free = (k: Side) => a.sides[k].findIndex(q => q.house !== undefined), mate = mateIn(w, id);
    const side = mate && free(mate.side) >= 0 ? mate.side : ([1, 0] as const).find(k => free(k) >= 0);
    if (side === undefined) return false;
    a.sides[side][free(side)] = { id, name: s.name };
  }
  handBack(w);
  crowdIn(w);
  wait(w);
  return true;
}

/** How long the betting stays open once a soldier is in it: nobody waits for bets that nobody can make. */
function wait(w: World): void {
  const a = w.arena;
  a.until = w.time + ([...a.watching].some(id => seatOf(a, id) === null) ? ARENA.betsCrowd : ARENA.betsAlone);
}

function fight(w: World, s: Soldier, size: 1 | 2): boolean {
  const a = w.arena;
  if (!canTrade(s) || s.infection || !a.watching.has(s.id) || seatOf(a, s.id) !== null) return false;
  a.queue = a.queue.filter(q => q.id !== s.id);
  if (!seat(w, s.id, size)) a.queue.push({ id: s.id, size });
  return true;
}

/** Out of the queue, the seat or the fight. In a fight it is a lost one. */
function stepOut(w: World, id: string): void {
  const a = w.arena, side = seatOf(a, id);
  a.queue = a.queue.filter(q => q.id !== id);
  if (side === null) return;
  if (a.phase === 'bets') {
    const at = a.sides[side].findIndex(q => q.id === id);
    if (humans(a).length === 1) { handBack(w); a.sides = [[], []]; a.phase = 'idle'; return; }
    a.sides[side][at] = house(2, side + 2 * at);
    handBack(w);
    wait(w);
  } else {
    const s = w.soldiers.get(id);
    if (s) s.alive = false;
    release(w, id);
  }
}

/** One arena button. The soldier may be dead in the pit: they can still leave. */
export function arenaOp(w: World, s: Soldier, op: ArenaOp): boolean {
  const a = w.arena;
  switch (op.do) {
    case 'watch':
      if (!canTrade(s) && !s.pit) return false;
      a.watching.add(s.id);
      return true;
    case 'leave': a.watching.delete(s.id); stepOut(w, s.id); return true;
    case 'fight': return fight(w, s, op.size);
    case 'bet': return bet(w, s, op.side, op.pay);
  }
}

/** This soldier leaves the front: their place and their open bet with them; a bet on a fight already on stays in the pool. */
export function arenaGone(w: World, id: string): void {
  const a = w.arena, b = a.phase === 'bets' ? a.bets.find(q => q.id === id) : undefined;
  if (b) { a.bets.splice(a.bets.indexOf(b), 1); give(w, b, b.n, 'arenaBack'); }
  a.watching.delete(id);
  stepOut(w, id);
  release(w, id);
}

/** The front closes: no fight, every bet back, everybody out of the pit. */
export function arenaVoid(w: World): void {
  const a = w.arena;
  handBack(w);
  for (const q of humans(a)) release(w, q.id);
  Object.assign(a, createArena(), { n: a.n, watching: a.watching });
}

// ── Into the pit and out again ─────────────────────────────────────────────

/** Where each side starts, in tiles from the pit's corner; blue's are red's turned half round. */
const STARTS: readonly (readonly [number, number])[] = [[1.5, 7.5], [1.5, 5.5]];

function lend(w: World, s: Soldier, side: Side, at: number): void {
  const [x, y] = STARTS[at], turn = (v: number) => (side ? PIT.size - v : v);
  Object.assign(s, {
    x: (PIT.x + turn(x)) * TILE, y: (PIT.y + turn(y)) * TILE, aim: side ? Math.PI * 0.75 : -Math.PI / 4, hp: SOLDIER_HP, armour: ARENA.armour, maxArmour: ARENA.armour, alive: true,
    active: 0, stance: 'stand', inSafe: false, nextShotAt: 0, reloadUntil: 0, firePressed: true,
    guns: [w.arena.gun, 'warden' as const].map(id => ({ id, ammo: WEAPONS[id].magazine, serial: 'pit' })),
  });
}

/** The clothes come along, so you look like yourself; nothing in it is yours to lose. */
function clothes(ids: Partial<Record<EquipSlot, string>>): Inventory {
  const inv = createInventory();
  for (const [slot, id] of Object.entries(ids)) { const uid = inv.uids.n++; inv.items.set(uid, { uid, id, qty: 1 }); inv.equip[slot as EquipSlot] = uid; }
  return inv;
}

function begin(w: World): void {
  const a = w.arena;
  // Whoever walked off, or cannot fight any more, gives up the place first.
  for (const q of humans(a)) { const s = w.soldiers.get(q.id); if (!s || !canTrade(s) || s.infection) { stepOut(w, q.id); return; } }
  // A pool with one side to it pays nobody.
  if (!poolOf(a, 0) || !poolOf(a, 1)) handBack(w, false);
  a.phase = 'fight';
  a.brains.clear();
  a.sides.forEach((list, side) => list.forEach((q, at) => {
    if (q.house !== undefined) { a.house.push(houseBody(q)); return; }
    const s = w.soldiers.get(q.id)!;
    leaveBeast(w, s); // hands and a gun only, down there
    const { x, y, aim, hp, armour, maxArmour, guns, active, inv, stance, inSafe, nextShotAt, reloadUntil } = s;
    s.pit = { x, y, aim, hp, armour, maxArmour, guns, active, inv, stance, inSafe, nextShotAt, reloadUntil };
    s.using = null; s.armsNext = null;
    s.inv = clothes(Object.fromEntries(GEAR_SLOTS.flatMap(slot => { const it = equipped(inv, slot); return it ? [[slot, it.id]] : []; })));
    s.invRev = (s.invRev ?? 0) + 1;
  }));
  record(w.ledger, { t: w.time, kind: 'arenaFight', actor: 'world', name: a.sides.map(l => l.map(q => q.name).join(' + ')).join(' v '), n: a.n, weapon: a.gun, x: PIT.x * TILE, y: PIT.y * TILE });
  round(w);
}

function houseBody(q: Seat): Soldier {
  return {
    id: q.id, name: q.name, bot: true, x: 0, y: 0, aim: 0, hp: 0, armour: 0, maxArmour: 0, alive: false, respawnAt: Infinity,
    guns: [{ id: 'ridgeback', ammo: 0, serial: 'pit' }, { id: 'warden', ammo: 0, serial: 'pit' }], active: 0, nextShotAt: 0, reloadUntil: 0, combatUntil: 0, shieldUntil: 0,
    inSafe: false, stance: 'stand', kills: 0, zombieKills: 0, killedBy: null, input: idleInput(), firePressed: false, planks: 0, usePressed: false, boarding: 0, inv: createInventory(),
  };
}

function round(w: World): void {
  const a = w.arena;
  a.goAt = w.time + ARENA.ready; a.ends = a.goAt + ARENA.round; a.next = 0;
  a.sides.forEach((list, side) => list.forEach((q, at) => {
    const s = fighter(w, q);
    if (s) lend(w, s, side as Side, at);
  }));
}

/** The body of a seat while the fight is on; none for a soldier who walked out of it. */
export function fighter(w: World, q: Seat): Soldier | undefined {
  if (q.house !== undefined) return w.arena.house.find(s => s.id === q.id);
  const s = w.soldiers.get(q.id);
  return s?.pit ? s : undefined;
}

function release(w: World, id: string): void {
  const s = w.soldiers.get(id);
  if (!s?.pit) return;
  Object.assign(s, s.pit, { alive: true, combatUntil: 0, input: idleInput(), firePressed: true });
  s.pit = null;
  s.invRev = (s.invRev ?? 0) + 1;
}

// ── The clock ──────────────────────────────────────────────────────────────

export function arenaTick(w: World, dt: number): void {
  const a = w.arena;
  if (a.phase === 'idle' && !a.watching.size) return;
  for (const id of a.watching) { const s = w.soldiers.get(id); if (!s || (!s.pit && !canTrade(s))) { a.watching.delete(id); if (!s?.pit) stepOut(w, id); } }
  if (a.phase === 'idle') { if (a.watching.size) open(w); return; }
  if (a.phase === 'bets') {
    // Everybody has gone: nobody to fight, nobody to see it.
    if (!a.watching.size && !a.bets.length) { a.phase = 'idle'; a.sides = [[], []]; return; }
    if (w.time >= a.until) begin(w);
    return;
  }
  if (a.phase === 'result') {
    walkAll(w, dt);
    if (w.time < a.until) return;
    for (const q of humans(a)) release(w, q.id);
    a.phase = 'idle'; a.house = []; a.sides = [[], []];
    return;
  }
  walkAll(w, dt);
  const left = ([0, 1] as const).map(k => a.sides[k].reduce((n, q) => { const s = fighter(w, q); return n + (s?.alive ? s.hp + s.armour : 0); }, 0));
  if (!a.next) {
    if (left[0] && left[1] && w.time < a.ends) return;
    // A tie, both down at once or to the point: the older fighter in the house's eyes is whoever the coin says.
    const side: Side = left[0] === left[1] ? (w.rand() < 0.5 ? 0 : 1) : left[0] > left[1] ? 0 : 1;
    a.wins[side]++;
    a.winner = side;
    a.next = w.time + ARENA.between;
    record(w.ledger, { t: w.time, kind: 'arenaRound', actor: 'world', name: side ? 'blue' : 'red', n: a.n, x: PIT.x * TILE, y: PIT.y * TILE });
    // A side with nobody left in it has given up the rest.
    if (!a.sides[other(side)].some(q => fighter(w, q))) a.wins[side] = ARENA.wins;
    if (a.wins[side] >= ARENA.wins) settle(w, side);
    return;
  }
  if (w.time >= a.next) round(w);
}

function settle(w: World, side: Side): void {
  const a = w.arena, foes = a.sides[other(side)];
  a.phase = 'result'; a.until = w.time + ARENA.result; a.goAt = Infinity;
  for (const b of a.bets) if (b.side === side) {
    const n = pays(a, side, b.n);
    give(w, b, n, 'arenaPaid');
    w.events.push({ type: 'arena', what: 'paid', who: b.id, n: n - b.n });
  }
  for (const q of a.sides[side]) {
    const s = q.house === undefined ? w.soldiers.get(q.id) : undefined;
    if (!s?.pit) continue;
    // Only the house pays: two friends cannot take turns losing for it.
    const day = pitDay(w, s), n = foes.every(f => f.house !== undefined) && day.wins < ARENA.prizes ? ARENA.prize : 0;
    if (n) { s.pitDay = { day: day.day, wins: day.wins + 1 }; s.scrap = (s.scrap ?? 0) + n; w.events.push({ type: 'arena', what: 'prize', who: s.id, n }); }
    record(w.ledger, { t: w.time, kind: 'arenaWin', actor: s.id, name: foes.map(f => f.name).join(' + '), n, x: s.x, y: s.y });
  }
}

// ── The fight ──────────────────────────────────────────────────────────────

function walkAll(w: World, dt: number): void {
  const a = w.arena, on = w.time >= a.goAt && !a.next;
  const all = a.sides.map(l => l.flatMap(q => fighter(w, q) ?? []));
  all.forEach((list, side) => {
    for (const s of list) {
      if (!s.alive) continue;
      if (s.bot) think(w, s, GLADIATORS[a.sides[side].find(q => q.id === s.id)!.house!], all[other(side as Side)], on, dt);
      // Nobody moves before the count is over; the round won, the winner may strut.
      if (w.time < a.goAt && a.phase === 'fight') s.input = { ...s.input, mx: 0, my: 0 };
      moveSoldier(w, s, dt);
      shoot(w, s, all[other(side as Side)], on);
    }
  });
}

/** The gun in hand, as the house lends it: nothing fitted, rounds without end. */
function shoot(w: World, s: Soldier, foes: Soldier[], on: boolean): void {
  const inp = s.input;
  if (inp.swap !== null && inp.swap !== s.active) { s.active = inp.swap; s.reloadUntil = 0; s.nextShotAt = Math.max(s.nextShotAt, w.time + SWAP_S); }
  const g = s.guns[s.active], def = WEAPONS[g.id];
  if (s.reloadUntil && w.time >= s.reloadUntil) { g.ammo = def.magazine; s.reloadUntil = 0; }
  if ((inp.reload || !g.ammo) && !s.reloadUntil && g.ammo < def.magazine) s.reloadUntil = w.time + def.reloadS;
  const pressed = inp.fire && !s.firePressed;
  s.firePressed = inp.fire;
  if (!on || !inp.fire || s.reloadUntil || w.time < s.nextShotAt || (!def.auto && !pressed)) return;
  g.ammo--;
  s.nextShotAt = w.time + def.interval;
  const st = gunStats(g.id, []), eye = STANCES[s.stance].eye;
  for (let p = 0; p < (def.pellets ?? 1); p++) {
    const a = s.aim + (w.rand() * 2 - 1) * st.spread, dx = Math.cos(a), dy = Math.sin(a);
    const ox = s.x + dx * (SOLDIER_RADIUS + 4), oy = s.y + dy * (SOLDIER_RADIUS + 4);
    let dist = rayToWall(w.map, ox, oy, dx, dy, st.range, eye), hit: Soldier | null = null;
    const met = foes.flatMap(o => { const t = o.alive ? rayCircle(ox, oy, dx, dy, o.x, o.y, SOLDIER_RADIUS) : null; return t !== null && t < dist ? [{ t, o }] : []; }).sort((m, n) => m.t - n.t)[0];
    if (met) {
      const cover = rayToWall(w.map, ox, oy, dx, dy, met.t, eye, STANCES[met.o.stance].head);
      dist = Math.min(cover, met.t);
      if (cover >= met.t) hit = met.o;
    }
    const x = ox + dx * dist, y = oy + dy * dist;
    w.events.push({ type: 'shot', by: s.id, weapon: g.id, x1: ox, y1: oy, x2: x, y2: y });
    if (!hit) continue;
    w.events.push({ type: 'hit', x, y, zombie: false, victim: hit.id, fromX: s.x, fromY: s.y, ...dealt(s.id, def.damage, hit) });
    const soak = Math.min(hit.armour, def.damage);
    hit.armour -= soak;
    hit.hp = Math.max(0, hit.hp - (def.damage - soak));
    if (hit.hp > 0) continue;
    hit.alive = false;
    w.events.push({ type: 'arena', what: 'down', who: hit.id, name: hit.name, by: s.id, byName: s.name });
  }
}

const angle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** A house fighter: look for the other side, keep stepping sideways, shoot a little off, back away to reload. */
function think(w: World, s: Soldier, k: Gladiator, foes: Soldier[], on: boolean, dt: number): void {
  const a = w.arena, ease = a.ease;
  let b = a.brains.get(s.id);
  if (!b || w.time < a.goAt) a.brains.set(s.id, b = { off: 0, offAt: 0, seenAt: 0, seen: false, step: w.rand() < 0.5 ? 1 : -1, stepAt: 0, path: [], pathAt: 0, pulled: false });
  const inp = s.input = { ...idleInput(), aim: s.aim };
  const near = foes.filter(o => o.alive).sort((p, q) => Math.hypot(p.x - s.x, p.y - s.y) - Math.hypot(q.x - s.x, q.y - s.y));
  if (!on || !near.length) return;
  const sees = (o: Soldier) => { const d = Math.hypot(o.x - s.x, o.y - s.y); return rayToWall(w.map, s.x, s.y, (o.x - s.x) / d, (o.y - s.y) / d, d, STANCES.stand.eye, STANCES[o.stance].head) >= d; };
  const foe = near.find(sees) ?? near[0], seen = sees(foe), d = Math.hypot(foe.x - s.x, foe.y - s.y);
  if (seen && !b.seen) b.seenAt = w.time;
  b.seen = seen;
  if (w.time >= b.offAt) { b.off = (w.rand() * 2 - 1) * k.off * ease; b.offAt = w.time + 0.2 + w.rand() * 0.25; }
  if (w.time >= b.stepAt) { if (w.rand() < 0.6) b.step = -b.step; b.stepAt = w.time + k.dodge * (0.5 + w.rand()); }
  const to = Math.atan2(foe.y - s.y, foe.x - s.x), turn = angle(to + b.off - s.aim), most = k.turn * dt;
  inp.aim = s.aim + Math.max(-most, Math.min(most, turn));
  // Semi-automatic guns want the trigger let go between shots.
  b.pulled = !b.pulled;
  inp.fire = seen && w.time - b.seenAt > k.react * ease && Math.abs(turn) < 0.3 && (WEAPONS[s.guns[s.active].id].auto || b.pulled);
  let go: number;
  if (seen) {
    const best = WEAPONS[s.guns[s.active].id].pellets ? 70 : 150, lean = s.reloadUntil ? Math.PI * 0.75 : d > best * 1.3 ? 0.5 : d < best * 0.6 ? 2.2 : Math.PI / 2;
    go = to + b.step * lean;
    if (!circleFree(w.map, s.x + Math.cos(go) * 14, s.y + Math.sin(go) * 14, SOLDIER_RADIUS)) { b.step = -b.step; go = to + b.step * lean; }
  } else {
    if (w.time >= b.pathAt) { b.path = findPath(w.map, tileOf(w.map, s.x, s.y), tileOf(w.map, foe.x, foe.y)).path; b.pathAt = w.time + 0.5; }
    while (b.path.length > 1 && clearWalk(w.map, s.x, s.y, centreOf(w.map, b.path[1]).x, centreOf(w.map, b.path[1]).y)) b.path.shift();
    const next = b.path.length ? centreOf(w.map, b.path[0]) : foe;
    if (b.path.length && Math.hypot(next.x - s.x, next.y - s.y) < 6) b.path.shift();
    go = Math.atan2(next.y - s.y, next.x - s.x);
    if (s.guns[s.active].ammo < WEAPONS[s.guns[s.active].id].magazine * 0.4) inp.reload = true;
  }
  inp.mx = Math.cos(go); inp.my = Math.sin(go);
}

// ── What a player is shown ─────────────────────────────────────────────────

/** Sent to whoever is with Lucky or in the pit (sim/online.ts keeps the browser's own copy by it). */
export type ArenaMsg = Pick<Arena, 'phase' | 'until' | 'n' | 'gun' | 'sides' | 'wins' | 'goAt' | 'ends' | 'next' | 'winner' | 'crowd' | 'bets' | 'queue'> & {
  /** What each fighter has left, health and armour together, 0 to 1, in the order they sit. */
  left: [number[], number[]];
  /** Your own wins that paid today. */
  paid: number;
};
const share = (w: World, q: Seat): number => { const s = fighter(w, q); return w.arena.phase === 'bets' ? 1 : s?.alive ? Math.round((s.hp + s.armour) / (SOLDIER_HP + ARENA.armour) * 100) / 100 : 0; };
export const arenaLeft = (w: World): ArenaMsg['left'] => w.arena.told?.left ?? [w.arena.sides[0].map(q => share(w, q)), w.arena.sides[1].map(q => share(w, q))];
export const arenaNow = (w: World, me: Soldier, a = w.arena): ArenaMsg => ({
  left: arenaLeft(w), paid: pitDay(w, me).wins,
  phase: a.phase, until: a.until, n: a.n, gun: a.gun, sides: a.sides, wins: a.wins, goAt: Number.isFinite(a.goAt) ? a.goAt : 0, ends: a.ends, next: a.next, winner: a.winner, crowd: a.crowd, bets: a.bets, queue: a.queue,
});
/** The browser's side: the server's word on the fight, and the names of the house's fighters it is about to see. */
export function applyArena(w: World, me: Soldier, { paid, ...m }: ArenaMsg): void {
  Object.assign(w.arena, m, { told: { ...m, paid } });
  me.pitDay = { day: dayOf(w.time), wins: paid };
}

/** Everybody a player can meet or see: the war's soldiers, and the house's fighters while they are in the pit. */
export const everybody = (w: World): Soldier[] => (w.arena.house.length ? [...w.soldiers.values(), ...w.arena.house] : [...w.soldiers.values()]);
export const bodyOf = (w: World, id: string): Soldier | undefined => w.soldiers.get(id) ?? w.arena.house.find(s => s.id === id);
/** A bystander sees the pit only from Lucky's side; from inside it you see all of it. */
export const seesPit = (w: World, s: Soldier): boolean => inPit(s.x, s.y) || w.arena.watching.has(s.id);

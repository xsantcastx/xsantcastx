/**
 * raid.ts: the Raid, a trip out of Haven (sim/places.ts): go into a sealed part of Ashfall, fill your bag, and reach a way out before the
 * filter in your mask is spent. Get out and what you found is yours; die or stay too long and it is gone.
 *
 * The genre's rules (researched 2026-12-24: Escape from Tarkov, ARC Raiders, Marathon, Dark and Darker), cut down to
 * one sentence. Kept: a clock, exits on the far side from where you came in, a few seconds of holding your ground at
 * the exit, other raiders who want your bag, and a free kit so nobody is ever too poor to go. Left out: keys, exits
 * that close one by one, insurance. The clock is each raider's own, so nobody waits for a round to begin: you go in the
 * moment you press the button, and so do your friends.
 *
 * It is the soldier of the war who goes in. With their own gear they risk what they carry; with the free kit their own
 * things stay at home and only what they find is at stake; what they learn in there is theirs either way. Their stash
 * (sim/stash.ts) is never at risk.
 *
 * It runs on the war's own world: `World.raid` is set and world.ts leaves the war's clockwork out. Pure TypeScript, no
 * DOM; only types come from world.ts, which lends what it needs.
 */
import { handsToBag, refreshGear } from './bag';
import { dropGun, gunRecord } from './guns';
import { allItems, type ItemInst, release } from './inventory';
import { itemDef } from './items';
import { record } from './ledger';
import { bankValuables } from './loot';
import { circleFree, Tile, type WarMap } from './map';
import { irradiated } from './meltdown';
import { floorKind, tileOf } from './nav';
import { sameParty } from './party';
import { SOLDIER_HP, SOLDIER_RADIUS, SPAWN_SHIELD_S, TILE, ZOMBIE_RADIUS } from './rules';
import { sellPrice } from './shop';
import { credit } from './skills';
import { stow } from './stash';
import type { Soldier, World } from './world';
import { makeNoise, zombieHp, type ZombieKind } from './zombies';

// ── Numbers ────────────────────────────────────────────────────────────────

export const RAID = {
  /** The sealed district, in tiles, its wall included: the city's east side, from the rail yard past the docks, with the melted plant in it and no safe zone. */
  x0: 59, y0: 0, x1: 99, y1: 63,
  /** Soldiers inside at once, bots filling up to it: one or two fights a raid (npm run studio -- gameplay raid). */
  raiders: 7,
  /** The most players in one district. */
  seats: 12,
  /** One filter: time for six crates and the walk out, with a minute and a half to spare. */
  lastS: 5 * 60,
  /** From here on the mask whistles, and the dead hear it: this often, this far (px). */
  warnS: 60, whistleS: 6, whistle: 13 * TILE,
  /** Stand inside this circle this long and you are out. Long enough for one more fight, short enough to dare it. */
  exitR: 2.2 * TILE, holdS: 5,
  /** Nobody starts nearer than this to another raider or to an exit (tiles). */
  apart: 17,
  /** The dead: how many, how often one more, and never nearer than this to a raider (tiles). */
  dead: 26, everyS: 1.2, near: 13,
  /** Crates in the district: more than the war has there, and never nearer together than this (tiles). */
  crates: 16, cratesApart: 9,
  /** Crates are full again this long after somebody emptied them; for whoever goes in alone, at once. */
  restockS: 150,
  /** Another bot comes in this long after one got out or died. */
  againS: 25,
  /** How good the bots are against somebody with the free kit, and against their own gear and skills: as in this Heat of the war, wherever they stand. */
  heat: { kit: 1, own: 2 },
  /** Bots pass each other by from this far off (px); a player they never overlook. */
  shy: 5 * TILE,
  /** Rations and rounds that fit nowhere at home are not thrown away: this much Scrap each. */
  spare: 1,
} as const;

/** Who walks there, by weight. A brute is a guard worth fighting: he carries more than a crate does. */
const DEAD_MIX: readonly (readonly [ZombieKind, number])[] = [['walker', 62], ['runner', 20], ['crawler', 9], ['bloater', 6], ['brute', 3]];

/** The ways out: the corners of the district, each on a street. */
export const EXITS: readonly (readonly [number, number])[] = [[61.5, 2.5], [97, 2.5], [61.5, 61.5], [97, 61.5]].map(([x, y]) => [x * TILE, y * TILE] as const);
/** Where raiders come in: the street crossings along the edge, and none in the plant's glow. */
export const ENTRIES: readonly (readonly [number, number])[] = [61.5, 73.5, 85.5, 97].flatMap(x => [2.5, 13.5, 25.5, 37.5, 49.5, 61.5].map(y => [x * TILE, y * TILE] as const));

// ── State ──────────────────────────────────────────────────────────────────

export type RaidPhase = 'ready' | 'in' | 'home' | 'lost';
export type RaidNews = 'in' | 'late' | 'home' | 'lost';
/** What became of a find: in the stash, in the bag, or sold because neither had room. */
export type Fate = 'stash' | 'bag' | 'sold' | 'lost';
export interface Find { id: string; qty: number; to: Fate }
export interface RaidResult { finds: Find[]; /** Scrap that came home (or was lost), sales included. */ scrap: number; soldiers: number; dead: number; secs: number; /** Experience it brought the soldier at home. Not there: none, or a server from before it counted. */ xp?: number; /** Lost because the filter ran out. */ late?: boolean; own: boolean }

type Away = Pick<Soldier, 'inv' | 'guns' | 'active' | 'skills' | 'beast'>;

/** One soldier's raid. */
export interface RaidSelf {
  phase: RaidPhase;
  since: number;
  until: number;
  /** The two ways out that are theirs. */
  exits: readonly (readonly [number, number])[];
  /** World time at which they are out, while they stand in one. */
  outAt: number;
  whistleAt: number;
  /** What they came in with: item uid to how many. */
  had: Map<number, number>;
  own: boolean;
  /** Their experience as they went in. */
  xp: number;
  /** With the free kit: their own things, at home meanwhile. */
  away?: Away;
  /** What they had found when they fell. */
  fell?: Find[];
  result?: RaidResult;
  /** A bot heads for the exit from this moment. */
  leaveAt: number;
}
export interface Raid {
  deadAt: number;
  /** What players asked for since the last step: answered in it, where the world can lend its hands. */
  asked: Map<string, RaidOp>;
  /** Online: what the server said about your own raid. */
  told?: RaidView;
}

/** What a player may know of their raid: the same offline and over the wire. */
export interface RaidView {
  phase: RaidPhase;
  until: number;
  exits: readonly (readonly [number, number])[];
  /** Standing in an exit: when it lets you out. */
  outAt?: number;
  own: boolean;
  /** How many things you found so far, and about what they are worth in Scrap. */
  finds: number;
  worth: number;
  result?: RaidResult;
}
export type RaidOp = { op: 'raid'; do: 'go'; /** Your own gear, or the free kit. */ own: boolean } | { op: 'raid'; do: 'ready' };

export interface RaidHooks {
  sees: (w: World, s: Soldier, x: number, y: number) => boolean;
  /** Back to the start kit, alive. */
  fresh: (w: World, s: Soldier) => void;
  /** The filter is spent. */
  choke: (w: World, s: Soldier) => void;
}

export const createRaid = (): Raid => ({ deadAt: 0, asked: new Map() });
const newSelf = (): RaidSelf => ({ phase: 'ready', since: 0, until: 0, exits: [], outAt: 0, whistleAt: 0, had: new Map(), own: false, xp: 0, leaveAt: 0 });

const NEVER = 1e12;
const far = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);
export const inDistrict = (tx: number, ty: number): boolean => tx > RAID.x0 && tx < RAID.x1 && ty > RAID.y0 && ty < RAID.y1;
export const raiding = (s: Soldier): boolean => s.raid?.phase === 'in' && s.alive;
const raiders = (w: World): Soldier[] => [...w.soldiers.values()].filter(raiding);

/** Wall the district off and put more crates in it, before the street furniture is placed, so none of it stands in the way. */
export function sealOff(map: WarMap): WarMap {
  const wall = (x: number, y: number) => { const i = y * map.size + x; map.tiles[i] = Tile.Wall; if (map.undug) map.undug[i] = Tile.Wall; };
  for (let x = RAID.x0; x <= RAID.x1; x++) { wall(x, RAID.y0); wall(x, RAID.y1); }
  for (let y = RAID.y0; y <= RAID.y1; y++) { wall(RAID.x0, y); wall(RAID.x1, y); }
  // In corners, where a crate can never close a way.
  const n = map.size, solid = (x: number, y: number) => map.tiles[y * n + x] === Tile.Wall, open = (x: number, y: number) => map.tiles[y * n + x] === Tile.Floor || map.tiles[y * n + x] === Tile.Ground;
  const crates: [number, number][] = [], corners: [number, number][] = [];
  for (let y = RAID.y0 + 1; y < RAID.y1; y++) for (let x = RAID.x0 + 1; x < RAID.x1; x++) {
    if (map.tiles[y * n + x] === Tile.Crate) crates.push([x, y]);
    const dx = solid(x - 1, y) ? 1 : -1, dy = solid(x, y - 1) ? 1 : -1;
    if (open(x, y) && solid(x - dx, y) && solid(x, y - dy) && open(x + dx, y) && open(x, y + dy) && open(x + dx, y + dy)
      && ![...EXITS, ...ENTRIES].some(([ex, ey]) => Math.hypot(ex / TILE - x, ey / TILE - y) < 5)) corners.push([x, y]);
  }
  // Rooms first; then from all over, not row by row.
  const inside = ([x, y]: [number, number]) => (map.houseOf?.[y * n + x] ? 0 : 1), mixed = ([x, y]: [number, number]) => (x * 73 + y * 151) % 97;
  for (const [x, y] of corners.sort((a, b) => inside(a) - inside(b) || mixed(a) - mixed(b))) {
    if (crates.length >= RAID.crates) break;
    if (crates.some(([cx, cy]) => Math.hypot(cx - x, cy - y) < RAID.cratesApart)) continue;
    map.tiles[y * n + x] = Tile.Crate;
    if (map.undug) map.undug[y * n + x] = Tile.Crate;
    crates.push([x, y]);
  }
  return map;
}

// ── Going in ───────────────────────────────────────────────────────────────

/** A player at the district's gate, or a bot on its way in. */
export function raidGate(w: World, s: Soldier, hooks: RaidHooks): void {
  s.raid = newSelf();
  if (s.bot) { enter(w, s, hooks); return; }
  park(s);
  [s.x, s.y] = ENTRIES[Math.floor(w.rand() * ENTRIES.length)];
}

/** Out of the world, with their things in their hands: between raids nobody sees or hurts them. */
function park(s: Soldier): void {
  s.alive = false;
  s.respawnAt = NEVER;
  s.killedBy = null;
  s.infection = null;
  s.risen = null;
  s.using = null;
  if (s.beast?.on) s.beast = { ...s.beast, on: undefined };
  s.inSafe = false;
}

/** The two exits furthest from here: leaving always means crossing the district. */
export const exitsFrom = (x: number, y: number): RaidSelf['exits'] => [...EXITS].sort((a, b) => Math.hypot(b[0] - x, b[1] - y) - Math.hypot(a[0] - x, a[1] - y)).slice(0, 2);

/** An entry away from everybody and from the exits; the loneliest one when all are near somebody. */
function entry(w: World, s: Soldier): readonly [number, number] {
  const others = raiders(w).filter(o => o !== s);
  let best = ENTRIES[0], room = -1;
  for (const e of [...ENTRIES].sort(() => w.rand() - 0.5)) {
    if (irradiated(w.time, e[0], e[1])) continue;
    const at = { x: e[0], y: e[1] };
    const d = Math.min(...others.map(o => far(o, at)), ...EXITS.map(([x, y]) => far({ x, y }, at) * 1.2), ...w.zombies.map(z => far(z, at) * 1.6));
    if (d > RAID.apart * TILE) return e;
    if (d > room) { room = d; best = e; }
  }
  return best;
}

function placeNear(w: World, s: Soldier, x: number, y: number): void {
  for (let k = 0; k < 60; k++) {
    const r = k ? (0.8 + w.rand() * 1.6) * TILE : 0, a = w.rand() * Math.PI * 2, px = x + Math.cos(a) * r, py = y + Math.sin(a) * r;
    if (circleFree(w.map, px, py, SOLDIER_RADIUS)) { s.x = px; s.y = py; return; }
  }
  s.x = x; s.y = y;
}

function enter(w: World, s: Soldier, hooks: RaidHooks, own = false): void {
  const r = s.raid = { ...newSelf(), phase: 'in' as const, own, since: w.time, until: w.time + RAID.lastS };
  if (!own && !s.bot) {
    r.away = { inv: s.inv, guns: s.guns, active: s.active, skills: s.skills, beast: s.beast };
    s.guns = [{ ...s.guns[0], serial: '' }, { ...s.guns[1], serial: '' }];
  }
  if (own) {
    s.alive = true; s.hp = SOLDIER_HP; s.armour = s.maxArmour; s.stance = 'stand';
    s.kills = 0; s.zombieKills = 0; s.reloadUntil = 0; s.combatUntil = 0; s.blindUntil = 0; s.slowUntil = 0;
  } else {
    hooks.fresh(w, s);
    gunRecord(w.armory, s.guns[0].serial)?.attachments.push({ id: 'torch', dmgPct: 0 });
    refreshGear(s);
  }
  s.inSafe = false;
  s.shieldUntil = w.time + SPAWN_SHIELD_S;
  if (!s.bot && !raiders(w).some(o => o !== s && !o.bot)) { w.loot.crates.clear(); w.loot.piles = []; w.loot.rev++; }
  // Friends go in side by side, and leave by the same doors.
  const mate = raiders(w).find(o => o !== s && !o.bot && sameParty(w, o.id, s.id) && w.time - o.raid!.since < RAID.lastS / 2);
  const [x, y] = mate ? [mate.x, mate.y] : entry(w, s);
  placeNear(w, s, x, y);
  r.exits = mate ? mate.raid!.exits : exitsFrom(s.x, s.y);
  r.leaveAt = w.time + RAID.lastS * (0.35 + w.rand() * 0.4);
  for (const it of allItems(s.inv)) r.had.set(it.uid, it.qty);
  r.xp = s.skills?.xp ?? 0;
  s.brain = null;
  s.invRev = (s.invRev ?? 0) + 1;
  tell(w, s, 'in');
}

/** A bot who got out or fell comes in again, as somebody new would. */
export function raidAgain(w: World, s: Soldier, hooks: RaidHooks): void {
  if (s.bot && raiders(w).length < RAID.raiders) enter(w, s, hooks); else s.respawnAt = w.time + RAID.againS;
}

export function raidOp(w: World, s: Soldier, op: RaidOp, hooks: RaidHooks): boolean {
  const r = s.raid;
  if (!w.raid || !r || r.phase === 'in') return false;
  if (op.do === 'go') enter(w, s, hooks, op.own); else s.raid = newSelf();
  return true;
}

// ── What they found ────────────────────────────────────────────────────────

/** Scrap a find is worth: what it counts for itself, or what Mags pays. */
const worthOf = (it: ItemInst): number => (itemDef(it.id)?.scrap ?? 0) * it.qty || sellPrice(it);

/** Everything on them that they did not bring, stacks that grew included. */
function findsOn(s: Soldier): { it: ItemInst; n: number }[] {
  const had = s.raid!.had;
  return allItems(s.inv).map(it => ({ it, n: it.qty - (had.get(it.uid) ?? 0) })).filter(f => f.n > 0);
}

const listed = (finds: { it: ItemInst; n: number }[], to: Fate): Find[] => {
  const out: Find[] = [];
  for (const { it, n } of finds) {
    if (itemDef(it.id)?.scrap) continue; // counted as Scrap
    const same = out.find(f => f.id === it.id);
    if (same) same.qty += n; else out.push({ id: it.id, qty: n, to });
  }
  return out;
};
const scrapIn = (finds: { it: ItemInst; n: number }[]): number => finds.reduce((sum, { it, n }) => sum + (itemDef(it.id)?.scrap ?? 0) * n, 0);

// ── Coming home, or not ────────────────────────────────────────────────────

/** Experience made in there so far. */
const learnt = (s: Soldier): number => Math.max(0, (s.skills?.xp ?? 0) - s.raid!.xp);

const result = (w: World, s: Soldier, finds: Find[], scrap: number, xp: number): RaidResult =>
  ({ finds, scrap, soldiers: s.kills, dead: s.zombieKills, secs: Math.round(w.time - s.raid!.since), own: s.raid!.own, ...(xp ? { xp } : {}) });

/** Their own things back in their hands, and what they learnt with the lent ones added to their own skill book. */
function backInHand(w: World, s: Soldier, xp: number): void {
  const a = s.raid!.away;
  if (!a) return;
  Object.assign(s, a);
  s.raid!.away = undefined;
  if (xp) credit(w, s, xp);
  refreshGear(s);
}

function home(w: World, s: Soldier): void {
  const r = s.raid!;
  handsToBag(w, s);
  if (s.bot) { park(s); s.respawnAt = w.time + RAID.againS; r.phase = 'home'; return; }
  const all = findsOn(s), scrap = bankValuables(w, s), xp = learnt(s);
  let finds = listed(all, 'bag'), sold = 0;
  if (r.away) {
    // The kit was lent: what they found goes home, and what they screwed onto a lent gun with it.
    const loose: ItemInst[] = [];
    for (const { it, n } of all) {
      if (itemDef(it.id)?.scrap) continue;
      if (r.had.has(it.uid)) loose.push({ uid: w.loot.uids.n++, id: it.id, qty: n });
      else { release(s.inv, it.uid); loose.push(it); }
    }
    for (const it of allItems(s.inv)) if (it.serial) {
      for (const a of (gunRecord(w.armory, it.serial)?.attachments ?? []).filter((x, k) => k || x.id !== 'torch')) loose.push({ uid: w.loot.uids.n++, id: a.id, qty: 1 });
      w.armory.guns.delete(it.serial);
    }
    backInHand(w, s, xp);
    finds = [];
    for (const it of loose) {
      const n = it.qty, to = stow(w, s, it) ?? 'sold';
      if (to === 'sold') sold += sellPrice(it) || RAID.spare;
      const same = finds.find(f => f.id === it.id && f.to === to);
      if (same) same.qty += n; else finds.push({ id: it.id, qty: n, to });
    }
  }
  s.scrap = (s.scrap ?? 0) + sold;
  r.result = result(w, s, finds, scrap + sold, xp);
  close(w, s, 'home');
}

/** They fall, their bag still on them (sim/world.ts damageSoldier): remember what was in it, and let go of both their own guns. */
export function raidFalls(w: World, s: Soldier): void {
  if (s.raid?.phase !== 'in') return;
  if (s.raid.own) for (const g of s.guns) if (gunRecord(w.armory, g.serial)?.holder === s.id) dropGun(w.armory, w.ledger, w.time, g.serial, s);
  s.raid.fell = [...listed(findsOn(s), 'lost'), { id: 'scrap', qty: scrapIn(findsOn(s)), to: 'lost' }];
}

/** They are down and their bag lies where they fell. */
export function raidLost(w: World, s: Soldier, hooks: RaidHooks, late = false): void {
  const r = s.raid;
  if (r?.phase !== 'in') return;
  if (s.bot) { r.phase = 'lost'; s.respawnAt = w.time + RAID.againS; return; }
  // With their own gear death takes their skills too, as in the war.
  const xp = r.away ? learnt(s) : 0;
  const fell = r.fell ?? [], res = result(w, s, fell.filter(f => f.id !== 'scrap'), fell.find(f => f.id === 'scrap')?.qty ?? 0, xp);
  if (late) res.late = true;
  r.result = res;
  const by = s.killedBy, { x, y } = s;
  // Their own things come back out of the locker; whoever took them in starts again with what every soldier is given.
  if (r.away) backInHand(w, s, xp); else hooks.fresh(w, s);
  close(w, s, 'lost');
  s.killedBy = by; s.x = x; s.y = y;
}

function close(w: World, s: Soldier, phase: 'home' | 'lost'): void {
  const r = s.raid!;
  r.phase = phase;
  r.outAt = 0;
  park(s);
  s.invRev = (s.invRev ?? 0) + 1;
  tell(w, s, phase);
}

/** Gone from the page in the middle of a raid, for good: the same as falling. */
export function raidQuit(w: World, s: Soldier, hooks: RaidHooks): void {
  if (s.raid?.phase === 'in') { raidFalls(w, s); raidLost(w, s, hooks); }
}

/** The server goes down: everybody inside is let out with what they carry. Sent back to how they came in, what they had dropped and a friend took home would be there twice. */
export function raidOver(w: World): void {
  for (const s of raiders(w)) if (!s.bot) home(w, s);
}

/** Whose raid is not over yet: nothing about them is written down until it is. */
export const unsettled = (s: Soldier): boolean => s.raid?.phase === 'in';

function tell(w: World, s: Soldier, what: RaidNews): void {
  w.events.push({ type: 'raid', what, who: s.id, name: s.name });
  const r = s.raid!.result;
  record(w.ledger, { t: w.time, kind: 'raid', actor: s.id, name: what, n: r?.scrap ?? 0, x: s.x, y: s.y });
}

// ── Each step ──────────────────────────────────────────────────────────────

export const atExit = (s: Soldier): boolean => !!s.raid?.exits.some(([x, y]) => Math.hypot(x - s.x, y - s.y) < RAID.exitR);

export function raidTick(w: World, hooks: RaidHooks): void {
  for (const s of w.soldiers.values()) {
    const r = s.raid;
    if (!r || !raiding(s)) continue;
    if (atExit(s)) {
      if (!r.outAt) r.outAt = w.time + RAID.holdS;
      if (w.time >= r.outAt) { home(w, s); continue; } // on the ring as the filter goes: out is out
    } else r.outAt = 0;
    if (w.time >= r.until) {
      // One last breath for whoever is already on the ring.
      if (!r.outAt) hooks.choke(w, s);
      continue;
    }
    if (r.until - w.time < RAID.warnS && w.time >= r.whistleAt) {
      if (!r.whistleAt) tell(w, s, 'late');
      r.whistleAt = w.time + RAID.whistleS;
      makeNoise(w, s.x, s.y, RAID.whistle);
    }
  }
  // Crates are searched all the time here: full again sooner than in the war.
  for (const [i, at] of w.loot.crates) if (at > w.time + RAID.restockS) w.loot.crates.set(i, w.time + RAID.restockS);
  if (w.time >= w.raid!.deadAt && w.zombies.length < RAID.dead) { w.raid!.deadAt = w.time + RAID.everyS; raiseOne(w, hooks); }
}

/** The dead who are there when the district opens. */
export function raidDead(w: World, hooks: RaidHooks): void {
  for (let k = 0; k < RAID.dead * 4 && w.zombies.length < RAID.dead; k++) raiseOne(w, hooks);
}

function raiseOne(w: World, hooks: RaidHooks): void {
  const here = raiders(w);
  for (let tries = 0; tries < 20; tries++) {
    const x = (RAID.x0 + 1 + w.rand() * (RAID.x1 - RAID.x0 - 1)) * TILE, y = (RAID.y0 + 1 + w.rand() * (RAID.y1 - RAID.y0 - 1)) * TILE;
    if (floorKind(w.map, tileOf(w.map, x, y)) !== 1 || !circleFree(w.map, x, y, ZOMBIE_RADIUS)) continue;
    if (here.some(s => far(s, { x, y }) < RAID.near * TILE || (!s.bot && hooks.sees(w, s, x, y)))) continue;
    let roll = w.rand() * DEAD_MIX.reduce((n, [, k]) => n + k, 0);
    const kind = DEAD_MIX.find(([, k]) => (roll -= k) < 0)?.[0] ?? 'walker', hp = zombieHp(kind, 1, 0);
    w.zombies.push({ id: w.nextZombieId++, x, y, hp, maxHp: hp, heat: 2, targetId: null, biteAt: 0, wander: w.rand() * Math.PI * 2, noiseX: 0, noiseY: 0, noiseUntil: 0, kind });
    return;
  }
}

/** `id`'s raid as they may know it. */
export function raidView(w: World, id: string): RaidView | null {
  if (!w.raid) return null;
  if (w.raid.told) return w.raid.told;
  const s = w.soldiers.get(id), r = s?.raid;
  if (!s || !r) return null;
  const finds = r.phase === 'in' ? findsOn(s) : [];
  return {
    phase: r.phase, until: r.until, exits: r.exits, own: r.own,
    finds: finds.filter(f => !itemDef(f.it.id)?.scrap).length, worth: finds.reduce((n, f) => n + worthOf({ ...f.it, qty: f.n }), 0),
    ...(r.outAt ? { outAt: r.outAt } : {}), ...(r.result ? { result: r.result } : {}),
  };
}

/** As they will be at home, for saving (sim/save.ts): alive, with their own things. */
export function raidSelf(s: Soldier): Partial<Soldier> {
  return s.raid ? { ...s.raid.away, alive: true, risen: null } : {};
}

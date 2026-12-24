/**
 * online.ts: what the server tells each player besides the snapshots, and how the browser puts it into its own world,
 * so the screens read one World whether the war runs here or on the server.
 *
 * Every message is a whole answer sent only when it changed (the room compares), never a patch: one lost connection
 * cannot leave a browser with half the truth. Nobody is sent more than the solo game would show them.
 * Pure TypeScript, no DOM: builders run on the server, `apply…` in the browser.
 */
import { type BattleView, battleView, type Hold, sideIn, SIDES } from './battle';
import type { Side } from './battle-map';
import { type Building, solids } from './buildings';
import { gunPaint, gunParts, itemFrom, itemView, learnGuns, learnPaint } from './bag';
import { LOOT_REACH } from './loot';
import { carried, type Head, type HeadOnBody, linesOn, type PriceLine } from './bounty';
import { type GunRecord, gunRecord } from './guns';
import { equipped } from './inventory';
import { EQUIP_SLOTS, type EquipSlot } from './items';
import { type LedgerEntry, type LedgerKind, type SoldierStats, statsOf } from './ledger';
import { attachCover } from './map';
import type { ItemView } from './protocol';
import { noPets, type PetId } from './pets';
import { TILE, VISION_RANGE, type WeaponId } from './rules';
import { newKing } from './king';
import { SUPPLY, type SupplyDrop } from './supply';
import { createTerritory } from './territory';
import { WEATHER } from './weather';
import { cleanLook, type ZombieLook } from './zombie-look';
import { type Wanted, wantedList } from './wanted';
import { canSee, type Soldier, type World } from './world';

const round = Math.round;

// ── How the others look ('look': id → Look, the first time you see someone and when it changes) ──

export interface Look {
  guns: [WeaponId, WeaponId];
  skins: [string, string];
  /** Attachments on each gun: a torch is a light, a can is a quiet shot. */
  parts: [string[], string[]];
  worn: Partial<Record<EquipSlot, string>>;
  bot?: 1;
  /** Heads hanging from their belt. */
  heads?: number[];
  /** The pet that follows them. */
  pet?: PetId;
  /** The zombie they made, if they are one now. */
  zombie?: ZombieLook;
}
export type LookMsg = Record<string, Look>;

const HAND_SLOTS: readonly EquipSlot[] = ['gun1', 'sidearm'];

export function lookOf(w: World, s: Soldier): Look {
  const rec = s.guns.map(g => gunRecord(w.armory, g.serial));
  const worn: Look['worn'] = {};
  for (const slot of EQUIP_SLOTS) { const it = equipped(s.inv, slot); if (it && !HAND_SLOTS.includes(slot)) worn[slot] = it.id; }
  const heads = carried(w, s).map(h => h.id);
  return {
    guns: [s.guns[0].id, s.guns[1].id], skins: [rec[0]?.skin ?? '', rec[1]?.skin ?? ''],
    parts: [rec[0]?.attachments.map(a => a.id) ?? [], rec[1]?.attachments.map(a => a.id) ?? []],
    worn, ...(s.bot ? { bot: 1 as const } : {}), ...(heads.length ? { heads } : {}), ...(s.pets?.on ? { pet: s.pets.on } : {}), ...(s.risen && s.look ? { zombie: s.look } : {}),
  };
}

export function applyLook(w: World, s: Soldier, l: Look): void {
  let uid = 1;
  s.inv.items = new Map(); s.inv.bag = []; s.inv.equip = {};
  s.bot = !!l.bot;
  s.pets = l.pet && { ...noPets(), on: l.pet };
  s.look = l.zombie && cleanLook(l.zombie);
  const guns: ItemView[] = l.guns.map((id, k) => [0, id, 1, `${s.id}/${k}`]);
  learnGuns(w, { [`${s.id}/0`]: l.parts[0], [`${s.id}/1`]: l.parts[1] }, guns);
  l.guns.forEach((id, k) => {
    s.guns[k].id = id; s.guns[k].serial = `${s.id}/${k}`;
    const rec = gunRecord(w.armory, s.guns[k].serial);
    if (rec) { rec.weapon = id; rec.skin = l.skins[k] || undefined; }
  });
  for (const [slot, id] of Object.entries(l.worn)) { s.inv.items.set(uid, { uid, id, qty: 1 }); s.inv.equip[slot as EquipSlot] = uid++; }
  for (const head of l.heads ?? []) { s.inv.items.set(uid, { uid, id: 'bounty_sack', qty: 1, head }); uid++; }
}

// ── What lies about ('ground': loot near you, your own dropped bag wherever it is, crates already searched) ──

/** A little past the edge of the screen. */
export const GROUND_RANGE = 22 * TILE;

export interface GroundMsg {
  /** [id, x, y, items, gone at, whose bag]. */
  piles: [number, number, number, ItemView[], number, string?][];
  parts: Record<string, string[]>;
  /** Skins on the guns lying there, by serial. */
  skins?: Record<string, string>;
  /** Whose bags they are, for owners who have left. */
  names?: Record<string, string>;
  /** Empty crates: [tile, full again at]. */
  crates: [number, number][];
}

/** `seen` remembers what this player has laid eyes on: it stays on their ground until it is gone or far behind. */
export function groundFor(w: World, me: Soldier, names?: ReadonlyMap<string, string>, seen = new Set<number>()): GroundMsg {
  const near = (x: number, y: number) => Math.hypot(x - me.x, y - me.y) <= GROUND_RANGE;
  const parts: GroundMsg['parts'] = {}, skins: Record<string, string> = {}, n = w.map.size;
  for (const id of seen) if (!w.loot.piles.some(p => p.id === id && near(p.x, p.y))) seen.delete(id);
  const known = (p: World['loot']['piles'][number]) => {
    if (p.of === me.id || seen.has(p.id)) return true;
    if (!near(p.x, p.y) || (Math.hypot(p.x - me.x, p.y - me.y) > LOOT_REACH && !canSee(w, me, p.x, p.y))) return false;
    seen.add(p.id);
    return true;
  };
  const piles = w.loot.piles.filter(known).map((p): GroundMsg['piles'][number] => {
    gunParts(w, p.items, parts);
    gunPaint(w, p.items, skins);
    const v: [number, number, number, ItemView[], number] = [p.id, round(p.x), round(p.y), p.items.map(itemView), round(Math.min(p.until, w.time + 1e6))];
    return p.of ? [...v, p.of] : v;
  });
  const crates = [...w.loot.crates].filter(([i, at]) => at > w.time && near((i % n + 0.5) * TILE, (Math.floor(i / n) + 0.5) * TILE)).map(([i, at]): [number, number] => [i, round(at)]);
  const gone = piles.flatMap(p => (p[5] && !w.soldiers.has(p[5]) && names?.has(p[5]) ? [[p[5], names.get(p[5])!]] : []));
  return { piles, parts, crates, ...(Object.keys(skins).length ? { skins } : {}), ...(gone.length ? { names: Object.fromEntries(gone) } : {}) };
}

export function applyGround(w: World, m: GroundMsg): void {
  learnGuns(w, m.parts, m.piles.flatMap(p => p[3]));
  learnPaint(w, Object.keys(m.parts).map(serial => ({ serial })), m.skins);
  w.loot.piles = m.piles.map(([id, x, y, items, until, of]) => ({ id, x, y, items: items.map(itemFrom), until, ...(of ? { of } : {}) }));
  w.loot.crates = new Map(m.crates);
  w.loot.rev++;
}

// ── Prices on heads ('board': public by nature, sums worked out for you) ──

/** `w.told`: the server's last word, kept in the browser's world. */
export interface Told { at: number; wanted: Wanted[]; onMe: PriceLine[] }
export interface BoardMsg extends Told {
  heads: Head[];
  bodies: HeadOnBody[];
  /** You are Most Wanted. */
  hot: boolean;
}

export function boardFor(w: World, me: Soldier): BoardMsg {
  const b = w.bounties;
  return { at: w.time, wanted: wantedList(w, me), onMe: linesOn(w, me), heads: [...b.heads.values()], bodies: b.bodies.map(q => ({ ...q, x: round(q.x), y: round(q.y) })), hot: !!b.marks.get(me.id)?.gun };
}

/** The same board a moment later has the same key: times count from when things happened. */
export const boardKey = (m: BoardMsg): string => JSON.stringify([
  m.wanted.map(p => ({ ...p, body: p.body && [p.body.x, p.body.y], seen: p.seen && [p.seen.x, p.seen.y, round(m.at - p.seen.ago)] })), m.onMe, m.heads.map(h => [h.id, h.lines]), m.bodies, m.hot]);

export function applyBoard(w: World, meId: string, m: BoardMsg): void {
  w.told = { at: m.at, wanted: m.wanted, onMe: m.onMe };
  w.bounties.heads = new Map(m.heads.map(h => [h.id, h]));
  w.bounties.bodies = m.bodies;
  w.bounties.marks = m.hot ? new Map([[meId, { x: 0, y: 0, at: m.at, head: false, gun: true }]]) : new Map();
}

// ── The supply drop ('supply': the same for everyone) ──

export interface SupplyMsg {
  /** [x, y, lands, until, 1 = on the ground]. */
  drop: [number, number, number, number, 0 | 1] | null;
  /** Who carries the last one off, and where they are: shown to everyone (sim/supply.ts). */
  mark: [string, number, number, number] | null;
}

export function supplyNow(w: World): SupplyMsg {
  const { drop: d, mark: m } = w.supply, s = m && w.soldiers.get(m.id);
  return {
    drop: d && [round(d.x), round(d.y), d.lands, d.until, d.solid ? 1 : 0],
    mark: m && s ? [m.id, m.until, round(s.x), round(s.y)] : null,
  };
}

export function applySupply(w: World, meId: string, m: SupplyMsg): void {
  const was = w.supply.drop;
  // The same crate stays the same object: the plane and its sound go by it.
  const now: SupplyDrop | null = !m.drop ? null : was?.lands === m.drop[2] ? was : { x: m.drop[0], y: m.drop[1], lands: m.drop[2], until: m.drop[3], solid: null, hunters: [] };
  if (was?.solid && was !== now) attachCover(w.map, (w.map.cover ?? []).filter(c => c !== was.solid));
  if (now && m.drop![4] && !now.solid) {
    now.solid = { x: now.x, y: now.y, r: SUPPLY.radius, h: SUPPLY.height };
    attachCover(w.map, [...(w.map.cover ?? []), now.solid]);
  }
  w.supply.drop = now;
  w.supply.mark = m.mark && { id: m.mark[0], until: m.mark[1], hunters: [] };
  const s = m.mark && m.mark[0] !== meId ? w.soldiers.get(m.mark[0]) : undefined;
  if (s && !s.alive) { s.x = m.mark![2]; s.y = m.mark![3]; } // out of sight: the last report
}

// ── The eight points ('points': the same for everyone, flags are seen from afar) ──

/** Each point: [who holds it, their name, banner, how far up in twentieths, who is raising theirs, 1 = halted]; 0 = a bare pole. */
export type PointsMsg = (0 | [string | null, string, string, number, string | null, 0 | 1])[];

export const pointsNow = (w: World): PointsMsg => w.territory.holds.map(h => (h.by || h.up ? [h.by, h.name, h.banner, round(h.up * 20), h.rising, h.halted ? 1 : 0] : 0));

export function applyPoints(w: World, m: PointsMsg): void {
  const bare = createTerritory(w.time).holds;
  w.territory.holds = bare.map((h, i) => { const p = m[i]; return p ? { ...h, by: p[0], name: p[1], banner: p[2], up: p[3] / 20, rising: p[4], halted: p[5] === 1 } : h; });
}

// ── The Zombie King ('king': the same for everyone, and only roughly where he is; seen, he is in the snapshot) ──

/** [x, y, stands up at, gone at]. */
export type KingMsg = [number, number, number, number] | null;

export function kingNow(w: World): KingMsg {
  const k = w.king.king;
  return k && [k.mark.x, k.mark.y, k.rises, k.until];
}

export function applyKing(w: World, m: KingMsg): void {
  w.king.king = m && newKing({ x: m[0], y: m[1] }, m[2], m[3]);
}

// ── The zone battle ('battle': the parts that changed, like your own soldier in the snapshots) ──

/**
 * A whole answer would be several kilobytes twice a second once both sides have built. Which way a gun looks changes
 * with every shot and is no news by itself: the browser turns it by the 'fired' events.
 */
export interface BattleMsg extends Partial<Omit<BattleView, 'zones' | 'buildings'>> {
  /** The first one after joining: forget what you had. */
  all?: 1;
  zones?: Hold[];
  put?: Building[];
  gone?: number[];
  /** Who fights for whom, the unseen and the fallen too. */
  sides?: Partial<Record<Side, string[]>>;
}

/** `told`: what this player knows by part, kept by the room; empty for somebody new. Null when nothing changed. */
export function battleNews(w: World, id: string, told: Map<string, string>): BattleMsg | null {
  const { zones, buildings, ...rest } = battleView(w, id)!, msg: BattleMsg = told.size ? {} : { all: 1 };
  const isNew = (part: string, v: unknown) => { const said = JSON.stringify(v); if (told.get(part) === said) return false; told.set(part, said); return true; };
  if (rest.phase !== 'over') { told.delete('win'); told.delete('board'); }
  Object.assign(msg, Object.fromEntries(Object.entries(rest).filter(([part, v]) => isNew(part, v))));
  const ids = [...w.soldiers.keys()], of = (side: string) => ids.filter(q => sideIn(w, q) === side), sides = { humans: of('humans'), hive: of('hive'), robots: of('robots') };
  if (isNew('sides', sides)) msg.sides = sides;
  const held = zones.filter(z => isNew(`zone:${z.id}`, z)), put = buildings.filter(b => isNew(`built:${b.id}`, { ...b, rot: 0 }));
  const stand = new Set(buildings.map(b => `built:${b.id}`)), gone = [...told.keys()].filter(k => k.startsWith('built:') && !stand.has(k));
  for (const k of gone) told.delete(k);
  if (held.length) msg.zones = held;
  if (put.length) msg.put = put;
  if (gone.length) msg.gone = gone.map(k => Number(k.slice('built:'.length)));
  return Object.keys(msg).length ? msg : null;
}

export function applyBattle(w: World, meId: string, m: BattleMsg): void {
  const b = w.battle;
  if (!b) return;
  const { all, zones, put = [], gone = [], sides, ...rest } = m;
  if (zones) b.zones = b.zones.map(z => zones.find(q => q.id === z.id) ?? z);
  const had = new Map((all ? [] : b.buildings.list).map(q => [q.id, q])), list = new Map(had);
  for (const id of gone) list.delete(id);
  for (const q of put) list.set(q.id, q);
  b.buildings.list = [...list.values()];
  // Only when something went up or came down: every shot at one is a new health, and the ground is indexed anew. A new battle counts from 1 again.
  if (all || gone.length || put.some(q => { const was = had.get(q.id); return was?.x !== q.x || was.y !== q.y; })) solids(w, b.buildings);
  if (sides) b.side = new Map(SIDES.flatMap(side => (sides[side] ?? []).map(id => [id, side] as const)));
  const told: BattleView = { ...(all ? {} : b.told), ...rest, zones: b.zones, buildings: b.buildings.list } as BattleView;
  if (told.phase !== 'over') { delete told.win; delete told.board; }
  b.told = told;
  b.phase = told.phase; b.until = told.until;
  b.side.set(meId, told.side);
  b.boost.set(meId, told.boost); // your full health goes by it
}

// ── Footprints in the ash ('tracks': each one once, when it is first in your sight; never whose it is) ──

/** [id, x, y, way it points, when it was pressed, 1 = left foot]. */
export type TracksMsg = [number, number, number, number, number, 0 | 1][];

export function tracksInSight(w: World, me: Soldier, told: Set<number>): TracksMsg {
  const { tracks } = w.weather, out: TracksMsg = [];
  if (!tracks.length) { told.clear(); return out; }
  for (const id of told) if (id < tracks[0].id) told.delete(id);
  for (const t of tracks) {
    if (told.has(t.id) || Math.hypot(t.x - me.x, t.y - me.y) > VISION_RANGE * 2 || !canSee(w, me, t.x, t.y, 0.1)) continue;
    told.add(t.id);
    out.push([t.id, round(t.x), round(t.y), Math.round(t.a * 100) / 100, Math.round(t.at * 10) / 10, t.left ? 1 : 0]);
  }
  return out;
}

export function applyTracks(w: World, m: TracksMsg): void {
  const fresh = m.map(([id, x, y, a, at, left]) => ({ id, x, y, a, at, left: left === 1 }));
  const have = new Set(w.weather.tracks.map(t => t.id));
  w.weather.tracks = [...w.weather.tracks, ...fresh.filter(t => !have.has(t.id))].filter(t => w.time - t.at < WEATHER.trackS).sort((a, b) => a.at - b.at);
}

// ── Your own story ('news': your ledger rows as they happen; 'record': the Locker's totals, when it asks) ──

/** The rows a player's screen speaks about: what they gained, killed and died of (client/game.ts readLedger). */
const NEWS: ReadonlySet<LedgerKind> = new Set<LedgerKind>(['pickup', 'bank', 'kill', 'zombieKill', 'search', 'death']);
export const isNews = (r: LedgerEntry): boolean => NEWS.has(r.kind);

export interface RecordMsg { stats: SoldierStats; guns: GunRecord[]; names: Record<string, string> }

export function recordOf(w: World, s: Soldier, names: ReadonlyMap<string, string>): RecordMsg {
  const stats = statsOf(w.ledger, s.id);
  const guns = s.guns.map(g => gunRecord(w.armory, g.serial)).filter(g => g !== undefined).map(g => ({ ...g, lastPaid: {} }));
  const ids = [stats.killsByVictim, stats.deathsByKiller, ...guns.map(g => g.victims)].flatMap(r => Object.keys(r)).concat(guns.flatMap(g => g.owners.flatMap(o => o.fromOwner ?? [])));
  return { stats, guns, names: Object.fromEntries(ids.filter(id => names.has(id)).map(id => [id, names.get(id)!])) };
}

export function applyRecord(w: World, s: Soldier, m: RecordMsg): void {
  w.ledger.stats.set(s.id, m.stats);
  for (const g of m.guns) w.armory.guns.set(g.serial, g);
}

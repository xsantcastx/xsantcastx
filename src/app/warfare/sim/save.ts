/**
 * save.ts — one soldier written down and brought back: the banked Scrap, everything carried, worn and held,
 * the guns' own records (kills, lineage, attachments) and the lifetime totals.
 *
 * The browser front (no server) keeps this on the device, so leaving the page never costs a player anything:
 * you come back in Haven with what you had. Reading is defensive: a save from an older catalogue drops only the
 * items that no longer exist, and a broken one is refused whole, leaving the fresh soldier as they were.
 * Pure TypeScript, no DOM.
 */
import { openStake, type PitDay, readPitDay } from './arena';
import { handsToBag, refreshGear } from './bag';
import { headsAmong, type Head, heldByPayer, payerGone, POSTER_MAX, type PriceLine, putUp, unclaimed } from './bounty';
import { readBasePay } from './basepay';
import { type Daily, dayOf, readDaily } from './challenges';
import { readDays } from './fame';
import { GUN_TIERS, type GunRecord, gunRecord } from './guns';
import { blockFree, findSpot, type ItemInst, mergeStacks, type Placed, slotAccepts } from './inventory';
import { EQUIP_SLOTS, type EquipSlot, itemDef } from './items';
import { emptyStats, type SoldierStats } from './ledger';
import { sizer, spill } from './loot';
import { WEAPONS, type WeaponId } from './rules';
import { type BoxItem, EXCHANGE, type Goods, type Offer, tradeable, tradeOf, type TradeSave } from './exchange';
import { type PetBook, readPets } from './pets';
import { readSkills, type SkillBook, wiped } from './skills';
import { raidSelf } from './raid';
import { readSeason, type SeasonBook } from './season';
import { loadStash, saveStash, type StashSave } from './stash';
import { readSkins, type SkinBook, wearSkins } from './skins';
import { type BannerState, readBanner } from './territory';
import type { GunState, Soldier, World } from './world';

export const SAVE_VERSION = 1;

export interface SoldierSave {
  v: number;
  scrap: number;
  pity: number;
  skins?: SkinBook;
  items: ItemInst[];
  bag: Placed[];
  equip: Partial<Record<EquipSlot, number>>;
  guns: [GunState, GunState];
  active: 0 | 1;
  /** Experience and skills (sim/skills.ts). */
  skills?: SkillBook;
  /** How far their creature is charged, 0 to 1 (sim/forms.ts): coming back is no way to fill it. */
  charge?: number;
  records: GunRecord[];
  stats: SoldierStats;
  bounties?: BountySave;
  daily?: Daily;
  banner?: BannerState;
  days?: number[];
  pets?: PetBook;
  trade?: TradeSave;
  pitDay?: PitDay;
  basePay?: number;
  season?: SeasonBook;
  stash?: StashSave;
}

/** What stays up while you are away: what you paid to have others hunted, what others paid for you, and the heads in your bag. */
export interface BountySave { mine: { target: string; pay: number }[]; onMe: PriceLine[]; heads: Head[] }

/** What outlives a death: banked Scrap, gun skins and the kills to buy them, the luck counter, the totals, today's challenges, the banner, the days won and the stash. Written while dead, so closing the page never undoes one. */
export interface FallenSave { v: number; dead: true; scrap: number; pity: number; skins?: SkinBook; skills?: SkillBook; charge?: number; stats: SoldierStats; bounties?: BountySave; daily?: Daily; banner?: BannerState; days?: number[]; pets?: PetBook; trade?: TradeSave; pitDay?: PitDay; basePay?: number; season?: SeasonBook; stash?: StashSave }

/** Everything, while alive; only what outlives a death otherwise. */
export function saveSoldier(w: World, now: Soldier): SoldierSave | FallenSave {
  // Between raids, or with the free kit on one: what is theirs (sim/raid.ts).
  // In the Arena's pit: what is theirs, not what they were lent. A bet they could still take back is theirs too.
  const s: Soldier = { ...now, ...(now.pit ? { ...now.pit, alive: true } : {}), ...raidSelf(now), scrap: (now.scrap ?? 0) + openStake(w, now.id) };
  if (!s.alive || s.risen) return { v: SAVE_VERSION, dead: true, scrap: s.scrap ?? 0, pity: s.pity ?? 0, skins: s.skins ?? {}, skills: wiped(s.skills), stats: w.ledger.stats.get(s.id) ?? emptyStats(), bounties: saveBounties(w, s, []), daily: s.daily, banner: s.banner, days: s.days, pets: s.pets, trade: tradeOf(w, s), pitDay: s.pitDay, basePay: s.basePay, season: s.season, stash: saveStash(w, s) };
  handsToBag(w, s); // the rounds in the magazine
  const items = [...s.inv.items.values()];
  const serials = new Set([...items.map(i => i.serial), ...s.guns.map(g => g.serial)]);
  return {
    v: SAVE_VERSION, scrap: s.scrap ?? 0, pity: s.pity ?? 0, skins: s.skins ?? {}, items, bag: s.inv.bag, equip: s.inv.equip, guns: s.guns, active: s.active, skills: s.skills, charge: s.beast?.charge,
    records: [...w.armory.guns.values()].filter(g => serials.has(g.serial)), stats: w.ledger.stats.get(s.id) ?? emptyStats(), bounties: saveBounties(w, s, items), daily: s.daily, banner: s.banner, days: s.days, pets: s.pets, trade: tradeOf(w, s), pitDay: s.pitDay, basePay: s.basePay, season: s.season, stash: saveStash(w, s),
  };
}

function saveBounties(w: World, s: Soldier, items: readonly ItemInst[]): BountySave {
  const heads = headsAmong(w, items);
  // Every poster is written down once: with the player who paid while it hangs on the board, or on a head that no player
  // carries; with the player who carries the head otherwise; and with its target only when whoever paid is not here.
  const mine = new Map<string, number>();
  const add = (target: string, lines: readonly PriceLine[]) => { for (const l of lines) if (l.by === s.id) mine.set(target, (mine.get(target) ?? 0) + l.pay); };
  for (const [target, lines] of w.bounties.posted) add(target, lines);
  for (const h of unclaimed(w)) add(h.target, h.lines);
  const orphans = unclaimed(w).filter(h => h.target === s.id).flatMap(h => h.lines.filter(l => payerGone(w, l)));
  return { mine: [...mine].map(([target, pay]) => ({ target, pay })), onMe: [...(w.bounties.posted.get(s.id) ?? []).filter(l => !heldByPayer(w, l)), ...orphans], heads };
}

const line = (l: PriceLine): PriceLine | null => {
  const pay = Math.min(POSTER_MAX, count(l?.pay));
  if (!pay || !['judge', 'soldier', 'streak', 'gun'].includes(l.from)) return null;
  return { from: l.from, pay, ...(typeof l.by === 'string' ? { by: l.by, byName: String(l.byName ?? '?').slice(0, 24) } : {}) };
};

/** The heads come first, so the items can point at them. Returns old head id → new. */
function loadHeads(w: World, m: BountySave | undefined): Map<number, number> {
  const ids = new Map<number, number>();
  for (const h of Array.isArray(m?.heads) ? m.heads : []) {
    const name = h && (w.soldiers.get(h.target)?.name ?? h.name), lines = Array.isArray(h?.lines) ? h.lines.map(line).filter(l => l !== null) : [];
    if (typeof h?.target !== 'string' || typeof name !== 'string' || !lines.length) continue;
    const id = w.bounties.nextHead++;
    w.bounties.heads.set(id, { id, target: h.target, name: name.slice(0, 24), lines });
    ids.set(h.id, id);
  }
  return ids;
}

const count = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);

/** Put a save (parsed JSON, untrusted) onto a freshly spawned soldier. False, and nothing changed, when it is unusable. */
export function loadSoldier(w: World, s: Soldier, raw: unknown): boolean {
  const { inv, guns, active, scrap, pity, skins, skills, beast, daily, banner, days, pets, pitDay, basePay, season, stash } = s, kit = guns.map(g => gunRecord(w.armory, g.serial));
  const was = { inv: { ...inv }, guns, active, scrap, pity, skins, skills, beast, daily, banner, days, pets, pitDay, basePay, season, stash }, stats = w.ledger.stats.get(s.id);
  try { return load(w, s, raw); } catch (err) {
    // A damaged save must never lock its owner out: they start again with the fresh kit.
    console.warn('[warfare] this save could not be read', err);
    Object.assign(s, was);
    for (const g of kit) if (g) w.armory.guns.set(g.serial, g);
    if (stats) w.ledger.stats.set(s.id, stats); else w.ledger.stats.delete(s.id);
    refreshGear(s);
    return false;
  }
}

/** A gun's record as saved (untrusted): whole numbers, lists that are lists, parts that exist and at least one owner. */
export function cleanGun(g: GunRecord, now: number, owner: { id: string; name: string }): GunRecord {
  const obj = <T>(v: T): T => (v && typeof v === 'object' && !Array.isArray(v) ? v : {} as T), rows = <T>(v: T[]): T[] => (Array.isArray(v) ? v.filter(x => x && typeof x === 'object') : []);
  return {
    ...g, kp: count(g.kp), tier: Math.min(GUN_TIERS.length - 1, count(g.tier)), shots: count(g.shots), hits: count(g.hits), damage: count(g.damage), longestKill: count(g.longestKill),
    kills: obj(g.kills), victims: obj(g.victims), lastPaid: obj(g.lastPaid), trophies: rows(g.trophies),
    attachments: rows(g.attachments).filter(a => itemDef(a.id)?.attachment),
    owners: rows(g.owners).length ? rows(g.owners) : [{ id: owner.id, name: owner.name, from: now, to: null, kills: 0, kp: 0, how: 'found' }],
  };
}

const isGun = (g: GunRecord | undefined): g is GunRecord => !!g && !!WEAPONS[g.weapon] && typeof g.serial === 'string';

/** Something on or from the Exchange (untrusted), or null when it is nothing we know. */
function readGoods(w: World, s: Soldier, g: Goods | undefined): Goods | null {
  if (!g || typeof g.id !== 'string' || !tradeable(g.id)) return null;
  const weapon = itemDef(g.id)?.gun?.weapon;
  if (!weapon) return { id: g.id };
  return isGun(g.gun) && g.gun.weapon === weapon ? { id: g.id, gun: cleanGun(g.gun, w.time, s), ammo: Math.min(count(g.ammo), 999) } : { id: g.id, ammo: Math.min(count(g.ammo), 999) };
}

/** Their offers and their box go back on this front's own book. A shared book keeps its own, so there is nothing to read. */
function readTrade(w: World, s: Soldier, m: TradeSave | undefined): void {
  const x = w.exchange;
  if (x.shared || !m || typeof m !== 'object') return;
  x.offers = x.offers.filter(o => o.by !== s.id);
  x.box = x.box.filter(b => b.to !== s.id);
  for (const o of (Array.isArray(m.offers) ? m.offers : []) as (Offer | null)[]) {
    const goods = readGoods(w, s, o?.goods), price = count(o?.price);
    if (goods && price && (o!.side === 'sell' || o!.side === 'buy')) x.offers.push({ n: x.next++, side: o!.side, by: s.id, name: s.name, goods: o!.side === 'buy' ? { id: goods.id } : goods, price, at: Math.min(w.time, count(o!.at)) });
  }
  for (const b of (Array.isArray(m.box) ? m.box : []) as (BoxItem | null)[]) {
    const goods = readGoods(w, s, b?.goods), scrap = count(b?.scrap);
    if (b && typeof b.id === 'string' && tradeable(b.id) && ['sold', 'bought', 'back'].includes(b.why) && (goods || scrap)) x.box.push({ n: x.next++, to: s.id, why: b.why, id: b.id, price: count(b.price), ...(scrap ? { scrap } : {}), ...(goods ? { goods } : {}) });
  }
  x.purse = Math.min(EXCHANGE.bots.most, count(m.purse));
}

const recordsIn = (m: SoldierSave): Map<string, GunRecord> => new Map(m.records.filter(g => g && WEAPONS[g.weapon] && typeof g.serial === 'string' && Array.isArray(g.owners) && Array.isArray(g.attachments)).map(g => [g.serial, g]));

/** A save (parsed JSON, untrusted) that `loadSoldier` takes. */
export function readableSave(raw: unknown): raw is SoldierSave | FallenSave {
  const m = raw as SoldierSave | FallenSave | null;
  if (!m || typeof m !== 'object' || m.v !== SAVE_VERSION) return false;
  if ('dead' in m && m.dead === true) return true;
  const a = m as SoldierSave;
  if (!Array.isArray(a.items) || !Array.isArray(a.bag) || !Array.isArray(a.records) || !Array.isArray(a.guns) || a.guns.length !== 2 || !a.equip || typeof a.equip !== 'object') return false;
  const records = recordsIn(a);
  return !a.guns.some((g, k) => !g || WEAPONS[g.id as WeaponId]?.slot !== k || !records.has(g.serial));
}

function load(w: World, s: Soldier, raw: unknown): boolean {
  const kept = raw as FallenSave | null;
  if (kept && kept.v === SAVE_VERSION && kept.dead === true) { keep(w, s, kept); return true; }
  if (!readableSave(raw)) return false;
  const m = raw as SoldierSave, records = recordsIn(m);

  // The world has already made guns with these serials (a new front counts from 1): the saved ones get new numbers.
  const serial = new Map<string, string>();
  for (const g of records.values()) {
    const next = `${g.serial.split('-')[0]}-${String(w.armory.nextSerial++).padStart(6, '0')}`;
    serial.set(g.serial, next);
    w.armory.guns.set(next, { ...cleanGun(g, w.time, s), serial: next, holder: s.id });
  }
  for (const g of s.guns) w.armory.guns.delete(g.serial); // the start kit handed out a moment ago

  const heads = loadHeads(w, m.bounties);
  const uid = new Map<number, number>();
  const inv = s.inv;
  inv.items = new Map(); inv.bag = []; inv.equip = {};
  const used = new Set<string>();
  for (const it of m.items) {
    const d = it && itemDef(it.id);
    if (d?.gun && it.serial) { if (used.has(it.serial)) continue; used.add(it.serial); } // one gun, one item
    if (!d || (d.gun && !serial.has(it.serial!)) || (d.id === 'bounty_sack' && !heads.has(it.head!))) continue;
    const n = w.loot.uids.n++;
    uid.set(it.uid, n);
    inv.items.set(n, { uid: n, id: it.id, qty: Math.max(1, Math.min(d.stack, count(it.qty))), ...(d.gun ? { serial: serial.get(it.serial!), ammo: count(it.ammo) } : {}), ...(d.id === 'bounty_sack' ? { head: heads.get(it.head!) } : {}) });
  }
  for (const slot of EQUIP_SLOTS) {
    const n = uid.get(m.equip[slot]!);
    if (n !== undefined && slotAccepts(slot, inv.items.get(n)!.id)) inv.equip[slot] = n;
  }
  const worn = new Set(Object.values(inv.equip));
  for (const p of m.bag) {
    const n = uid.get(p?.uid);
    if (n !== undefined && !worn.has(n) && !inv.bag.some(q => q.uid === n)) inv.bag.push({ uid: n, x: count(p.x), y: count(p.y), rot: p.rot === true });
  }
  // Stack sizes can grow between versions: boxes kept under the old size join up first.
  mergeStacks(inv);
  // Sizes can change between versions: lay the bag out again when anything overlaps, and keep what has no room at your feet.
  settle(w, s);
  s.guns = m.guns.map(g => ({ id: g.id, ammo: Math.min(count(g.ammo), 999), serial: serial.get(g.serial)! })) as [GunState, GunState];
  s.active = m.active === 1 ? 1 : 0;
  handsToBag(w, s);
  keep(w, s, m);
  s.armour = s.maxArmour;
  s.invRev = (s.invRev ?? 0) + 1;
  return true;
}

function keep(w: World, s: Soldier, m: { scrap: number; pity: number; skins?: SkinBook; skills?: SkillBook; charge?: number; growth?: unknown; stats: SoldierStats; bounties?: BountySave; daily?: Daily; banner?: BannerState; days?: number[]; pets?: PetBook; trade?: TradeSave; pitDay?: PitDay; basePay?: number; season?: SeasonBook; stash?: StashSave }): void {
  s.skills = readSkills(m.skills, m.growth); // `growth`: the ranks of one life, before 2026-12-24
  if (typeof m.charge === 'number' && m.charge >= 0 && m.charge <= 1) s.beast = { charge: m.charge };
  refreshGear(s);
  s.scrap = count(m.scrap);
  s.pity = count(m.pity);
  s.days = readDays(m.days, dayOf(w.time));
  s.pitDay = readPitDay(m.pitDay);
  s.basePay = readBasePay(w, m.basePay);
  s.season = readSeason(m.season);
  s.banner = readBanner(m.banner, s.days, s.season?.won);
  s.skins = readSkins(m.skins, s.days);
  wearSkins(w, s);
  s.daily = readDaily(w, m.daily);
  s.pets = readPets(m.pets);
  readTrade(w, s, m.trade);
  loadStash(w, s, m.stash, g => (isGun(g) ? cleanGun(g, w.time, s) : null));
  w.ledger.stats.set(s.id, { ...emptyStats(), ...(m.stats ?? {}) });
  const b = m.bounties;
  for (const p of Array.isArray(b?.mine) ? b.mine : []) {
    const pay = Math.min(POSTER_MAX, count(p?.pay));
    if (pay && typeof p.target === 'string' && p.target !== s.id) putUp(w, p.target, { from: 'soldier', pay, by: s.id, byName: s.name });
  }
  for (const l of Array.isArray(b?.onMe) ? b.onMe : []) { const ok = line(l); if (ok) putUp(w, s.id, ok); }
}

/** Re-place every bag item that no longer fits where the save had it; what fits nowhere is laid on the ground. */
function settle(w: World, s: Soldier): void {
  const size = sizer(w), want = s.inv.bag;
  s.inv.bag = [];
  const homeless: ItemInst[] = [];
  for (const p of want) {
    const it = s.inv.items.get(p.uid)!;
    const [a, b] = size(it), [cw, ch] = p.rot ? [b, a] : [a, b];
    const spot = blockFree(s.inv, size, p.x, p.y, cw, ch) ? p : findSpot(s.inv, size, it);
    if (spot) s.inv.bag.push(spot);
    else { s.inv.items.delete(it.uid); homeless.push(it); }
  }
  spill(w, s.x, s.y, homeless);
}

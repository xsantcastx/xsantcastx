/**
 * save.ts — one soldier written down and brought back: the banked Scrap, everything carried, worn and held,
 * the guns' own records (kills, lineage, attachments) and the lifetime totals.
 *
 * The browser front (no server) keeps this on the device, so leaving the page never costs a player anything:
 * you come back in Haven with what you had. Reading is defensive: a save from an older catalogue drops only the
 * items that no longer exist, and a broken one is refused whole, leaving the fresh soldier as they were.
 * Pure TypeScript, no DOM.
 */
import { handsToBag, refreshGear } from './bag';
import { headsAmong, type Head, POSTER_MAX, type PriceLine, putUp } from './bounty';
import { type Daily, readDaily } from './challenges';
import type { GunRecord } from './guns';
import { blockFree, findSpot, type ItemInst, type Placed, slotAccepts } from './inventory';
import { EQUIP_SLOTS, type EquipSlot, itemDef } from './items';
import { emptyStats, type SoldierStats } from './ledger';
import { sizer, spill } from './loot';
import { WEAPONS, type WeaponId } from './rules';
import { SKINS } from './skins';
import type { GunState, Soldier, World } from './world';

export const SAVE_VERSION = 1;

export interface SoldierSave {
  v: number;
  scrap: number;
  pity: number;
  skins?: string[];
  items: ItemInst[];
  bag: Placed[];
  equip: Partial<Record<EquipSlot, number>>;
  guns: [GunState, GunState];
  active: 0 | 1;
  records: GunRecord[];
  stats: SoldierStats;
  bounties?: BountySave;
  daily?: Daily;
}

/** What stays up while you are away: what you paid to have others hunted, what others paid for you, and the heads in your bag. */
export interface BountySave { mine: { target: string; pay: number }[]; onMe: PriceLine[]; heads: Head[] }

/** What outlives a death: banked Scrap, gun finishes, the luck counter, the totals and today's challenges. Written while dead, so closing the page never undoes one. */
export interface FallenSave { v: number; dead: true; scrap: number; pity: number; skins?: string[]; stats: SoldierStats; bounties?: BountySave; daily?: Daily }

/** Everything, while alive; only what outlives a death otherwise. */
export function saveSoldier(w: World, s: Soldier): SoldierSave | FallenSave {
  if (!s.alive || s.risen) return { v: SAVE_VERSION, dead: true, scrap: s.scrap ?? 0, pity: s.pity ?? 0, skins: s.skins ?? [], stats: w.ledger.stats.get(s.id) ?? emptyStats(), bounties: saveBounties(w, s, []), daily: s.daily };
  handsToBag(w, s); // the rounds in the magazine
  const items = [...s.inv.items.values()];
  const serials = new Set([...items.map(i => i.serial), ...s.guns.map(g => g.serial)]);
  return {
    v: SAVE_VERSION, scrap: s.scrap ?? 0, pity: s.pity ?? 0, skins: s.skins ?? [], items, bag: s.inv.bag, equip: s.inv.equip, guns: s.guns, active: s.active,
    records: [...w.armory.guns.values()].filter(g => serials.has(g.serial)), stats: w.ledger.stats.get(s.id) ?? emptyStats(), bounties: saveBounties(w, s, items), daily: s.daily,
  };
}

function saveBounties(w: World, s: Soldier, items: readonly ItemInst[]): BountySave {
  const heads = headsAmong(w, items);
  // A poster is out on the board, or on a head somebody else is carrying: either way it is still up when you come back.
  const mine = new Map<string, number>();
  const add = (target: string, lines: readonly PriceLine[]) => { for (const l of lines) if (l.by === s.id) mine.set(target, (mine.get(target) ?? 0) + l.pay); };
  for (const [target, lines] of w.bounties.posted) add(target, lines);
  for (const h of w.bounties.heads.values()) if (!heads.includes(h)) add(h.target, h.lines);
  return { mine: [...mine].map(([target, pay]) => ({ target, pay })), onMe: w.bounties.posted.get(s.id) ?? [], heads };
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
    const t = h && w.soldiers.get(h.target), lines = Array.isArray(h?.lines) ? h.lines.map(line).filter(l => l !== null) : [];
    if (!t || !lines.length) continue;
    const id = w.bounties.nextHead++;
    w.bounties.heads.set(id, { id, target: t.id, name: t.name, lines });
    ids.set(h.id, id);
  }
  return ids;
}

const count = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);

/** Put a save (parsed JSON, untrusted) onto a freshly spawned soldier. False, and nothing changed, when it is unusable. */
export function loadSoldier(w: World, s: Soldier, raw: unknown): boolean {
  const kept = raw as FallenSave | null;
  if (kept && kept.v === SAVE_VERSION && kept.dead === true) { keep(w, s, kept); return true; }
  const m = raw as SoldierSave | null;
  if (!m || typeof m !== 'object' || m.v !== SAVE_VERSION || !Array.isArray(m.items) || !Array.isArray(m.bag) || !Array.isArray(m.records)
    || !Array.isArray(m.guns) || m.guns.length !== 2 || !m.equip || typeof m.equip !== 'object') return false;
  const records = new Map(m.records.filter(g => g && WEAPONS[g.weapon] && typeof g.serial === 'string' && Array.isArray(g.owners) && Array.isArray(g.attachments)).map(g => [g.serial, g]));
  if (m.guns.some((g, k) => !g || WEAPONS[g.id as WeaponId]?.slot !== k || !records.has(g.serial))) return false;

  // The world has already made guns with these serials (a new front counts from 1): the saved ones get new numbers.
  const serial = new Map<string, string>();
  for (const g of records.values()) {
    const next = `${g.serial.split('-')[0]}-${String(w.armory.nextSerial++).padStart(6, '0')}`;
    serial.set(g.serial, next);
    w.armory.guns.set(next, { ...g, serial: next, holder: s.id });
  }
  for (const g of s.guns) w.armory.guns.delete(g.serial); // the start kit handed out a moment ago

  const heads = loadHeads(w, m.bounties);
  const uid = new Map<number, number>();
  const inv = s.inv;
  inv.items = new Map(); inv.bag = []; inv.equip = {};
  for (const it of m.items) {
    const d = it && itemDef(it.id);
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
    if (n !== undefined && !worn.has(n)) inv.bag.push({ uid: n, x: count(p.x), y: count(p.y), rot: p.rot === true });
  }
  // Sizes can change between versions: lay the bag out again when anything overlaps, and keep what has no room at your feet.
  settle(w, s);
  s.guns = m.guns.map(g => ({ id: g.id, ammo: Math.min(count(g.ammo), 999), serial: serial.get(g.serial)! })) as [GunState, GunState];
  s.active = m.active === 1 ? 1 : 0;
  handsToBag(w, s);
  refreshGear(s);
  s.armour = s.maxArmour;
  keep(w, s, m);
  s.invRev = (s.invRev ?? 0) + 1;
  return true;
}

function keep(w: World, s: Soldier, m: { scrap: number; pity: number; skins?: string[]; stats: SoldierStats; bounties?: BountySave; daily?: Daily }): void {
  s.scrap = count(m.scrap);
  s.pity = count(m.pity);
  s.skins = Array.isArray(m.skins) ? SKINS.filter(k => k.price && m.skins!.includes(k.id)).map(k => k.id) : [];
  s.daily = readDaily(w, m.daily);
  w.ledger.stats.set(s.id, { ...emptyStats(), ...(m.stats ?? {}) });
  const b = m.bounties;
  for (const p of Array.isArray(b?.mine) ? b.mine : []) {
    const pay = Math.min(POSTER_MAX, count(p?.pay));
    if (pay && w.soldiers.has(p.target) && p.target !== s.id) putUp(w, p.target, { from: 'soldier', pay, by: s.id, byName: s.name });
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

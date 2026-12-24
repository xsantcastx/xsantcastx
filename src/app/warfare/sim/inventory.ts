/**
 * inventory.ts — the soldier's bag: a grid of cells (10 wide, 4 rows plus whatever the backpack and belt
 * add) and the body slots (sim/items.ts EQUIP_SLOTS).
 *
 * Tetris-style placement as Escape from Tarkov and Diablo II do it: an item fills its w x h block,
 * may be turned on its side (R while dragging), new loot goes to the first free spot scanning rows
 * top-left first (then turned), and stackable items fill existing stacks before taking a new cell.
 * We looked at @motioneffector/inventory (MIT, no deps, same model) and kept its rules and API shape,
 * but not the package: it keys stacks by item type, so it cannot address one gun by its serial or
 * move one stack out of several, which the server needs for every drag.
 *
 * Nothing is ever deleted: whatever does not fit is handed back to the caller, which drops it on the
 * ground (sim/loot.ts). Pure TypeScript, no DOM: the server runs it too.
 */
import { type EquipSlot, type GearSlot, itemDef } from './items';

export const BAG_COLS = 10;
export const BAG_BASE_ROWS = 4;

export interface ItemInst {
  uid: number;
  id: string;
  qty: number;
  /** Guns only: the physical gun's serial (sim/guns.ts keeps its record and attachments). */
  serial?: string;
  /** Guns only: rounds in the magazine. */
  ammo?: number;
  /** Bounty sacks only: whose head is in it (sim/bounty.ts heads). */
  head?: number;
  /** On the ground only: who laid it there on purpose, so it does not jump back into their bag (sim/loot.ts). */
  leftBy?: string;
}

export interface Placed { uid: number; x: number; y: number; rot: boolean }

export interface Inventory {
  items: Map<number, ItemInst>;
  bag: Placed[];
  equip: Partial<Record<EquipSlot, number>>;
  /** Item ids are unique on the whole front (items move between bags and the ground), so one counter is shared. */
  uids: UidSource;
  /** A stash page's fixed height (sim/stash.ts). The bag has none: its rows come from what is worn. */
  rows?: number;
}

export interface UidSource { n: number }

/** Size of an item before turning (guns grow with attachments, so the caller supplies it). */
export type Sizer = (it: ItemInst) => [number, number];
export const defSize: Sizer = it => { const d = itemDef(it.id); return d ? [d.w, d.h] : [1, 1]; };

export const createInventory = (uids: UidSource = { n: 1 }): Inventory => ({ items: new Map(), bag: [], equip: {}, uids });

export function newItem(inv: Inventory, id: string, qty = 1, extra: Partial<ItemInst> = {}): ItemInst {
  const it: ItemInst = { uid: inv.uids.n++, id, qty, ...extra };
  inv.items.set(it.uid, it);
  return it;
}

/** Bag rows: 4, plus the backpack's and belt's (a stash page: its own). */
export function bagRows(inv: Inventory): number {
  if (inv.rows) return inv.rows;
  let rows = BAG_BASE_ROWS;
  for (const slot of ['back', 'belt'] as GearSlot[]) {
    const uid = inv.equip[slot];
    const it = uid !== undefined ? inv.items.get(uid) : undefined;
    rows += (it && itemDef(it.id)?.gear?.bagRows) || 0;
  }
  return rows;
}

const dims = (size: Sizer, it: ItemInst, rot: boolean): [number, number] => { const [w, h] = size(it); return rot ? [h, w] : [w, h]; };

/** Is the w x h block at (x, y) inside the bag and free of everything but `ignore`? */
export function blockFree(inv: Inventory, size: Sizer, x: number, y: number, w: number, h: number, ignore = -1, rows = bagRows(inv)): boolean {
  if (x < 0 || y < 0 || x + w > BAG_COLS || y + h > rows) return false;
  for (const p of inv.bag) {
    if (p.uid === ignore) continue;
    const [pw, ph] = dims(size, inv.items.get(p.uid)!, p.rot);
    if (x < p.x + pw && p.x < x + w && y < p.y + ph && p.y < y + h) return false;
  }
  return true;
}

/** First free spot, rows top-left first, then turned on its side. */
export function findSpot(inv: Inventory, size: Sizer, it: ItemInst): Placed | null {
  const rows = bagRows(inv);
  for (const rot of [false, true]) {
    const [w, h] = dims(size, it, rot);
    if (rot && w === h) continue;
    for (let y = 0; y + h <= rows; y++) for (let x = 0; x + w <= BAG_COLS; x++)
      if (blockFree(inv, size, x, y, w, h, -1, rows)) return { uid: it.uid, x, y, rot };
  }
  return null;
}

export const inBag = (inv: Inventory, uid: number): Placed | undefined => inv.bag.find(p => p.uid === uid);
export const slotOf = (inv: Inventory, uid: number): EquipSlot | undefined =>
  (Object.keys(inv.equip) as EquipSlot[]).find(s => inv.equip[s] === uid);
export const equipped = (inv: Inventory, slot: EquipSlot): ItemInst | undefined => {
  const uid = inv.equip[slot];
  return uid !== undefined ? inv.items.get(uid) : undefined;
};

/**
 * Put `qty` of item `id` in the bag: tops up existing stacks, then new stacks in free spots.
 * Returns what did not fit (the caller drops it; nothing is deleted).
 */
export function addToBag(inv: Inventory, size: Sizer, id: string, qty: number, extra: Partial<ItemInst> = {}): number {
  const def = itemDef(id);
  const cap = def?.stack ?? 1;
  if (cap > 1) for (const p of inv.bag) {
    const it = inv.items.get(p.uid)!;
    if (it.id !== id || it.qty >= cap) continue;
    const n = Math.min(qty, cap - it.qty);
    it.qty += n; qty -= n;
    if (!qty) return 0;
  }
  while (qty > 0) {
    const it = newItem(inv, id, Math.min(qty, cap), extra);
    const spot = findSpot(inv, size, it);
    if (!spot) { inv.items.delete(it.uid); return qty; }
    inv.bag.push(spot);
    qty -= it.qty;
  }
  return 0;
}

/** Put an existing item (a gun with its serial, a dragged stack) in the first free spot. */
export function placeInBag(inv: Inventory, size: Sizer, it: ItemInst): boolean {
  inv.items.set(it.uid, it);
  const spot = findSpot(inv, size, it);
  if (!spot) return false;
  inv.bag.push(spot);
  return true;
}

/** Take an item out of the bag or off the body (it stays in `items` until the caller deletes it). */
export function lift(inv: Inventory, uid: number): ItemInst | undefined {
  const it = inv.items.get(uid);
  if (!it) return undefined;
  inv.bag = inv.bag.filter(p => p.uid !== uid);
  const s = slotOf(inv, uid);
  if (s) delete inv.equip[s];
  return it;
}

/** Remove an item from this inventory for good (it moves to the ground or another bag). */
export function release(inv: Inventory, uid: number): ItemInst | undefined {
  const it = lift(inv, uid);
  inv.items.delete(uid);
  return it;
}

/** How many of an item the bag holds (ammo rounds, Scrap). */
export function count(inv: Inventory, id: string): number {
  let n = 0;
  for (const p of inv.bag) { const it = inv.items.get(p.uid)!; if (it.id === id) n += it.qty; }
  return n;
}

/** Spend up to `qty` of an item from the bag, smallest stacks first. Returns how many were spent. */
export function spend(inv: Inventory, id: string, qty: number): number {
  const stacks = inv.bag.map(p => inv.items.get(p.uid)!).filter(it => it.id === id).sort((a, b) => a.qty - b.qty);
  let spent = 0;
  for (const it of stacks) {
    const n = Math.min(qty - spent, it.qty);
    it.qty -= n; spent += n;
    if (!it.qty) release(inv, it.uid);
    if (spent === qty) break;
  }
  return spent;
}

/**
 * Drag an item in the bag to (x, y), turned or not. Dropping a stack on the same item tops that stack
 * up. Items on the body may be dragged into the bag too (unequip to a chosen cell).
 */
export function moveInBag(inv: Inventory, size: Sizer, uid: number, x: number, y: number, rot: boolean, canUnequip: (slot: EquipSlot) => boolean = () => true): boolean {
  const it = inv.items.get(uid);
  if (!it) return false;
  const [w, h] = dims(size, it, rot);
  // Onto a matching stack: merge what fits.
  const cap = itemDef(it.id)?.stack ?? 1;
  if (cap > 1) {
    const under = inv.bag.find(p => p.uid !== uid && p.x === x && p.y === y && inv.items.get(p.uid)!.id === it.id);
    if (under) {
      const dst = inv.items.get(under.uid)!;
      const n = Math.min(it.qty, cap - dst.qty);
      if (n <= 0) return false;
      dst.qty += n; it.qty -= n;
      if (!it.qty) release(inv, uid);
      return true;
    }
  }
  const slot = slotOf(inv, uid);
  if (slot && !canUnequip(slot)) return false;
  // Taking the backpack off shrinks the bag: check against the smaller bag.
  const rows = slot ? bagRows(inv) - (itemDef(it.id)?.gear?.bagRows ?? 0) : bagRows(inv);
  if (slot && !rowsEmptyFrom(inv, size, rows)) return false;
  if (!blockFree(inv, size, x, y, w, h, uid, rows)) return false;
  if (slot) delete inv.equip[slot];
  const p = inBag(inv, uid);
  if (p) { p.x = x; p.y = y; p.rot = rot; } else inv.bag.push({ uid, x, y, rot });
  return true;
}

/** Nothing sits in rows from `rows` down (so the bag may shrink to `rows`). */
export function rowsEmptyFrom(inv: Inventory, size: Sizer, rows: number): boolean {
  return inv.bag.every(p => p.y + dims(size, inv.items.get(p.uid)!, p.rot)[1] <= rows);
}

/** May this item go in that body slot? */
export function slotAccepts(slot: EquipSlot, id: string): boolean {
  const d = itemDef(id);
  if (!d?.slot) return false;
  if (slot === 'gun1' || slot === 'gun2') return d.slot === 'gun';
  if (slot === 'sidearm') return d.slot === 'sidearm';
  return d.slot === slot;
}

/**
 * Wear or hold an item from the bag. Whatever was in the slot goes back to the bag where the new item
 * was (or the first free spot). Fails, changing nothing, when there is no room for it.
 */
export function equip(inv: Inventory, size: Sizer, uid: number, slot: EquipSlot): boolean {
  const it = inv.items.get(uid);
  if (!it || !slotAccepts(slot, it.id) || inv.equip[slot] === uid) return false;
  const from = inBag(inv, uid);
  const fromSlot = slotOf(inv, uid);
  const old = equipped(inv, slot);
  // A hand is never left empty (the soldier would be handed a second copy of the gun): its gun only swaps with another.
  if ((fromSlot === 'gun1' || fromSlot === 'sidearm') && !(old && slotAccepts(fromSlot, old.id))) return false;
  const before = { bag: inv.bag.map(p => ({ ...p })), equip: { ...inv.equip } };
  inv.bag = inv.bag.filter(p => p.uid !== uid);
  if (fromSlot) delete inv.equip[fromSlot];
  delete inv.equip[slot];
  inv.equip[slot] = uid;
  if (old) {
    if (fromSlot && slotAccepts(fromSlot, old.id)) inv.equip[fromSlot] = old.uid; // swap two body slots (gun I/II)
    else {
      const [w, h] = size(old);
      const here = from && blockFree(inv, size, from.x, from.y, w, h) ? { uid: old.uid, x: from.x, y: from.y, rot: false } : findSpot(inv, size, old);
      if (!here) { inv.bag = before.bag; inv.equip = before.equip; return false; }
      inv.bag.push(here);
    }
  }
  if (!rowsEmptyFrom(inv, size, bagRows(inv))) { inv.bag = before.bag; inv.equip = before.equip; return false; }
  return true;
}

/** Every item this soldier carries, bag and body. */
export const allItems = (inv: Inventory): ItemInst[] => [...inv.items.values()];

/**
 * Pour part stacks of the same thing in the bag into each other (fullest first) and free the emptied
 * cells. Used when a save is read, so boxes kept under an older, smaller stack size join up.
 */
export function mergeStacks(inv: Inventory): void {
  const byId = new Map<string, ItemInst[]>();
  for (const p of inv.bag) {
    const it = inv.items.get(p.uid);
    const cap = it ? itemDef(it.id)?.stack ?? 1 : 1;
    if (!it || cap <= 1 || it.serial || it.head !== undefined) continue;
    (byId.get(it.id) ?? byId.set(it.id, []).get(it.id)!).push(it);
  }
  for (const stacks of byId.values()) {
    if (stacks.length < 2) continue;
    const cap = itemDef(stacks[0].id)!.stack;
    stacks.sort((a, b) => b.qty - a.qty);
    for (let i = 0, j = stacks.length - 1; i < j;) {
      const room = cap - stacks[i].qty;
      if (room <= 0) { i++; continue; }
      const n = Math.min(room, stacks[j].qty);
      stacks[i].qty += n; stacks[j].qty -= n;
      if (!stacks[j].qty) { release(inv, stacks[j].uid); j--; }
    }
  }
}

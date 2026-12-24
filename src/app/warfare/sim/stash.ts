/**
 * stash.ts — your stash in Haven: pages of grid where loot lies safe. What you carry is lost when you die; what you
 * put in here never is.
 *
 * The rules are Escape from Tarkov's (a grid beside your gear, ten wide, that you make bigger) on Diablo II's pages, so
 * nothing ever scrolls. A page is a plain Inventory with a fixed number of rows: placing, turning and stacking are the
 * Bag's own (sim/inventory.ts). An item is always in exactly one place: every move takes it out of one grid and puts it
 * in the other in the same step, and a move that does not fit changes nothing.
 * Pure TypeScript, no DOM: the server runs it too.
 */
import { readyThrowable } from './arms';
import { gunPaint, gunParts, itemFrom, itemView, learnGuns, learnPaint, refreshGear, wearIfBare } from './bag';
import { type GunRecord, gunRecord, serialFor } from './guns';
import {
  bagRows, blockFree, createInventory, equipped, findSpot, inBag, type Inventory, type ItemInst, moveInBag, type Placed, placeInBag, release, rowsEmptyFrom, slotOf,
} from './inventory';
import { ammoFor, type ItemDef, itemDef } from './items';
import { type Kit, kitNow, KITS, readKits, wearKit } from './kits';
import { record } from './ledger';
import { sizer, spill } from './loot';
import type { StashMsg } from './protocol';
import { canTrade } from './shop';
import type { Soldier, World } from './world';

export const STASH = {
  /** Five pages of 10 x 6 are Tarkov's standard stash (10 x 30); six rows are what a phone on its side shows at thumb size. */
  rows: 6,
  /** Two pages from the first minute: about four full bags, so nobody has to throw things out on their first evening. */
  free: 2,
  /** Scrap for the third, fourth and fifth page: one trip, a good evening, and the dearest thing in Haven. */
  prices: [250, 700, 1500],
} as const;
export const STASH_PAGES = STASH.free + STASH.prices.length;

export interface Stash { pages: Inventory[]; /** Saved kits (sim/kits.ts), null where none is saved; missing when the server knows of none. */ kits?: (Kit | null)[]; /** Rises on every change, so it is only drawn and sent then. */ rev: number }

export type StashOp =
  /** From the bag or the body into the stash: to a cell of a page, or wherever there is room, that page first. */
  | { op: 'stash'; uid: number; page: number; x?: number; y?: number; rot?: boolean }
  /** Out of the stash into the bag. */
  | { op: 'unstash'; uid: number; x?: number; y?: number; rot?: boolean }
  /** Within the stash, also to another page. */
  | { op: 'stashMove'; uid: number; page: number; x: number; y: number; rot: boolean }
  /** All the loot you do not need out there; tidy up; buy the next page. */
  | { op: 'stashAll' }
  | { op: 'stashSort' }
  | { op: 'stashPage' }
  /** Write down what you have on as kit `n`; put kit `n` on. */
  | { op: 'kitSave'; n: number }
  | { op: 'kitWear'; n: number };

const newPage = (w: World): Inventory => ({ ...createInventory(w.loot.uids), rows: STASH.rows });

export function stashOf(w: World, s: Soldier): Stash {
  return s.stash ??= { pages: Array.from({ length: STASH.free }, () => newPage(w)), kits: Array.from({ length: KITS }, () => null), rev: 1 };
}

/** What the next page costs, or null when you have them all. */
export const nextPagePrice = (pages: number): number | null => STASH.prices[pages - STASH.free] ?? null;

/** Heads belong to the Judge and Scrap to your account: neither can be hidden away. */
export const stashable = (id: string): boolean => { const d = itemDef(id); return !!d && d.kind !== 'valuable'; };

export function stashOp(w: World, s: Soldier, op: StashOp): boolean {
  if (s.bot || !canTrade(s)) return false;
  const st = stashOf(w, s);
  const ok = run(w, s, st, op);
  if (ok) st.rev++;
  return ok;
}

function run(w: World, s: Soldier, st: Stash, op: StashOp): boolean {
  switch (op.op) {
    case 'stash': return put(w, s, st, op);
    case 'unstash': return take(w, s, st, op);
    case 'stashMove': {
      const from = pageOf(st, op.uid), to = st.pages[op.page];
      return !!from && !!to && shift(from, to, w, op.uid, op.x, op.y, op.rot);
    }
    case 'stashAll': {
      let n = 0;
      for (const p of [...s.inv.bag]) if (isLoot(s, s.inv.items.get(p.uid)!) && put(w, s, st, { op: 'stash', uid: p.uid, page: 0 })) n++;
      return n > 0;
    }
    case 'stashSort': return sort(w, st);
    case 'kitSave': {
      if (!st.kits || !(op.n in st.kits)) return false;
      st.kits[op.n] = kitNow(w, s);
      return true;
    }
    case 'kitWear': {
      const kit = st.kits?.[op.n];
      if (!kit) return false;
      wearKit(w, s, st, kit);
      record(w.ledger, { t: w.time, kind: 'kit', actor: s.id, n: op.n + 1, x: s.x, y: s.y });
      return true;
    }
    case 'stashPage': {
      const price = nextPagePrice(st.pages.length);
      if (price === null || (s.scrap ?? 0) < price) return false;
      s.scrap = (s.scrap ?? 0) - price;
      st.pages.push(newPage(w));
      record(w.ledger, { t: w.time, kind: 'stashPage', actor: s.id, n: price, x: s.x, y: s.y });
      return true;
    }
  }
}

const pageOf = (st: Stash, uid: number): Inventory | undefined => st.pages.find(p => p.items.has(uid));

/** Fill stacks of the same thing first. Returns how many moved over. */
function topUp(to: readonly Inventory[], it: ItemInst): number {
  const cap = itemDef(it.id)?.stack ?? 1, before = it.qty;
  if (cap > 1) for (const inv of to) for (const p of inv.bag) {
    const have = inv.items.get(p.uid)!;
    if (have.id !== it.id || have.qty >= cap) continue;
    const n = Math.min(it.qty, cap - have.qty);
    have.qty += n; it.qty -= n;
    if (!it.qty) return before;
  }
  return before - it.qty;
}

/** Move one item to a cell of another grid (or the same one). False, with nothing changed, when it does not fit there. */
function shift(from: Inventory, to: Inventory, w: World, uid: number, x: number, y: number, rot: boolean): boolean {
  if (from === to) return moveInBag(to, sizer(w), uid, x, y, rot);
  const it = from.items.get(uid)!;
  to.items.set(uid, it);
  const ok = moveInBag(to, sizer(w), uid, x, y, rot);
  // It lies there now, or went into a stack (all of it or a part: the rest stays where it was).
  if (!inBag(to, uid)) to.items.delete(uid);
  if (ok && (inBag(to, uid) || !it.qty)) release(from, uid);
  return ok;
}

/** Into stacks, then the first free spot on these pages. False when none of it fits. */
function anywhere(from: Inventory, to: readonly Inventory[], w: World, uid: number): boolean {
  const it = from.items.get(uid)!, moved = topUp(to, it);
  if (!it.qty) { release(from, uid); return true; }
  for (const inv of to) {
    if (placeInBag(inv, sizer(w), it)) { release(from, uid); return true; }
    inv.items.delete(uid);
  }
  return moved > 0;
}

function put(w: World, s: Soldier, st: Stash, op: Extract<StashOp, { op: 'stash' }>): boolean {
  const it = s.inv.items.get(op.uid), page = st.pages[op.page];
  if (!it || !page || !stashable(it.id)) return false;
  const slot = slotOf(s.inv, op.uid);
  if (!slot && !inBag(s.inv, op.uid)) return false;
  // You always hold a gun, and a pack with something in its rows stays on.
  if (slot === 'gun1' || slot === 'sidearm') return false;
  const rows = slot ? itemDef(it.id)?.gear?.bagRows ?? 0 : 0;
  if (rows && !rowsEmptyFrom(s.inv, sizer(w), bagRows(s.inv) - rows)) return false;
  const had = it.qty;
  const ok = op.x !== undefined && op.y !== undefined ? shift(s.inv, page, w, op.uid, op.x, op.y, !!op.rot)
    : anywhere(s.inv, [page, ...st.pages.filter(p => p !== page)], w, op.uid);
  if (!ok) return false;
  if (slot) refreshGear(s);
  const left = s.inv.items.get(op.uid)?.qty ?? 0;
  record(w.ledger, { t: w.time, kind: 'stash', actor: s.id, name: it.id, n: had - left, serial: it.serial, x: s.x, y: s.y });
  return true;
}

function take(w: World, s: Soldier, st: Stash, op: Extract<StashOp, { op: 'unstash' }>): boolean {
  const from = pageOf(st, op.uid);
  if (!from) return false;
  const it = from.items.get(op.uid)!, had = it.qty, there = op.x !== undefined && op.y !== undefined;
  const ok = there ? shift(from, s.inv, w, op.uid, op.x!, op.y!, !!op.rot) : anywhere(from, [s.inv], w, op.uid);
  if (!ok) return false;
  const left = from.items.get(op.uid)?.qty ?? 0;
  record(w.ledger, { t: w.time, kind: 'unstash', actor: s.id, name: it.id, n: had - left, serial: it.serial, x: s.x, y: s.y });
  if (itemDef(it.id)?.throwable) readyThrowable(w, s);
  if (!there && s.inv.items.has(op.uid)) wearIfBare(w, s, op.uid); // a bare head takes the helmet, as with anything you pick up
  return true;
}

/** Something that came home by itself (sim/raid.ts): into the stash, else into the bag. Null, with what is left of it still in `it`, when neither has room. */
export function stow(w: World, s: Soldier, it: ItemInst): 'stash' | 'bag' | null {
  const st = stashOf(w, s), size = sizer(w);
  for (const [grids, name] of [[st.pages, 'stash'], [[s.inv], 'bag']] as const) {
    if (name === 'stash' && !stashable(it.id)) continue;
    if (topUp(grids, it)) st.rev++;
    if (!it.qty) return name;
    for (const inv of grids) {
      if (placeInBag(inv, size, it)) { st.rev++; return name; }
      inv.items.delete(it.uid);
    }
  }
  return null;
}

/** "Store loot" leaves you what the next trip needs: rounds for the guns you carry, medicine and what you throw. */
function isLoot(s: Soldier, it: ItemInst): boolean {
  const d = itemDef(it.id);
  if (!d || !stashable(it.id) || d.med || d.throwable) return false;
  if (!d.ammo) return true;
  return !(['gun1', 'gun2', 'sidearm'] as const).some(k => { const g = equipped(s.inv, k), wpn = g && itemDef(g.id)?.gun?.weapon; return !!wpn && ammoFor(wpn) === d.id; });
}

const ORDER: readonly ItemDef['kind'][] = ['gun', 'gear', 'melee', 'attachment', 'throwable', 'med', 'ammo', 'valuable'];

/** Stacks joined, then everything laid out again by kind, big things first. Changes nothing if it would not all fit. */
function sort(w: World, st: Stash): boolean {
  const size = sizer(w), area = (i: ItemInst) => { const [a, b] = size(i); return a * b; };
  const joined: ItemInst[] = [];
  for (const it of st.pages.flatMap(p => p.bag.map(q => p.items.get(q.uid)!))) {
    const mine = { ...it }, cap = itemDef(it.id)?.stack ?? 1;
    if (cap > 1) for (const have of joined) {
      if (have.id !== mine.id || have.qty >= cap) continue;
      const n = Math.min(mine.qty, cap - have.qty);
      have.qty += n; mine.qty -= n;
      if (!mine.qty) break;
    }
    if (mine.qty) joined.push(mine);
  }
  const kind = (i: ItemInst) => ORDER.indexOf(itemDef(i.id)!.kind);
  // By kind; if that wastes too much room to fit, simply the biggest first.
  for (const by of [(a: ItemInst, b: ItemInst) => kind(a) - kind(b) || area(b) - area(a) || a.id.localeCompare(b.id) || b.qty - a.qty, (a: ItemInst, b: ItemInst) => area(b) - area(a) || a.id.localeCompare(b.id)]) {
    const pages = st.pages.map(() => newPage(w));
    if (joined.sort(by).every(it => pages.some(p => { if (placeInBag(p, size, it)) return true; p.items.delete(it.uid); return false; }))) { st.pages = pages; return true; }
  }
  return false;
}

// ── Kept between visits (sim/save.ts), through death too ───────────────────

export interface StashSave { pages: Placed[][]; items: ItemInst[]; guns: GunRecord[]; kits?: (Kit | null)[] }

export function saveStash(w: World, s: Soldier): StashSave | undefined {
  if (!s.stash) return undefined;
  const items = s.stash.pages.flatMap(p => [...p.items.values()]);
  return { pages: s.stash.pages.map(p => p.bag), items, guns: items.map(i => i.serial && gunRecord(w.armory, i.serial)).filter(g => !!g) as GunRecord[], kits: s.stash.kits };
}

/** Put a saved stash (untrusted) back. `clean` reads one gun's record, or null when it is no gun we know. What has no room any more is laid at your feet. */
export function loadStash(w: World, s: Soldier, m: StashSave | undefined, clean: (g: GunRecord) => GunRecord | null): void {
  s.stash = undefined;
  if (!m || typeof m !== 'object' || !Array.isArray(m.pages) || !Array.isArray(m.items)) return;
  const st = stashOf(w, s), size = sizer(w), lost: ItemInst[] = [];
  st.kits = readKits(m.kits);
  while (st.pages.length < Math.min(STASH_PAGES, m.pages.length)) st.pages.push(newPage(w));
  const guns = new Map((Array.isArray(m.guns) ? m.guns : []).map(g => [g?.serial, g]));
  const at = new Map<number, { page: number; p: Placed }>();
  m.pages.forEach((list, page) => { if (Array.isArray(list)) for (const p of list) if (p && typeof p === 'object') at.set(p.uid, { page, p }); });
  const wait: ItemInst[] = [];
  for (const it of m.items) {
    const d = typeof it?.id === 'string' ? itemDef(it.id) : undefined;
    if (!d || !stashable(it.id)) continue;
    const mine: ItemInst = { uid: w.loot.uids.n++, id: it.id, qty: Math.max(1, Math.min(d.stack, whole(it.qty))) };
    if (d.gun) {
      const g = guns.get(it.serial ?? ''), ok = g && clean(g);
      if (!ok || ok.weapon !== d.gun.weapon) continue;
      guns.delete(it.serial!); // one gun, one item
      mine.serial = serialFor(ok.weapon, w.armory.nextSerial++);
      mine.ammo = Math.min(whole(it.ammo), 999);
      w.armory.guns.set(mine.serial, { ...ok, serial: mine.serial, holder: s.id });
    }
    const was = at.get(it.uid), page = was && st.pages[was.page], rot = was?.p.rot === true;
    const [a, b] = size(mine), [cw, ch] = rot ? [b, a] : [a, b];
    if (was && page && Number.isInteger(was.p.x) && Number.isInteger(was.p.y) && blockFree(page, size, was.p.x, was.p.y, cw, ch)) {
      page.items.set(mine.uid, mine);
      page.bag.push({ uid: mine.uid, x: was.p.x, y: was.p.y, rot });
    } else wait.push(mine);
  }
  for (const it of wait) {
    const page = st.pages.find(p => findSpot(p, size, it));
    if (page) placeInBag(page, size, it); else lost.push(it);
  }
  spill(w, s.x, s.y, lost);
}

const whole = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);

// ── On the wire: a message of its own ('stash'), so a shot fired never sends the whole stash again ──

export function stashState(w: World, s: Soldier): StashMsg {
  const { pages, kits } = stashOf(w, s), items = pages.flatMap(p => [...p.items.values()]);
  return { pages: pages.map(p => p.bag.map(q => [q.uid, q.x, q.y, q.rot ? 1 : 0])), items: items.map(itemView), atts: gunParts(w, items), paint: gunPaint(w, items), kits };
}

/** The client side. */
export function applyStash(w: World, s: Soldier, m: StashMsg): void {
  const items = new Map(m.items.map(v => [v[0], itemFrom(v)]));
  learnGuns(w, m.atts, m.items);
  learnPaint(w, items.values(), m.paint);
  s.stash = {
    rev: (s.stash?.rev ?? 0) + 1,
    kits: m.kits,
    pages: m.pages.map(list => ({ ...newPage(w), items: new Map(list.map(([uid]) => [uid, items.get(uid)!])), bag: list.map(([uid, x, y, rot]) => ({ uid, x, y, rot: rot === 1 })) })),
  };
}

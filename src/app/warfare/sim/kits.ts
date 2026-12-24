/**
 * kits.ts — saved kits: what you wear, your guns with their parts and your supplies, written down as a list, and put on
 * again from the stash in one click (Escape from Tarkov's equipment presets).
 *
 * A kit is only a list of names: it holds no items, so it can never copy one. Putting it on is a row of the moves you
 * could make by hand (sim/stash.ts and the Bag's own), so whatever fails on the way leaves each thing where it was.
 * Pure TypeScript, no DOM: the server runs it too.
 */
import { applyBagOp } from './bag';
import { readyThrowable } from './arms';
import { gunRecord } from './guns';
import { addToBag, equipped, inBag, type ItemInst, release, slotAccepts, slotOf } from './inventory';
import { ammoFor, type EquipSlot, EQUIP_SLOTS, itemDef } from './items';
import { record } from './ledger';
import { sizer } from './loot';
import type { Stash } from './stash';
import type { Soldier, World } from './world';

/** A cheap one, a good one and one for the night: three rows are also what a phone on its side shows without scrolling. */
export const KITS = 3;

export interface Kit {
  /** Item id by body slot. */
  wear: Partial<Record<EquipSlot, string>>;
  /** The parts on each gun. */
  parts: Partial<Record<EquipSlot, string[]>>;
  /** Rounds, medicine and grenades: how many of each. */
  bag: Record<string, number>;
}

/** Grenades in the hand are supplies: they are counted, not worn. */
const SLOTS = EQUIP_SLOTS.filter(k => k !== 'throwable');
const supply = (id: string): boolean => { const d = itemDef(id); return !!(d?.ammo || d?.med || d?.throwable); };
const MOST = 999;

const tally = (items: Iterable<ItemInst>): Map<string, number> => {
  const n = new Map<string, number>();
  for (const i of items) n.set(i.id, (n.get(i.id) ?? 0) + i.qty);
  return n;
};
const partsOf = (w: World, i: ItemInst): string[] => (i.serial && gunRecord(w.armory, i.serial)?.attachments.map(a => a.id)) || [];

/** What this soldier has on and with them now, as a kit. Loot in the bag is no part of it. */
export function kitNow(w: World, s: Soldier): Kit {
  const kit: Kit = { wear: {}, parts: {}, bag: {} };
  for (const slot of SLOTS) {
    const i = equipped(s.inv, slot);
    if (!i) continue;
    kit.wear[slot] = i.id;
    const parts = partsOf(w, i);
    if (parts.length) kit.parts[slot] = parts;
  }
  for (const [id, n] of tally(s.inv.items.values())) if (supply(id)) kit.bag[id] = Math.min(MOST, n);
  return kit;
}

export interface KitLine { id: string; qty: number; /** You have none, or too few. */ lack: boolean }

/** What a kit asks for, what of it you do not own, and whether you have on all the rest already. */
export function kitView(w: World, s: Soldier, st: Stash, kit: Kit): { lines: KitLine[]; on: boolean } {
  const mine = [...s.inv.items.values()], all = [...mine, ...st.pages.flatMap(p => [...p.items.values()])];
  const own = tally(all), carried = tally(mine), models = new Set(Object.values(kit.wear));
  const need = new Map<string, number>(), parts = new Map<string, number>();
  for (const slot of SLOTS) { const id = kit.wear[slot]; if (id) need.set(id, (need.get(id) ?? 0) + 1); }
  for (const [id, n] of Object.entries(kit.bag)) need.set(id, n);
  for (const id of Object.values(kit.parts).flat()) parts.set(id, (parts.get(id) ?? 0) + 1);
  for (const g of all) if (models.has(g.id)) for (const id of partsOf(w, g)) own.set(id, (own.get(id) ?? 0) + 1);
  const lines = [...need].map(([id, qty]) => ({ id, qty, lack: (own.get(id) ?? 0) < qty }));
  // A part shows only when it is missing: the picture of its gun stands for it otherwise.
  for (const [id, qty] of parts) if ((own.get(id) ?? 0) < qty) lines.push({ id, qty, lack: true });
  const on = SLOTS.every(k => { const id = kit.wear[k]; return id ? equipped(s.inv, k)?.id === id || (own.get(id) ?? 0) < need.get(id)! : !equipped(s.inv, k); })
    && Object.entries(kit.bag).every(([id, n]) => (carried.get(id) ?? 0) >= Math.min(n, own.get(id) ?? 0));
  return { lines, on };
}

/** Put a kit on: what you had on and in your bag goes into the stash, what the kit names comes out of it. */
export function wearKit(w: World, s: Soldier, st: Stash, kit: Kit): void {
  const stored = () => st.pages.flatMap(p => [...p.items.values()]);
  const away = (uid: number) => applyBagOp(w, s, { op: 'stash', uid, page: 0 });
  const taken = new Set<number>();
  const best = (slot: EquipSlot): ItemInst | undefined => {
    const id = kit.wear[slot], want = kit.parts[slot] ?? [], here = s.inv.equip[slot];
    // Of two guns of a model: the one with the kit's parts, then the one with the longer record (the one you named).
    const worth = (i: ItemInst) => partsOf(w, i).filter(a => want.includes(a)).length * 1e9 + ((i.serial && gunRecord(w.armory, i.serial)?.kp) || 0) + (i.uid === here ? 0.5 : 0);
    return [...s.inv.items.values(), ...stored()].filter(i => i.id === id && !taken.has(i.uid)).sort((a, b) => worth(b) - worth(a))[0];
  };

  const want = new Map(Object.entries(kit.bag));
  const have = tally(s.inv.items.values());
  // A gun you no longer own leaves you with the one in your hand: it keeps its rounds.
  for (const slot of ['gun1', 'sidearm'] as const) {
    const now = equipped(s.inv, slot), gun = now && itemDef(now.id)?.gun;
    if (gun && !best(slot)) { const a = ammoFor(gun.weapon); want.set(a, Math.max(want.get(a) ?? 0, have.get(a) ?? 0)); }
  }

  // 1. The bag is emptied, but for supplies that are right as they are. Another pack changes its size: then all of it.
  const repack = (['back', 'belt'] as const).some(k => equipped(s.inv, k)?.id !== kit.wear[k]);
  const spare = (i: ItemInst) => !want.has(i.id) || (have.get(i.id) ?? 0) > want.get(i.id)!;
  for (const i of [...s.inv.items.values()]) if ((inBag(s.inv, i.uid) || slotOf(s.inv, i.uid) === 'throwable') && (repack || spare(i))) away(i.uid);

  // 2. Slot by slot, with the parts that are still about.
  for (const slot of SLOTS) {
    const it = best(slot);
    if (!it) continue;
    taken.add(it.uid);
    const old = s.inv.equip[slot];
    if (old !== it.uid) {
      if (!s.inv.items.has(it.uid) && !applyBagOp(w, s, { op: 'unstash', uid: it.uid })) continue;
      if (s.inv.equip[slot] !== it.uid && !applyBagOp(w, s, { op: 'equip', uid: it.uid, slot })) { away(it.uid); continue; }
      if (old !== undefined && inBag(s.inv, old)) away(old);
    }
    for (const id of kit.parts[slot] ?? []) {
      if (partsOf(w, it).includes(id)) continue;
      const part = [...s.inv.items.values(), ...stored()].find(i => i.id === id);
      if (!part || (!s.inv.items.has(part.uid) && !applyBagOp(w, s, { op: 'unstash', uid: part.uid }))) continue;
      applyBagOp(w, s, { op: 'attach', uid: part.uid, gun: it.uid });
    }
  }

  // 3. What the kit does not name comes off, and what was swapped out goes in the stash. No room there: it stays with you.
  for (const slot of SLOTS) { const uid = s.inv.equip[slot]; if (uid !== undefined && !kit.wear[slot]) away(uid); }
  for (const p of [...s.inv.bag]) if (!want.has(s.inv.items.get(p.uid)!.id)) away(p.uid);

  // 4. Rounds, medicine and grenades, to the number.
  for (const [id, n] of want) draw(w, s, st, id, n - (tally(s.inv.items.values()).get(id) ?? 0));
  readyThrowable(w, s);
}

/** Take `n` of a stackable thing out of the stash, smallest stacks first; what the bag has no room for stays in. */
function draw(w: World, s: Soldier, st: Stash, id: string, n: number): void {
  let got = 0;
  const stacks = st.pages.flatMap(p => [...p.items.values()].filter(i => i.id === id).map(i => ({ p, i }))).sort((a, b) => a.i.qty - b.i.qty);
  for (const { p, i } of stacks) {
    if (got >= n) break;
    const ask = Math.min(n - got, i.qty), moved = ask - addToBag(s.inv, sizer(w), id, ask);
    i.qty -= moved; got += moved;
    if (!i.qty) release(p, i.uid);
    if (moved < ask) break;
  }
  if (got) record(w.ledger, { t: w.time, kind: 'unstash', actor: s.id, name: id, n: got, x: s.x, y: s.y });
}

/** Saved kits (untrusted): known things in places they go, or an empty row. */
export function readKits(raw: unknown): (Kit | null)[] {
  return Array.from({ length: KITS }, (_, n) => {
    const m = (Array.isArray(raw) ? raw[n] : null) as Partial<Kit> | null;
    if (!m || typeof m !== 'object') return null;
    const kit: Kit = { wear: {}, parts: {}, bag: {} };
    for (const slot of SLOTS) {
      const id = m.wear?.[slot], parts = m.parts?.[slot];
      if (typeof id !== 'string' || !itemDef(id) || !slotAccepts(slot, id)) continue;
      kit.wear[slot] = id;
      const known = Array.isArray(parts) ? parts.filter(a => typeof a === 'string' && itemDef(a)?.attachment).slice(0, 12) : [];
      if (known.length) kit.parts[slot] = known;
    }
    for (const [id, q] of Object.entries(m.bag && typeof m.bag === 'object' ? m.bag : {})) if (supply(id) && Number.isInteger(q) && q > 0) kit.bag[id] = Math.min(MOST, q);
    return Object.keys(kit.wear).length ? kit : null;
  });
}

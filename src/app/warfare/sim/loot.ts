/**
 * loot.ts — where items come from and where they go: loot tables, crates, drops on the ground, and
 * banking valuables for Scrap.
 *
 * Built from proven patterns (researched 2026-12-18):
 * - Weighted tables that can roll other tables, like Diablo II's treasure classes: a crate rolls
 *   "ammo" or "meds" or "rare attachment", and that table rolls the item. A `null` entry is the
 *   chance of nothing (D2's NoDrop). Odds are visible: `tableOdds` prints them for the hover card.
 * - A pity counter (gamedev.net "Stop bad RNG"): every RARE_PITY crates without a rare-or-better
 *   find, the next crate rolls the rare table for sure.
 * - Night pays double (design doc): every container rolls twice as often at night.
 * - Bank it or lose it (design doc): valuables are carried until you walk into a safe zone, where they
 *   turn into banked Scrap that is yours for good; die first and they lie in your drop bag.
 *
 * Every pickup, drop, search and bank is a ledger row. Pure TypeScript, no DOM: the server runs it too.
 */
import { readyThrowable } from './arms';
import { bareSlot, wearIfBare } from './bag';
import { ration } from './shop';
import { dropGun, issueGun, transferGun } from './guns';
import { findSpot, addToBag, allItems, equipped, type ItemInst, release, type UidSource, placeInBag } from './inventory';
import { gunSize, type ItemDef, itemDef, type Rarity, RARITIES } from './items';
import { record } from './ledger';
import { holdsLoot, Tile, tileAt } from './map';
import { irradiated, MELTDOWN } from './meltdown';
import { TILE, WEAPONS } from './rules';
import type { Soldier, World } from './world';
import { clockAt } from './zombies';

// ── Tables ─────────────────────────────────────────────────────────────────

/** One line of a table: an item (with a quantity range), another table, or nothing (id null). */
export interface Roll { id: string | null; table?: string; w: number; qty?: [number, number] }
export interface LootTable { picks: number; rolls: Roll[] }

const it = (id: string, w: number, qty?: [number, number]): Roll => ({ id, w, qty });
const tc = (table: string, w: number): Roll => ({ id: null, table, w });
const none = (w: number): Roll => ({ id: null, w });

/**
 * Numbers block. Reasons: a crate should feel worth the walk (80% something), ammo and meds keep you
 * fighting (half of all finds), a found gun is an event (about 1 crate in 50), legendary thermals one
 * crate in a few thousand. Walkers drop little (70% nothing) because there are 55 of them.
 */
export const TABLES: Readonly<Record<string, LootTable>> = {
  ammo: { picks: 1, rolls: [it('ammo_pistol', 30, [12, 30]), it('ammo_rifle', 30, [15, 45]), it('ammo_shell', 15, [6, 14]), it('ammo_heavy', 10, [10, 25])] },
  meds: { picks: 1, rolls: [it('bandage', 60, [1, 3]), it('medkit', 15), it('antidote', 10)] },
  scrap: { picks: 1, rolls: [it('scrap', 85, [10, 40]), it('cash_box', 15)] },
  attachCommon: { picks: 1, rolls: [it('red_dot', 1), it('compensator', 1), it('foregrip', 1), it('torch', 1), it('ext_mag_pistol', 1),
    it('barrel_short', 1), it('stock_light', 1), it('grip_rubber', 1)] },
  attachRare: {
    picks: 1, rolls: [it('holo', 3), it('scope_4x', 2), it('suppressor', 2), it('pistol_suppressor', 2), it('muzzle_brake', 2),
      it('angled_grip', 2), it('laser', 2), it('ext_mag_rifle', 2), it('ext_mag_sniper', 1), it('bipod', 1),
      it('barrel_long', 2), it('barrel_heavy', 1), it('stock_tactical', 2), it('stock_heavy', 1), it('grip_quick', 2)],
  },
  attachEpic: { picks: 1, rolls: [it('scope_8x', 2), it('drum_rifle', 2), it('heartbeat_sensor', 1)] },
  gearCommon: {
    picks: 1, rolls: [it('cap_patrol', 1), it('beanie', 1), it('goggles', 1), it('mask_shemagh', 1), it('jacket_field', 1), it('gloves_tactical', 1),
      it('trousers_cargo', 1), it('knee_pads', 1), it('boots_combat', 1), it('helmet_bump', 1)],
  },
  gearGood: {
    picks: 1, rolls: [it('helmet_combat', 3), it('belt_rig', 3), it('backpack_assault', 2), it('vest_soft', 3), it('smock_padded', 3),
      it('trousers_armoured', 3), it('plate_carrier', 2), it('shirt_ballistic', 1.5), it('legs_heavy', 1.5)],
  },
  gearEpic: { picks: 1, rolls: [it('nvg', 10), it('helmet_heavy', 6), it('plate_heavy', 5), it('thermal', 1)] },
  guns: { picks: 1, rolls: [it('hornet', 30), it('mule12', 25), it('stag', 20), it('vigil', 10), it('gravedigger', 7), it('longreach', 8)] },
  /** Thrown and swung (sim/arms.ts). The axe is the event; a knife is what most people find first. */
  throwables: { picks: 1, rolls: [it('frag', 35, [1, 2]), it('molotov', 20), it('noise_lure', 15, [1, 2]), it('smoke', 15, [1, 2]), it('flashbang', 15, [1, 2])] },
  melee: { picks: 1, rolls: [it('knife', 35), it('crowbar', 30), it('machete', 15), it('spiked_bat', 14), it('fire_axe', 6)] },
  /** Supply drops (sim/supply.ts): the sure prize, a gun or a top attachment, and a fat purse. */
  supplyPrize: { picks: 1, rolls: [tc('guns', 55), tc('attachEpic', 30), tc('gearEpic', 15)] },
  supplyScrap: { picks: 1, rolls: [it('scrap', 1, [30, 60])] },
  /** What the last of a horde leaves (sim/horde.ts): always Scrap and one useful find; about one in six is something rare. */
  hordeFind: { picks: 1, rolls: [tc('meds', 25), tc('ammo', 20), tc('throwables', 20), tc('attachCommon', 10), tc('gearCommon', 8), tc('rare', 17)] },
  hordeScrap: { picks: 1, rolls: [it('scrap', 1, [12, 25])] },
  /** The Zombie King (sim/king.ts): the killing shot takes one Legendary for sure; the rest falls where he did, for anybody. */
  kingPrize: { picks: 1, rolls: [it('crown', 1), it('thermal', 1)] },
  king: { picks: 2, rolls: [tc('attachEpic', 25), tc('gearEpic', 10), tc('guns', 25), tc('attachRare', 25), tc('gearGood', 15)] },
  /** The Foreman of the melted plant (sim/meltdown.ts): a gun for the killing shot, and what he had on him for anybody. */
  foremanPrize: { picks: 1, rolls: [tc('guns', 1)] },
  foreman: { picks: 2, rolls: [tc('attachRare', 40), tc('gearGood', 30), tc('attachEpic', 10), it('cash_box', 20)] },
  /** Rare-or-better: what the pity counter guarantees. */
  rare: { picks: 1, rolls: [tc('attachRare', 50), tc('gearGood', 30), tc('guns', 12), tc('attachEpic', 6), tc('gearEpic', 2)] },
  crate: {
    picks: 2, rolls: [none(12), tc('throwables', 6), tc('melee', 2), tc('ammo', 30), tc('meds', 15), tc('scrap', 15), tc('attachCommon', 8), tc('gearCommon', 8),
      tc('gearGood', 3), tc('attachRare', 3), tc('guns', 2), tc('attachEpic', 0.5), tc('gearEpic', 0.15)],
  },
  /** The Raid (sim/raid.ts): what you go in for. Never empty, two finds a crate, and about one crate in five has something rare. */
  raidCrate: { picks: 2, rolls: [tc('scrap', 5), tc('ammo', 25), tc('meds', 21), tc('throwables', 15), tc('gearCommon', 10), tc('attachCommon', 10), tc('melee', 4), tc('attachRare', 4), tc('gearGood', 3.5), tc('guns', 1.5), tc('attachEpic', 0.7), tc('gearEpic', 0.3)] },
  /** Zombies vs Humans (sim/siege.ts): no Scrap in it, and nothing goes home. A crate always has something, the dead now and then. */
  siegeCrate: { picks: 2, rolls: [tc('throwables', 25), tc('ammo', 20), tc('meds', 15), tc('guns', 14), tc('gearGood', 10), tc('melee', 8), tc('attachRare', 8)] },
  siegeDead: { picks: 1, rolls: [none(82), tc('ammo', 10), it('bandage', 5), tc('throwables', 3)] },
  siegeHome: { picks: 1, rolls: [tc('ammo', 35), tc('meds', 25), tc('throwables', 25), tc('melee', 15)] },
  /** Cupboards and car wrecks (WarMap.stash): one small useful thing each, never nothing. The good finds stay in crates, on the dead and in the sky. */
  home: { picks: 1, rolls: [tc('meds', 26), tc('ammo', 30), it('scrap', 8, [3, 8]), tc('gearCommon', 14), tc('melee', 8), tc('throwables', 6), tc('attachCommon', 5), tc('gearGood', 1)] },
  car: { picks: 1, rolls: [tc('ammo', 44), it('scrap', 12, [3, 8]), tc('throwables', 12), tc('melee', 10), tc('meds', 10), tc('attachCommon', 7), tc('attachRare', 1)] },
  walker: { picks: 1, rolls: [none(70), it('scrap', 15, [1, 8]), tc('ammo', 8), it('bandage', 5), tc('attachCommon', 1.5), tc('gearCommon', 0.5)] },
  runner: { picks: 1, rolls: [none(60), it('scrap', 20, [2, 10]), tc('ammo', 12), it('bandage', 6), tc('attachCommon', 2)] },
  bloater: { picks: 1, rolls: [none(55), it('scrap', 20, [4, 14]), it('antidote', 10), tc('meds', 10), tc('attachCommon', 5)] },
  brute: { picks: 3, rolls: [it('scrap', 30, [20, 60]), tc('ammo', 20), tc('meds', 15), tc('attachRare', 15), tc('gearGood', 10), tc('guns', 6), tc('attachEpic', 3), tc('gearEpic', 1)] },
};

/** Tables whose finds count as "rare" for the pity counter. */
const RARE_TABLES = new Set(['rare', 'attachRare', 'attachEpic', 'gearGood', 'gearEpic', 'guns']);
export const RARE_PITY = 12;

export interface Drop { id: string; qty: number }

/** Roll a table. `rare` reports whether any find came from a rare table (pity). */
export function rollTable(rand: () => number, name: string, times = 1): { drops: Drop[]; rare: boolean } {
  const out: Drop[] = [];
  let rare = false;
  const roll = (tname: string, depth: number) => {
    const t = TABLES[tname];
    if (!t || depth > 4) return;
    for (let p = 0; p < t.picks; p++) {
      const total = t.rolls.reduce((s, r) => s + r.w, 0);
      let x = rand() * total;
      const r = t.rolls.find(r => (x -= r.w) < 0) ?? t.rolls[t.rolls.length - 1];
      if (r.table) { if (RARE_TABLES.has(r.table)) rare = true; roll(r.table, depth + 1); continue; }
      if (!r.id) continue;
      const qty = r.qty ? r.qty[0] + Math.floor(rand() * (r.qty[1] - r.qty[0] + 1)) : 1;
      out.push({ id: r.id, qty });
    }
  };
  for (let i = 0; i < times; i++) roll(name, 0);
  return { drops: out, rare };
}

/** Chance of each item from one roll of a table (for the "Odds" line: odds are always shown). */
export function tableOdds(name: string): Map<string, number> {
  const odds = new Map<string, number>();
  const walk = (tname: string, p: number) => {
    const t = TABLES[tname];
    const total = t.rolls.reduce((s, r) => s + r.w, 0);
    for (const r of t.rolls) {
      const q = p * r.w / total;
      if (r.table) walk(r.table, q);
      else if (r.id) odds.set(r.id, (odds.get(r.id) ?? 0) + q * t.picks);
    }
  };
  walk(name, 1);
  return odds;
}

// ── On the ground ──────────────────────────────────────────────────────────

/** Items lying at one spot: one item shows its own model; more show a drop bag. */
export interface Pile { id: number; x: number; y: number; items: ItemInst[]; until: number; /** A dead soldier's bag: their name. */ of?: string }

export interface LootState {
  piles: Pile[];
  nextPile: number;
  /** Crate tile index → when it is full again. */
  crates: Map<number, number>;
  /** Item ids, unique on the whole front. */
  uids: UidSource;
  /** Rises on every pile change, so clients redraw only then. */
  rev: number;
}
export const createLoot = (): LootState => ({ piles: [], nextPile: 1, crates: new Map(), uids: { n: 1 }, rev: 0 });

/** Loose loot lies this long; a dead soldier's bag twice as long (time to come back for it). */
export const PILE_S = 5 * 60;
export const DEATH_BAG_S = 10 * 60;
/** Every soldier carries their pay: Scrap in the bag they drop (owner: players pay far more than the dead do). */
export const SOLDIER_PAY = 25;
/** A searched crate fills again after this long. */
export const CRATE_RESTOCK_S = 10 * 60;
/** Reach for searching a crate or taking from a pile (a little more than a door's). */
export const LOOT_REACH = 1.6 * TILE;
/** Walking over these picks them up by itself when there is room. */
const AUTO_PICKUP: ReadonlySet<ItemDef['kind']> = new Set(['ammo', 'valuable', 'med']);

/** Turn drops into item instances (found guns get a serial and a record of their own). */
export function materialise(w: World, drops: Drop[], at: { x: number; y: number }): ItemInst[] {
  const out: ItemInst[] = [];
  for (const d of drops) {
    const def = itemDef(d.id);
    if (!def) continue;
    let qty = d.qty;
    while (qty > 0) {
      const n = Math.min(qty, def.stack);
      const inst: ItemInst = { uid: w.loot.uids.n++, id: d.id, qty: n };
      if (def.gun) {
        const g = issueGun(w.armory, w.ledger, w.time, def.gun.weapon, { id: 'world', name: 'Ashfall', x: at.x, y: at.y }, 'found');
        dropGun(w.armory, w.ledger, w.time, g.serial, at);
        inst.serial = g.serial;
        inst.ammo = WEAPONS[def.gun.weapon].magazine;
      }
      out.push(inst);
      qty -= n;
    }
  }
  return out;
}

/** Lay items on the ground at (x, y) as one pile. */
export function spill(w: World, x: number, y: number, items: ItemInst[], ttl = PILE_S, of?: string): Pile | null {
  if (!items.length) return null;
  const p: Pile = { id: w.loot.nextPile++, x, y, items, until: w.time + ttl, ...(of ? { of } : {}) };
  w.loot.piles.push(p);
  w.loot.rev++;
  for (const i of items) record(w.ledger, { t: w.time, kind: 'loot', actor: of ?? 'world', name: i.id, n: i.qty, serial: i.serial, x, y });
  return p;
}

export function nearestPile(w: World, x: number, y: number, reach = LOOT_REACH): Pile | null {
  let best: Pile | null = null, bd = reach;
  for (const p of w.loot.piles) {
    const d = Math.hypot(p.x - x, p.y - y);
    if (d < bd) { bd = d; best = p; }
  }
  return best;
}

/** Nothing solid between a soldier and what they search: no emptying a kitchen through its wall. */
function reaches(w: World, x: number, y: number, tile: number): boolean {
  const n = w.map.size, X = (tile % n + 0.5) * TILE, Y = (Math.floor(tile / n) + 0.5) * TILE;
  const steps = Math.ceil(Math.hypot(X - x, Y - y) / (TILE / 4)), here = Math.floor(y / TILE) * n + Math.floor(x / TILE);
  for (let k = 1; k < steps; k++) {
    const tx = Math.floor((x + (X - x) * k / steps) / TILE), ty = Math.floor((y + (Y - y) * k / steps) / TILE), i = ty * n + tx;
    if (i === here) continue; // the doorway you stand in
    const t = tileAt(w.map, tx, ty), door = t === Tile.Door ? w.map.openings?.get(i) : null;
    if (t === Tile.Wall || t === Tile.Window || (door && !door.open && !door.broken)) return false;
  }
  return true;
}

/** Nearest crate, cupboard or wreck within reach that is full (not searched since it restocked). */
export function nearestCrate(w: World, x: number, y: number): number | null {
  const n = w.map.size;
  const tx = Math.floor(x / TILE), ty = Math.floor(y / TILE);
  let best: number | null = null, bd = LOOT_REACH;
  for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
    const cx = tx + dx, cy = ty + dy;
    if (cx < 0 || cy < 0 || cx >= n || cy >= n) continue;
    const i = cy * n + cx;
    if (!holdsLoot(w.map, i) || (w.loot.crates.get(i) ?? 0) > w.time) continue;
    const d = Math.hypot((cx + 0.5) * TILE - x, (cy + 0.5) * TILE - y);
    if (d < bd && reaches(w, x, y, i)) { bd = d; best = i; }
  }
  return best;
}

/** Search a crate, cupboard or wreck: its loot spills at its foot. Night rolls twice, the melted plant once more (sim/meltdown.ts); the pity counter guarantees a rare (crates only). */
export function searchCrate(w: World, s: Soldier, tile: number): Pile | null {
  const n = w.map.size;
  const x = (tile % n + 0.5) * TILE, y = (Math.floor(tile / n) + 0.5) * TILE;
  w.loot.crates.set(tile, w.time + CRATE_RESTOCK_S);
  const times = (clockAt(w.time).night ? 2 : 1) + (irradiated(w.time, x, y) ? MELTDOWN.crates : 0);
  const stash = w.map.stash?.get(tile);
  const roll = w.siege || w.battle ? rollTable(w.rand, stash ? 'siegeHome' : 'siegeCrate') : w.raid && !stash ? rollTable(w.rand, 'raidCrate', irradiated(w.time, x, y) ? 2 : 1) : rollTable(w.rand, stash ?? 'crate', times);
  let drops = roll.drops;
  if (!stash) s.pity = roll.rare ? 0 : (s.pity ?? 0) + 1;
  if (!stash && s.pity! >= RARE_PITY) { drops = drops.concat(rollTable(w.rand, 'rare').drops); s.pity = 0; }
  record(w.ledger, { t: w.time, kind: 'search', actor: s.id, n: drops.length, x, y });
  // Spill on the soldier's side of the crate, so it never lands inside the crate's tile.
  const a = Math.atan2(s.y - y, s.x - x);
  return spill(w, x + Math.cos(a) * TILE * 0.8, y + Math.sin(a) * TILE * 0.8, materialise(w, drops, { x, y }));
}

/** A zombie died: maybe a drop where it fell (double at night). */
export function zombieDrop(w: World, kind: string, x: number, y: number, luck = 1): Pile | null {
  if (w.siege || w.battle) return spill(w, x, y, materialise(w, rollTable(w.rand, 'siegeDead', luck).drops, { x, y }));
  const table = TABLES[kind] ? kind : 'walker';
  const { drops } = rollTable(w.rand, table, luck * (clockAt(w.time).night ? 2 : 1));
  return spill(w, x, y, materialise(w, drops, { x, y }));
}

/** Is there room in the bag, or an empty place on the body, for anything lying in this pile? */
export function hasRoomFor(w: World, s: Soldier, pile: Pile): boolean {
  const size = sizer(w);
  return pile.items.some(i => !!findSpot(s.inv, size, i) || !!bareSlot(s, i.id)
    || s.inv.bag.some(p => { const have = s.inv.items.get(p.uid)!; return have.id === i.id && have.qty < (itemDef(i.id)?.stack ?? 1); }));
}

/**
 * Take items from a pile into the bag: one item by uid, or everything that fits. A gun picked up is
 * 'found' (its record says so). Returns how many items moved.
 */
export function takeFromPile(w: World, s: Soldier, pile: Pile, uid?: number): number {
  let moved = 0;
  for (const inst of [...pile.items]) {
    if (uid !== undefined && inst.uid !== uid) continue;
    const def = itemDef(inst.id);
    if (!def) continue;
    if (def.stack > 1) {
      const left = addToBag(s.inv, sizer(w), inst.id, inst.qty);
      if (left === inst.qty) continue;
      record(w.ledger, { t: w.time, kind: 'pickup', actor: s.id, name: inst.id, n: inst.qty - left, x: s.x, y: s.y });
      inst.qty = left;
      if (def.throwable) readyThrowable(w, s);
      if (!left) pile.items.splice(pile.items.indexOf(inst), 1);
      moved++;
    } else {
      // No room in the bag, but gear can still go straight on an empty slot (a full bag is when you want a backpack).
      const placed = placeInBag(s.inv, sizer(w), inst);
      if (!placed && !wearIfBare(w, s, inst.uid)) { s.inv.items.delete(inst.uid); continue; }
      pile.items.splice(pile.items.indexOf(inst), 1);
      delete inst.leftBy;
      // Out of a dead soldier's bag it was taken, and its record says from whom.
      if (inst.serial) transferGun(w.armory, w.ledger, w.time, inst.serial, s, pile.of && pile.of !== s.id ? 'taken' : 'found');
      record(w.ledger, { t: w.time, kind: 'pickup', actor: s.id, name: inst.id, n: 1, serial: inst.serial, x: s.x, y: s.y });
      if (placed) wearIfBare(w, s, inst.uid);
      moved++;
    }
  }
  if (moved) { w.loot.rev++; s.invRev = (s.invRev ?? 0) + 1; }
  if (!pile.items.length) w.loot.piles.splice(w.loot.piles.indexOf(pile), 1);
  return moved;
}

/** Drop an item from the bag or body at the soldier's feet (joins a pile there if there is one). */
export function dropItem(w: World, s: Soldier, uid: number): boolean {
  const inst = release(s.inv, uid);
  if (!inst) return false;
  if (inst.serial) dropGun(w.armory, w.ledger, w.time, inst.serial, s);
  record(w.ledger, { t: w.time, kind: 'drop', actor: s.id, name: inst.id, n: inst.qty, serial: inst.serial, x: s.x, y: s.y });
  inst.leftBy = s.id;
  const here = nearestPile(w, s.x, s.y, TILE * 0.6);
  if (here) { here.items.push(inst); here.until = Math.max(here.until, w.time + PILE_S); w.loot.rev++; }
  else spill(w, s.x, s.y, [inst]);
  return true;
}

/**
 * A soldier died: everything in the bag and on the body except the two guns in hand (those follow the
 * kill rules in sim/guns.ts) falls in a drop bag where they fell. Bank it or lose it.
 */
export function deathDrop(w: World, s: Soldier, own = false): Pile | null {
  // Guns still in their hands stay with them; one that fell from their hands (holder none) joins the bag.
  const held = (slot: 'gun1' | 'sidearm') => {
    const inst = equipped(s.inv, slot);
    return inst?.serial && w.armory.guns.get(inst.serial)?.holder === s.id ? inst.uid : undefined;
  };
  const keep = new Set([held('gun1'), held('sidearm')]);
  const items: ItemInst[] = [];
  for (const inst of allItems(s.inv)) {
    if (keep.has(inst.uid)) continue;
    release(s.inv, inst.uid);
    const rec = inst.serial ? w.armory.guns.get(inst.serial) : undefined;
    if (rec && rec.holder === s.id) dropGun(w.armory, w.ledger, w.time, rec.serial, s);
    if (rec && rec.holder !== null) continue; // taken by the killer: it is in their hands now
    items.push(inst);
  }
  // Nobody is paid for a soldier who blew themselves up, or it would be a way to print Scrap.
  if (!own && !w.siege && !w.battle) items.push(...materialise(w, [{ id: 'scrap', qty: SOLDIER_PAY }], s));
  return spill(w, s.x, s.y, items, DEATH_BAG_S, s.id);
}

/** In a safe zone: valuables become banked Scrap (yours for good). Returns the Scrap banked. */
export function bankValuables(w: World, s: Soldier): number {
  let scrap = 0;
  for (const inst of allItems(s.inv)) {
    const v = itemDef(inst.id)?.scrap;
    if (!v) continue;
    scrap += v * inst.qty;
    release(s.inv, inst.uid);
  }
  if (!scrap) return 0;
  s.scrap = (s.scrap ?? 0) + scrap;
  record(w.ledger, { t: w.time, kind: 'bank', actor: s.id, n: scrap, x: s.x, y: s.y });
  return scrap;
}

/** Each step: piles age out; soldiers walking over ammo, meds and valuables pick them up. */
export function lootTick(w: World): void {
  const before = w.loot.piles.length;
  w.loot.piles = w.loot.piles.filter(p => p.until > w.time);
  if (w.loot.piles.length !== before) w.loot.rev++;
  for (const s of w.soldiers.values()) {
    if (!s.alive || s.risen) continue;
    if (s.inSafe) { bankValuables(w, s); ration(w, s); }
    const p = nearestPile(w, s.x, s.y, TILE * 0.7);
    if (!p || p.of) continue; // a dead soldier's bag is opened on purpose (use, or the Bag screen)
    for (const inst of [...p.items]) {
      const kind = itemDef(inst.id)?.kind;
      if (kind && AUTO_PICKUP.has(kind) && inst.head === undefined && inst.leftBy !== s.id) takeFromPile(w, s, p, inst.uid);
      if (!w.loot.piles.includes(p)) break;
    }
  }
}

/** What a bag cell is: guns grow with their fitted attachments (sim/items.ts gunSize). */
export const sizer = (w: World) => (inst: ItemInst): [number, number] => {
  const def = itemDef(inst.id);
  if (!def) return [1, 1];
  if (def.gun && inst.serial) {
    const g = w.armory.guns.get(inst.serial);
    return gunSize(def.gun.weapon, g ? g.attachments.map(a => a.id) : []);
  }
  return [def.w, def.h];
};

export const rarityRank = (r: Rarity) => RARITIES.indexOf(r);

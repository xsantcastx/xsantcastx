/**
 * shop.ts — Mags' store in Haven: what banked Scrap buys, and what your loot sells for.
 *
 * The trader is the genre's proven way to close the loop (Escape from Tarkov's Therapist and Prapor, Diablo's
 * town vendors): carry loot home, sell what you don't use, buy what the next trip needs. Two plain actions,
 * both BagOps (sim/protocol.ts sanitizes them), both only inside Haven. Scrap is earned in play, never bought
 * with money. Every purchase and sale is a ledger row.
 * Pure TypeScript, no DOM: the server runs it too.
 */
import { dropGun, transferGun } from './guns';
import { addToBag, type ItemInst, inBag, placeInBag, release } from './inventory';
import { ammoFor, itemDef, type Rarity } from './items';
import { record } from './ledger';
import { materialise, sizer } from './loot';
import { HAVEN_RADIUS, MAP_PX, TILE, WEAPONS } from './rules';
import { readyThrowable } from './arms';
import { reserveAmmo, wearIfBare } from './bag';
import type { Soldier, World } from './world';

export interface Offer { id: string; qty: number; price: number }

/**
 * Prices, against income measured in the sim: a crate holds about 13 Scrap on average plus things to sell, so a
 * ten-crate trip home is worth 150-250. A refill (rounds and bandages) costs a fifth of a trip, so nobody is
 * ever stuck; light armour is one trip, a new gun two or three, the heartbeat sensor a good evening's saving.
 * The best finds (plates, snipers, NVG, thermal) are never sold here: those you have to go out and take.
 */
export const STOCK: readonly Offer[] = [
  { id: 'ammo_rifle', qty: 60, price: 20 },
  { id: 'ammo_pistol', qty: 60, price: 15 },
  { id: 'ammo_shell', qty: 20, price: 20 },
  { id: 'ammo_heavy', qty: 40, price: 30 },
  { id: 'bandage', qty: 2, price: 15 },
  { id: 'medkit', qty: 1, price: 50 },
  { id: 'antidote', qty: 1, price: 60 },
  { id: 'frag', qty: 1, price: 40 },
  { id: 'molotov', qty: 1, price: 40 },
  { id: 'noise_lure', qty: 1, price: 20 },
  { id: 'smoke', qty: 1, price: 25 },
  { id: 'flashbang', qty: 1, price: 30 },
  { id: 'knife', qty: 1, price: 40 },
  { id: 'helmet_bump', qty: 1, price: 60 },
  { id: 'vest_soft', qty: 1, price: 240 },
  { id: 'backpack_assault', qty: 1, price: 200 },
  { id: 'red_dot', qty: 1, price: 60 },
  { id: 'suppressor', qty: 1, price: 250 },
  { id: 'hornet', qty: 1, price: 300 },
  { id: 'mule12', qty: 1, price: 350 },
  { id: 'heartbeat_sensor', qty: 1, price: 780 },
];

/**
 * Rations: with fewer than this many magazines for a gun in hand, and not enough Scrap for a box, Mags fronts you the
 * rounds when you are home. Without it a survivor with no rounds and no Scrap could only get a kit back by dying.
 */
export const RATION = { magazines: 2, everyS: 120 } as const;

/** What Mags pays by rarity: at most a quarter of what she charges for the same thing, so buying to sell always loses. */
export const SELL_VALUE: Readonly<Record<Rarity, number>> = { common: 8, uncommon: 25, rare: 60, epic: 150, legendary: 500 };

/** How close you stand to a Haven keeper for the use key to talk to them. */
export const KEEPER_REACH = 2.2 * TILE;

export const canTrade = (s: Soldier): boolean =>
  s.alive && !s.risen && Math.hypot(s.x - MAP_PX / 2, s.y - MAP_PX / 2) < HAVEN_RADIUS;

/** Scrap Mags pays for this item, or 0 when she does not take it (rounds, medicine, throwables and Scrap itself). */
export function sellPrice(inst: ItemInst): number {
  const d = itemDef(inst.id);
  return d && (d.kind === 'gear' || d.kind === 'attachment' || d.kind === 'gun' || d.kind === 'melee') ? SELL_VALUE[d.rarity] : 0;
}

/** Buy one offer. False, with nothing changed, when it is not for sale, too dear, or the bag is full. */
export function buy(w: World, s: Soldier, id: string): boolean {
  const o = STOCK.find(x => x.id === id);
  if (!o || !canTrade(s) || (s.scrap ?? 0) < o.price) return false;
  if (itemDef(id)!.stack > 1) {
    // All of it or none: try on a copy of the bag, so half a box is never paid for.
    const items = new Map([...s.inv.items].map(([k, v]) => [k, { ...v }])), bag = s.inv.bag.map(p => ({ ...p }));
    if (addToBag(s.inv, sizer(w), id, o.qty) > 0) { s.inv.items = items; s.inv.bag = bag; return false; }
    readyThrowable(w, s);
  } else {
    // Room first: a gun only gets its serial and record once it has a place to go.
    const probe: ItemInst = { uid: w.loot.uids.n++, id, qty: 1 };
    if (!placeInBag(s.inv, sizer(w), probe)) { s.inv.items.delete(probe.uid); return false; }
    if (itemDef(id)!.gun) {
      release(s.inv, probe.uid);
      const [gun] = materialise(w, [{ id, qty: 1 }], s);
      placeInBag(s.inv, sizer(w), gun);
      transferGun(w.armory, w.ledger, w.time, gun.serial!, s, 'found');
    } else wearIfBare(w, s, probe.uid);
  }
  s.scrap = (s.scrap ?? 0) - o.price;
  record(w.ledger, { t: w.time, kind: 'buy', actor: s.id, name: id, n: o.price, x: s.x, y: s.y });
  return true;
}

/** In Haven: top a broke soldier's guns up to RATION.magazines. Returns the rounds handed over. */
export function ration(w: World, s: Soldier): number {
  if (s.bot || !canTrade(s) || w.time < (s.rationAt ?? 0)) return 0;
  let n = 0;
  for (const k of [0, 1] as const) {
    const gun = s.guns[k], id = ammoFor(gun.id), box = STOCK.find(o => o.id === id);
    const short = WEAPONS[gun.id].magazine * RATION.magazines - gun.ammo - reserveAmmo(s, k);
    if (short <= 0 || (s.scrap ?? 0) >= (box?.price ?? Infinity)) continue;
    n += short - addToBag(s.inv, sizer(w), id, short);
  }
  if (!n) return 0;
  s.rationAt = w.time + RATION.everyS;
  s.invRev = (s.invRev ?? 0) + 1;
  record(w.ledger, { t: w.time, kind: 'ration', actor: s.id, n, x: s.x, y: s.y });
  w.events.push({ type: 'ration', victim: s.id, n });
  return n;
}

/** Sell one thing from the bag (never what you wear or hold). A sold gun keeps its record in the armory. */
export function sell(w: World, s: Soldier, uid: number): boolean {
  const inst = s.inv.items.get(uid);
  if (!inst || !canTrade(s) || !inBag(s.inv, uid)) return false;
  const price = sellPrice(inst);
  if (!price) return false;
  release(s.inv, uid);
  if (inst.serial) dropGun(w.armory, w.ledger, w.time, inst.serial, s);
  s.scrap = (s.scrap ?? 0) + price;
  record(w.ledger, { t: w.time, kind: 'sell', actor: s.id, name: inst.id, n: price, serial: inst.serial, x: s.x, y: s.y });
  return true;
}

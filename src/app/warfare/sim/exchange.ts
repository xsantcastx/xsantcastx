/**
 * exchange.ts — the Exchange in Haven: soldiers buy and sell with each other through the Broker, for Scrap only.
 *
 * It works as the Grand Exchange does, the genre's proven one (researched 2026-12-23): you name a price and walk away,
 * offers meet by themselves even while you are gone, the earlier offer's price sets the deal, 2% of every sale leaves
 * the game, and what is yours waits in a box until you collect it. Around it, the guards every such market grew:
 * prices stay within a band round the guide price, six offers at a time, and online a little service first.
 *
 * What is offered leaves its owner in the same step: the thing goes out of the bag (a gun with its whole record, so its
 * serial is never in two places) and the Scrap for a wish is paid up front. Nothing here can make a second copy.
 * Scrap is earned, never bought with money. With no server the other traders are bots with a small purse of their own.
 * The book can be shared by several fronts (game-server/): nothing in it points at one world.
 * Pure TypeScript, no DOM: the server runs it too.
 */
import { type GunRecord, gunRecord, serialFor } from './guns';
import { type ItemInst, inBag, placeInBag, release } from './inventory';
import { ITEMS, itemDef, type Rarity } from './items';
import { record, statsOf } from './ledger';
import { materialise, sizer } from './loot';
import { rng } from './map';
import { givePet, petCount, petDef, type PetId, PETS, takePet } from './pets';
import { canTrade, sellPrice, STOCK } from './shop';
import { wearIfBare } from './bag';
import type { Soldier, World } from './world';

export const EXCHANGE = {
  /** The switch for trading between players: false shuts the Broker online, and all he holds waits. Solo is not touched. */
  online: true as boolean,
  /** Offers one soldier can have up at once (the Grand Exchange gives 3 to 8). */
  slots: 6,
  /** Taken out of every sale and gone for good: the war's Scrap must leave somewhere. Under 50 Scrap it rounds to none. */
  tax: 0.02,
  /** How far a price may sit from the guide: far enough to haggle, too near to hand a friend a fortune or trick a newcomer. */
  low: 0.5, high: 2,
  /** Online: this much service before the Broker deals with you, so a fresh throwaway soldier is no use to a cheat. */
  service: { dead: 50, soldiers: 3 },
  /** A guide price follows the sales of the last day, once there are this many. */
  day: 86400, sales: 3,
  /** An offer nobody took comes back to its owner's box after two weeks. */
  stay: 14 * 86400,
  /** The whole book, so one message or file never grows out of hand. */
  most: 400, box: 12,
  /** Bot traders: things on their stall, seconds between looks, and the purse they buy with (Scrap at the start, per
   *  minute, and at most): about one good find an hour, so they never pay better than the war does. */
  bots: { stall: 10, every: 20, purse: 400, perMinute: 5, most: 1000 },
} as const;

/** One thing: an item or a pet, a gun with its own record, or a gun still to be made (a bot's) with these parts on it. */
export interface Goods { id: string; gun?: GunRecord; ammo?: number; atts?: string[] }
/** `sell`: this thing for `price`. `buy`: any one of this for `price`, already paid in. `by` null = a bot trader. */
export interface Offer { n: number; side: 'sell' | 'buy'; by: string | null; name: string; goods: Goods; price: number; at: number }
/** Something waiting for its owner. `price` = what the deal was made at. */
export interface BoxItem { n: number; to: string; why: 'sold' | 'bought' | 'back'; id: string; price: number; scrap?: number; goods?: Goods; told?: boolean }
/** A finished sale: its price against what the thing was worth, so a legend's price says nothing about a fresh gun's. */
export interface Sale { id: string; price: number; ratio: number; at: number; bot?: boolean }

export interface Exchange {
  next: number;
  offers: Offer[];
  box: BoxItem[];
  sales: Sale[];
  /** One book for a whole server. Then it is saved apart from the soldiers, and service counts. */
  shared: boolean;
  /** Rises on every change, for whoever saves or sends the book. */
  rev: number;
  purse: number;
  botsAt: number;
  rand: () => number;
}

export const createExchange = (seed: number, shared = false): Exchange =>
  ({ next: 1, offers: [], box: [], sales: [], shared, rev: 0, purse: EXCHANGE.bots.purse, botsAt: 0, rand: rng(seed ^ 0x5bd1e995) });

// ── What things are worth ──────────────────────────────────────────────────

/** By rarity, for what Mags does not stock; next to her prices, so a vest that stops more costs more. */
const WORTH: Readonly<Record<Rarity, number>> = { common: 30, uncommon: 130, rare: 350, epic: 800, legendary: 2500 };
/** A found gun is worth more than a find of its rarity: it is the biggest thing in the bag. */
const GUN_WORTH = 1.8;
/** A second-hand thing Mags also sells goes for a little less than hers. */
const USED = 0.8;
/** What a gun's record adds, by tier (Fresh to Legend): a 5,000 Kill Point rifle is weeks of somebody's war. */
export const TIER_WORTH: readonly number[] = [1, 1.5, 3, 8, 20, 60];
const PET_WORTH: Readonly<Record<PetId, number>> = { stray: 600, crow: 1500, drone: 2500 };

/** Everything the Exchange takes: what Mags would buy, and pets. Never rounds, medicine, throwables, heads or Scrap. */
export const tradeables = (): readonly string[] => (all ??= [...[...ITEMS.keys()].filter(tradeable), ...PETS.map(p => p.id)]);
let all: readonly string[] | null = null; // worked out on first use: this file and the store load each other
export const tradeable = (id: string): boolean => !!petDef(id) || sellPrice({ uid: 0, id, qty: 1 }) > 0;

/** The going rate for a plain one, before the market has a say. 0 = not traded. */
export function worthOf(g: Goods): number {
  if (petDef(g.id)) return PET_WORTH[g.id as PetId];
  const d = itemDef(g.id);
  if (!d || !tradeable(g.id)) return 0;
  const shop = STOCK.find(o => o.id === g.id && o.qty === 1);
  const base = shop ? shop.price * USED : WORTH[d.rarity] * (d.gun && d.rarity !== 'common' ? GUN_WORTH : 1);
  const atts = g.gun ? g.gun.attachments.map(a => a.id) : g.atts ?? [];
  // Parts come off a gun again: half of what they would fetch alone.
  return Math.round(base * TIER_WORTH[g.gun?.tier ?? 0] + atts.reduce((n, id) => n + worthOf({ id }) / 2, 0));
}

/** How the last day's sales between soldiers moved a thing's price: 1 until there are enough of them. */
export function trend(x: Exchange, id: string, now: number): number {
  const day = x.sales.filter(q => q.id === id && !q.bot && now - q.at < EXCHANGE.day);
  if (day.length < EXCHANGE.sales) return 1;
  return Math.max(EXCHANGE.low, Math.min(EXCHANGE.high, day.reduce((n, q) => n + q.ratio, 0) / day.length));
}

export const guideOf = (x: Exchange, g: Goods, now: number): number => Math.round(worthOf(g) * trend(x, g.id, now));
/** The lowest and highest price the Broker writes down for something with this guide price. */
export const band = (guide: number): [number, number] => [Math.max(1, Math.ceil(guide * EXCHANGE.low)), Math.max(1, Math.floor(guide * EXCHANGE.high))];
export const taxOn = (price: number): number => Math.floor(price * EXCHANGE.tax);

// ── Offers ─────────────────────────────────────────────────────────────────

/** Why the Broker will not deal with them: switched off, nowhere to keep their things, or too little service. Null = welcome. */
export function barred(w: World, s: Soldier): 'shut' | 'guest' | 'service' | null {
  if (!w.exchange.shared) return null;
  if (!EXCHANGE.online) return 'shut';
  if (s.guest) return 'guest';
  const st = statsOf(w.ledger, s.id);
  return st.zombieKills >= EXCHANGE.service.dead || st.kills >= EXCHANGE.service.soldiers ? null : 'service';
}

const mine = (x: Exchange, s: Soldier) => x.offers.filter(o => o.by === s.id);
const welcome = (w: World, s: Soldier): boolean => canTrade(s) && !barred(w, s);
const roomFor = (x: Exchange, s: Soldier): boolean => mine(x, s).length < EXCHANGE.slots && x.offers.length < EXCHANGE.most;
const boxFull = (x: Exchange, s: Soldier): boolean => x.box.filter(b => b.to === s.id).length >= EXCHANGE.box;
const priced = (price: number, guide: number): boolean => { const [lo, hi] = band(guide); return Number.isInteger(price) && price >= lo && price <= hi; };

/** The thing they mean, still theirs: an item in the bag (never what is worn or held), or a pet. */
export function goodsOf(w: World, s: Soldier, what: { uid?: number; pet?: PetId }): Goods | null {
  if (what.pet) return petCount(s, what.pet) ? { id: what.pet } : null;
  const inst = s.inv.items.get(what.uid ?? -1);
  if (!inst || !inBag(s.inv, inst.uid) || !tradeable(inst.id)) return null;
  const gun = inst.serial ? gunRecord(w.armory, inst.serial) : undefined;
  return { id: inst.id, ...(gun ? { gun, ammo: inst.ammo ?? 0 } : {}) };
}

/** Put something up for sale; a wish already on the book that pays enough takes it at once, at the wish's price. */
export function offerSell(w: World, s: Soldier, what: { uid?: number; pet?: PetId }, price: number): boolean {
  const x = w.exchange, goods = goodsOf(w, s, what);
  if (!goods || !welcome(w, s) || !priced(price, guideOf(x, goods, w.time))) return false;
  const wish = x.offers.filter(o => o.side === 'buy' && o.goods.id === goods.id && o.price >= price && o.by !== s.id).sort((a, b) => b.price - a.price || a.n - b.n)[0];
  if (!wish && !roomFor(x, s)) return false;
  // It leaves its owner here, before anything else can go wrong.
  if (what.pet) { if (!takePet(s, what.pet)) return false; } else {
    release(s.inv, what.uid!);
    if (goods.gun) w.armory.guns.delete(goods.gun.serial);
  }
  const offer: Offer = { n: x.next++, side: 'sell', by: s.id, name: s.name, goods, price, at: w.time };
  record(w.ledger, { t: w.time, kind: 'offer', actor: s.id, name: goods.id, how: 'sell', n: price, serial: goods.gun?.serial, x: s.x, y: s.y });
  if (wish) { drop(x, wish); deal(w, offer, wish.by, wish.name, wish.price); collect(w, s, b => b.why === 'sold' && b.id === goods.id); } else x.offers.push(offer);
  x.rev++;
  return true;
}

/** Take one offer off the stall at its price. */
export function buyOffer(w: World, s: Soldier, n: number): boolean {
  const x = w.exchange, o = x.offers.find(q => q.n === n && q.side === 'sell');
  if (!o || o.by === s.id || !welcome(w, s) || (s.scrap ?? 0) < o.price || boxFull(x, s)) return false;
  s.scrap = (s.scrap ?? 0) - o.price;
  drop(x, o);
  const at = deal(w, o, s.id, s.name, o.price);
  collect(w, s, b => b.n === at); // straight into the bag; with no room it waits in the box
  x.rev++;
  return true;
}

/** Wish for something: the cheapest one on the stall if it costs no more, or the Scrap is laid down and the wish waits. */
export function offerBuy(w: World, s: Soldier, id: string, price: number): boolean {
  const x = w.exchange;
  if (!tradeables().includes(id) || !welcome(w, s) || !priced(price, guideOf(x, { id }, w.time)) || (s.scrap ?? 0) < price) return false;
  const ask = x.offers.filter(o => o.side === 'sell' && o.goods.id === id && o.price <= price && o.by !== s.id).sort((a, b) => a.price - b.price || a.n - b.n)[0];
  if (ask) return buyOffer(w, s, ask.n);
  if (!roomFor(x, s)) return false;
  s.scrap = (s.scrap ?? 0) - price;
  x.offers.push({ n: x.next++, side: 'buy', by: s.id, name: s.name, goods: { id }, price, at: w.time });
  record(w.ledger, { t: w.time, kind: 'offer', actor: s.id, name: id, how: 'buy', n: price, x: s.x, y: s.y });
  x.rev++;
  return true;
}

/** Take an offer back, any time, with everything that was in it. */
export function cancelOffer(w: World, s: Soldier, n: number): boolean {
  const x = w.exchange, o = x.offers.find(q => q.n === n && q.by === s.id);
  if (!o || !canTrade(s)) return false;
  const at = giveBack(w, o);
  collect(w, s, b => b.n === at);
  return true;
}

/** Everything in the box that has room. False when nothing moved. */
export function collectBox(w: World, s: Soldier): boolean {
  return canTrade(s) && collect(w, s, () => true) > 0;
}

function drop(x: Exchange, o: Offer): void { x.offers = x.offers.filter(q => q !== o); }

function giveBack(w: World, o: Offer): number {
  const x = w.exchange, n = x.next++;
  drop(x, o);
  x.box.push({ n, to: o.by!, why: 'back', id: o.goods.id, price: o.price, ...(o.side === 'buy' ? { scrap: o.price } : { goods: o.goods }) });
  record(w.ledger, { t: w.time, kind: 'offerBack', actor: o.by!, name: o.goods.id, n: o.price, serial: o.goods.gun?.serial, x: 0, y: 0 });
  x.rev++;
  return n;
}

/** A sale is made: the thing to the buyer's box, the Scrap less the tax to the seller's. Returns the buyer's box number. */
function deal(w: World, o: Offer, to: string | null, name: string, price: number): number {
  const x = w.exchange, g = o.goods, tax = o.by === null ? 0 : taxOn(price), n = x.next++;
  record(w.ledger, { t: w.time, kind: 'deal', actor: to ?? 'broker', target: o.by ?? 'broker', name: g.id, n: price, serial: g.gun?.serial, x: 0, y: 0 });
  if (tax) record(w.ledger, { t: w.time, kind: 'dealTax', actor: o.by!, name: g.id, n: tax, x: 0, y: 0 });
  x.sales = [...x.sales.filter(q => w.time - q.at < EXCHANGE.day), { id: g.id, price, ratio: price / Math.max(1, worthOf(g)), at: w.time, ...(o.by === null || to === null ? { bot: true } : {}) }].slice(-EXCHANGE.most);
  if (o.by === null) x.purse = Math.min(EXCHANGE.bots.most, x.purse + price);
  else x.box.push({ n: x.next++, to: o.by, why: 'sold', id: g.id, price, scrap: price - tax });
  if (to === null) { x.purse -= price; return n; }
  if (g.gun) {
    // The gun's papers: who sold it, and who holds it now.
    const last = g.gun.owners[g.gun.owners.length - 1];
    if (last && last.to === null) { last.to = w.time; last.end = 'sold'; }
    g.gun.owners.push({ id: to, name, from: w.time, to: null, kills: 0, kp: 0, how: 'bought', ...(last ? { fromOwner: last.id } : {}) });
  }
  x.box.push({ n, to, why: 'bought', id: g.id, price, goods: g });
  return n;
}

/** Hand over what is in the box. Returns how many things moved. */
function collect(w: World, s: Soldier, which: (b: BoxItem) => boolean): number {
  const x = w.exchange;
  let moved = 0;
  for (const b of x.box.filter(q => q.to === s.id && which(q))) {
    if (b.goods && !hand(w, s, b.goods, b.why)) { b.told = true; continue; }
    if (b.scrap) s.scrap = (s.scrap ?? 0) + b.scrap;
    x.box = x.box.filter(q => q !== b);
    moved++;
  }
  if (moved) { x.rev++; s.invRev = (s.invRev ?? 0) + 1; }
  return moved;
}

/** Into the bag (or a pet home). False, with nothing changed, when it has no room. */
function hand(w: World, s: Soldier, g: Goods, why: BoxItem['why']): boolean {
  if (petDef(g.id)) { givePet(w, s, g.id as PetId, 'traded'); return true; }
  const inst: ItemInst = { uid: w.loot.uids.n++, id: g.id, qty: 1 };
  if (itemDef(g.id)!.gun) {
    // Guns made on this front may have taken its number meanwhile: it gets a new one, and is written down before it is
    // measured, because its parts say how much room it needs.
    const made = g.gun ?? { ...gunRecord(w.armory, materialise(w, [{ id: g.id, qty: 1 }], s)[0].serial!)!, attachments: (g.atts ?? []).map(id => ({ id, dmgPct: itemDef(id)?.attachment?.fx.dmgPct ?? 0 })) };
    if (!g.gun) { w.armory.guns.delete(made.serial); made.owners.push({ id: s.id, name: s.name, from: w.time, to: null, kills: 0, kp: 0, how: 'bought' }); }
    const serial = serialFor(made.weapon, w.armory.nextSerial++);
    w.armory.guns.set(serial, { ...made, serial, holder: s.id });
    inst.serial = serial;
    inst.ammo = g.ammo ?? 0;
    if (!placeInBag(s.inv, sizer(w), inst)) { s.inv.items.delete(inst.uid); w.armory.guns.delete(serial); return false; }
    record(w.ledger, { t: w.time, kind: 'gunTaken', actor: s.id, weapon: made.weapon, serial, how: why === 'back' ? 'back' : 'bought', x: s.x, y: s.y });
    return true;
  }
  if (!placeInBag(s.inv, sizer(w), inst)) { s.inv.items.delete(inst.uid); return false; }
  if (why === 'bought') wearIfBare(w, s, inst.uid);
  return true;
}

// ── Each step ──────────────────────────────────────────────────────────────

/** Tell owners what came in, send stale offers home, and let the bot traders look round. */
export function exchangeTick(w: World): void {
  const x = w.exchange;
  for (const b of x.box) {
    if (b.told || !w.soldiers.has(b.to)) continue;
    b.told = true;
    w.events.push({ type: 'market', who: b.to, what: b.why, id: b.id, n: b.scrap ?? b.price });
  }
  if (w.time < x.botsAt || (x.shared && !EXCHANGE.online)) return;
  const first = !x.botsAt;
  x.botsAt = w.time + EXCHANGE.bots.every;
  for (const o of x.offers) if (o.by !== null && w.time - o.at > EXCHANGE.stay) giveBack(w, o);
  botTraders(w, x, first);
}

/** Names on the bots' stall: soldiers of Haven you never meet, not the bots you fight. */
const TRADERS = ['Old Marrow', 'Tin Lena', 'Dutch', 'Sister Quay', 'Pike', 'Nadia Coil', 'The Ferryman'];

/** Uncommon finds and up, never a legendary one: those are for soldiers to find and sell. */
const botGoods = () => [...ITEMS.values()].filter(d => tradeable(d.id) && d.rarity !== 'common' && d.rarity !== 'legendary');

function botTraders(w: World, x: Exchange, first: boolean): void {
  const B = EXCHANGE.bots, wares = botGoods(), pick = <T>(list: readonly T[]): T => list[Math.floor(x.rand() * list.length)];
  x.purse = Math.min(B.most, x.purse + (first ? 0 : (B.perMinute * B.every) / 60));
  // The stall: always one pet, and something different every few minutes.
  let stall = x.offers.filter(o => o.by === null);
  if (stall.length >= B.stall && x.rand() < 0.08) { drop(x, stall[0]); stall = stall.slice(1); x.rev++; }
  while (stall.length < B.stall) {
    const pet = !stall.some(o => petDef(o.goods.id)), d = pick(wares.filter(q => !stall.some(o => o.goods.id === q.id)));
    const fit = d.gun && x.rand() < 0.4 ? wares.filter(q => q.attachment?.fits.includes(d.gun!.cls)) : [];
    const goods: Goods = pet ? { id: pick(PETS).id } : { id: d.id, ...(fit.length ? { atts: [pick(fit).id] } : {}) };
    const o: Offer = { n: x.next++, side: 'sell', by: null, name: pick(TRADERS), goods, price: Math.round(worthOf(goods) * (1.05 + x.rand() * 0.35)), at: w.time };
    stall.push(o); x.offers.push(o); x.rev++;
  }
  // One of them looks over what soldiers offer: at the going rate or under, and the cheaper the sooner.
  const ask = pick(x.offers.filter(o => o.side === 'sell' && o.by !== null && w.time - o.at > B.every && o.price <= Math.min(x.purse, worthOf(o.goods))));
  if (ask && x.rand() < 0.5 - 0.42 * (ask.price / worthOf(ask.goods))) { drop(x, ask); deal(w, ask, null, pick(TRADERS), ask.price); x.rev++; }
  // And what they wish for, when it pays a little over.
  const wish = pick(x.offers.filter(o => o.side === 'buy' && w.time - o.at > B.every && o.price >= worthOf(o.goods) * 1.05 && itemDef(o.goods.id)?.rarity !== 'legendary'));
  if (wish && x.rand() < 0.15) { drop(x, wish); deal(w, { ...wish, by: null, name: pick(TRADERS), side: 'sell', goods: { id: wish.goods.id } }, wish.by, wish.name, wish.price); x.rev++; }
}

// ── What the Broker's screen shows ('market' online: sim/online.ts pattern, a whole answer when it changed) ──

export interface MarketOffer {
  n: number; side: 'sell' | 'buy'; id: string; price: number; guide: number; name: string;
  bot?: 1; mine?: 1;
  /** A gun's parts, tier, kills, skin and given name. */
  atts?: string[]; tier?: number; kills?: number; skin?: string; called?: string;
}
export interface MarketMsg {
  offers: MarketOffer[];
  box: { n: number; why: BoxItem['why']; id: string; scrap?: number }[];
  closed: 'shut' | 'guest' | 'service' | null;
  /** Things whose guide price moved: id → how much. */
  trend: Record<string, number>;
  /** The last prices paid, oldest first, for the things on the stall. */
  sold: Record<string, number[]>;
}

/** Cheapest offers shown per thing (more for guns, each one its own), and prices in the little chart. */
const SHOWN = 2, SHOWN_GUNS = 5, CHART = 12;

export function marketFor(w: World, s: Soldier): MarketMsg {
  const x = w.exchange, per = new Map<string, number>();
  const view = (o: Offer): MarketOffer => {
    const g = o.goods, atts = g.gun ? g.gun.attachments.map(a => a.id) : g.atts;
    return {
      n: o.n, side: o.side, id: g.id, price: o.price, guide: guideOf(x, g, w.time), name: o.name, ...(o.by === null ? { bot: 1 as const } : {}), ...(o.by === s.id ? { mine: 1 as const } : {}),
      ...(atts?.length ? { atts } : {}), ...(g.gun?.tier ? { tier: g.gun.tier } : {}), ...(g.gun ? { kills: Object.values(g.gun.kills).reduce((a, b) => a + (b ?? 0), 0) } : {}), ...(g.gun?.skin ? { skin: g.gun.skin } : {}), ...(g.gun?.name ? { called: g.gun.name } : {}),
    };
  };
  const offers = [...x.offers].sort((a, b) => a.price - b.price || a.n - b.n).filter(o => {
    if (o.by === s.id) return true;
    if (o.side === 'buy') return false;
    const n = (per.get(o.goods.id) ?? 0) + 1;
    per.set(o.goods.id, n);
    return n <= (itemDef(o.goods.id)?.gun ? SHOWN_GUNS : SHOWN);
  }).map(view);
  const moved: MarketMsg['trend'] = {}, sold: MarketMsg['sold'] = {};
  for (const id of new Set(x.sales.map(q => q.id))) {
    const k = trend(x, id, w.time);
    if (k !== 1) moved[id] = Math.round(k * 1000) / 1000;
    sold[id] = x.sales.filter(q => q.id === id).slice(-CHART).map(q => q.price);
  }
  return { offers, box: x.box.filter(b => b.to === s.id).map(b => ({ n: b.n, why: b.why, id: b.id, ...(b.scrap ? { scrap: b.scrap } : {}) })), closed: barred(w, s), trend: moved, sold };
}

/** One soldier's own dealings, for a front with no server: they are saved with the soldier (sim/save.ts). */
export interface TradeSave { offers: Offer[]; box: BoxItem[]; purse: number }
export function tradeOf(w: World, s: Soldier): TradeSave | undefined {
  const x = w.exchange;
  return x.shared || s.bot ? undefined : { offers: mine(x, s), box: x.box.filter(b => b.to === s.id), purse: Math.round(x.purse) };
}

import { applyBagOp } from './bag';
import { band, createExchange, EXCHANGE, guideOf, marketFor, offerSell, type Offer, taxOn, tradeable, tradeables, worthOf } from './exchange';
import { gunRecord } from './guns';
import { addToBag, inBag, placeInBag } from './inventory';
import { ITEMS, itemDef } from './items';
import { materialise, sizer } from './loot';
import { statsOf } from './ledger';
import { givePet, petCount } from './pets';
import { sanitizeBagOp } from './protocol';
import { MAP_PX } from './rules';
import { loadSoldier, saveSoldier } from './save';
import { sellPrice, STOCK } from './shop';
import { addSoldier, createWorld, drainEvents, type Soldier, step, type World } from './world';

/** Two soldiers at home with Scrap, and no bot traders unless asked for. */
const hall = (seed = 7, bots = false) => {
  const w = createWorld(seed, 0, 100000);
  w.zombies.length = 0; w.spawnCheckAt = Infinity;
  if (!bots) w.exchange.botsAt = Infinity;
  const [a, b] = ['a', 'b'].map(id => { const s = addSoldier(w, id, id.toUpperCase(), false); s.x = s.y = MAP_PX / 2; s.scrap = 5000; s.inv.items.forEach((_, uid) => { if (inBag(s.inv, uid)) { s.inv.items.delete(uid); s.inv.bag = s.inv.bag.filter(p => p.uid !== uid); } }); return s; });
  return { w, x: w.exchange, a, b };
};
const give = (w: World, s: Soldier, id: string): number => {
  const [it] = materialise(w, [{ id, qty: 1 }], s);
  expect(placeInBag(s.inv, sizer(w), it)).toBeTrue();
  return it.uid;
};
const has = (s: Soldier, id: string) => [...s.inv.items.values()].filter(i => i.id === id && inBag(s.inv, i.uid)).length;
/** Every Scrap there is, wherever it lies. */
const scrapIn = (w: World) => [...w.soldiers.values()].reduce((n, s) => n + (s.scrap ?? 0), 0) + w.exchange.offers.reduce((n, o) => n + (o.side === 'buy' ? o.price : 0), 0) + w.exchange.box.reduce((n, b) => n + (b.scrap ?? 0), 0);

describe('Warfare: the Exchange', () => {
  it('takes what Mags takes, and pets; never rounds, medicine, throwables, heads or Scrap', () => {
    for (const d of ITEMS.values()) expect(tradeable(d.id)).withContext(d.id).toBe(sellPrice({ uid: 1, id: d.id, qty: 1 }) > 0);
    for (const id of ['stray', 'crow', 'drone']) expect(tradeables()).toContain(id);
    for (const id of tradeables()) expect(worthOf({ id })).withContext(id).toBeGreaterThan(0);
    // Second hand is cheaper than new, and always better than selling to Mags.
    for (const o of STOCK.filter(q => q.qty === 1 && tradeable(q.id))) expect(worthOf({ id: o.id })).toBeLessThan(o.price);
    for (const id of tradeables()) if (itemDef(id)) expect(band(worthOf({ id }))[0]).withContext(id).toBeGreaterThan(sellPrice({ uid: 1, id, qty: 1 }));
  });

  it('sells: the thing leaves the bag at once, the buyer gets it, the seller gets the price less 2%', () => {
    const { w, x, a, b } = hall(), before = scrapIn(w);
    expect(applyBagOp(w, a, { op: 'xsell', uid: give(w, a, 'vest_soft'), price: 150 })).toBeTrue();
    expect(has(a, 'vest_soft')).toBe(0);
    const n = x.offers[0].n;
    expect(applyBagOp(w, a, { op: 'xbuy', n })).withContext('your own').toBeFalse();
    expect(applyBagOp(w, b, { op: 'xbuy', n })).toBeTrue();
    expect([...b.inv.items.values()].filter(i => i.id === 'vest_soft').length).toBe(1);
    expect(b.scrap).toBe(4850);
    expect(a.scrap).toBe(5000);
    step(w, 0.01);
    expect(drainEvents(w)).toContain({ type: 'market', who: 'a', what: 'sold', id: 'vest_soft', n: 147 });
    expect(applyBagOp(w, a, { op: 'xcollect' })).toBeTrue();
    expect(a.scrap).toBe(5147);
    expect(scrapIn(w)).toBe(before - taxOn(150));
    expect(x.offers.length + x.box.length).toBe(0);
    expect(applyBagOp(w, b, { op: 'xbuy', n })).withContext('sold already').toBeFalse();
  });

  it('meets offers by themselves, at the price of the one that was there first', () => {
    const { w, x, a, b } = hall();
    // A wish waits, then somebody sells for less: the wish's price is paid.
    expect(applyBagOp(w, b, { op: 'xwish', id: 'red_dot', price: 60 })).toBeTrue();
    expect(b.scrap).toBe(4940);
    expect(applyBagOp(w, a, { op: 'xsell', uid: give(w, a, 'red_dot'), price: 40 })).toBeTrue();
    expect(a.scrap).toBe(5000 + 60 - taxOn(60));
    expect(x.box.map(q => [q.to, q.why, q.id])).toEqual([['b', 'bought', 'red_dot']]);
    expect(applyBagOp(w, b, { op: 'xcollect' })).toBeTrue();
    expect(has(b, 'red_dot')).toBe(1);
    // Something is up for less than the wish: it is bought at its own price, the cheapest first.
    for (const price of [50, 45]) applyBagOp(w, a, { op: 'xsell', uid: give(w, a, 'red_dot'), price });
    expect(applyBagOp(w, b, { op: 'xwish', id: 'red_dot', price: 60 })).toBeTrue();
    expect(b.scrap).toBe(4940 - 45);
    expect(x.offers.map(o => o.price)).toEqual([50]);
  });

  it('gives everything back when you change your mind', () => {
    const { w, x, a } = hall();
    applyBagOp(w, a, { op: 'xsell', uid: give(w, a, 'knee_pads'), price: 30 });
    applyBagOp(w, a, { op: 'xwish', id: 'nvg', price: 800 });
    expect(a.scrap).toBe(4200);
    for (const o of [...x.offers]) expect(applyBagOp(w, a, { op: 'xback', n: o.n })).toBeTrue();
    expect([a.scrap, has(a, 'knee_pads'), x.offers.length, x.box.length]).toEqual([5000, 1, 0, 0]);
  });

  it('hands a gun on with its record, its paint and its parts, and its serial is never in two places', () => {
    const { w, x, a, b } = hall();
    const uid = give(w, a, 'hornet'), serial = a.inv.items.get(uid)!.serial!, g = gunRecord(w.armory, serial)!;
    Object.assign(g, { kp: 1200, tier: 2, name: 'Widow', skin: 'ash', attachments: [{ id: 'red_dot', dmgPct: 0 }], kills: { walker: 900 } });
    const guide = guideOf(x, { id: 'hornet', gun: g }, w.time);
    expect(guide).toBe(240 * 3 + 24);
    expect(applyBagOp(w, a, { op: 'xsell', uid, price: guide })).toBeTrue();
    expect(gunRecord(w.armory, serial)).toBeUndefined();
    expect(marketFor(w, b).offers[0]).toEqual(jasmine.objectContaining({ id: 'hornet', tier: 2, kills: 900, skin: 'ash', called: 'Widow', atts: ['red_dot'] }));
    expect(applyBagOp(w, b, { op: 'xbuy', n: x.offers[0].n })).toBeTrue();
    const got = [...b.inv.items.values()].find(i => i.id === 'hornet')!, now = gunRecord(w.armory, got.serial!)!;
    expect(now).toEqual(jasmine.objectContaining({ kp: 1200, tier: 2, name: 'Widow', skin: 'ash', holder: 'b', serial: got.serial }));
    expect(now.owners[now.owners.length - 1]).toEqual(jasmine.objectContaining({ id: 'b', how: 'bought', to: null }));
    expect([...w.armory.guns.values()].filter(q => q.name === 'Widow').length).toBe(1);
  });

  it('sells a pet, and the one that was out goes with it', () => {
    const { w, x, a, b } = hall();
    givePet(w, a, 'crow');
    expect(applyBagOp(w, a, { op: 'xsell', pet: 'crow', price: 1500 })).toBeTrue();
    expect([petCount(a, 'crow'), a.pets!.on]).toEqual([0, null]);
    expect(applyBagOp(w, a, { op: 'xsell', pet: 'crow', price: 1500 })).toBeFalse();
    expect(applyBagOp(w, b, { op: 'xbuy', n: x.offers[0].n })).toBeTrue();
    expect([petCount(b, 'crow'), b.pets!.on]).toEqual([1, 'crow']);
  });

  it('says no outside the price band, away from Haven, without the Scrap, and past six offers', () => {
    const { w, x, a } = hall(), uid = give(w, a, 'red_dot'), [lo, hi] = band(48);
    for (const price of [lo - 1, hi + 1]) expect(offerSell(w, a, { uid }, price)).withContext(`${price}`).toBeFalse();
    a.x = 100;
    expect(offerSell(w, a, { uid }, 48)).toBeFalse();
    a.x = MAP_PX / 2;
    a.scrap = 10;
    expect(applyBagOp(w, a, { op: 'xwish', id: 'red_dot', price: 48 })).toBeFalse();
    expect(applyBagOp(w, a, { op: 'xsell', uid: a.inv.equip.gun1!, price: 30 })).withContext('in the hand').toBeFalse();
    addToBag(a.inv, sizer(w), 'ammo_rifle', 60);
    const rounds = [...a.inv.items.values()].find(i => i.id === 'ammo_rifle')!;
    expect(applyBagOp(w, a, { op: 'xsell', uid: rounds.uid, price: 10 })).withContext('rounds').toBeFalse();
    expect(has(a, 'red_dot')).toBe(1);
    a.scrap = 5000;
    for (let i = 0; i < EXCHANGE.slots; i++) expect(applyBagOp(w, a, { op: 'xwish', id: 'nvg', price: 800 })).toBeTrue();
    expect(offerSell(w, a, { uid }, 48)).toBeFalse();
    expect(x.offers.length).toBe(EXCHANGE.slots);
  });

  it('keeps what has no room in the box until there is some', () => {
    const { w, x, a, b } = hall();
    applyBagOp(w, a, { op: 'xsell', uid: give(w, a, 'plate_heavy'), price: 800 });
    addToBag(b.inv, sizer(w), 'medkit', 99);
    expect(applyBagOp(w, b, { op: 'xbuy', n: x.offers[0].n })).toBeTrue();
    expect(has(b, 'plate_heavy')).toBe(0);
    expect(x.box.filter(q => q.to === 'b').length).toBe(1);
    expect(applyBagOp(w, b, { op: 'xcollect' })).toBeFalse();
    for (const i of [...b.inv.items.values()]) if (i.id === 'medkit') { b.inv.items.delete(i.uid); b.inv.bag = b.inv.bag.filter(p => p.uid !== i.uid); }
    expect(applyBagOp(w, b, { op: 'xcollect' })).toBeTrue();
    expect([...b.inv.items.values()].filter(i => i.id === 'plate_heavy').length).toBe(1);
  });

  it('lets the guide price follow three sales between soldiers, never a bot\'s', () => {
    const { w, x } = hall(), sale = (bot: boolean) => ({ id: 'red_dot', price: 72, ratio: 1.5, at: w.time, ...(bot ? { bot } : {}) });
    x.sales = [sale(true), sale(true), sale(true), sale(false), sale(false)];
    expect(guideOf(x, { id: 'red_dot' }, w.time)).toBe(48);
    x.sales.push(sale(false));
    expect(guideOf(x, { id: 'red_dot' }, w.time)).toBe(72);
    expect(guideOf(x, { id: 'red_dot' }, w.time + EXCHANGE.day + 1)).toBe(48);
  });

  it('fills the stall with bot traders, who pay only from a small purse', () => {
    const { w, x, a } = hall(7, true);
    step(w, 0.01);
    expect(x.offers.length).toBe(EXCHANGE.bots.stall);
    expect(x.offers.filter(o => ['stray', 'crow', 'drone'].includes(o.goods.id)).length).toBe(1);
    for (const o of x.offers) { expect(o.price).toBeGreaterThan(worthOf(o.goods)); expect(itemDef(o.goods.id)?.rarity).not.toBe('legendary'); }
    let earned = 0;
    a.scrap = 0;
    for (let t = 0; t < 3600; t += EXCHANGE.bots.every) {
      while (x.offers.filter(o => o.by === 'a').length < EXCHANGE.slots) x.offers.push({ n: x.next++, side: 'sell', by: 'a', name: 'A', goods: { id: 'plate_carrier' }, price: 200, at: w.time } as Offer);
      w.time += EXCHANGE.bots.every - 0.01;
      step(w, 0.02);
      applyBagOp(w, a, { op: 'xcollect' });
    }
    earned = a.scrap ?? 0;
    expect(earned).toBeGreaterThan(300);
    expect(earned).toBeLessThanOrEqual(EXCHANGE.bots.purse + 60 * EXCHANGE.bots.perMinute + 200);
    // A gun off the stall comes with papers and parts of its own.
    a.scrap = 9000;
    x.offers = [{ n: x.next++, side: 'sell', by: null, name: 'Dutch', goods: { id: 'hornet', atts: ['red_dot'] }, price: 300, at: w.time }];
    expect(applyBagOp(w, a, { op: 'xbuy', n: x.offers[0].n })).toBeTrue();
    const gun = [...a.inv.items.values()].find(i => i.id === 'hornet')!;
    expect(gunRecord(w.armory, gun.serial!)).toEqual(jasmine.objectContaining({ holder: 'a', attachments: [{ id: 'red_dot', dmgPct: 0 }] }));
  });

  it('is saved with a soldier who plays alone, and a tampered save makes nothing up', () => {
    const { w, x, a } = hall();
    const uid = give(w, a, 'longreach');
    gunRecord(w.armory, a.inv.items.get(uid)!.serial!)!.kp = 77;
    applyBagOp(w, a, { op: 'xsell', uid, price: 630 });
    applyBagOp(w, a, { op: 'xwish', id: 'nvg', price: 800 });
    x.box.push({ n: x.next++, to: 'a', why: 'sold', id: 'knife', price: 30, scrap: 30 });
    const save = JSON.parse(JSON.stringify(saveSoldier(w, a)));
    const q = hall(9);
    expect(loadSoldier(q.w, q.a, save)).toBeTrue();
    expect(q.x.offers.map(o => [o.side, o.goods.id, o.price, o.goods.gun?.kp])).toEqual([['sell', 'longreach', 630, 77], ['buy', 'nvg', 800, undefined]]);
    expect(q.x.box.length).toBe(1);
    save.trade = { offers: [null, { side: 'sell', goods: { id: 'ammo_rifle' }, price: 9 }, { side: 'gift', goods: { id: 'nvg' }, price: 9 }], box: [{ why: 'sold', id: 'nvg', scrap: 'x' }, 4], purse: 1e9 };
    const r = hall(10);
    expect(loadSoldier(r.w, r.a, save)).toBeTrue();
    expect([r.x.offers.length, r.x.box.length, r.x.purse]).toEqual([0, 0, EXCHANGE.bots.most]);
  });

  it('on a shared book asks for a saved soldier with some service, and crosses fronts', () => {
    const book = createExchange(1, true), one = hall(1), two = hall(2);
    book.botsAt = Infinity;
    one.w.exchange = two.w.exchange = book;
    one.w.soldiers.delete('b'); two.w.soldiers.delete('a'); // each on a front of their own
    const uid = give(one.w, one.a, 'mule12');
    expect(marketFor(one.w, one.a).closed).toBe('service');
    expect(offerSell(one.w, one.a, { uid }, 280)).toBeFalse();
    one.w.ledger.stats.get('a')!.zombieKills = two.w.ledger.stats.get('b')!.zombieKills = EXCHANGE.service.dead;
    one.a.guest = true;
    expect(marketFor(one.w, one.a).closed).toBe('guest');
    expect(offerSell(one.w, one.a, { uid }, 280)).toBeFalse();
    one.a.guest = false;
    expect(offerSell(one.w, one.a, { uid }, 280)).toBeTrue();
    expect(applyBagOp(two.w, two.b, { op: 'xbuy', n: book.offers[0].n })).toBeTrue();
    step(two.w, 0.01); step(one.w, 0.01);
    expect(drainEvents(one.w).some(e => e.type === 'market' && e.who === 'a')).toBeTrue();
    expect(saveSoldier(one.w, one.a).trade).toBeUndefined();
  });

  it('switched off, the shared book is shut and keeps what it holds; a front of its own trades on', () => {
    const { w, a, x } = hall(4), uid = give(w, a, 'mule12'), late = give(w, a, 'vigil');
    x.shared = true;
    w.ledger.stats.set('a', { ...statsOf(w.ledger, 'a'), zombieKills: EXCHANGE.service.dead });
    expect(offerSell(w, a, { uid }, 280)).toBeTrue();
    const flip = EXCHANGE as { online: boolean };
    flip.online = false;
    try {
      expect(marketFor(w, a).closed).toBe('shut');
      expect(offerSell(w, a, { uid: late }, 700)).toBeFalse();
      w.time += EXCHANGE.stay * 2; x.botsAt = 0;
      const held = JSON.stringify([x.offers, x.box]);
      step(w, 0.01);
      expect(JSON.stringify([x.offers, x.box])).toBe(held);
      x.shared = false;
      expect(marketFor(w, a).closed).toBeNull();
    } finally { flip.online = true; }
  });

  it('two thousand random deals: every gun and every Scrap is in one place, less the tax', () => {
    const { w, x, a, b } = hall(3), all = [a, b], pick = <T>(l: readonly T[]) => l[Math.floor(w.rand() * l.length)];
    for (const s of all) { s.scrap = 200000; for (const id of ['vigil', 'hornet', 'suppressor']) give(w, s, id); givePet(w, s, 'crow', 'traded'); }
    const count = () => [...ITEMS.values()].filter(d => tradeable(d.id)).reduce((n, d) => n + all.reduce((k, s) => k + [...s.inv.items.values()].filter(i => i.id === d.id).length, 0), 0)
      + all.reduce((n, s) => n + petCount(s, 'crow'), 0) + x.offers.filter(o => o.side === 'sell').length + x.box.filter(q => q.goods).length;
    const things = count(), scrap = scrapIn(w);
    let deals = 0;
    for (let i = 0; i < 2000; i++) {
      const s = pick(all), bag = s.inv.bag.map(p => p.uid), n = pick(x.offers)?.n ?? 1, near = (id: string) => Math.round(worthOf({ id }) * (0.8 + w.rand() * 0.4)), sold = pick(['vigil', 'hornet', 'suppressor', 'crow']);
      const uid = pick(bag) ?? 1, before = x.sales.length;
      applyBagOp(w, s, pick([{ op: 'xsell', uid, price: near(s.inv.items.get(uid)?.id ?? 'vigil') }, { op: 'xsell', pet: 'crow', price: near('crow') }, { op: 'xbuy', n }, { op: 'xwish', id: sold, price: near(sold) }, { op: 'xback', n }, { op: 'xcollect' }] as const));
      if (x.sales.length > before) deals++;
      const serials = [...w.armory.guns.keys(), ...x.offers.flatMap(o => o.goods.gun ?? []).map(g => g.serial), ...x.box.flatMap(q => q.goods?.gun ?? []).map(g => g.serial)];
      if (new Set(serials).size !== serials.length || count() !== things) return fail(`a thing was lost or doubled at deal ${i}`);
    }
    expect(deals).toBeGreaterThan(50);
    const tax = w.ledger.pending.filter(r => r.kind === 'dealTax').reduce((n, r) => n + r.n!, 0);
    expect(scrapIn(w) + tax).toBe(scrap);
  });

  it('lets only whole, known requests through', () => {
    expect(sanitizeBagOp({ op: 'xsell', uid: 4, price: 10, extra: 1 })).toEqual({ op: 'xsell', uid: 4, price: 10 });
    expect(sanitizeBagOp({ op: 'xsell', pet: 'crow', price: 10 })).toEqual({ op: 'xsell', pet: 'crow', price: 10 });
    expect(sanitizeBagOp({ op: 'xwish', id: 'nvg', price: 5 })).toEqual({ op: 'xwish', id: 'nvg', price: 5 });
    expect(sanitizeBagOp({ op: 'xbuy', n: 5 })).toEqual({ op: 'xbuy', n: 5 });
    for (const bad of [{ op: 'xsell', price: 10 }, { op: 'xsell', uid: 4, price: 1.5 }, { op: 'xsell', uid: 4, price: -1 }, { op: 'xsell', pet: 'dragon', uid: 4, price: 9 }, { op: 'xwish', id: 'scrap', price: 5 }, { op: 'xbuy' }, { op: 'xback', n: NaN }]) expect(sanitizeBagOp(bad)).withContext(JSON.stringify(bad)).toBeNull();
  });
});

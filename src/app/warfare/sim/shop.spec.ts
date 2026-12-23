import { applyBagOp, bestMedicine, reserveAmmo } from './bag';
import { gunRecord, gunSummary } from './guns';
import { addToBag, count, equipped } from './inventory';
import { itemDef } from './items';
import { statsOf } from './ledger';
import { hasRoomFor, materialise, sizer, spill, takeFromPile } from './loot';
import { sanitizeBagOp } from './protocol';
import { HAVEN_KEEPERS, HAVEN_RADIUS, MAP_PX, TILE } from './rules';
import { loadSoldier, saveSoldier } from './save';
import { buy, sell, SELL_VALUE, STOCK } from './shop';
import { addSoldier, createWorld, step } from './world';
import { RISEN, rise } from './zombies';

const front = () => {
  const w = createWorld(7, 0, 1000);
  w.zombies.length = 0; w.spawnCheckAt = Infinity;
  return { w, me: addSoldier(w, 'me', 'Me', false) };
};
const C = MAP_PX / 2;

describe("Warfare: Mags' store", () => {
  it('fronts rounds to a soldier with none and no Scrap, and to nobody else', () => {
    const { w, me } = front();
    const dry = () => { me.guns[0].ammo = 0; me.guns[1].ammo = 0; for (const p of [...me.inv.bag]) if (p && me.inv.items.get(p.uid)!.id.startsWith('ammo_')) { me.inv.items.delete(p.uid); me.inv.bag = me.inv.bag.filter(q => q !== p); } };
    step(w, 1 / 60);
    expect(reserveAmmo(me, 0)).toBe(90); // the start kit is plenty
    dry(); me.scrap = 500;
    step(w, 1 / 60);
    expect(reserveAmmo(me, 0)).toBe(0); // she sells to those who can pay
    me.scrap = 3;
    step(w, 1 / 60);
    expect(reserveAmmo(me, 0)).toBe(60);
    expect(reserveAmmo(me, 1)).toBeGreaterThan(0);
    dry();
    step(w, 1 / 60);
    expect(reserveAmmo(me, 0)).toBe(0); // once every two minutes
  });

  it('puts a first helmet straight on, and never replaces what you wear', () => {
    const { w, me } = front();
    me.scrap = 1000;
    expect(buy(w, me, 'helmet_bump')).toBeTrue();
    expect(equipped(me.inv, 'head')?.id).toBe('helmet_bump');
    expect(me.maxArmour).toBe(10);
    takeFromPile(w, me, spill(w, me.x, me.y, materialise(w, [{ id: 'helmet_heavy', qty: 1 }], me))!);
    expect(equipped(me.inv, 'head')?.id).toBe('helmet_bump');
    expect(count(me.inv, 'helmet_heavy')).toBe(1);
  });

  it('knows when a pile has nothing you can carry', () => {
    const { w, me } = front();
    const pile = spill(w, me.x, me.y, materialise(w, [{ id: 'hornet', qty: 1 }], me))!;
    expect(hasRoomFor(w, me, pile)).toBeTrue();
    while (addToBag(me.inv, sizer(w), 'beanie', 1) === 0);
    expect(hasRoomFor(w, me, pile)).toBeFalse();
    expect(takeFromPile(w, me, pile)).toBe(0);
    expect(pile.items.length).toBe(1); // what does not fit stays on the ground
  });

  it('puts a backpack on a bare back even when the bag is full, once', () => {
    const { w, me } = front();
    while (addToBag(me.inv, sizer(w), 'beanie', 1) === 0);
    const pile = spill(w, me.x, me.y, materialise(w, [{ id: 'backpack_assault', qty: 1 }], me))!;
    expect(hasRoomFor(w, me, pile)).toBeTrue();
    expect(takeFromPile(w, me, pile)).toBe(1);
    expect(equipped(me.inv, 'back')?.id).toBe('backpack_assault');
    expect(me.inv.bag.length).toBeGreaterThan(0);
  });

  it('sells for banked Scrap in Haven only, and refuses what you cannot afford or carry', () => {
    const { w, me } = front();
    expect(buy(w, me, 'medkit')).toBeFalse();
    me.scrap = 1000;
    expect(applyBagOp(w, me, { op: 'buy', id: 'medkit' })).toBeTrue();
    expect(me.scrap).toBe(950);
    expect(count(me.inv, 'medkit')).toBe(1);
    expect(buy(w, me, 'thermal')).toBeFalse();
    while (addToBag(me.inv, sizer(w), 'beanie', 1) === 0);
    while (addToBag(me.inv, sizer(w), 'red_dot', 1) === 0);
    const before = JSON.stringify(me.inv.bag);
    expect(buy(w, me, 'mule12')).toBeFalse();
    expect(JSON.stringify(me.inv.bag)).toBe(before);
    expect(me.scrap).toBe(950);
    me.x = C + HAVEN_RADIUS * 2;
    expect(buy(w, me, 'bandage')).toBeFalse();
  });

  it('a bought gun has its own record and can be held; a sold one leaves the bag for Scrap', () => {
    const { w, me } = front();
    me.scrap = 350;
    expect(buy(w, me, 'mule12')).toBeTrue();
    const gun = [...me.inv.items.values()].find(i => i.id === 'mule12')!;
    expect(gunRecord(w.armory, gun.serial!)!.holder).toBe('me');
    expect(applyBagOp(w, me, { op: 'equip', uid: gun.uid, slot: 'gun1' })).toBeTrue();
    expect(me.guns[0].id).toBe('mule12');
    expect(sell(w, me, gun.uid)).toBeFalse(); // held
    const old = [...me.inv.items.values()].find(i => i.id === 'ridgeback')!;
    expect(sell(w, me, old.uid)).toBeTrue();
    expect(me.scrap).toBe(SELL_VALUE.common);
    expect(gunRecord(w.armory, old.serial!)).toBeDefined(); // the record is never lost
  });

  it('never pays more for a thing than half its price', () => {
    for (const o of STOCK) expect(SELL_VALUE[itemDef(o.id)!.rarity]).withContext(o.id).toBeLessThanOrEqual(itemDef(o.id)!.stack > 1 ? Infinity : o.price / 2);
  });

  it('only known offers pass the wire', () => {
    expect(sanitizeBagOp({ op: 'buy', id: 'medkit' })).toEqual({ op: 'buy', id: 'medkit' });
    expect(sanitizeBagOp({ op: 'buy', id: '__proto__' })).toBeNull();
    expect(sanitizeBagOp({ op: 'sell', uid: 3 })).toEqual({ op: 'sell', uid: 3 });
  });

  it('the keepers stand inside Haven', () => {
    for (const k of HAVEN_KEEPERS) expect(Math.hypot(k.dx, k.dy) * TILE).toBeLessThan(HAVEN_RADIUS - TILE);
  });
});

describe('Warfare: the heal key', () => {
  it('picks the antidote when infected, else the smallest medicine that covers the wound', () => {
    const { w, me } = front();
    addToBag(me.inv, sizer(w), 'medkit', 1);
    expect(bestMedicine(me)).toBeNull();
    me.hp = 80; expect(bestMedicine(me)!.id).toBe('bandage');
    me.hp = 20; expect(bestMedicine(me)!.id).toBe('medkit');
    addToBag(me.inv, sizer(w), 'antidote', 1);
    me.infection = { since: 0, until: 9999, by: 'z:1', byKind: 'walker' };
    expect(bestMedicine(me)!.id).toBe('antidote');
  });
});

describe('Warfare: a soldier saved and brought back', () => {
  it('keeps Scrap, gear, guns with their records and attachments, and lifetime totals', () => {
    const { w, me } = front();
    me.scrap = 777;
    for (const id of ['vest_soft', 'red_dot']) addToBag(me.inv, sizer(w), id, 1);
    const find = (id: string) => [...me.inv.items.values()].find(i => i.id === id)!;
    applyBagOp(w, me, { op: 'equip', uid: find('vest_soft').uid, slot: 'vest' });
    applyBagOp(w, me, { op: 'attach', uid: find('red_dot').uid, gun: find('ridgeback').uid });
    gunRecord(w.armory, me.guns[0].serial)!.kp = 123;
    me.guns[0].ammo = 7;
    statsOf(w.ledger, 'me').kills = 12;
    const rounds = reserveAmmo(me, 0);
    const raw = JSON.parse(JSON.stringify(saveSoldier(w, me)));

    const next = front();
    addSoldier(next.w, 'other', 'Other', true);
    expect(loadSoldier(next.w, next.me, raw)).toBeTrue();
    const b = next.me;
    expect(b.scrap).toBe(777);
    expect(b.maxArmour).toBe(25);
    expect(equipped(b.inv, 'vest')!.id).toBe('vest_soft');
    expect(b.guns[0].ammo).toBe(7);
    expect(reserveAmmo(b, 0)).toBe(rounds);
    const rec = gunRecord(next.w.armory, b.guns[0].serial)!;
    expect(rec.kp).toBe(123);
    expect(rec.attachments.map(a => a.id)).toEqual(['red_dot']);
    expect(statsOf(next.w.ledger, 'me').kills).toBe(12);
    // No two guns on the front share a serial, and dying after a load still re-arms.
    expect(next.w.soldiers.get('other')!.guns[0].serial).not.toBe(b.guns[0].serial);
    for (let i = 0; i < 60; i++) step(next.w, 1 / 60);
    expect(b.alive).toBeTrue();
  });

  it('refuses junk and drops items that no longer exist', () => {
    const { w, me } = front();
    for (const bad of [null, 3, {}, { v: 1 }, { v: 1, items: [], bag: [], records: [], guns: [{}, {}], equip: {} }]) expect(loadSoldier(w, me, bad)).toBeFalse();
    expect(me.guns[0].id).toBe('ridgeback');
    const raw = JSON.parse(JSON.stringify(saveSoldier(w, me)));
    raw.items.push({ uid: 9999, id: 'moon_gun', qty: 1 });
    raw.bag.push({ uid: 9999, x: 0, y: 3, rot: false });
    expect(loadSoldier(w, me, raw)).toBeTrue();
    expect([...me.inv.items.values()].some(i => i.id === 'moon_gun')).toBeFalse();
  });

  it('reads past damage in a save, and starts you fresh when it cannot, instead of failing on every visit', () => {
    const { w, me } = front();
    const good = () => JSON.parse(JSON.stringify(saveSoldier(w, me)));
    const torn = good();
    torn.bag[0] = null; torn.items.push(null); torn.bounties = { heads: 5, mine: [null] };
    for (const g of torn.records) { g.attachments = [null, { id: 'gone' }]; g.owners = [null]; delete g.trophies; }
    const one = front();
    expect(loadSoldier(one.w, one.me, torn)).toBeTrue();
    step(one.w, 1 / 60);
    expect(gunSummary(one.w.armory, one.me.guns[0].serial)?.attachments).toEqual([]);

    const broken = good();
    Object.defineProperty(broken, 'stats', { get: () => { throw new Error('unreadable'); } });
    spyOn(console, 'warn');
    const two = front(), serial = two.me.guns[0].serial;
    expect(loadSoldier(two.w, two.me, broken)).toBeFalse();
    expect(two.me.guns[0].serial).toBe(serial);
    expect(gunRecord(two.w.armory, serial)).toBeDefined();
    step(two.w, 1 / 60);
    expect(two.me.inv.bag.length).toBeGreaterThan(0);
  });

  it('dying is saved too: the banked Scrap and totals stay, the gear does not come back', () => {
    const { w, me } = front();
    me.scrap = 300;
    addToBag(me.inv, sizer(w), 'medkit', 1);
    statsOf(w.ledger, 'me').deaths = 2;
    me.alive = false;
    const raw = JSON.parse(JSON.stringify(saveSoldier(w, me)));
    const next = front();
    expect(loadSoldier(next.w, next.me, raw)).toBeTrue();
    expect(next.me.scrap).toBe(300);
    expect(statsOf(next.w.ledger, 'me').deaths).toBe(2);
    expect([...next.me.inv.items.values()].some(i => i.id === 'medkit')).toBeFalse();
    expect(next.me.guns[0].id).toBe('ridgeback');
  });
});

describe('Warfare: giving up the zombie minute', () => {
  it('holding use for a second puts you back in Haven', () => {
    const { w, me } = front();
    rise(w, me, 'z:1', 'walker');
    me.input = { ...me.input, use: true };
    for (let i = 0; i < 60 * RISEN.quitS + 2; i++) step(w, 1 / 60);
    expect(me.risen).toBeFalsy();
    expect(me.alive && me.inSafe).toBeTrue();
  });
});

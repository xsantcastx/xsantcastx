import { applyBagOp, refreshGear, reserveAmmo } from './bag';
import { loadSoldier, saveSoldier } from './save';
import { addToBag, allItems, bagRows, count, createInventory, defSize, equip, findSpot, moveInBag, newItem, placeInBag, spend } from './inventory';
import { ARMOUR_CAP, CLASS_SIZE, type EquipSlot, GEAR_SIZE, GUN_CLASS, gunSize, gunStats, ITEMS, itemDef } from './items';
import { bankValuables, deathDrop, lootTick, materialise, nearestCrate, RARE_PITY, rollTable, searchCrate, sizer, TABLES, tableOdds, takeFromPile } from './loot';
import { Tile } from './map';
import { TILE, WEAPONS } from './rules';
import { addSoldier, createWorld, step, type SoldierInput, type World } from './world';

const idle = (over: Partial<SoldierInput> = {}): SoldierInput => ({ mx: 0, my: 0, aim: 0, fire: false, reload: false, swap: null, ...over });

describe('Warfare items: one size rule for everything', () => {
  it('sizes every gun by its class and every gear piece by its slot', () => {
    for (const d of ITEMS.values()) {
      if (d.gun) expect([d.w, d.h]).withContext(d.id).toEqual(CLASS_SIZE[GUN_CLASS[d.gun.weapon]]);
      if (d.kind === 'gear' && d.slot) expect([d.w, d.h]).withContext(d.id).toEqual(GEAR_SIZE[d.slot as keyof typeof GEAR_SIZE]);
      if (d.attachment?.mount === 'mag') expect(d.h).withContext(d.id).toBeGreaterThanOrEqual(2);
      if (d.id.startsWith('scope') || d.attachment?.fx.silenced) expect([d.w, d.h]).withContext(d.id).toEqual([2, 1]);
      expect(d.found).withContext(d.id).toBeTruthy();
      expect(d.use).withContext(d.id).toBeTruthy();
    }
  });

  it('has a catalogue entry for every gun the sim can fire', () => {
    for (const id of Object.keys(WEAPONS)) expect(ITEMS.get(id)?.gun?.weapon).withContext(id).toBe(id as never);
  });

  it('reads a Forge skin (<base>_<skin>) as its base piece', () => {
    expect(itemDef('jacket_field_urban')?.id).toBe('jacket_field');
    expect(itemDef('helmet_combat_tan')?.gear?.armour).toBe(25);
    expect(itemDef('nonsense')).toBeUndefined();
  });

  it('makes a gun longer with a can and taller with a long mag (Tarkov rule)', () => {
    expect(gunSize('ridgeback', [])).toEqual([4, 2]);
    expect(gunSize('ridgeback', ['suppressor', 'ext_mag_rifle', 'red_dot'])).toEqual([5, 3]);
  });

  it('changes the gun with its attachments: a can silences, a drum doubles the magazine', () => {
    const st = gunStats('ridgeback', ['suppressor', 'drum_rifle', 'heartbeat_sensor']);
    expect(st.silenced).toBeTrue();
    expect(st.magazine).toBe(60);
    expect(st.heartbeat).toBeTrue();
    expect(st.noiseMul).toBeLessThan(1);
  });

  it('every loot table names only real items and real tables', () => {
    for (const [name, t] of Object.entries(TABLES)) for (const r of t.rolls) {
      if (r.table) expect(TABLES[r.table]).withContext(`${name} -> ${r.table}`).toBeDefined();
      else if (r.id) expect(ITEMS.has(r.id)).withContext(`${name} -> ${r.id}`).toBeTrue();
    }
    const odds = tableOdds('crate');
    expect(odds.get('ammo_rifle')!).toBeGreaterThan(odds.get('thermal')!);
  });
});

describe('Warfare bag: Tarkov-style grid', () => {
  it('places loot rows-first and turns it when only a turned spot is free', () => {
    const inv = createInventory();
    expect(addToBag(inv, defSize, 'plate_carrier', 1)).toBe(0); // 3x3 at 0,0
    const sniper = newItem(inv, 'longreach');
    const spot = findSpot(inv, defSize, sniper)!;
    expect([spot.x, spot.y, spot.rot]).toEqual([3, 0, false]);
    expect(bagRows(inv)).toBe(4);
  });

  it('tops up stacks before taking new cells, hands back what does not fit, and spends smallest stacks first', () => {
    const inv = createInventory();
    expect(addToBag(inv, defSize, 'ammo_rifle', 400)).toBe(0);
    expect(inv.bag.length).toBe(2);
    expect(count(inv, 'ammo_rifle')).toBe(400);
    expect(spend(inv, 'ammo_rifle', 145)).toBe(145);
    expect(count(inv, 'ammo_rifle')).toBe(255);
    // Fill the bag: 40 cells, then the rest comes back.
    expect(addToBag(inv, defSize, 'scrap', 500 * 45)).toBeGreaterThan(0);
  });

  it('grows the bag with a backpack and will not take it off while its rows are full', () => {
    const inv = createInventory();
    addToBag(inv, defSize, 'backpack_assault', 1);
    const pack = [...inv.items.values()][0];
    expect(equip(inv, defSize, pack.uid, 'back')).toBeTrue();
    expect(bagRows(inv)).toBe(7);
    addToBag(inv, defSize, 'medkit', 1);
    const kit = [...inv.items.values()].find(i => i.id === 'medkit')!;
    expect(moveInBag(inv, defSize, kit.uid, 0, 5, false)).toBeTrue();
    expect(moveInBag(inv, defSize, pack.uid, 4, 0, false)).toBeFalse(); // the medkit sits in row 5
  });

  it('only lets an item into a slot it belongs in', () => {
    const inv = createInventory();
    addToBag(inv, defSize, 'helmet_combat', 1);
    const helmet = [...inv.items.values()][0];
    expect(equip(inv, defSize, helmet.uid, 'vest')).toBeFalse();
    expect(equip(inv, defSize, helmet.uid, 'head')).toBeTrue();
    expect(inv.bag.length).toBe(0);
  });
});

describe('Warfare loot: crates, drops, death bags, Scrap', () => {
  it('rolls the same loot for the same seed', () => {
    const a = rollTable(mulberry(5), 'crate', 20).drops;
    const b = rollTable(mulberry(5), 'crate', 20).drops;
    expect(a).toEqual(b);
    expect(a.length).toBeGreaterThan(0);
  });

  it('starts a soldier with both guns in hand and rounds in the bag', () => {
    const w = createWorld(3, 0);
    const me = addSoldier(w, 'me', 'Tester', false);
    expect(me.inv.equip.gun1).toBeDefined();
    expect(me.inv.equip.sidearm).toBeDefined();
    expect(reserveAmmo(me, 0)).toBe(90);
    expect(reserveAmmo(me, 1)).toBe(36);
  });

  it('reloads only from the bag', () => {
    const w = createWorld(3, 0);
    const me = addSoldier(w, 'me', 'Tester', false);
    me.inSafe = false;
    me.scrap = 100; // not broke, so Mags fronts nothing (sim/shop.ts RATION)
    me.guns[0].ammo = 0;
    spend(me.inv, 'ammo_rifle', 1000);
    w.soldiers.get('me')!.input = idle({ reload: true });
    for (let i = 0; i < 200; i++) step(w, 1 / 60);
    expect(me.guns[0].ammo).toBe(0);
  });

  it('spills a crate at its foot, refuses a second search, and pays a rare by the pity count', () => {
    const w = createWorld(3, 0);
    const me = addSoldier(w, 'me', 'Tester', false);
    const n = w.map.size;
    const tile = w.map.tiles.findIndex(t => t === Tile.Crate);
    me.x = (tile % n + 0.5) * TILE + TILE; me.y = (Math.floor(tile / n) + 0.5) * TILE;
    expect(nearestCrate(w, me.x, me.y)).toBe(tile);
    searchCrate(w, me, tile);
    expect(nearestCrate(w, me.x, me.y)).not.toBe(tile);
    me.pity = RARE_PITY - 1;
    w.loot.crates.clear();
    const before = w.loot.piles.length;
    searchCrate(w, me, tile);
    expect(me.pity).toBe(0);
    expect(w.loot.piles.length).toBe(before + 1);
  });

  it('a found gun keeps a record of its own and becomes yours when picked up', () => {
    const w = createWorld(3, 0);
    const me = addSoldier(w, 'me', 'Tester', false);
    me.inSafe = false;
    const found = rollTableGun(w); // a crate find: it gets a serial and a record
    const pile = { id: 99, x: me.x, y: me.y, items: [found], until: w.time + 60 };
    w.loot.piles.push(pile);
    expect(takeFromPile(w, me, pile)).toBe(1);
    expect(w.armory.guns.get(found.serial!)!.holder).toBe('me');
    expect(w.armory.guns.get(found.serial!)!.owners.at(-1)!.how).toBe('found');
  });

  it('fits an attachment to the gun in hand and gives the old one back', () => {
    const w = createWorld(3, 0);
    const me = addSoldier(w, 'me', 'Tester', false);
    addToBag(me.inv, sizer(w), 'red_dot', 1);
    addToBag(me.inv, sizer(w), 'holo', 1);
    const gun = me.inv.equip.gun1!;
    const dot = [...me.inv.items.values()].find(i => i.id === 'red_dot')!;
    const holo = [...me.inv.items.values()].find(i => i.id === 'holo')!;
    expect(applyBagOp(w, me, { op: 'attach', uid: dot.uid, gun })).toBeTrue();
    expect(applyBagOp(w, me, { op: 'attach', uid: holo.uid, gun })).toBeTrue();
    expect(w.armory.guns.get(me.guns[0].serial)!.attachments.map(a => a.id)).toEqual(['holo']);
    expect(count(me.inv, 'red_dot')).toBe(1);
    // A pistol can does not fit the rifle.
    addToBag(me.inv, sizer(w), 'scope_8x', 1);
    const s8 = [...me.inv.items.values()].find(i => i.id === 'scope_8x')!;
    expect(applyBagOp(w, me, { op: 'attach', uid: s8.uid, gun })).toBeFalse();
  });

  it('never empties a hand, so a gun can not be copied', () => {
    const w = createWorld(3, 0);
    const me = addSoldier(w, 'me', 'Tester', false), gun = me.inv.equip.gun1!, serial = me.guns[0].serial;
    expect(applyBagOp(w, me, { op: 'equip', uid: gun, slot: 'gun2' })).toBeFalse();
    for (let i = 0; i < 60 * 6; i++) step(w, 1 / 60);
    expect(allItems(me.inv).filter(i => i.serial === serial).length).toBe(1);
    // With a second long gun they trade places.
    const [spare] = materialise(w, [{ id: 'hornet', qty: 1 }], me);
    placeInBag(me.inv, sizer(w), spare);
    expect(applyBagOp(w, me, { op: 'equip', uid: spare.uid, slot: 'gun2' })).toBeTrue();
    expect(applyBagOp(w, me, { op: 'equip', uid: gun, slot: 'gun2' })).toBeTrue();
    expect(me.guns[0].id).toBe('hornet');
    expect(allItems(me.inv).filter(i => i.serial).length).toBe(3);
  });

  it('leaves what you lay down for a friend, and never strands what is in a pack', () => {
    const w = createWorld(3, 0);
    const me = addSoldier(w, 'me', 'Tester', false), pal = addSoldier(w, 'pal', 'Friend', false);
    pal.x = me.x + 40 * TILE; pal.y = me.y;
    // Lay down a small second box: the start kit's rounds stay, so Mags has no reason to front you more in Haven.
    const box = newItem(me.inv, 'ammo_rifle', 10), n = box.qty;
    placeInBag(me.inv, sizer(w), box);
    const had = count(me.inv, 'ammo_rifle');
    expect(applyBagOp(w, me, { op: 'drop', uid: box.uid })).toBeTrue();
    lootTick(w);
    expect(count(me.inv, 'ammo_rifle')).toBe(had - n);
    const { x, y } = me; me.x = pal.x; me.y = pal.y; pal.x = x; pal.y = y;
    const his = count(pal.inv, 'ammo_rifle');
    lootTick(w);
    expect(count(pal.inv, 'ammo_rifle')).toBe(his + n);

    addToBag(me.inv, sizer(w), 'backpack_assault', 1);
    const pack = allItems(me.inv).find(i => i.id === 'backpack_assault')!;
    expect(applyBagOp(w, me, { op: 'equip', uid: pack.uid, slot: 'back' })).toBeTrue();
    addToBag(me.inv, sizer(w), 'medkit', 1);
    const kit = allItems(me.inv).find(i => i.id === 'medkit')!;
    expect(applyBagOp(w, me, { op: 'move', uid: kit.uid, x: 0, y: bagRows(me.inv) - 2, rot: false })).toBeTrue();
    expect(applyBagOp(w, me, { op: 'drop', uid: pack.uid })).toBeFalse();
    expect(applyBagOp(w, me, { op: 'drop', uid: kit.uid })).toBeTrue();
    expect(applyBagOp(w, me, { op: 'drop', uid: pack.uid })).toBeTrue();
  });

  it('takes the armour off with the plate, and lays rounds a full bag cannot hold on the ground', () => {
    const w = createWorld(3, 0);
    const me = addSoldier(w, 'me', 'Tester', false);
    me.inv.bag = []; for (const i of allItems(me.inv)) if (!i.serial) me.inv.items.delete(i.uid);
    addToBag(me.inv, sizer(w), 'vest_soft', 1);
    const on = allItems(me.inv).find(i => i.id === 'vest_soft')!;
    expect(applyBagOp(w, me, { op: 'equip', uid: on.uid, slot: 'vest' })).toBeTrue();
    me.armour = me.maxArmour;
    expect(applyBagOp(w, me, { op: 'move', uid: on.uid, x: 0, y: 0, rot: false })).toBeTrue();
    expect(me.armour).toBe(0);

    // A long mag comes off with room in the bag for the mag and for nothing else.
    w.armory.guns.get(me.guns[0].serial)!.attachments = [{ id: 'ext_mag_rifle', dmgPct: 0 }];
    const before = me.guns[0].ammo = gunStats('ridgeback', ['ext_mag_rifle']).magazine;
    addToBag(me.inv, sizer(w), 'ext_mag_rifle', 1);
    while (addToBag(me.inv, sizer(w), 'bandage', 1) === 0);
    me.inv.bag = me.inv.bag.filter(q => me.inv.items.get(q.uid)!.id !== 'ext_mag_rifle');
    expect(applyBagOp(w, me, { op: 'detach', gun: me.inv.equip.gun1!, mount: 'mag' })).toBeTrue();
    expect(me.guns[0].ammo).toBe(30);
    const lying = w.loot.piles.flatMap(p => p.items).filter(i => i.id === 'ammo_rifle').reduce((a, i) => a + i.qty, 0);
    expect(me.guns[0].ammo + count(me.inv, 'ammo_rifle') + lying).toBe(before);
  });

  it('drops the bag where you die and banks valuables in a safe zone', () => {
    const w = createWorld(3, 0);
    const me = addSoldier(w, 'me', 'Tester', false);
    addToBag(me.inv, sizer(w), 'cash_box', 1);
    addToBag(me.inv, sizer(w), 'scrap', 40);
    expect(bankValuables(w, me)).toBe(190);
    expect(me.scrap).toBe(190);
    addToBag(me.inv, sizer(w), 'medkit', 1);
    const pile = deathDrop(w, me)!;
    expect(pile.of).toBe('me');
    expect(pile.items.some(i => i.id === 'medkit')).toBeTrue();
    expect(me.inv.equip.gun1).toBeDefined(); // guns in hand follow the kill rules, not the bag
  });

  it('heals over time with a bandage from the bag', () => {
    const w = createWorld(3, 0);
    const me = addSoldier(w, 'me', 'Tester', false);
    me.hp = 50;
    const band = [...me.inv.items.values()].find(i => i.id === 'bandage')!;
    expect(applyBagOp(w, me, { op: 'use', uid: band.uid })).toBeTrue();
    for (let i = 0; i < 60 * 3; i++) step(w, 1 / 60);
    expect(me.hp).toBeGreaterThanOrEqual(75);
    expect(count(me.inv, 'bandage')).toBe(1);
  });

  it('adds worn armour across tiers and caps a full heavy set at the orb size', () => {
    const w = createWorld(7);
    const me = addSoldier(w, 'tank', 'Tank', false);
    for (const id of ['helmet_heavy', 'plate_heavy', 'shirt_ballistic', 'legs_heavy']) {
      addToBag(me.inv, defSize, id, 1);
      const inst = [...me.inv.items.values()].find(i => i.id === id)!;
      expect(applyBagOp(w, me, { op: 'equip', uid: inst.uid, slot: itemDef(id)!.slot as EquipSlot })).toBeTrue();
    }
    refreshGear(me);
    expect(me.maxArmour).toBe(ARMOUR_CAP);
  });
});

function mulberry(a: number): () => number {
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

function rollTableGun(w: World) {
  return materialise(w, [{ id: 'hornet', qty: 1 }], { x: 0, y: 0 })[0];
}

describe('Warfare ammo: one box per calibre (owner playtest 2026-12-24)', () => {
  it('fits a whole trip of rounds in one cell', () => {
    for (const c of ['rifle', 'pistol', 'shell', 'heavy'] as const) {
      const d = itemDef(`ammo_${c}`)!;
      expect([d.w, d.h]).toEqual([1, 1]);
      expect(d.stack).withContext(c).toBeGreaterThanOrEqual(WEAPONS[Object.values(WEAPONS).find(g => g.calibre === c)!.id].magazine * 8);
    }
  });

  it('joins boxes saved under the old, smaller size when the save is read, and keeps every round', () => {
    const w = createWorld(7, 0, 100), me = addSoldier(w, 'me', 'me', false);
    const before = count(me.inv, 'ammo_rifle');
    for (let i = 0; i < 5; i++) expect(placeInBag(me.inv, sizer(w), newItem(me.inv, 'ammo_rifle', 60))).toBeTrue();
    const boxes = (s: typeof me) => s.inv.bag.filter(p => s.inv.items.get(p.uid)!.id === 'ammo_rifle').length;
    expect(boxes(me)).toBeGreaterThanOrEqual(5);
    const w2 = createWorld(7, 0, 100), you = addSoldier(w2, 'me', 'me', false);
    expect(loadSoldier(w2, you, JSON.parse(JSON.stringify(saveSoldier(w, me))))).toBeTrue();
    expect(count(you.inv, 'ammo_rifle')).toBe(before + 300);
    expect(boxes(you)).toBe(Math.ceil((before + 300) / itemDef('ammo_rifle')!.stack));
  });
});

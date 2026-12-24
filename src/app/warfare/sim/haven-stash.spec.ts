import { applyBagOp } from './bag';
import { addToBag, equipped, inBag, newItem, placeInBag } from './inventory';
import { circleFree } from './map';
import { sizer } from './loot';
import { kitNow, kitView, readKits } from './kits';
import { sanitizeBagOp } from './protocol';
import { HAVEN_KEEPERS, HAVEN_STASH, MAP_PX, TILE } from './rules';
import { loadSoldier, saveSoldier } from './save';
import { applyStash, nextPagePrice, STASH, STASH_PAGES, stashOf, stashState } from './stash';
import { materialise } from './loot';
import { transferGun } from './guns';
import { addSoldier, createWorld, type Soldier, step, type World } from './world';

function home(): { w: World; me: Soldier } {
  const w = createWorld(5, 0), me = addSoldier(w, 'me', 'Me', false);
  Object.assign(me, { x: MAP_PX / 2, y: MAP_PX / 2, inSafe: true });
  return { w, me };
}
const give = (w: World, s: Soldier, id: string, n = 1): number => { addToBag(s.inv, sizer(w), id, n); return Math.max(...s.inv.items.keys()); };
function giveGun(w: World, s: Soldier, id: string): number {
  const [gun] = materialise(w, [{ id, qty: 1 }], s);
  placeInBag(s.inv, sizer(w), gun);
  transferGun(w.armory, w.ledger, w.time, gun.serial!, s, 'found');
  return gun.uid;
}
const stored = (s: Soldier) => (s.stash?.pages ?? []).flatMap(p => [...p.items.values()]);
/** Everything they own, by id: moving things about must never change it. */
function owned(s: Soldier): Record<string, number> {
  const n: Record<string, number> = {};
  for (const i of [...s.inv.items.values(), ...stored(s)]) n[i.id] = (n[i.id] ?? 0) + i.qty;
  return n;
}
/** Every item lies in exactly one place, and no two share a cell. */
function sound(w: World, s: Soldier): void {
  const seen = new Set<number>(), serials = new Set<string>(), size = sizer(w);
  for (const inv of [s.inv, ...stashOf(w, s).pages]) {
    const cells = new Set<string>(), worn = Object.values(inv.equip);
    expect(inv.items.size).toBe(inv.bag.length + worn.length);
    for (const [uid, it] of inv.items) {
      expect(seen.has(uid)).toBeFalse(); seen.add(uid);
      if (it.serial) { expect(serials.has(it.serial)).toBeFalse(); serials.add(it.serial); }
      expect(it.qty).toBeGreaterThan(0);
    }
    for (const p of inv.bag) {
      const [a, b] = size(inv.items.get(p.uid)!), [cw, ch] = p.rot ? [b, a] : [a, b];
      expect(p.x + cw).toBeLessThanOrEqual(10);
      if (inv.rows) expect(p.y + ch).toBeLessThanOrEqual(inv.rows);
      for (let y = p.y; y < p.y + ch; y++) for (let x = p.x; x < p.x + cw; x++) { expect(cells.has(`${x},${y}`)).toBeFalse(); cells.add(`${x},${y}`); }
    }
  }
}

describe('the stash', () => {
  it('keeps what you put in through your death, and what you carried is lost', () => {
    const { w, me } = home();
    const vest = give(w, me, 'plate_heavy'), dot = give(w, me, 'red_dot');
    expect(applyBagOp(w, me, { op: 'stash', uid: vest, page: 0 })).toBeTrue();
    // One shot from somebody three steps away.
    const foe = addSoldier(w, 'foe', 'Foe', false);
    Object.assign(me, { x: MAP_PX / 2 + 640, inSafe: false, shieldUntil: 0, hp: 1, armour: 0 });
    Object.assign(foe, { x: me.x + 3 * TILE, y: me.y, inSafe: false, shieldUntil: 0 });
    foe.input = { ...foe.input, aim: Math.PI, fire: true };
    for (let i = 0; i < 120 && me.alive; i++) step(w, 1 / 60);
    foe.input = { ...foe.input, fire: false };
    expect(me.alive).toBeFalse();
    for (let i = 0; i < 60 * 40 && !me.alive; i++) step(w, 1 / 60);
    expect(me.alive).toBeTrue();
    expect(stored(me).map(i => i.id)).toEqual(['plate_heavy']);
    expect(me.inv.items.has(dot)).toBeFalse();
  });

  it('opens only for a living soldier in Haven, and never takes the gun in your hands, heads or Scrap', () => {
    const { w, me } = home(), dot = give(w, me, 'red_dot');
    me.x += 640;
    expect(applyBagOp(w, me, { op: 'stash', uid: dot, page: 0 })).toBeFalse();
    me.x -= 640;
    for (const slot of ['gun1', 'sidearm'] as const) expect(applyBagOp(w, me, { op: 'stash', uid: equipped(me.inv, slot)!.uid, page: 0 })).toBeFalse();
    const sack = newItem(me.inv, 'bounty_sack', 1, { head: 1 });
    placeInBag(me.inv, sizer(w), sack);
    expect(applyBagOp(w, me, { op: 'stash', uid: sack.uid, page: 0 })).toBeFalse();
    expect(applyBagOp(w, me, { op: 'stash', uid: give(w, me, 'scrap', 5), page: 0 })).toBeFalse();
    expect(applyBagOp(w, me, { op: 'stash', uid: dot, page: 0 })).toBeTrue();
    me.alive = false;
    expect(applyBagOp(w, me, { op: 'unstash', uid: dot })).toBeFalse();
  });

  it('a gun comes back as itself: same serial, kills and attachments', () => {
    const { w, me } = home(), uid = giveGun(w, me, 'hornet');
    const { serial } = me.inv.items.get(uid)!, rec = w.armory.guns.get(serial!)!;
    rec.kp = 321; rec.attachments = [{ id: 'suppressor', dmgPct: 0 }];
    expect(applyBagOp(w, me, { op: 'stash', uid, page: 0 })).toBeTrue();
    expect(applyBagOp(w, me, { op: 'unstash', uid })).toBeTrue();
    expect(me.inv.items.get(uid)!.serial).toBe(serial);
    expect(w.armory.guns.get(serial!)).toBe(rec);
  });

  it('gear taken out goes straight on a bare body, and a pack in use stays on', () => {
    const { w, me } = home(), hat = give(w, me, 'helmet_combat'), pack = give(w, me, 'backpack_assault');
    applyBagOp(w, me, { op: 'stash', uid: hat, page: 0 });
    applyBagOp(w, me, { op: 'unstash', uid: hat });
    expect(equipped(me.inv, 'head')?.id).toBe('helmet_combat');
    expect(me.maxArmour).toBe(25);
    applyBagOp(w, me, { op: 'stash', uid: hat, page: 0 });
    expect(me.maxArmour).toBe(0);
    applyBagOp(w, me, { op: 'equip', uid: pack, slot: 'back' });
    expect(applyBagOp(w, me, { op: 'move', uid: give(w, me, 'red_dot'), x: 0, y: 4, rot: false })).toBeTrue();
    expect(applyBagOp(w, me, { op: 'stash', uid: pack, page: 0 })).toBeFalse();
  });

  it('"Store loot" leaves rounds for your guns, medicine and grenades', () => {
    const { w, me } = home();
    give(w, me, 'red_dot'); give(w, me, 'vest_soft'); give(w, me, 'ammo_shell', 10); give(w, me, 'smoke'); giveGun(w, me, 'hornet');
    const before = owned(me);
    expect(applyBagOp(w, me, { op: 'stashAll' })).toBeTrue();
    expect(stored(me).map(i => i.id).sort()).toEqual(['ammo_shell', 'hornet', 'red_dot', 'vest_soft']);
    expect(new Set(me.inv.bag.map(p => me.inv.items.get(p.uid)!.id))).toEqual(new Set(['ammo_rifle', 'ammo_pistol', 'bandage', 'smoke']));
    expect(owned(me)).toEqual(before);
    expect(applyBagOp(w, me, { op: 'stashAll' })).toBeFalse();
  });

  it('pages are bought in order with Scrap, and there are no more after the last', () => {
    const { w, me } = home();
    me.scrap = STASH.prices[0] - 1;
    expect(applyBagOp(w, me, { op: 'stashPage' })).toBeFalse();
    me.scrap = STASH.prices.reduce((a, b) => a + b, 0) + 7;
    for (const _ of STASH.prices) expect(applyBagOp(w, me, { op: 'stashPage' })).toBeTrue();
    expect(me.scrap).toBe(7);
    expect(me.stash!.pages.length).toBe(STASH_PAGES);
    expect(nextPagePrice(STASH_PAGES)).toBeNull();
    me.scrap = 1e6;
    expect(applyBagOp(w, me, { op: 'stashPage' })).toBeFalse();
    expect(me.scrap).toBe(1e6);
  });

  it('thousands of random moves never copy, lose or overlap anything', () => {
    for (const seed of [1, 2, 3]) {
      const { w, me } = home();
      let r = seed;
      const rnd = (n: number) => { r = (r * 48271) % 2147483647; return r % n; };
      for (const gun of ['hornet', 'mule12']) { giveGun(w, me, gun); applyBagOp(w, me, { op: 'stashAll' }); }
      for (const id of ['ammo_shell', 'ammo_rifle', 'bandage', 'red_dot', 'suppressor', 'helmet_bump', 'vest_soft', 'backpack_assault', 'knife', 'frag', 'smoke']) give(w, me, id, 1 + rnd(3));
      me.scrap = 250; applyBagOp(w, me, { op: 'stashPage' });
      sound(w, me);
      const before = owned(me);
      for (let i = 0; i < 1500; i++) {
        const mine = [...me.inv.items.keys()], theirs = stored(me).map(q => q.uid);
        const a = mine[rnd(mine.length)], b = theirs.length ? theirs[rnd(theirs.length)] : 999999;
        const at = { x: rnd(11), y: rnd(8), rot: !rnd(2) }, page = rnd(3);
        switch (rnd(11)) {
          case 0: case 1: applyBagOp(w, me, { op: 'stash', uid: a, page, ...at }); break;
          case 2: applyBagOp(w, me, { op: 'stash', uid: a, page }); break;
          case 3: applyBagOp(w, me, { op: 'unstash', uid: b, ...at }); break;
          case 4: applyBagOp(w, me, { op: 'unstash', uid: b }); break;
          case 5: applyBagOp(w, me, { op: 'stashMove', uid: b, page, ...at }); break;
          case 6: applyBagOp(w, me, { op: 'move', uid: a, ...at }); break;
          case 7: applyBagOp(w, me, { op: rnd(3) ? 'stashSort' : 'stashAll' }); break;
          case 8: applyBagOp(w, me, { op: 'stash', uid: b, page }); break; // it is in there already
          case 9: applyBagOp(w, me, { op: 'kitSave', n: rnd(3) }); break;
          case 10: applyBagOp(w, me, { op: 'kitWear', n: rnd(3) }); break;
        }
        if (i % 25 === 0) sound(w, me);
      }
      sound(w, me);
      expect(owned(me)).toEqual(before);
    }
  });

  it('is saved and read back, alive or dead, with its guns', () => {
    const { w, me } = home(), uid = giveGun(w, me, 'hornet');
    w.armory.guns.get(me.inv.items.get(uid)!.serial!)!.kp = 99;
    applyBagOp(w, me, { op: 'stash', uid, page: 1, x: 3, y: 2, rot: false });
    applyBagOp(w, me, { op: 'stash', uid: give(w, me, 'ammo_shell', 12), page: 0 });
    for (const alive of [true, false]) {
      me.alive = alive;
      const json = JSON.parse(JSON.stringify(saveSoldier(w, me)));
      const { w: w2, me: back } = home();
      expect(loadSoldier(w2, back, json)).toBeTrue();
      sound(w2, back);
      const page = back.stash!.pages[1], gun = [...page.items.values()][0];
      expect(gun.id).toBe('hornet');
      expect(inBag(page, gun.uid)).toEqual({ uid: gun.uid, x: 3, y: 2, rot: false });
      expect(w2.armory.guns.get(gun.serial!)!.kp).toBe(99);
      expect(w2.armory.guns.get(gun.serial!)!.holder).toBe('me');
      expect([...back.stash!.pages[0].items.values()][0].qty).toBe(12);
    }
  });

  it('a save from before the stash, or a broken one, never locks anybody out', () => {
    const { w, me } = home(), json = JSON.parse(JSON.stringify(saveSoldier(w, me)));
    for (const stash of [undefined, null, 7, {}, { pages: [1, null], items: [null, 3, { id: 'nope' }] }, { pages: [[{ uid: 1, x: -4, y: 1e9 }]], items: [{ uid: 1, id: 'red_dot', qty: -3 }, { uid: 2, id: 'hornet', qty: 1, serial: 'x' }, { uid: 3, id: 'scrap', qty: 500 }] }]) {
      const { w: w2, me: back } = home();
      expect(loadSoldier(w2, back, { ...json, stash })).toBeTrue();
      sound(w2, back);
      expect(stashOf(w2, back).pages.length).toBe(STASH.free);
      expect(stored(back).every(i => i.id === 'red_dot' && i.qty === 1)).toBeTrue();
    }
  });

  it('two pieces saved on the same cell both survive', () => {
    const { w, me } = home(), json = JSON.parse(JSON.stringify(saveSoldier(w, me)));
    const at = (uid: number) => ({ uid, x: 0, y: 0, rot: false });
    loadSoldier(w, me, { ...json, stash: { pages: [[at(1), at(2)], []], items: [{ uid: 1, id: 'vest_soft', qty: 1 }, { uid: 2, id: 'vest_soft', qty: 1 }], guns: [] } });
    sound(w, me);
    expect(stored(me).length).toBe(2);
  });

  it('travels the wire whole, and only sane requests pass', () => {
    const { w, me } = home(), uid = giveGun(w, me, 'hornet');
    w.armory.guns.get(me.inv.items.get(uid)!.serial!)!.attachments = [{ id: 'suppressor', dmgPct: 0 }];
    applyBagOp(w, me, { op: 'stash', uid, page: 1, x: 2, y: 1, rot: false });
    const { w: w2, me: far } = home();
    w2.armory.guns.clear();
    applyStash(w2, far, JSON.parse(JSON.stringify(stashState(w, me))));
    expect(far.stash!.pages[1].bag).toEqual(me.stash!.pages[1].bag);
    expect(sizer(w2)([...far.stash!.pages[1].items.values()][0])).toEqual(sizer(w)([...me.stash!.pages[1].items.values()][0]));
    expect(sanitizeBagOp({ op: 'stash', uid: 3, page: 1, hack: 1 })).toEqual({ op: 'stash', uid: 3, page: 1 });
    expect(sanitizeBagOp({ op: 'unstash', uid: 3, x: 1, y: 2 })).toEqual({ op: 'unstash', uid: 3, x: 1, y: 2, rot: false });
    for (const bad of [{ op: 'stash', uid: 3 }, { op: 'stash', uid: 3, page: STASH_PAGES }, { op: 'stash', uid: 3, page: 0, x: 1 }, { op: 'stashMove', uid: 3, page: 0 }, { op: 'unstash', uid: 1.5 }]) expect(sanitizeBagOp(bad)).toBeNull();
  });

  it('stands in Haven where you can walk up to it, nearer to it than to any keeper', () => {
    const { w } = home(), x = MAP_PX / 2 + HAVEN_STASH.dx * TILE, y = MAP_PX / 2 + HAVEN_STASH.dy * TILE;
    expect(circleFree(w.map, x, y + TILE, 11)).toBeTrue();
    for (const k of HAVEN_KEEPERS) expect(Math.hypot(k.dx - HAVEN_STASH.dx, k.dy - HAVEN_STASH.dy)).toBeGreaterThan(2);
  });

  describe('saved kits', () => {
    const kit = (w: World, s: Soldier, n = 0) => kitView(w, s, s.stash!, s.stash!.kits![n]!);
    /** Dressed for a fight, saved as kit 1, and all of it back in the stash with the plain start guns in hand. */
    function saved(): { w: World; me: Soldier; serial: string } {
      const { w, me } = home(), plain = me.inv.items.get(me.inv.equip.gun1!)!;
      const gun = giveGun(w, me, plain.id), serial = me.inv.items.get(gun)!.serial!;
      Object.assign(w.armory.guns.get(serial)!, { kp: 40, name: 'Betsy', attachments: [{ id: 'red_dot', dmgPct: 0 }] });
      expect(applyBagOp(w, me, { op: 'equip', uid: gun, slot: 'gun1' })).toBeTrue();
      for (const [id, slot] of [['helmet_combat', 'head'], ['plate_carrier', 'vest'], ['backpack_assault', 'back']] as const) if (!me.inv.equip[slot]) applyBagOp(w, me, { op: 'equip', uid: give(w, me, id), slot });
      expect(applyBagOp(w, me, { op: 'kitSave', n: 0 })).toBeTrue();
      applyBagOp(w, me, { op: 'equip', uid: plain.uid, slot: 'gun1' });
      for (const uid of [...me.inv.items.keys()]) applyBagOp(w, me, { op: 'stash', uid, page: 0 });
      return { w, me, serial };
    }

    it('one click puts all of it back on: your own named gun, the gear and the rounds to the number', () => {
      const { w, me, serial } = saved(), before = owned(me);
      give(w, me, 'suppressor'); before['suppressor'] = 1;
      give(w, me, 'ammo_shell', 7); before['ammo_shell'] = 7;
      expect(kit(w, me).on).toBeFalse();
      expect(applyBagOp(w, me, { op: 'kitWear', n: 0 })).toBeTrue();
      expect(kit(w, me).on).toBeTrue();
      expect(equipped(me.inv, 'gun1')!.serial).toBe(serial);
      expect(me.guns[0].serial).toBe(serial);
      expect([equipped(me.inv, 'head')?.id, equipped(me.inv, 'vest')?.id, equipped(me.inv, 'back')?.id]).toEqual(['helmet_combat', 'plate_carrier', 'backpack_assault']);
      expect(kitNow(w, me)).toEqual(me.stash!.kits![0]!);
      expect(me.inv.bag.some(p => ['suppressor', 'ammo_shell'].includes(me.inv.items.get(p.uid)!.id))).toBeFalse();
      expect(owned(me)).toEqual(before);
      sound(w, me);
      // Again changes nothing.
      applyBagOp(w, me, { op: 'kitWear', n: 0 });
      expect(owned(me)).toEqual(before);
      expect(kit(w, me).on).toBeTrue();
    });

    it('says what you no longer own, puts on the rest, and fits a loose part to another gun of the model', () => {
      const { w, me, serial } = saved();
      for (const p of me.stash!.pages) for (const [uid, i] of p.items) if (i.serial === serial || i.id === 'helmet_combat') { p.items.delete(uid); p.bag = p.bag.filter(q => q.uid !== uid); }
      expect(kit(w, me).lines.filter(l => l.lack).map(l => l.id).sort()).toEqual(['helmet_combat', 'red_dot']);
      applyBagOp(w, me, { op: 'stash', uid: give(w, me, 'red_dot'), page: 0 });
      expect(kit(w, me).lines.filter(l => l.lack).map(l => l.id)).toEqual(['helmet_combat']);
      applyBagOp(w, me, { op: 'kitWear', n: 0 });
      expect(w.armory.guns.get(me.guns[0].serial)!.attachments.map(a => a.id)).toEqual(['red_dot']);
      expect(equipped(me.inv, 'vest')?.id).toBe('plate_carrier');
      expect(equipped(me.inv, 'head')).toBeUndefined();
      expect(kit(w, me).on).toBeTrue();
      sound(w, me);
    });

    it('changing between two kits swaps packs, and with a full stash nothing is lost', () => {
      const { w, me } = saved();
      applyBagOp(w, me, { op: 'kitSave', n: 1 }); // the plain one
      const before = owned(me);
      for (const n of [0, 1, 0, 1]) { applyBagOp(w, me, { op: 'kitWear', n }); sound(w, me); expect(kit(w, me, n).on).toBeTrue(); }
      expect(owned(me)).toEqual(before);
      applyBagOp(w, me, { op: 'kitWear', n: 0 });
      for (const p of me.stash!.pages) while (placeInBag(p, sizer(w), newItem(p, 'red_dot'))) { /* fill it */ }
      for (const p of me.stash!.pages) for (const uid of [...p.items.keys()]) if (!inBag(p, uid)) p.items.delete(uid);
      const full = owned(me);
      for (const n of [1, 0]) { applyBagOp(w, me, { op: 'kitWear', n }); sound(w, me); }
      expect(owned(me)).toEqual(full);
    });

    it('only in Haven, only a kit that is there, and kits are kept through a save and over the wire', () => {
      const { w, me } = saved(), rows = me.stash!.kits!;
      expect(applyBagOp(w, me, { op: 'kitWear', n: 2 })).toBeFalse();
      me.x += 640;
      expect(applyBagOp(w, me, { op: 'kitWear', n: 0 })).toBeFalse();
      me.x -= 640;
      const { w: w2, me: back } = home();
      loadSoldier(w2, back, JSON.parse(JSON.stringify(saveSoldier(w, me))));
      expect(back.stash!.kits).toEqual(rows);
      applyBagOp(w2, back, { op: 'kitWear', n: 0 });
      expect(w2.armory.guns.get(back.guns[0].serial)!.name).toBe('Betsy');
      const { w: w3, me: far } = home();
      applyStash(w3, far, JSON.parse(JSON.stringify(stashState(w, me))));
      expect(far.stash!.kits).toEqual(rows);
      expect(readKits([{ wear: { head: 'hornet', vest: 'nope', gun1: 5 }, bag: { scrap: 9 } }, 7, { wear: { head: 'helmet_combat' }, parts: { head: ['x'] }, bag: { bandage: 1e9, ammo_rifle: -4 } }])).toEqual([null, null, { wear: { head: 'helmet_combat' }, parts: {}, bag: { bandage: 999 } }]);
      expect(sanitizeBagOp({ op: 'kitWear', n: 1, x: 1 })).toEqual({ op: 'kitWear', n: 1 });
      for (const n of [-1, 3, 0.5, 'a', undefined]) expect(sanitizeBagOp({ op: 'kitSave', n })).toBeNull();
    });
  });
});

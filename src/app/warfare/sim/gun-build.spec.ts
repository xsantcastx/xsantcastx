import { bagState, handStats } from './bag';
import { applyBuild, BUILD_KEY, buildOf, cleanBuild, type GunBuild } from './gun-build';
import { gunRecord } from './guns';
import { equipped } from './inventory';
import { fits, ITEMS, itemDef, mountsOf } from './items';
import { sanitizeBagOp } from './protocol';
import { type WeaponId, WEAPONS } from './rules';
import { addSoldier, createWorld } from './world';

const front = () => {
  const w = createWorld(7, 0, 1000);
  return { w, me: addSoldier(w, 'me', 'Me', false) };
};
/** A gun with something on every mount it has. */
const full = (weapon: WeaponId): GunBuild =>
  ({ weapon, atts: Object.fromEntries(mountsOf(weapon).map(m => [m, [...ITEMS.values()].find(d => d.attachment?.mount === m && fits(d.id, weapon))!.id])), skin: 'rust' });
const BARE: GunBuild = { weapon: 'ridgeback', atts: {} };

describe('Warfare: gun builds', () => {
  it('leaves a good build as it is, through JSON too', () => {
    for (const weapon of Object.keys(WEAPONS) as WeaponId[]) {
      const b = full(weapon);
      expect(Object.keys(b.atts).length).withContext(weapon).toBeGreaterThan(2);
      expect(cleanBuild(JSON.parse(JSON.stringify(b)))).toEqual(b);
    }
    expect(cleanBuild({ weapon: 'stag', atts: {}, skin: 'day-20445' }).skin).toBe('day-20445');
    expect(BUILD_KEY).toBe('xw.build');
  });

  it('drops parts that are unknown, on the wrong mount or do not fit, and unknown skins', () => {
    const atts = { optic: 'scope_8x', muzzle: 'red_dot', side: 'torch', mag: 'nope', under: 'medkit', stock: 7, wings: 'laser' };
    expect(cleanBuild({ weapon: 'ridgeback', atts, skin: 'gold' })).toEqual({ weapon: 'ridgeback', atts: { side: 'torch' } });
    expect(cleanBuild({ weapon: 'warden', atts: { optic: 'red_dot', grip: 'grip_quick' } })).toEqual({ weapon: 'warden', atts: {} });
    expect(cleanBuild({ weapon: 'stag', atts: { stock: 'stock_heavy' } })).toEqual({ weapon: 'stag', atts: {} });
    expect(cleanBuild({ weapon: 'ridgeback', atts: {}, skin: 'factory' })).toEqual(BARE);
  });

  it('takes any junk without throwing or being tricked', () => {
    const throws = { get weapon(): never { throw new Error('ran'); }, get atts(): never { throw new Error('ran'); } };
    const junk: unknown[] = [undefined, null, 0, NaN, 'hornet', true, [], [['weapon', 'hornet']], () => 1, Symbol('x'), throws,
      { weapon: 'constructor' }, { weapon: '__proto__' }, { weapon: 'toString' }, { weapon: ['hornet'] }, { weapon: { toString: null } },
      { atts: null }, { atts: 'optic' }, { atts: ['red_dot'] }, { atts: { optic: ['red_dot'] } }, { atts: { optic: { toString: null } } },
      { skin: {} }, { skin: Object.create(null) }, { skin: ['rust'] }, { skin: 'day-1234567' }, { skin: '__proto__' },
      Object.create({ weapon: 'hornet', atts: { optic: 'red_dot' }, skin: 'rust' }), { atts: Object.create({ optic: 'red_dot' }) },
      JSON.parse('{"__proto__":{"weapon":"hornet","skin":"rust"},"atts":{"__proto__":{"optic":"red_dot"},"constructor":"x"}}')];
    junk.forEach((raw, i) => expect(cleanBuild(raw)).withContext(`junk ${i}`).toEqual(BARE));
    expect(({} as Record<string, unknown>)['weapon']).toBeUndefined();
  });

  it('puts every build in its own hand as a new gun, loaded, held and in the bag', () => {
    for (const weapon of Object.keys(WEAPONS) as WeaponId[]) {
      const { w, me } = front(), b = full(weapon), hand = WEAPONS[weapon].slot, before = me.guns.map(g => g.serial), items = me.inv.items.size, rev = me.invRev ?? 0;
      expect(applyBuild(w, me, hand, b)).withContext(weapon).toBeTrue();
      const g = me.guns[hand], rec = gunRecord(w.armory, g.serial)!, inst = equipped(me.inv, hand ? 'sidearm' : 'gun1')!;
      expect(buildOf(w, me, hand)).toEqual(b);
      expect(before).not.toContain(g.serial);
      expect(me.guns[1 - hand].serial).toBe(before[1 - hand]);
      expect(rec.holder).toBe('me');
      expect(rec.attachments).toEqual(Object.values(b.atts).map(id => ({ id, dmgPct: itemDef(id)!.attachment!.fx.dmgPct ?? 0 })));
      expect(g.ammo).toBe(handStats(w, me, hand).magazine);
      expect(inst).toEqual(jasmine.objectContaining({ id: weapon, serial: g.serial, ammo: g.ammo }));
      expect(me.inv.items.size).toBe(items);
      expect(me.invRev).toBe(rev + 1);
      expect(bagState(w, me).paint[g.serial]).toBe('rust');
    }
  });

  it('leaves nothing of the old gun but its record', () => {
    const { w, me } = front(), old = me.guns[0].serial;
    me.reloadUntil = w.time + 1;
    for (let k = 0; k < 5; k++) applyBuild(w, me, 0, full('hornet'));
    expect([...me.inv.items.values()].filter(i => i.serial).map(i => i.serial)).toEqual(jasmine.arrayWithExactContents(me.guns.map(g => g.serial)));
    expect(w.loot.piles).toEqual([]);
    expect(gunRecord(w.armory, old)).toEqual(jasmine.objectContaining({ holder: null, owners: [jasmine.objectContaining({ id: 'me', end: 'dropped' })] }));
    expect(me.reloadUntil).toBe(0);
  });

  it('refuses the wrong hand, the dead, the risen and the Arena, and changes nothing', () => {
    const { w, me } = front(), guns = JSON.stringify(me.guns), made = w.armory.guns.size;
    expect(applyBuild(w, me, 0, full('warden'))).toBeFalse();
    expect(applyBuild(w, me, 1, BARE)).toBeFalse();
    for (const state of [{ alive: false }, { risen: {} }, { pit: {} }]) expect(applyBuild(w, Object.assign({ ...me }, state) as typeof me, 0, BARE)).toBeFalse();
    expect(JSON.stringify(me.guns)).toBe(guns);
    expect(w.armory.guns.size).toBe(made);
  });

  it('cleans what it is handed, and no bag action reaches it', () => {
    const { w, me } = front();
    expect(applyBuild(w, me, 0, { weapon: 'nope', atts: { optic: 'medkit' }, skin: 'gold' } as unknown as GunBuild)).toBeTrue();
    expect(buildOf(w, me, 0)).toEqual(BARE);
    for (const op of ['applyBuild', 'build', 'gunBuild']) expect(sanitizeBagOp({ op, hand: 0, build: full('longreach') })).toBeNull();
  });
});

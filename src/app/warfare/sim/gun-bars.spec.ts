import { gunView, numbersWith } from '../client/gun-view';
import { applyBagOp, applyBagState, bagState } from './bag';
import { barFill, GUN_BARS, type GunBar, gunNumbers } from './gun-bars';
import { gunRecord } from './guns';
import { addToBag, equipped } from './inventory';
import { GUN_CLASS, ITEMS, mountsOf } from './items';
import { sizer } from './loot';
import { sanitizeBagOp } from './protocol';
import { type WeaponId, WEAPONS } from './rules';
import { addSoldier, createWorld } from './world';

const front = () => {
  const w = createWorld(7, 0, 1000);
  const me = addSoldier(w, 'me', 'Me', false);
  return { w, me, gun: equipped(me.inv, 'gun1')! };
};
const give = (w: ReturnType<typeof createWorld>, me: ReturnType<typeof addSoldier>, id: string) => {
  addToBag(me.inv, sizer(w), id, 1);
  return me.inv.bag.find(p => me.inv.items.get(p.uid)!.id === id)!.uid;
};

describe('Warfare: the gun screen', () => {
  it('draws every gun with anything on it inside its bars, never empty and never full', () => {
    const { me } = front();
    for (const weapon of Object.keys(WEAPONS) as WeaponId[]) {
      const fits = [...ITEMS.values()].filter(d => d.attachment?.fits.includes(GUN_CLASS[weapon]));
      for (const atts of [[], ...fits.map(d => [d.id])]) {
        const n = gunNumbers(me, weapon, undefined, atts);
        for (const bar of GUN_BARS) {
          const fill = barFill(bar, n[bar]);
          expect(fill > 0.02 && fill < 0.99).withContext(`${weapon} ${atts} ${bar} ${n[bar]}`).toBeTrue();
        }
      }
    }
  });

  it('shows what an attachment changes before it is fitted, and the same after', () => {
    const { w, me, gun } = front();
    const uid = give(w, me, 'suppressor'), before = gunView(w, me, gun.uid)!;
    const change = (b: GunBar, n = numbersWith(w, me, gun.uid, 'muzzle', 'suppressor')!) => barFill(b, n[b]) - barFill(b, before.now[b]);
    expect(change('quiet')).toBeGreaterThan(0);
    expect(change('range')).toBeLessThan(0);
    expect(before.mounts.find(m => m.mount === 'muzzle')!.options[0]).toEqual({ id: 'suppressor', uid, does: [{ what: 'quiet', up: true }, { what: 'range', up: false }] });
    const said = numbersWith(w, me, gun.uid, 'muzzle', 'suppressor');
    expect(applyBagOp(w, me, { op: 'attach', uid, gun: gun.uid })).toBeTrue();
    const after = gunView(w, me, gun.uid)!;
    expect(after.now).toEqual(said!);
    expect(after.bare).toEqual(before.now);
    expect(after.fitted).toBe(1);
    expect(after.mounts.map(m => m.mount)).toEqual(mountsOf('ridgeback'));
  });

  it('names your own gun and no other, and an online owner reads the name in their bag', () => {
    const { w, me, gun } = front(), other = addSoldier(w, 'you', 'You', false);
    const theirs = equipped(other.inv, 'gun1')!;
    expect(applyBagOp(w, me, { op: 'name', uid: gun.uid, name: 'Mercy' })).toBeTrue();
    expect(gunView(w, me, gun.uid)!.name).toBe('Mercy');
    if (!me.inv.items.has(theirs.uid)) expect(applyBagOp(w, me, { op: 'name', uid: theirs.uid, name: 'Mine now' })).toBeFalse();
    expect(gunRecord(w.armory, theirs.serial!)!.name).toBeNull();

    const far = createWorld(7, 0, 1000), self = addSoldier(far, 'me', 'Me', false);
    applyBagState(far, self, JSON.parse(JSON.stringify(bagState(w, me))));
    expect(gunRecord(far.armory, gun.serial!)!.name).toBe('Mercy');
    applyBagOp(w, me, { op: 'name', uid: gun.uid, name: '' });
    applyBagState(far, self, bagState(w, me));
    expect(gunRecord(far.armory, gun.serial!)!.name).toBeNull();
  });

  it('cleans a name from the wire', () => {
    expect(sanitizeBagOp({ op: 'name', uid: 3, name: ` Old\u202e\n${'x'.repeat(40)}` })).toEqual({ op: 'name', uid: 3, name: `Old${'x'.repeat(21)}` });
    expect(sanitizeBagOp({ op: 'name', uid: 3, name: '  ' })).toEqual({ op: 'name', uid: 3, name: '' });
    expect(sanitizeBagOp({ op: 'name', uid: 3 })).toBeNull();
    expect(sanitizeBagOp({ op: 'name', name: 'x' })).toBeNull();
  });
});

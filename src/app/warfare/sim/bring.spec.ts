/** What you bring into a round: a copy of your gun with every new life there, your own zombie, and nothing into the war. */
import { applyBagOp } from './bag';
import { battleStart } from './battle';
import { bringGun } from './bring';
import { cleanBuild } from './gun-build';
import { gunRecord } from './guns';
import { applyLook, lookOf } from './online';
import { sanitizeBagOp } from './protocol';
import { siegeStart } from './siege';
import { addSoldier, createWorld, type Soldier, step, type World } from './world';
import { DEFAULT_LOOK, randomLook } from './zombie-look';

const NOON = 1_782_300_000;
const GUN = cleanBuild({ weapon: 'hornet', atts: { side: 'laser', optic: 'red_dot' }, skin: 'nope' });
const mine = (w: World, s: Soldier) => gunRecord(w.armory, s.guns[0].serial)!.attachments.map(a => a.id).sort();
const rounds = (s: Soldier) => s.inv.bag.map(p => s.inv.items.get(p.uid)!).reduce((n, i) => n + i.qty, 0);

describe('What you bring into a round', () => {
  it('is a copy of your gun, with rounds for it, a torch for the night, and again in the next one', () => {
    const w = createWorld(7, 3, siegeStart(NOON), 'siege'), me = addSoldier(w, 'me', 'You', false), before = rounds(me);
    expect(applyBagOp(w, me, { op: 'bring', gun: GUN })).toBeTrue();
    expect(me.guns[0].id).toBe(GUN.weapon);
    expect(mine(w, me)).toContain('torch');
    expect(mine(w, me)).not.toContain('laser');
    expect(rounds(me)).toBeGreaterThan(before);
    const { round } = w.siege!;
    w.siege!.phase = 'over'; w.siege!.until = w.time;
    step(w, 1 / 30);
    expect(w.siege!.round).toBe(round + 1);
    expect(me.guns[0].id).toBe(GUN.weapon);
    expect(mine(w, me).filter(a => a === 'torch').length).toBe(1);
  });

  it('works in the zone battle, and a second choice waits for the next life', () => {
    const w = createWorld(7, 3, battleStart(NOON), 'battle'), me = addSoldier(w, 'me', 'You', false);
    applyBagOp(w, me, { op: 'bring', gun: GUN });
    expect(me.guns[0].id).toBe(GUN.weapon);
    applyBagOp(w, me, { op: 'bring', gun: cleanBuild(null) });
    expect(me.guns[0].id).toBe(GUN.weapon);
  });

  it('never makes a gun in the war', () => {
    const w = createWorld(7, 0, NOON), me = addSoldier(w, 'me', 'You', false), { serial } = me.guns[0];
    applyBagOp(w, me, { op: 'bring', gun: GUN, look: DEFAULT_LOOK });
    expect(me.guns[0].serial).toBe(serial);
    expect(me.build).toBeUndefined();
    me.build = GUN;
    expect(bringGun(w, me)).toBeFalse();
  });

  it('shows others the zombie you made once you are one', () => {
    const w = createWorld(7, 0, NOON), me = addSoldier(w, 'me', 'You', false), look = randomLook(() => 0.99), far = createWorld(7, 0, NOON), other = addSoldier(far, 'me', 'You', false);
    applyBagOp(w, me, { op: 'bring', look });
    expect(lookOf(w, me).zombie).toBeUndefined();
    me.risen = { until: Infinity } as Soldier['risen'];
    applyLook(far, other, JSON.parse(JSON.stringify(lookOf(w, me))));
    expect(other.look).toEqual(look);
  });

  it('is cleaned when it comes off the wire', () => {
    expect(sanitizeBagOp({ op: 'bring', gun: { weapon: 'bfg', atts: { optic: 'moon' } }, look: { body: 'dragon' }, scrap: 9 })).toEqual({ op: 'bring', gun: cleanBuild(null), look: DEFAULT_LOOK });
    expect(sanitizeBagOp({ op: 'bring' })).toEqual({ op: 'bring' });
  });
});

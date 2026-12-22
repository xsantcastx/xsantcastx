import { applyBagOp } from './bag';
import { gunRecord } from './guns';
import { addToBag } from './inventory';
import { sizer } from './loot';
import { sanitizeBagOp } from './protocol';
import { HAVEN_RADIUS, MAP_PX, NIGHT_KIT, STANCES, TILE, VISION_RANGE, WALKER } from './rules';
import { loadSoldier, saveSoldier } from './save';
import { SKINS } from './skins';
import { addSoldier, aimEnd, canSeeSoldier, createWorld, gogglesOn, type Soldier, sightRange, step, torchLit, type World } from './world';
import { DAY_CYCLE_S, newZombieStats, NIGHT_S } from './zombies';

const DAY = 600, NIGHT = DAY_CYCLE_S - NIGHT_S / 2;
/** An open street front with no undead, at the given hour; `me` stands outside Haven. */
const front = (at: number) => {
  const w = createWorld(7, 0, at);
  w.zombies.length = 0; w.spawnCheckAt = Infinity;
  w.map.tiles.fill(0); w.map.openings?.clear();
  const me = addSoldier(w, 'me', 'Me', false);
  out(me, 0);
  return { w, me };
};
const C = MAP_PX / 2;
const out = (s: Soldier, tiles: number) => { s.x = C + HAVEN_RADIUS + (6 + tiles) * TILE; s.y = C; s.aim = 0; s.inSafe = false; };
const fit = (w: World, s: Soldier, ...ids: string[]) => { gunRecord(w.armory, s.guns[s.active].serial)!.attachments = ids.map(id => ({ id, dmgPct: 0 })); };
const wear = (w: World, s: Soldier, id: string) => {
  addToBag(s.inv, sizer(w), id, 1);
  const uid = [...s.inv.items.values()].find(i => i.id === id)!.uid;
  expect(applyBagOp(w, s, { op: 'equip', uid, slot: 'eyes' })).toBeTrue();
};

describe('Warfare: the night kit', () => {
  it('shortens bare eyes at night; a torch or night vision gives the cone back, thermal a little more', () => {
    const day = front(DAY);
    expect(sightRange(day.w, day.me)).toBe(VISION_RANGE);
    const { w, me } = front(NIGHT);
    expect(sightRange(w, me)).toBeCloseTo(VISION_RANGE * NIGHT_KIT.bareEyes);
    fit(w, me, 'torch');
    expect(sightRange(w, me)).toBe(VISION_RANGE);
    fit(w, me);
    wear(w, me, 'nvg');
    expect(gogglesOn(w, me)).toBe('night');
    expect(sightRange(w, me)).toBe(VISION_RANGE);
    const hot = front(NIGHT);
    wear(hot.w, hot.me, 'thermal');
    expect(sightRange(hot.w, hot.me)).toBeCloseTo(VISION_RANGE * NIGHT_KIT.thermal);
    hot.me.inSafe = true;
    expect(gogglesOn(hot.w, hot.me)).toBeNull();
  });

  it('reaches further through a scope', () => {
    const { w, me } = front(DAY);
    fit(w, me, 'scope_8x');
    expect(sightRange(w, me)).toBeCloseTo(VISION_RANGE * 1.3 * STANCES[me.stance].vision);
  });

  it('shows a lit torch to soldiers and to the dead from further off', () => {
    const { w, me } = front(NIGHT);
    const foe = addSoldier(w, 'foe', 'Foe', false);
    out(foe, 13);
    expect(canSeeSoldier(w, me, foe)).toBeFalse();
    fit(w, foe, 'torch');
    expect(torchLit(w, foe)).toBeTrue();
    expect(canSeeSoldier(w, me, foe)).toBeTrue();
    // A Walker just past its own sight: it walks on by in the dark, and turns on the light.
    const { kind } = newZombieStats(foe.x, foe.y, 0.99, 0);
    w.zombies.push({ id: 1, x: foe.x, y: foe.y + WALKER.sight * 1.15, hp: 50, maxHp: 50, heat: 1, targetId: null, biteAt: 0, wander: 0, noiseX: 0, noiseY: 0, noiseUntil: 0, kind });
    w.zombies[0].kind = 'walker';
    fit(w, foe);
    step(w, 1 / 60);
    expect(w.zombies[0].targetId).toBeNull();
    fit(w, foe, 'torch');
    step(w, 1 / 60);
    expect(w.zombies[0].targetId).toBe('foe');
  });

  it('ends the laser on the first body in line', () => {
    const { w, me } = front(DAY);
    const foe = addSoldier(w, 'foe', 'Foe', false);
    out(foe, 5);
    const end = aimEnd(w, me);
    expect(end.x).toBeLessThan(foe.x);
    expect(end.x).toBeGreaterThan(foe.x - TILE);
  });
});

describe('Warfare: gun finishes', () => {
  it('buys a finish once, in Haven, with Scrap, and paints only with finishes you own', () => {
    const { w, me } = front(DAY);
    me.scrap = 700;
    expect(applyBagOp(w, me, { op: 'buySkin', id: 'ash' })).toBeFalse(); // out in the city
    me.x = C; me.y = C; me.inSafe = true;
    expect(applyBagOp(w, me, { op: 'paint', hand: 0, id: 'ash' })).toBeFalse();
    expect(applyBagOp(w, me, { op: 'buySkin', id: 'bone' })).toBeFalse(); // too dear
    expect(applyBagOp(w, me, { op: 'buySkin', id: 'ash' })).toBeTrue();
    expect(applyBagOp(w, me, { op: 'buySkin', id: 'ash' })).toBeFalse();
    expect(me.scrap).toBe(100);
    expect(applyBagOp(w, me, { op: 'paint', hand: 0, id: 'ash' })).toBeTrue();
    expect(gunRecord(w.armory, me.guns[0].serial)!.skin).toBe('ash');
    expect(w.ledger.pending.filter(r => r.kind === 'buySkin' || r.kind === 'paint').length).toBe(2);
  });

  it('keeps finishes through a save and through a death, and drops ids nobody sells', () => {
    const { w, me } = front(DAY);
    me.skins = ['ash', 'golden_cheat'];
    gunRecord(w.armory, me.guns[0].serial)!.skin = 'ash';
    const again = front(DAY);
    expect(loadSoldier(again.w, again.me, JSON.parse(JSON.stringify(saveSoldier(w, me))))).toBeTrue();
    expect(again.me.skins).toEqual(['ash']);
    expect(gunRecord(again.w.armory, again.me.guns[0].serial)!.skin).toBe('ash');
    me.alive = false;
    const after = front(DAY);
    loadSoldier(after.w, after.me, JSON.parse(JSON.stringify(saveSoldier(w, me))));
    expect(after.me.skins).toEqual(['ash']);
    expect(gunRecord(after.w.armory, after.me.guns[0].serial)!.skin).toBeUndefined();
  });

  it('refuses paint jobs for a hand or finish that does not exist', () => {
    expect(sanitizeBagOp({ op: 'paint', hand: 2, id: 'ash' })).toBeNull();
    expect(sanitizeBagOp({ op: 'buySkin', id: '__proto__' })).toBeNull();
    expect(sanitizeBagOp({ op: 'paint', hand: 1, id: 'ash' })).toEqual({ op: 'paint', hand: 1, id: 'ash' });
    expect(SKINS.filter(s => s.price > 0).every(s => s.price >= 600)).toBeTrue();
  });
});

import { applyBagOp } from './bag';
import { gunRecord } from './guns';
import { addToBag } from './inventory';
import { materialise, sizer, spill } from './loot';
import { sanitizeBagOp } from './protocol';
import { HAVEN_RADIUS, MAP_PX, NIGHT_KIT, STANCES, TILE, VISION_RANGE, WALKER } from './rules';
import { loadSoldier, saveSoldier } from './save';
import { gunStyle } from '../client/gun-style';
import { applyGround, groundFor } from './online';
import { daySkin, paintBotGun, readSkins, skinDef, skinKill, SKINS, skinView, wearSkins } from './skins';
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

describe('Warfare: gun skins', () => {
  const kills = (w: World, me: Soldier, n: number, hand: 0 | 1 = 0) => { for (let i = 0; i < n; i++) skinKill(w, me, me.guns[hand].serial); };
  const paint = (w: World, me: Soldier, hand: 0 | 1 = 0) => gunRecord(w.armory, me.guns[hand].serial)!.skin;

  it('buys the next skin with that gun\'s kills, in order, and puts it on', () => {
    const { w, me } = front(DAY);
    me.scrap = 9999;
    kills(w, me, 24);
    expect(applyBagOp(w, me, { op: 'buySkin', hand: 0, id: 'ash' })).toBeFalse(); // one short, and Scrap is no help
    kills(w, me, 36);
    expect(w.events.flatMap(e => (e.type === 'skinReady' ? [e.name] : []))).toEqual(['ash', 'woodland']); // the first of each ladder, once
    expect(applyBagOp(w, me, { op: 'buySkin', hand: 0, id: 'moss' })).toBeFalse(); // Ash comes first
    expect(applyBagOp(w, me, { op: 'paint', hand: 0, id: 'ash' })).toBeFalse(); // not bought
    expect(applyBagOp(w, me, { op: 'buySkin', hand: 1, id: 'ash' })).toBeFalse(); // the pistol made none
    expect(applyBagOp(w, me, { op: 'buySkin', hand: 0, id: 'ash' })).toBeTrue();
    expect(applyBagOp(w, me, { op: 'buySkin', hand: 0, id: 'ash' })).toBeFalse();
    expect(skinView(w, me, 0)).toEqual({ kills: 35, owned: ['factory', 'ash'], on: 'ash', next: ['moss', 'woodland'] });
    expect(paint(w, me)).toBe('ash');
    expect(me.scrap).toBe(9999);
    expect(applyBagOp(w, me, { op: 'paint', hand: 0, id: 'factory' })).toBeTrue();
    expect(paint(w, me)).toBeUndefined();
  });

  it('pays one kill for each of the dead shot with the gun', () => {
    const { w, me } = front(DAY);
    w.zombies.push({ id: 1, x: me.x + 80, y: me.y, hp: 1, maxHp: 40, heat: 2, targetId: null, biteAt: 0, wander: 0, noiseX: 0, noiseY: 0, noiseUntil: 0 });
    me.input = { ...me.input, aim: 0, fire: true };
    for (let i = 0; i < 60 && !me.zombieKills; i++) step(w, 1 / 60);
    expect(me.zombieKills).toBe(1);
    expect(skinView(w, me, 0).kills).toBe(1);
  });

  it('keeps kills and skins through a save and through a death, and refuses a cheated save', () => {
    const { w, me } = front(DAY);
    kills(w, me, 30);
    applyBagOp(w, me, { op: 'buySkin', hand: 0, id: 'ash' });
    const load = (raw: unknown) => { const f = front(DAY); expect(loadSoldier(f.w, f.me, JSON.parse(JSON.stringify(raw)))).toBeTrue(); return f; };
    const again = load(saveSoldier(w, me));
    expect(skinView(again.w, again.me, 0)).toEqual(skinView(w, me, 0));
    me.alive = false;
    const after = load(saveSoldier(w, me));
    expect(after.me.skins).toEqual({ ridgeback: { kills: 5, bought: 1, on: 'ash' } });
    expect(paint(after.w, after.me)).toBe('ash'); // the new gun wears your skin
    const cheat = load({ ...saveSoldier(w, me), skins: { ridgeback: { kills: -5, bought: 1, on: 'blood' }, golden: { kills: 9, bought: 9, on: 'x' } } });
    expect(cheat.me.skins).toEqual({ ridgeback: { kills: 0, bought: 1, on: 'factory' } });
    expect(load({ ...saveSoldier(w, me), skins: ['ash'] }).me.skins).toEqual({}); // the old list of bought finishes
  });

  it('leaves the paint on a gun somebody else painted', () => {
    const { w, me } = front(DAY);
    me.skins = { ridgeback: { kills: 0, bought: 1, on: 'ash' } };
    gunRecord(w.armory, me.guns[0].serial)!.skin = 'blood';
    wearSkins(w, me);
    expect(paint(w, me)).toBe('blood');
  });

  it('glows from rare up, and never for plain or patterned paint', () => {
    for (const s of SKINS) expect(!!gunStyle(s.id)).withContext(s.id).toBe(!s.pattern && ['rare', 'epic', 'legendary'].includes(s.rarity));
    expect(gunStyle(daySkin(20445))!.rarity).toBe('epic');
    for (const bad of [undefined, 'day-x', '__proto__', 'constructor']) expect(gunStyle(bad)).toBeNull();
  });

  it('a few bots carry a glowing gun, the same ones every time', () => {
    const { w } = front(DAY), g = { ...[...w.armory.guns.values()][0] }, seen: Record<string, number> = {};
    for (let i = 0; i < 4000; i++) { g.serial = `RB-${String(i).padStart(6, '0')}`; delete g.skin; paintBotGun(g); if (g.skin) seen[g.skin] = (seen[g.skin] ?? 0) + 1; }
    const all = Object.values(seen).reduce((a, b) => a + b, 0) / 4000;
    expect(all).toBeGreaterThan(0.1);
    expect(all).toBeLessThan(0.18);
    expect(Object.keys(seen).sort()).toEqual(['blood', 'bone', 'ember', 'night', 'rust']);
  });

  it('online, a painted gun lying in the street shows its skin', () => {
    const { w, me } = front(DAY), other = front(DAY);
    const gun = materialise(w, [{ id: 'hornet', qty: 1 }], me)[0], serial = gun.serial!;
    gunRecord(w.armory, serial)!.skin = 'night';
    spill(w, me.x, me.y, [gun]);
    applyGround(other.w, JSON.parse(JSON.stringify(groundFor(w, me))));
    expect(gunRecord(other.w.armory, serial)!.skin).toBe('night');
  });

  it('refuses a hand or skin that does not exist, and every skin costs more than the one before', () => {
    expect(sanitizeBagOp({ op: 'paint', hand: 2, id: 'ash' })).toBeNull();
    expect(sanitizeBagOp({ op: 'buySkin', hand: 0, id: '__proto__' })).toBeNull();
    expect(sanitizeBagOp({ op: 'buySkin', id: 'ash' })).toBeNull();
    expect(sanitizeBagOp({ op: 'paint', hand: 1, id: 'ash' })).toEqual({ op: 'paint', hand: 1, id: 'ash' });
    for (const ladder of [SKINS.filter(s => !s.pattern), SKINS.filter(s => s.pattern)]) expect(ladder.every((s, i) => i === 0 || s.kills > ladder[i - 1].kills)).toBeTrue();
    expect(new Set(SKINS.map(s => s.kills)).size).toBe(SKINS.length);
  });

  it('keeps the patterned skins on a ladder of their own, bought with the same kills, and leaves an old save alone', () => {
    expect(SKINS.slice(0, 8).map(s => s.id)).toEqual(['factory', 'ash', 'moss', 'rust', 'bone', 'night', 'ember', 'blood']);
    expect(SKINS.slice(8).every(s => s.pattern && /^#[0-9a-f]{6}$/.test(s.color2 ?? ''))).toBeTrue();
    const old = { ridgeback: { kills: 60, bought: 2, on: 'moss' } };
    expect(readSkins(old)).toEqual(old);
    const { w, me } = front(DAY);
    me.skins = old;
    expect(applyBagOp(w, me, { op: 'buySkin', hand: 0, id: 'digital' })).toBeFalse(); // Woods comes first
    expect(applyBagOp(w, me, { op: 'buySkin', hand: 0, id: 'woodland' })).toBeTrue();
    expect(skinView(w, me, 0)).toEqual({ kills: 20, owned: ['factory', 'ash', 'moss', 'woodland'], on: 'woodland', next: ['rust', 'digital'] });
    expect(readSkins(JSON.parse(JSON.stringify(me.skins)))).toEqual(me.skins!);
    expect(readSkins({ ridgeback: { kills: 0, bought: 0, patterned: 1, on: 'cinder' } })['ridgeback']!.on).toBe('factory');
  });
});

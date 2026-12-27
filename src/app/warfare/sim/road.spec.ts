import { leaveFront, sameFront, worldTime } from '../client/front-memory';
import { postBounty } from './bounty';
import { placeInBag } from './inventory';
import { materialise, sizer, spill } from './loot';
import { circleFree } from './map';
import { GATES, TRIPS } from './places';
import { FRONT_SEED, sanitizeFrom } from './protocol';
import { arriveAt } from './road';
import { HAVEN_RADIUS, MAP_PX, PIT, SOLDIER_RADIUS, TILE } from './rules';
import { loadSoldier, saveSoldier, type SoldierSave } from './save';
import { TERRITORIES } from './territory';
import { addSoldier, createWorld, idleInput, type Soldier, step, type World } from './world';
import { infect, rise } from './zombies';

const C = MAP_PX / 2, T0 = 1798000000;
const kept = (w: World, s: Soldier): unknown => JSON.parse(JSON.stringify(saveSoldier(w, s)));
const give = (w: World, s: Soldier, id: string, qty = 1) => { const it = materialise(w, [{ id, qty }], s)[0]; expect(placeInBag(s.inv, sizer(w), it)).toBeTrue(); return it; };
const bag = (s: Soldier) => [...s.inv.items.values()].map(i => `${i.id}x${i.qty}`).sort();
function newSoldier(bots = 0): { w: World; s: Soldier } { const w = createWorld(FRONT_SEED, bots, T0), s = addSoldier(w, 'me', 'Me', false); return { w, s }; }

describe('Warfare: coming home through a gate', () => {
  it('you stand at it, on free ground, in Haven, looking into the camp', () => {
    for (const from of TRIPS) {
      const { w, s } = newSoldier(), g = GATES.find(q => q.id === from)!;
      expect(arriveAt(w, s, from)).toBeTrue();
      expect(Math.hypot(s.x - g.x, s.y - g.y)).withContext(from).toBeLessThan(1.5 * TILE);
      expect(Math.hypot(s.x - C, s.y - C)).toBeLessThan(HAVEN_RADIUS);
      expect(circleFree(w.map, s.x, s.y, SOLDIER_RADIUS)).toBeTrue();
      expect(Math.cos(s.aim - Math.atan2(C - s.y, C - s.x))).toBeCloseTo(1, 5);
      s.input = { ...idleInput(), aim: s.aim, mx: Math.cos(s.aim), my: Math.sin(s.aim) };
      const x = s.x, y = s.y;
      for (let k = 0; k < 20; k++) step(w, 1 / 60);
      expect(Math.hypot(s.x - x, s.y - y)).withContext(`${from}: free to walk in`).toBeGreaterThan(SOLDIER_RADIUS);
    }
  });
  it('friends who come home together do not stand in each other', () => {
    const w = createWorld(FRONT_SEED, 0, T0), all = ['a', 'b', 'c', 'd'].map(id => addSoldier(w, id, id, false));
    for (const s of all) expect(arriveAt(w, s, 'raid')).toBeTrue();
    for (const a of all) for (const b of all) if (a !== b) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(SOLDIER_RADIUS);
  });
  it('moves nobody anywhere else: out on the front, down, one of the dead, in another place, or from nowhere', () => {
    const still = (w: World, s: Soldier, from: unknown) => { const { x, y } = s; expect(arriveAt(w, s, sanitizeFrom(from))).toBeFalse(); expect([s.x, s.y]).toEqual([x, y]); };
    const a = newSoldier(); a.s.x = C + HAVEN_RADIUS + 5 * TILE; still(a.w, a.s, 'raid');
    const b = newSoldier(); b.s.alive = false; still(b.w, b.s, 'raid');
    const c = newSoldier(); rise(c.w, c.s, 'z:1', 'walker', true); still(c.w, c.s, 'raid');
    for (const mode of ['siege', 'battle', 'raid'] as const) { const w = createWorld(FRONT_SEED, 0, T0, mode); still(w, addSoldier(w, 'me', 'Me', false), 'raid'); }
    for (const junk of [undefined, null, 'war', 'home', 1, {}, ['raid'], { x: 1, y: 2 }]) { const d = newSoldier(); still(d.w, d.s, junk); }
  });
});

describe('Warfare: the front you left (client/front-memory.ts)', () => {
  /** Out through a gate and back after `awayS`, as client/game.ts does it. */
  function trip(w: World, s: Soldier, awayS: number): { w: World; s: Soldier } {
    const raw = kept(w, s);
    leaveFront(w, s);
    expect(w.soldiers.has('me')).toBeFalse();
    const back = sameFront(w.time + awayS)!, me = addSoldier(back, 'me', 'Me', false);
    expect(back).toBe(w);
    expect(loadSoldier(back, me, raw)).toBeTrue();
    return { w: back, s: me };
  }

  it('the bag you dropped, your point and your price on a head are there once, and so is all you carry', () => {
    let { w, s } = newSoldier(8);
    s.scrap = 900;
    give(w, s, 'mule12');
    postBounty(w, s, [...w.soldiers.values()].find(o => o.bot)!.id, 100);
    const scrap = s.scrap, was = bag(s);
    spill(w, C + 900, C, [materialise(w, [{ id: 'vigil', qty: 1 }], s)[0]]);
    Object.assign(w.territory.holds[0], { by: 'me', name: 'Me' });
    const guns = w.armory.guns.size;
    for (let k = 0; k < 5; k++) ({ w, s } = trip(w, s, 40));
    expect(bag(s)).toEqual(was);
    expect(s.scrap).toBe(scrap);
    expect(w.armory.guns.size).withContext('no gun is there twice').toBe(guns);
    expect([...w.bounties.posted.values()].flat().filter(l => l.by === 'me').map(l => l.pay)).toEqual([100]);
    expect(w.loot.piles.filter(p => p.items.some(i => i.id === 'vigil')).length).toBe(1);
    expect(w.territory.holds[0].by).toBe('me');
    expect(TERRITORIES.length).toBeGreaterThan(0);
  });

  it('time runs on and never back, and the war goes on after any absence', () => {
    let { w, s } = newSoldier(10);
    for (const awayS of [1, 300, 1800, 6 * 3600, 3 * 86400]) {
      const t = w.time;
      ({ w, s } = trip(w, s, awayS));
      expect(w.time).toBeCloseTo(t + awayS, 3);
      for (let k = 0; k < 60 * 8; k++) step(w, 1 / 60);
      expect(s.alive).withContext(`${awayS}`).toBeTrue();
      expect(w.zombies.length).toBeLessThan(200);
      for (const o of w.soldiers.values()) expect(Number.isFinite(o.x + o.y + o.hp)).toBeTrue();
    }
    leaveFront(w, s);
    expect(sameFront(0)!.time).withContext('a clock that was set back').toBe(w.time);
    expect(sameFront(0)).toBeNull();
  });

  it('one clock for the visit, whatever place asks', () => {
    const first = worldTime(1000, n => n - 400);
    expect(first).toBe(600);
    expect(worldTime(1700, () => 0)).toBe(1300);
  });
});

describe('Warfare: whatever state you are in at a gate', () => {
  const again = (raw: unknown) => { const { w, s } = newSoldier(); expect(loadSoldier(w, s, raw)).toBeTrue(); return s; };
  it('bitten: nothing is lost', () => {
    const { w, s } = newSoldier();
    give(w, s, 'mule12');
    const was = bag(s);
    infect(w, s, 'z:1', 'walker');
    expect(bag(again(kept(w, s)))).toEqual(was);
  });
  it('as a creature: no charge is won by it, nothing is lost', () => {
    const { w, s } = newSoldier();
    give(w, s, 'mule12');
    const was = bag(s);
    s.beast = { charge: 0, on: { id: 'brute', until: w.time + 9, hp: 100, max: 100, hitAt: 0, moveAt: 0, hits: 0, moves: 0 } } as unknown as Soldier['beast'];
    const b = again(kept(w, s));
    expect(bag(b)).toEqual(was);
    expect([b.beast?.charge, b.beast?.on]).toEqual([0, undefined]);
  });
  it('one of the dead: your bag lies where you fell, and what outlives a death comes along', () => {
    const { w, s } = newSoldier();
    s.scrap = 300;
    give(w, s, 'mule12');
    rise(w, s, 'z:1', 'walker', true);
    const raw = kept(w, s) as { dead?: boolean };
    expect(raw.dead).toBeTrue();
    const b = again(raw);
    expect([b.scrap, b.alive, bag(b).includes('mule12x1')]).toEqual([300, true, false]);
  });
  it('in Lucky\'s pit: your own guns and clothes, not the lent ones, and your stake', () => {
    const { w, s } = newSoldier();
    s.scrap = 300;
    give(w, s, 'mule12');
    const was = bag(s), guns = s.guns.map(g => g.id);
    s.pit = { inv: s.inv, guns: s.guns, active: s.active, x: s.x, y: s.y } as unknown as Soldier['pit'];
    s.inv = { ...s.inv, items: new Map(), bag: [], equip: {} };
    s.guns = [{ id: 'hornet', ammo: 5, serial: 'pit' }, { id: 'warden', ammo: 5, serial: 'pit' }];
    s.x = (PIT.x + 2) * TILE;
    const raw = kept(w, s) as SoldierSave, b = again(raw);
    expect(bag(b)).toEqual(was);
    expect(b.guns.map(g => g.id)).toEqual(guns);
    expect(b.scrap).toBe(300);
  });
});

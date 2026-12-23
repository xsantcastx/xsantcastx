import { applyBagOp } from './bag';
import { circleFree } from './map';
import { applyPoints, pointsNow } from './online';
import { accept, invite } from './party';
import { FRONT_SEED } from './protocol';
import { heatAt, HAVEN_RADIUS, MAP_PX, OUTPOST_RADIUS, OUTPOSTS, SOLDIER_RADIUS, TILE } from './rules';
import { loadSoldier, saveSoldier } from './save';
import { bannerOf, BANNERS, hasBanner, holdsIt, incomeOf, leaveTerritory, payOf, TERRITORIES, TERRITORY } from './territory';
import { addSoldier, createWorld, drainEvents, step, type Soldier, type World } from './world';

/** An empty front (no bots, no dead) with every pole bare. */
const front = (bots = 0) => {
  const w = createWorld(7, bots, 20000 * 86400 + 1);
  w.zombies.length = 0; w.spawnCheckAt = Infinity; w.territory.raidAt = Infinity;
  return w;
};
const join = (w: World, id: string, at?: number, dx = 0): Soldier => {
  const s = addSoldier(w, id, id.toUpperCase(), false);
  if (at !== undefined) { s.x = TERRITORIES[at].x + dx * TILE; s.y = TERRITORIES[at].y; }
  return s;
};
const run = (w: World, seconds: number) => { for (let i = 0; i < seconds * 20; i++) step(w, 0.05); };
const news = (w: World) => drainEvents(w).filter(e => e.type === 'territory');
const party = (w: World, a: string, b: string) => { invite(w, a, b); accept(w, b); };

describe('Warfare: territories', () => {
  it('the eight points stand on open ground, clear of Haven and every Outpost', () => {
    const w = createWorld(FRONT_SEED, 0, 0);
    expect(new Set(TERRITORIES.map(t => t.id)).size).toBe(8);
    for (const t of TERRITORIES) {
      expect(circleFree(w.map, t.x, t.y, SOLDIER_RADIUS + 6)).withContext(t.id).toBeTrue();
      expect(Math.hypot(t.x - MAP_PX / 2, t.y - MAP_PX / 2)).toBeGreaterThan(HAVEN_RADIUS + TERRITORY.radius);
      for (const o of OUTPOSTS) expect(Math.hypot(t.x - o.x, t.y - o.y)).withContext(t.id).toBeGreaterThan(OUTPOST_RADIUS + TERRITORY.radius);
      let open = 0;
      for (let k = 0; k < 48; k++) if (circleFree(w.map, t.x + Math.cos(k) * TERRITORY.radius * 0.8, t.y + Math.sin(k) * TERRITORY.radius * 0.8, SOLDIER_RADIUS)) open++;
      expect(open).withContext(t.id).toBeGreaterThan(38);
    }
    expect(TERRITORIES.some(t => heatAt(t.x, t.y) < TERRITORY.outerHeat)).toBeTrue();
  });

  it('five seconds in the circle raise your banner, and it pays every minute into the bank', () => {
    const w = front(), me = join(w, 'me', 0);
    run(w, 4.8);
    expect(w.territory.holds[0].by).toBeNull();
    run(w, 0.5);
    expect(w.territory.holds[0].by).toBe('me');
    expect(news(w).map(e => e.type === 'territory' && [e.what, e.site])).toEqual([['taken', 'docks']]);
    expect(bannerOf(me).caps).toBe(1);
    expect(incomeOf(w, 'me')).toBe(3);
    me.x = me.y = MAP_PX / 2; // home: it still pays
    run(w, 60);
    expect(me.scrap).toBe(3);
    expect(w.ledger.pending.filter(r => r.kind === 'territoryPay').map(r => r.n)).toEqual([3]);
  });

  it('an enemy stops it; alone they pull it down, then raise theirs; the holder is told', () => {
    const w = front(), me = join(w, 'me', 0);
    run(w, 6);
    const foe = join(w, 'foe', 0, 1);
    me.shieldUntil = foe.shieldUntil = Infinity;
    news(w);
    run(w, 3);
    expect(w.territory.holds[0]).toEqual(jasmine.objectContaining({ by: 'me', up: 1, halted: true }));
    me.x = me.y = MAP_PX / 2;
    run(w, 5.5);
    expect(w.territory.holds[0].by).toBeNull();
    run(w, 5);
    expect(w.territory.holds[0].by).toBe('foe');
    expect(news(w).map(e => e.type === 'territory' && [e.what, e.who])).toEqual([['attack', 'me'], ['lost', 'me'], ['taken', undefined]]);
  });

  it('left half done it drifts back', () => {
    const w = front(), me = join(w, 'me', 0);
    run(w, 3);
    me.x = me.y = MAP_PX / 2;
    run(w, 4);
    expect(w.territory.holds[0]).toEqual(jasmine.objectContaining({ up: 0, rising: null, by: null }));
  });

  it('friends are faster, hold it together and are both paid; it passes to the one who stays', () => {
    const w = front(), a = join(w, 'a', 0), b = join(w, 'b', 0, 1);
    party(w, 'a', 'b');
    run(w, 3.6);
    const h = w.territory.holds[0];
    expect(h.by).toBe('a');
    expect(holdsIt(w, h, 'b')).toBeTrue();
    run(w, 60);
    expect([a.scrap, b.scrap]).toEqual([3, 3]);
    leaveTerritory(w, 'a');
    w.soldiers.delete('a');
    run(w, 1);
    expect(h.by).toBe('b');
    leaveTerritory(w, 'b');
    w.soldiers.delete('b');
    run(w, 1);
    expect(h.by).toBeNull();
  });

  it('only the best three points pay', () => {
    const w = front();
    join(w, 'me');
    w.territory.holds.forEach(h => { h.by = 'me'; h.up = 1; });
    expect(incomeOf(w, 'me')).toBe([...TERRITORIES].map(payOf).sort((a, b) => b - a).slice(0, 3).reduce((n, p) => n + p, 0));
  });

  it('bots hold some from the start, and come for a player\'s', () => {
    const w = createWorld(FRONT_SEED, 7, 1000);
    expect(w.territory.holds.filter(h => h.by).length).toBe(4);
    join(w, 'me');
    w.territory.holds.forEach(h => { h.by = 'me'; h.name = 'ME'; h.up = 1; h.since = 0; });
    drainEvents(w);
    let lost = 0;
    for (let i = 0; i < 240 * 30; i++) { step(w, 1 / 30); lost += drainEvents(w).filter(e => e.type === 'territory' && e.what === 'lost' && e.who === 'me').length; }
    expect(lost).toBeGreaterThan(0);
  });

  it('banners are earned by taking points, kept in the save, and a hostile save earns none', () => {
    const w = front(), me = join(w, 'me', 0);
    run(w, 6);
    expect(applyBagOp(w, me, { op: 'banner', id: 'claw' })).toBeFalse();
    me.banner = { on: 'plain', caps: 3 };
    expect(applyBagOp(w, me, { op: 'banner', id: 'claw' })).toBeTrue();
    expect(w.territory.holds[0].banner).toBe('claw');
    expect(hasBanner(me, BANNERS.find(b => b.id === 'crown')!)).toBeFalse();
    const save = JSON.parse(JSON.stringify(saveSoldier(w, me)));
    const w2 = front(), back = join(w2, 'me');
    expect(loadSoldier(w2, back, save)).toBeTrue();
    expect(back.banner).toEqual({ on: 'claw', caps: 3 });
    for (const banner of [{ on: 'skull', caps: 2 }, { on: 'crown', caps: 1e9 }, { on: '__proto__', caps: NaN }]) {
      loadSoldier(w2, back, { ...save, banner });
      expect(back.banner!.on).toBe('plain');
    }
  });

  it('the browser of a player online sees the same points', () => {
    const w = front(), there = front();
    join(w, 'me', 0);
    run(w, 6);
    applyPoints(there, JSON.parse(JSON.stringify(pointsNow(w))));
    expect(pointsNow(there)).toEqual(pointsNow(w));
  });
});

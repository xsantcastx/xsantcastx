import { HORDE } from './horde';
import { drainLedger } from './ledger';
import { circleFree } from './map';
import { HAVEN_RADIUS, heatAt, MAP_PX, SOLDIER_HP, TILE } from './rules';
import { addSoldier, createWorld, drainEvents, inSafeZone, lineOfSight, type Soldier, step, type World } from './world';

const DT = 1 / 30;
const run = (w: World, s: number, each?: () => void) => { for (let i = 0; i < Math.round(s / DT); i++) { each?.(); step(w, DT); } };
function out(seed = 7, friends = 0): { w: World; me: Soldier; all: Soldier[] } {
  const w = createWorld(seed, 0, 100);
  w.zombies.length = 0; w.spawnCheckAt = Infinity;
  const at = { x: MAP_PX / 2 + HAVEN_RADIUS + 14 * TILE, y: MAP_PX / 2 };
  while (!circleFree(w.map, at.x, at.y, 12) || heatAt(at.x, at.y) < HORDE.heat || inSafeZone(at.x, at.y, w.time)) at.y += TILE;
  const all = Array.from({ length: friends + 1 }, (_, i) => Object.assign(addSoldier(w, i ? `f${i}` : 'me', 'x', false), { ...at, inSafe: false, shieldUntil: 0 }));
  return { w, me: all[0], all };
}
const news = (w: World) => drainEvents(w).flatMap(e => (e.type === 'horde' ? [e.what] : []));

describe('Warfare: hordes', () => {
  it('comes after a while in the open, out of sight, running, and reaches you', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const { w, me } = out(seed);
      run(w, HORDE.first - 1);
      expect(w.zombies.length).toBe(0);
      for (let t = 0; t < 30 && !w.hordes.packs.length; t += DT) step(w, DT);
      expect(w.zombies.length).toBe(HORDE.size + 1);
      for (const z of w.zombies) {
        expect(lineOfSight(w, me.x, me.y, z.x, z.y) && Math.hypot(z.x - me.x, z.y - me.y) < 5 * TILE).toBeFalse();
        expect(inSafeZone(z.x, z.y, w.time)).toBeFalse();
      }
      expect(news(w)).toEqual(['coming']);
      let hurt = false;
      run(w, 20, () => { hurt ||= me.hp < SOLDIER_HP; me.hp = SOLDIER_HP; });
      expect(hurt).toBeTrue();
    }
  });

  it('brings more for friends, one horde for all of them', () => {
    const { w } = out(3, 2);
    for (let t = 0; t < 90 && !w.hordes.packs.length; t += DT) step(w, DT);
    expect(w.zombies.length).toBe(HORDE.size + 1 + 2 * HORDE.mate);
    run(w, 5);
    expect(w.hordes.packs.length).toBe(1);
  });

  it('waits while you are badly hurt, bitten, in a fight or in Haven', () => {
    const cases: ((s: Soldier, w: World) => void)[] = [
      s => { s.hp = HORDE.fit - 1; },
      (s, w) => { s.infection = { since: w.time, until: w.time + 99, by: 'z:1', byKind: 'walker' }; },
      (s, w) => { s.combatUntil = w.time + 5; },
      s => { s.x = s.y = MAP_PX / 2 + 2 * TILE; },
    ];
    for (const hold of cases) {
      const { w, me } = out();
      run(w, HORDE.first * 2, () => hold(me, w));
      expect(w.hordes.packs.length).toBe(0);
    }
  });

  it('the last to fall leaves the loot where it lies, once, and the ledger has both rows', () => {
    const { w, me } = out();
    for (let t = 0; t < 90 && !w.hordes.packs.length; t += DT) step(w, DT);
    w.loot.piles.length = 0;
    let paid = 0;
    // Their own pockets are empty for this one: only what the horde leaves is counted.
    for (let i = 0; i < 4000 && w.hordes.packs.length; i++) {
      const z = w.zombies[0];
      me.hp = SOLDIER_HP; me.infection = null; me.guns[me.active].ammo = 30; me.reloadUntil = 0;
      const d = Math.hypot(z.x - me.x, z.y - me.y);
      me.input = { ...me.input, aim: Math.atan2(z.y - me.y, z.x - me.x), fire: d < 6 * TILE };
      step(w, DT);
      paid += news(w).filter(n => n === 'beaten').length;
    }
    expect(paid).toBe(1);
    expect(w.loot.piles.length).toBeGreaterThan(0);
    expect(drainLedger(w.ledger).filter(r => r.kind === 'horde').map(r => r.name)).toEqual(['coming', 'beaten']);
  });

  it('gives up when you get home, and nothing comes for a front of bots', () => {
    const { w, me } = out();
    for (let t = 0; t < 90 && !w.hordes.packs.length; t += DT) step(w, DT);
    me.x = me.y = MAP_PX / 2 + 2 * TILE;
    run(w, 1);
    expect(w.hordes.packs.length).toBe(0);
    const b = createWorld(5, 6, 100);
    run(b, 60);
    expect(b.hordes.packs.length + b.hordes.clocks.size).toBe(0);
  });
});

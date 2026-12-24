import { nearestCrate, searchCrate } from './loot';
import { circleFree, holdsLoot } from './map';
import { toggleDoor } from './openings';
import { FRONT_SEED } from './protocol';
import { MAP_PX, SOLDIER_RADIUS, TILE } from './rules';
import { addSoldier, createWorld, idleInput, lootAtHand, setInput, step, type World } from './world';

/** Somewhere to stand from which this tile can be searched, or null. */
function spotFor(w: World, i: number): { x: number; y: number } | null {
  const n = w.map.size, x = (i % n + 0.5) * TILE, y = (Math.floor(i / n) + 0.5) * TILE;
  for (let a = 0; a < 32; a++) for (const r of [0.9, 1.1, 1.3, 1.5]) {
    const at = { x: x + Math.cos(a * Math.PI / 16) * r * TILE, y: y + Math.sin(a * Math.PI / 16) * r * TILE };
    if (circleFree(w.map, at.x, at.y, SOLDIER_RADIUS) && nearestCrate(w, at.x, at.y) === i) return at;
  }
  return null;
}

describe('Warfare: things to search', () => {
  const w = createWorld(FRONT_SEED, 0, 600), n = w.map.size;
  const all = [...w.map.tiles.keys()].filter(i => holdsLoot(w.map, i));

  // With 22 crates in the whole city one player had emptied it in seven minutes (2026-12-24).
  it('there is plenty in the live city, some of it near Haven, and every one can be reached', () => {
    expect(all.length).toBeGreaterThan(120);
    const near = all.filter(i => Math.hypot((i % n + 0.5) * TILE - MAP_PX / 2, (Math.floor(i / n) + 0.5) * TILE - MAP_PX / 2) < 25 * TILE);
    expect(near.length).toBeGreaterThan(12);
    expect(all.filter(i => !spotFor(w, i)).map(i => [i % n, Math.floor(i / n)])).toEqual([]);
  });

  it('a cupboard always holds something, is empty after, and does not count toward the sure rare of a crate', () => {
    const w = createWorld(FRONT_SEED, 0, 600), me = addSoldier(w, 'me', 'Tester', false), i = [...w.map.stash!].find(([, kind]) => kind === 'home')![0], at = spotFor(w, i)!;
    Object.assign(me, at);
    me.pity = 5;
    expect(searchCrate(w, me, i)?.items.length).toBeGreaterThan(0);
    expect(me.pity).toBe(5);
    expect(nearestCrate(w, at.x, at.y)).not.toBe(i);
  });

  it('is never searched through a wall', () => {
    for (const i of all) for (let a = 0; a < 16; a++) {
      const x = (i % n + 0.5 + Math.cos(a * Math.PI / 8) * 1.5) * TILE, y = (Math.floor(i / n) + 0.5 + Math.sin(a * Math.PI / 8) * 1.5) * TILE;
      const house = w.map.houseOf?.[i], here = w.map.houseOf?.[Math.floor(y / TILE) * n + Math.floor(x / TILE)];
      if (house && !here && circleFree(w.map, x, y, SOLDIER_RADIUS)) expect(nearestCrate(w, x, y)).withContext(`${i % n},${Math.floor(i / n)}`).not.toBe(i);
    }
  });

  it('the use key in an open doorway searches the cupboard beside it and leaves the door alone', () => {
    const v = createWorld(FRONT_SEED, 0, 600), me = addSoldier(v, 'me', 'Tester', false);
    v.zombies.length = 0;
    let tried = 0;
    for (const o of v.map.openings!.values()) {
      if (o.kind !== 'door' || o.broken) continue;
      const x = (o.i % n + 0.5) * TILE, y = (Math.floor(o.i / n) + 0.5) * TILE;
      if (!o.open) toggleDoor(v, o, 'me');
      if (!o.open || nearestCrate(v, x, y) === null) continue;
      Object.assign(me, { x, y });
      const crate = lootAtHand(v, me)!.crate!;
      setInput(v, 'me', { ...idleInput(), use: true });
      step(v, 1 / 60);
      expect(v.loot.crates.has(crate)).toBeTrue();
      expect(o.open).toBeTrue();
      setInput(v, 'me', idleInput());
      step(v, 1 / 60);
      tried++;
    }
    expect(tried).toBeGreaterThan(3);
  });
});

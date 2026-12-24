import { type BaseDef, BATTLE_TILES, buildBattleMap, safeBase, type Side, zoneAt, type ZoneDef } from './battle-map';
import { addCover, buildAshfall, circleFree, dropCover, Tile, tileAt } from './map';
import { findPath, replan, tileOf } from './nav';
import { FRONT_SEED } from './protocol';
import { inPit, SOLDIER_RADIUS, SOLDIER_SPEED, TILE } from './rules';

type Spot = { x: number; y: number };

describe('the zone battle map', () => {
  const { map, zones, bases } = buildBattleMap(FRONT_SEED);
  const base = (side: Side): BaseDef => bases.find(b => b.side === side)!, zone = (id: string): ZoneDef => zones.find(z => z.id === id)!;
  /** Seconds a soldier walks; Infinity if there is no way. */
  const walk = (a: Spot, b: Spot, on = map): number => {
    const from = tileOf(on, a.x, a.y), { path, whole } = findPath(on, from, tileOf(on, b.x, b.y));
    let far = 0, last = from;
    for (const i of path) { far += Math.hypot(i % on.size - last % on.size, Math.floor(i / on.size) - Math.floor(last / on.size)); last = i; }
    return whole ? far * TILE / SOLDIER_SPEED : Infinity;
  };

  it('is the same for everyone with the same seed, and leaves the war its own', () => {
    const again = buildBattleMap(FRONT_SEED);
    expect(again.map.tiles).toEqual(map.tiles);
    expect(again.map.cover).toEqual(map.cover);
    expect(map.size).toBe(BATTLE_TILES);
    expect(buildAshfall(FRONT_SEED).battle).toBeUndefined();
    expect(buildAshfall(FRONT_SEED).size).toBe(100);
  });

  it('gives the sides walks as long as each other, and every zone a short one to the next', () => {
    // From the zone in, so that where one lucky spawn falls does not count.
    const way = (side: Side) => Math.min(...base(side).spawns.map(s => walk(zone(`gate_${side}`), s)));
    const ways = (['humans', 'hive', 'robots'] as const).map(way);
    expect(Math.max(...ways) - Math.min(...ways)).toBeLessThan(2);
    for (const w of ways) { expect(w).toBeGreaterThan(6); expect(w).toBeLessThan(14); }
    for (const z of zones) for (const id of z.links) {
      const next = zones.find(q => q.id === id);
      if (!next) { expect(base(id as Side).links).toContain(z.id); continue; }
      expect(next.links).withContext(`${z.id} to ${id}`).toContain(z.id);
      expect(walk(z, next)).withContext(`${z.id} to ${id}`).toBeLessThan(12);
    }
  });

  it('keeps every spawn and building spot clear, and calls bases safe and zones not', () => {
    for (const b of bases) {
      expect(b.spawns.length).withContext(b.side).toBeGreaterThanOrEqual(12);
      for (const s of b.spawns) { expect(circleFree(map, s.x, s.y, SOLDIER_RADIUS)).toBeTrue(); expect(safeBase(map, s.x, s.y)).toBe(b); expect(zoneAt(map, s.x, s.y)).toBeNull(); }
    }
    for (const at of [...zones, ...bases]) for (const s of at.sockets) expect(circleFree(map, s.x, s.y, TILE)).toBeTrue();
    for (const z of zones) { expect(circleFree(map, z.x, z.y, SOLDIER_RADIUS)).withContext(z.id).toBeTrue(); expect(zoneAt(map, z.x, z.y)).toBe(z); expect(safeBase(map, z.x, z.y)).toBeNull(); }
    // The hearts are solid, all but the robots', who have not come yet.
    expect(bases.map(b => circleFree(map, b.x, b.y, SOLDIER_RADIUS))).toEqual([false, false, true]);
  });

  it('has all three bases on its round map', () => {
    const { x, y, r } = map.battle!.round;
    for (const b of bases) expect(Math.hypot(b.x - x, b.y - y) + b.radius).withContext(b.side).toBeCloseTo(r, 3);
    for (const z of zones) expect(Math.hypot(z.x - x, z.y - y) + z.radius).withContext(z.id).toBeLessThan(r);
  });

  it('lets nobody stand where Ashfall has its Arena', () => {
    const from = tileOf(map, zone('middle').x, zone('middle').y);
    let inside = 0;
    for (let y = 0; y < map.size; y++) for (let x = 0; x < map.size; x++) {
      const px = (x + 0.5) * TILE, py = (y + 0.5) * TILE;
      if (!inPit(px, py) || tileAt(map, x, y) === Tile.Wall) continue;
      inside++;
      if (inside % 9 === 1) expect(findPath(map, from, y * map.size + x).whole).toBeFalse();
    }
    expect(inside).toBeGreaterThan(20);
  });

  it('leaves the plots bare for whoever builds there', () => {
    const plot = { id: 'a', x: 27, y: 87, w: 20, h: 20, gate: { x: 26, y: 97 } }, own = buildBattleMap(FRONT_SEED, [plot]).map;
    for (let y = plot.y; y < plot.y + plot.h; y++) for (let x = plot.x; x < plot.x + plot.w; x++) {
      expect(tileAt(own, x, y)).toBe(Tile.Ground);
      expect(circleFree(own, (x + 0.5) * TILE, (y + 0.5) * TILE, TILE * 0.45)).withContext(`${x},${y}`).toBeTrue();
    }
    expect(own.battle!.plots).toEqual([plot]);
  });

  it('takes a wall built during the fight, and forgets it when it falls', () => {
    const here = buildBattleMap(FRONT_SEED).map, a = zone('middle'), x = a.x + 2 * TILE, from = { x: a.x, y: a.y }, to = { x: a.x + 4 * TILE, y: a.y };
    const before = walk(from, to, here);
    const wall = Array.from({ length: 9 }, (_, i) => addCover(here, { x, y: a.y + (i - 4) * TILE * 0.8, r: TILE * 0.5, h: 3 }));
    replan(here, x, a.y, TILE * 6);
    expect(circleFree(here, x, a.y, SOLDIER_RADIUS)).toBeFalse();
    expect(walk(from, to, here)).toBeGreaterThan(before * 1.4);
    for (const i of wall) dropCover(here, i);
    replan(here, x, a.y, TILE * 6);
    expect(circleFree(here, x, a.y, SOLDIER_RADIUS)).toBeTrue();
    expect(walk(from, to, here)).toBe(before);
  });
});

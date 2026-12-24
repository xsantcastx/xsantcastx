import { buildAshfall, Tile, tileAt } from '../../sim/map';
import { laneDistance, placeProps } from '../../sim/props';
import { EXIT_WIDTH, inPit, TILE } from '../../sim/rules';
import { FRONT_SEED } from '../../sim/protocol';
import { buildBattleMap } from '../../sim/battle-map';
import { DISTRICTS, districtAt, districtMix, useDistricts } from './districts';
import { hearts } from './hearts';
import { arena, hearths, landmarks, rails, streetLamps } from './landmarks';
import type { Glow } from './light-map';
import { Pile } from './pile';
import type { Room } from './roofs3d';
import { planScenery } from './scenery';
import { planPaint } from './street-paint';

describe('the look of Ashfall', () => {
  const map = buildAshfall(FRONT_SEED);

  it('gives every place its share of the districts, and each point its own', () => {
    const mix = new Float32Array(DISTRICTS.length);
    for (let x = 0; x <= 100; x += 7) for (let y = 0; y <= 100; y += 7) expect(districtMix(x, y, mix).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 4);
    for (const d of DISTRICTS) expect(districtAt(d.x, d.y).id).toBe(d.id);
  });

  it('stands a landmark over every point, on a wall and above head height', () => {
    const rooms: Room[] = [], glows: Glow[] = [], p = new Pile();
    landmarks(map, rooms, p, glows);
    for (const d of DISTRICTS.slice(1)) {
      const near = rooms.filter(r => Math.hypot((r.x0 + r.x1 + 1) / 2 - d.x, (r.y0 + r.y1 + 1) / 2 - d.y) < 10);
      expect(near.length).withContext(d.id).toBeGreaterThan(0);
    }
    for (const r of rooms) expect(tileAt(map, Math.floor((r.x0 + r.x1 + 1) / 2), Math.floor((r.y0 + r.y1 + 1) / 2))).toBe(Tile.Wall);
    const before = rooms.length;
    streetLamps(map, rooms, p, glows);
    expect(rooms.length - before).toBeGreaterThan(60);
    expect(p.pos.every(Number.isFinite)).toBeTrue();
    expect(p.tag.length).toBe((p.pos.length / 3) * 4);
  });

  it('keeps brush and bags out of the gates and off the doorsteps', () => {
    const { exits } = placeProps(map), plan = planScenery(map, exits);
    expect([...plan.values()].reduce((n, l) => n + l.length, 0)).toBeGreaterThan(1000);
    for (const kind of ['shrub', 'trashbag', 'carton', 'stump'] as const) for (const [x, z] of plan.get(kind) ?? []) {
      expect(exits.some(e => laneDistance(e, x * TILE, z * TILE) < EXIT_WIDTH / 2)).toBeFalse();
      for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) expect(tileAt(map, Math.floor(x) + dx, Math.floor(z) + dy)).not.toBe(Tile.Door);
    }
  });

  it('paints streets only, and leaves the Rail Yard its tracks', () => {
    const laid = planPaint(map);
    expect(laid.length).toBeGreaterThan(150);
    for (const { x, z } of laid) { expect(tileAt(map, Math.floor(x), Math.floor(z))).toBe(Tile.Road); expect(inPit(x * TILE, z * TILE)).toBeFalse(); }
    expect(laid.some(l => l.mark === 'helipad')).toBeTrue();
    const p = new Pile();
    rails(map, [], p);
    expect(p.pos.length).toBeGreaterThan(0);
    for (let i = 1; i < p.pos.length; i += 3) expect(p.pos[i]).toBeLessThan(0.1);
  });

  it('keeps lanterns low and on open floor, and builds a pillar on every wall that stands alone in the Arena', () => {
    const lit: Glow[] = [], rooms: Room[] = [{ x0: 4, y0: 4, x1: 10, y1: 10, high: 1.4 }, { x0: 16, y0: 16, x1: 22, y1: 22, high: 1.4 }, { x0: 28, y0: 28, x1: 34, y1: 34, high: 1.4 }], p = new Pile();
    hearths(map, rooms, 3, p, lit);
    for (const g of lit) expect(tileAt(map, Math.floor(g.x), Math.floor(g.y))).toBe(Tile.Floor);
    for (let i = 1; i < p.pos.length; i += 3) expect(p.pos[i]).toBeLessThan(0.3);
    const pit: Room[] = [];
    arena(map, pit, p, lit);
    const alone = pit.filter(r => r.high === 1.5);
    expect(alone.length).toBeGreaterThan(1);
    for (const r of alone) expect(tileAt(map, r.x0, r.y0)).toBe(Tile.Wall);
  });
});

describe('the look of the zone battle map', () => {
  const { map, zones, bases } = buildBattleMap(FRONT_SEED);
  beforeAll(() => useDistricts(map));
  afterAll(() => useDistricts(buildAshfall(FRONT_SEED)));

  it('gives every zone its own look, the hive one nobody else has, and each a landmark', () => {
    const looks = zones.map(z => districtAt(z.x / TILE, z.y / TILE).id), hive = bases.find(b => b.side === 'hive')!;
    expect(new Set(looks).size).toBe(zones.length);
    expect(districtAt(hive.x / TILE, hive.y / TILE).id).toBe('hive');
    expect(looks).not.toContain('hive');
    const rooms: Room[] = [];
    landmarks(map, rooms, new Pile(), []);
    for (const z of zones) expect(rooms.some(r => Math.hypot((r.x0 + r.x1 + 1) / 2 - z.x / TILE, (r.y0 + r.y1 + 1) / 2 - z.y / TILE) < 12)).withContext(z.id).toBeTrue();
  });

  it('builds the hive, the command post and the Core, paints the streets and grows what grows', () => {
    const rooms: Room[] = [], p = new Pile(), glows: Glow[] = [];
    hearts(map, rooms, p, glows);
    expect(rooms.length).toBe(3);
    expect(p.pos.every(Number.isFinite)).toBeTrue();
    expect(planPaint(map).length).toBeGreaterThan(100);
    expect(planPaint(map).some(m => m.mark === 'haven')).toBeFalse();
    expect(planScenery(map, placeProps(map).exits).size).toBeGreaterThan(5);
  });
});

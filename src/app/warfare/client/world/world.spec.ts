import { buildAshfall, Tile, tileAt } from '../../sim/map';
import { laneDistance, placeProps } from '../../sim/props';
import { EXIT_WIDTH, TILE } from '../../sim/rules';
import { FRONT_SEED } from '../../sim/protocol';
import { DISTRICTS, districtAt, districtMix } from './districts';
import { landmarks, streetLamps } from './landmarks';
import type { Glow } from './light-map';
import { Pile } from './pile';
import type { Room } from './roofs3d';
import { planScenery } from './scenery';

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
});

import { buildAshfall, circleFree, Tile } from './map';
import { coverOf, exitLanes, placeProps, safeZones } from './props';
import { DOOR_CLEAR, EXIT_RUN, EXIT_WIDTH, SOLDIER_RADIUS, TILE, ZOMBIE_RADIUS } from './rules';
import { addSoldier, createWorld, step, type SoldierInput, type World } from './world';

const input = (over: Partial<SoldierInput> = {}): SoldierInput => ({ mx: 0, my: 0, aim: 0, fire: false, reload: false, swap: null, ...over });

// Shrink a body a hair so a body resting against cover (touching, not inside) still counts as clear.
const clear = (w: World, x: number, y: number, r: number) => circleFree(w.map, x, y, r - 0.5);

describe('Warfare collision (playtest: zombies walked through cover)', () => {
  it('the solid props are in the sim: sandbags, cars, hedgehogs and lamps block a body', () => {
    const w = createWorld(1, 0);
    const cover = w.map.cover!;
    expect(cover.length).toBeGreaterThan(50);
    for (const c of cover.slice(0, 40)) expect(circleFree(w.map, c.x, c.y, 4)).toBeFalse();
    // The renderer and the server place the very same props from the map and seed.
    expect(coverOf(placeProps(buildAshfall(1)))).toEqual(cover);
  });

  it('a Walker chasing you round a crate never steps into it', () => {
    const w = createWorld(1, 0);
    for (let y = 19; y <= 23; y++) for (let x = 18; x <= 30; x++) w.map.tiles[y * w.map.size + x] = Tile.Ground;
    w.map.tiles[21 * w.map.size + 24] = Tile.Crate;
    w.map.coverCells = new Map();
    w.zombies.length = 0;
    const me = addSoldier(w, 'me', 'Tester', false);
    me.x = 26.5 * TILE; me.y = 21.5 * TILE; me.inSafe = false;
    w.zombies.push({ id: 1, x: 20.5 * TILE, y: 21.5 * TILE, hp: 1e6, maxHp: 1e6, heat: 2, targetId: 'me', biteAt: 1e9, wander: 0, noiseX: 0, noiseY: 0, noiseUntil: 0 });
    for (let i = 0; i < 600; i++) {
      step(w, 1 / 60);
      const z = w.zombies[0];
      expect(clear(w, z.x, z.y, ZOMBIE_RADIUS)).withContext(`step ${i} at ${z.x},${z.y}`).toBeTrue();
    }
  });

  it('you cannot walk through sandbags or a car', () => {
    const w = createWorld(1, 0);
    const me = addSoldier(w, 'me', 'Tester', false);
    const c = w.map.cover!.find(q => q.r > 0.3 * TILE && q.r < 0.5 * TILE)!;
    // Start just west of the prop and walk east into it for two seconds.
    me.x = c.x - c.r - SOLDIER_RADIUS - 6; me.y = c.y; me.inSafe = false;
    if (!circleFree(w.map, me.x, me.y, SOLDIER_RADIUS)) return pending('no open ground beside this prop');
    me.input = input({ mx: 1 });
    for (let i = 0; i < 120; i++) step(w, 1 / 60);
    expect(Math.hypot(me.x - c.x, me.y - c.y)).toBeGreaterThanOrEqual(c.r + SOLDIER_RADIUS - 0.5);
  });

  it('two minutes of a busy front: no soldier, bot, Walker, Runner, Bloater or risen soldier ends up inside a wall, crate or prop', () => {
    const w = createWorld(7, 7, 1800 + 300); // bots on, and night so the dead are fast
    for (let i = 0; i < 60 * 120; i++) {
      step(w, 1 / 60);
      if (i % 30) continue;
      for (const s of w.soldiers.values()) {
        if (s.alive) expect(clear(w, s.x, s.y, SOLDIER_RADIUS)).withContext(`${s.id}${s.risen ? ' (risen)' : ''} at step ${i}`).toBeTrue();
      }
      for (const z of w.zombies) expect(clear(w, z.x, z.y, ZOMBIE_RADIUS)).withContext(`zombie ${z.id} ${z.kind ?? 'walker'} at step ${i}`).toBeTrue();
    }
  });

  describe('exits stay clear (owner playtest 2026-12-19: could not get out of Haven past the sandbags)', () => {
    for (const seed of [20261218, 1, 7, 42]) {
      it(`seed ${seed}: Haven has at least 3 gates and every Outpost 2, each a lane ${EXIT_WIDTH / TILE} tiles wide with nothing solid in it`, () => {
        const w = createWorld(seed, 0);
        const lanes = exitLanes(w.map);
        safeZones().forEach((_, zone) => {
          expect(lanes.filter(l => l.zone === zone).length).withContext(`zone ${zone}`).toBeGreaterThanOrEqual(zone === 0 ? 3 : 2);
        });
        for (const l of lanes) {
          const len = Math.hypot(l.x1 - l.x0, l.y1 - l.y0);
          for (let d = 0; d <= len; d += 4) {
            const x = l.x0 + ((l.x1 - l.x0) * d) / len, y = l.y0 + ((l.y1 - l.y0) * d) / len;
            expect(circleFree(w.map, x, y, EXIT_WIDTH / 2 - 1)).withContext(`zone ${l.zone} gate ${l.angle.toFixed(2)} at ${d.toFixed(0)} px`).toBeTrue();
          }
        }
      });
    }

    it('a soldier walks straight out of every gate, from inside the zone to past the ring, without stopping', () => {
      const w = createWorld(20261218, 0);
      for (const l of exitLanes(w.map)) {
        const me = addSoldier(w, `walker-${l.zone}-${l.angle.toFixed(2)}`, 'Tester', false);
        me.x = l.x0; me.y = l.y0;
        me.input = input({ mx: Math.cos(l.angle), my: Math.sin(l.angle) });
        const z = safeZones()[l.zone];
        for (let i = 0; i < 60 * 6 && Math.hypot(me.x - z.x, me.y - z.y) < z.r + EXIT_RUN; i++) step(w, 1 / 60);
        expect(Math.hypot(me.x - z.x, me.y - z.y)).withContext(`zone ${l.zone} gate ${l.angle.toFixed(2)}`).toBeGreaterThanOrEqual(z.r + EXIT_RUN);
        w.soldiers.delete(me.id);
      }
    });

    it('no solid prop stands in front of a door', () => {
      const w = createWorld(20261218, 0);
      const n = w.map.size;
      let doors = 0;
      for (let ty = 0; ty < n; ty++) for (let tx = 0; tx < n; tx++) {
        if (w.map.tiles[ty * n + tx] !== Tile.Door) continue;
        doors++;
        const x = (tx + 0.5) * TILE, y = (ty + 0.5) * TILE;
        for (const c of w.map.cover!) expect(Math.hypot(c.x - x, c.y - y)).withContext(`door ${tx},${ty}`).toBeGreaterThanOrEqual(DOOR_CLEAR + c.r);
      }
      expect(doors).toBeGreaterThan(0);
    });
  });
});

import { addToBag } from './inventory';
import { applyBagOp } from './bag';
import { gunRecord } from './guns';
import { sizer } from './loot';
import { attachCover, Tile } from './map';
import { HAVEN_RADIUS, MAP_PX, TILE, VISION_RANGE, WALKER } from './rules';
import { litByBolt, type Sky, skyNoise, skyOfTurn, WEATHER, weatherAt } from './weather';
import { addSoldier, canSee, createWorld, type Soldier, sightRange, step, type World, type Zombie } from './world';

const DECK = 6, C = MAP_PX / 2;
/** An open street with no undead, held under one sky at noon; `me` stands outside Haven. */
function under(sky: Sky): { w: World; me: Soldier } {
  const w = createWorld(7, 0, 600);
  w.zombies.length = 0; w.spawnCheckAt = Infinity;
  w.map.tiles.fill(0); w.map.openings?.clear(); attachCover(w.map, []); w.map.houseOf?.fill(0);
  w.sky = sky;
  const me = addSoldier(w, 'me', 'Me', false);
  put(me, 0);
  return { w, me };
}
const put = (s: Soldier, tiles: number) => { s.x = C + HAVEN_RADIUS + (6 + tiles) * TILE; s.y = C; s.aim = 0; s.inSafe = false; };
const walker = (w: World, x: number, y: number): Zombie => {
  const z: Zombie = { id: 9000 + w.zombies.length, x, y, hp: 60, maxHp: 60, heat: 1, targetId: null, biteAt: Infinity, wander: 0, noiseX: 0, noiseY: 0, noiseUntil: 0, kind: 'walker' };
  w.zombies.push(z);
  return z;
};

describe('Warfare: the weather', () => {
  it('deals a third clear and every bad sky once per six turns, never the same twice running', () => {
    for (let deck = 1; deck < 400; deck++) {
      const turns = Array.from({ length: DECK }, (_, i) => skyOfTurn(deck * DECK + i));
      expect([...turns].sort()).toEqual(['ash', 'clear', 'clear', 'fog', 'rain', 'storm']);
      expect(turns.every((s, i) => s !== skyOfTurn(deck * DECK + i + 1))).toBeTrue();
    }
    const orders = new Set(Array.from({ length: 400 }, (_, d) => Array.from({ length: DECK }, (_, i) => skyOfTurn((d + 1) * DECK + i)).join()));
    expect(orders.size).toBe(24);
  });

  it('comes on and clears inside its own turn, and names what is next', () => {
    const t = 1_800_000_000, start = Math.floor(t / WEATHER.every) * WEATHER.every;
    expect(weatherAt(start).k).toBe(0);
    expect(weatherAt(start + WEATHER.blend).k).toBe(1);
    expect(weatherAt(start + WEATHER.every - 1).k).toBeLessThan(0.05);
    expect(weatherAt(start + 1).next).toBe(weatherAt(start + WEATHER.every + 1).sky);
    expect(weatherAt(start + WEATHER.every - 60).untilChange).toBeCloseTo(60);
  });

  it('fog cuts every eye to eight tiles, scope or not, except thermal goggles', () => {
    const { w, me } = under('fog');
    expect(sightRange(w, me)).toBe(WEATHER.fogSight);
    gunRecord(w.armory, me.guns[0].serial)!.attachments = [{ id: 'scope_8x', dmgPct: 0 }];
    expect(sightRange(w, me)).toBe(WEATHER.fogSight);
    addToBag(me.inv, sizer(w), 'thermal', 1);
    applyBagOp(w, me, { op: 'equip', uid: [...me.inv.items.values()].find(i => i.id === 'thermal')!.uid, slot: 'eyes' });
    w.time = 2100; // thermal is a night tool: at noon it stays up on the helmet
    expect(sightRange(w, me)).toBeGreaterThan(VISION_RANGE);
  });

  it('fog blinds the dead as well', () => {
    for (const [sky, sees] of [['clear', true], ['fog', false]] as const) {
      const { w, me } = under(sky);
      const z = walker(w, me.x + WALKER.sight - 20, me.y);
      step(w, 1 / 60);
      expect(!!z.targetId).withContext(sky).toBe(sees);
    }
  });

  it('rain muffles gunfire, and the dead miss whoever keeps low', () => {
    expect(skyNoise(under('clear').w)).toBe(1);
    expect(skyNoise(under('rain').w)).toBeCloseTo(WEATHER.rainNoise);
    const noticed = (sky: Sky, stance: Soldier['stance']) => {
      const { w, me } = under(sky);
      me.stance = stance;
      const z = walker(w, me.x + WALKER.sight * 0.7, me.y);
      step(w, 1 / 60);
      return !!z.targetId;
    };
    expect(noticed('clear', 'crouch')).toBeTrue();
    expect(noticed('rain', 'stand')).toBeTrue();
    expect(noticed('rain', 'crouch')).toBeFalse();
  });

  it('lightning shows whoever stands in the open behind you, but not through a wall', () => {
    const { w, me } = under('storm');
    const x = me.x - 8 * TILE, flashes: number[] = [];
    let lit = 0, wrong = 0;
    for (let i = 0; i < 120 * 60; i++) {
      w.time += 1 / 60;
      const now = litByBolt(w);
      if (now) { lit++; if (!flashes.length || w.time - flashes[flashes.length - 1] > 1) flashes.push(w.time); }
      if (canSee(w, me, x, me.y) !== now) wrong++;
    }
    expect(wrong).toBe(0);
    expect(flashes.length).toBeGreaterThan(4);
    expect(lit / 60 / flashes.length).toBeCloseTo(WEATHER.flash, 1);
    while (!litByBolt(w)) w.time += 1 / 60;
    const n = w.map.size;
    for (let ty = 0; ty < n; ty++) w.map.tiles[ty * n + Math.floor((me.x - 4 * TILE) / TILE)] = Tile.Wall;
    expect(canSee(w, me, x, me.y)).toBeFalse();
  });

  it('ash keeps footprints for thirty seconds, and other skies keep none', () => {
    for (const sky of ['ash', 'rain'] as const) {
      const { w, me } = under(sky);
      me.input = { ...me.input, mx: 1 };
      for (let i = 0; i < 180; i++) step(w, 1 / 60);
      const made = w.weather.tracks.length;
      if (sky === 'rain') { expect(made).toBe(0); continue; }
      expect(made).toBeGreaterThan(8);
      expect(w.weather.tracks.every(t => Math.abs(t.a) < 0.01)).toBeTrue();
      expect(w.weather.tracks[0].left).not.toBe(w.weather.tracks[1].left);
      me.input = { ...me.input, mx: 0 };
      for (let i = 0; i < 31 * 20; i++) step(w, 1 / 20);
      expect(w.weather.tracks.length).toBe(0);
    }
  });

  it('writes each new sky in the ledger', () => {
    const w = createWorld(7, 0, 1_800_000_000 - 1);
    w.zombies.length = 0; w.spawnCheckAt = Infinity;
    for (let i = 0; i < 120; i++) step(w, 1 / 60);
    const rows = w.ledger.pending.filter(r => r.kind === 'weather');
    expect(rows.map(r => r.name)).toEqual([weatherAt(1_800_000_000).sky]);
  });
});

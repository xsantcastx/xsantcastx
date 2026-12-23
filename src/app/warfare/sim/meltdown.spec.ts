import { searchCrate } from './loot';
import { circleFree, Tile } from './map';
import { FOREMAN, foremanBody, irradiated, MELTDOWN, melted } from './meltdown';
import { OUTPOST_RADIUS, OUTPOSTS, SOLDIER_RADIUS, TILE } from './rules';
import { addSoldier, createWorld, drainEvents, idleInput, type Soldier, step, type World } from './world';

const S1 = Date.UTC(2026, 11, 23, 18) / 1000;
const front = (t = S1) => {
  const w = createWorld(3, 0, t), me = addSoldier(w, 'me', 'Me', false);
  w.zombies = [];
  w.spawnCheckAt = Infinity;
  w.foreman.at = Infinity;
  return { w, me };
};
/** An open spot in the glow, `r` tiles from the plant's point. */
function inside(w: World, me: Soldier, r = 0): void {
  for (let a = 0; a < 64; a++) {
    const x = MELTDOWN.x + Math.cos(a) * r * TILE, y = MELTDOWN.y + Math.sin(a) * r * TILE;
    if (circleFree(w.map, x, y, SOLDIER_RADIUS)) { me.x = x; me.y = y; me.inSafe = false; me.shieldUntil = 0; return; }
  }
  throw new Error('no open spot');
}
const wait = (w: World, s: number) => { for (let i = 0; i < s * 10; i++) step(w, 0.1); };
const up = (w: World) => { w.foreman.at = 0; for (let i = 0; i < 20 && !foremanBody(w); i++) { w.foreman.at = 0; step(w, 0.01); } return foremanBody(w)!; };

describe('Warfare: the melted Power Plant', () => {
  it('is whole before Season 1, and its glow touches no Outpost', () => {
    expect([melted(1000), irradiated(1000, MELTDOWN.x, MELTDOWN.y), irradiated(S1, MELTDOWN.x, MELTDOWN.y)]).toEqual([false, false, true]);
    for (const o of OUTPOSTS) expect(Math.hypot(o.x - MELTDOWN.x, o.y - MELTDOWN.y)).toBeGreaterThan(MELTDOWN.radius + OUTPOST_RADIUS);
  });

  it('takes health a second at a time, through armour, less behind a cloth, and stops when you leave', () => {
    const { w, me } = front();
    inside(w, me); me.armour = 50;
    wait(w, 10.05);
    expect(me.hp).toBeCloseTo(100 - 10 * MELTDOWN.toll, 1);
    expect(me.armour).toBe(50);
    me.hp = 100;
    me.inv.items.set(900, { uid: 900, id: MELTDOWN.maskId, qty: 1 }); me.inv.equip.face = 900;
    wait(w, 10);
    expect(me.hp).toBeCloseTo(100 - 10 * MELTDOWN.toll * (1 - MELTDOWN.mask), 1);
    me.x = MELTDOWN.x - MELTDOWN.radius - 5 * TILE; me.hp = 100;
    wait(w, 3);
    expect(me.hp).toBe(100);
  });

  it('kills whoever camps in it: their bag falls, and they do not rise', () => {
    const { w, me } = front();
    inside(w, me); me.hp = 1;
    wait(w, 1.2);
    expect([me.alive, me.risen ?? null]).toEqual([false, null]);
    expect(w.loot.piles.some(p => p.of === 'me')).toBeTrue();
    expect(w.ledger.pending.find(r => r.kind === 'death')!.name).toBe('radiation');
  });

  it('its crates hold more', () => {
    const { w, me } = front(), n = w.map.size;
    const count = (t: number) => { w.time = t; let k = 0; for (let i = 0; i < 400; i++) k += searchCrate(w, me, Math.floor(MELTDOWN.y / TILE) * n + Math.floor(MELTDOWN.x / TILE))?.items.length ?? 0; w.loot.piles = []; return k; };
    const noon = Math.ceil(S1 / 2400) * 2400 + 300; // by day
    expect(count(noon) / count(300)).toBeGreaterThan(1.5);
  });

  it('the Foreman gets up on a street in the glow, once, and never leaves it', () => {
    const { w, me } = front();
    const z = up(w);
    expect(w.map.tiles[Math.floor(z.y / TILE) * w.map.size + Math.floor(z.x / TILE)]).toBe(Tile.Road);
    me.shieldUntil = Infinity; me.input = idleInput();
    for (let i = 0; i < 200 * 10; i++) {
      // Bait just past the edge, all the way round.
      const a = i / 150; me.x = MELTDOWN.x + Math.cos(a) * (MELTDOWN.radius + TILE); me.y = MELTDOWN.y + Math.sin(a) * (MELTDOWN.radius + TILE); me.inSafe = false;
      step(w, 0.1);
      expect(Math.hypot(z.x - MELTDOWN.x, z.y - MELTDOWN.y)).toBeLessThan(MELTDOWN.radius + TILE);
    }
    expect(w.zombies.filter(q => q.kind === 'foreman').length).toBe(1);
  });

  it('shows his vent before it lands: out of the circle in time it misses, inside it hurts', () => {
    const { w, me } = front();
    const z = up(w), meet = (tiles: number) => { z.x = me.x + tiles * TILE; z.y = me.y; };
    for (const run of [true, false]) {
      inside(w, me); me.hp = 100; me.armour = 0; z.biteAt = Infinity; w.foreman.nextVent = 0;
      meet(1.6); z.targetId = 'me';
      drainEvents(w); step(w, 0.01);
      const e = drainEvents(w).find(q => q.type === 'foreman');
      expect(e).toEqual(jasmine.objectContaining({ what: 'vent', lands: w.foreman.vent!.lands }));
      if (run) { z.x = me.x + FOREMAN.vent.radius + 4; }
      wait(w, FOREMAN.vent.wind + 0.15);
      if (run) expect(me.hp).toBeGreaterThan(100 - 3 * MELTDOWN.toll);
      else expect(me.hp).toBeLessThan(100 - FOREMAN.vent.damage + 0.1);
    }
  });

  it('whoever kills him gets a gun and a row for the season, and he is back in twenty minutes', () => {
    const { w, me } = front();
    inside(w, me, 2);
    const z = up(w); w.foreman.nextVent = Infinity;
    z.x = me.x + 2 * TILE; z.y = me.y; z.hp = 1; z.biteAt = Infinity;
    const had = new Set(me.inv.items.keys());
    me.input = { ...idleInput(), aim: Math.atan2(z.y - me.y, z.x - me.x), fire: true };
    wait(w, 1);
    expect(foremanBody(w)).toBeUndefined();
    const fell = w.ledger.pending.find(r => r.kind === 'foremanSlain')!;
    expect(fell.actor).toBe('me');
    expect([...me.inv.items.values()].some(i => !had.has(i.uid) && i.serial) || w.loot.piles.length > 0).toBeTrue();
    expect(me.season!.pts).toBeGreaterThanOrEqual(50);
    expect(w.foreman.at).toBeCloseTo(fell.t + FOREMAN.back, 1);
  });
});

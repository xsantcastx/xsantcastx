import { circleFree, Tile, tileAt } from './map';
import { heatAt, MAP_PX, SOLDIER_RADIUS, TILE } from './rules';
import { SUPPLY, SUPPLY_LOOT, type SupplyDrop } from './supply';
import { itemDef } from './items';
import { TABLES } from './loot';
import { addSoldier, createWorld, drainEvents, idleInput, inSafeZone, type Soldier, step, type World } from './world';

const DT = 1 / 30;
const run = (w: World, s: number) => { for (let i = 0; i < Math.round(s / DT); i++) step(w, DT); };
/** A quiet front one second before a plane is called. */
const front = (bots = 0, seed = 7) => {
  const w = createWorld(seed, bots, SUPPLY.every * 5 - 1);
  w.zombies.length = 0; w.spawnCheckAt = Infinity;
  return { w, me: addSoldier(w, 'me', 'Me', false) };
};
/** The same, with the crate on the ground and me beside it. */
const landed = (bots = 0) => {
  const f = front(bots);
  run(f.w, 1.1 + SUPPLY.warn);
  const drop = f.w.supply.drop!;
  beside(f.me, drop);
  step(f.w, DT);
  return { ...f, drop };
};
const beside = (s: Soldier, d: SupplyDrop) => { s.x = d.x + SUPPLY.radius + SOLDIER_RADIUS + 3; s.y = d.y; s.inSafe = false; };
const rows = (w: World) => w.ledger.pending.filter(r => r.kind === 'supplyDrop').map(r => r.name);
const hold = (s: Soldier) => { s.input = { ...idleInput(), use: true }; };

describe('Warfare: supply drops', () => {
  it('calls the plane on the ten-minute mark and lands a solid crate a minute later, on a hot street outside the safe zones', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const { w } = front(0, seed);
      expect(w.supply.drop).toBeNull();
      run(w, 1.1);
      const d = w.supply.drop!;
      expect(heatAt(d.x, d.y)).toBeGreaterThanOrEqual(SUPPLY.heat);
      expect(tileAt(w.map, Math.floor(d.x / TILE), Math.floor(d.y / TILE))).toBe(Tile.Road);
      expect(inSafeZone(d.x, d.y, w.time)).toBeFalse();
      expect(circleFree(w.map, d.x, d.y, SOLDIER_RADIUS)).toBeTrue();
      run(w, SUPPLY.warn);
      expect(circleFree(w.map, d.x, d.y, SOLDIER_RADIUS)).toBeFalse();
      expect(rows(w)).toEqual(['inbound', 'landed']);
    }
  });

  it('a front joined after the call waits for the next plane, so reloading the page never farms one', () => {
    const w = createWorld(7, 0, SUPPLY.every * 5 + 30);
    run(w, 5);
    expect(w.supply.drop).toBeNull();
  });

  it('opens once, after three seconds held without a break, and puts the haul in the bag', () => {
    const { w, me } = landed();
    const carried = me.inv.items.size;
    hold(me);
    run(w, SUPPLY.open - 0.5);
    me.input = idleInput(); step(w, DT);
    expect(me.prying).toBe(0);
    hold(me);
    run(w, SUPPLY.open - 0.5);
    expect(w.supply.drop).not.toBeNull();
    drainEvents(w);
    run(w, 0.6);
    expect(w.supply.drop).toBeNull();
    const got = drainEvents(w).find(e => e.type === 'supply' && e.what === 'opened');
    expect(got && got.type === 'supply' && got.by).toBe('me');
    expect(me.inv.items.size).toBeGreaterThan(carried);
    expect(circleFree(w.map, w.ledger.pending.find(r => r.name === 'landed')!.x, w.ledger.pending.find(r => r.name === 'landed')!.y, SOLDIER_RADIUS)).toBeTrue();
    run(w, SUPPLY.open + 1);
    expect(rows(w).filter(n => n === 'opened').length).toBe(1);
  });

  it('firing, or a step out of reach, stops the prying; a held phone button pries like the key', () => {
    const { w, me, drop } = landed();
    hold(me); run(w, 1);
    me.input.fire = true; step(w, DT);
    expect(me.prying).toBe(0);
    me.input = { ...idleInput(), barricade: true }; run(w, 1);
    expect(me.prying).toBeGreaterThan(0.9);
    me.x = drop.x + 4 * TILE; step(w, DT);
    expect(me.prying).toBe(0);
  });

  it('marks whoever opens it for a minute and shuts them out of Haven; getting through it is on record', () => {
    const { w, me } = landed();
    hold(me); run(w, SUPPLY.open + 0.1);
    me.input = idleInput();
    expect(w.supply.mark?.id).toBe('me');
    run(w, 30);
    // Walk at Haven's sandbags: the line holds.
    me.x = MAP_PX / 2; me.y = MAP_PX / 2 - 9 * TILE;
    me.input = { ...idleInput(), my: 1 };
    run(w, 3);
    expect(me.inSafe).toBeFalse();
    me.input = idleInput();
    run(w, 28);
    expect(w.supply.mark).toBeNull();
    expect(rows(w)).toEqual(['inbound', 'landed', 'opened', 'kept']);
  });

  it('the mark dies with its carrier, and the haul lies where they fell', () => {
    const { w, me } = landed();
    hold(me); run(w, SUPPLY.open + 0.1);
    me.input = idleInput();
    me.infection = { until: w.time, by: 'z:1', byKind: 'walker' } as Soldier['infection'];
    step(w, DT); step(w, DT);
    expect(w.supply.mark).toBeNull();
    expect(rows(w).at(-1)).toBe('lost');
    expect(w.loot.piles.some(p => p.of === 'me' && p.items.length > 3)).toBeTrue();
  });

  it('nobody comes: the crate goes before the next plane and the street is clear again', () => {
    const { w, drop } = landed();
    w.soldiers.get('me')!.x = MAP_PX / 2;
    run(w, SUPPLY.stay);
    expect(w.supply.drop).toBeNull();
    expect(circleFree(w.map, drop.x, drop.y, SOLDIER_RADIUS)).toBeTrue();
    expect(rows(w).at(-1)).toBe('gone');
    expect(SUPPLY.warn + SUPPLY.stay).toBeLessThan(SUPPLY.every);
  });

  it('shoves clear whoever stands where it lands', () => {
    const { w, me } = front();
    run(w, SUPPLY.warn);
    me.x = w.supply.drop!.x; me.y = w.supply.drop!.y; me.inSafe = false;
    run(w, 1.2);
    expect(circleFree(w.map, me.x, me.y, SOLDIER_RADIUS)).toBeTrue();
  });

  it('three bots go for the crate and one beside it pries it open', () => {
    const { w, me, drop } = landed(7);
    me.x = me.y = MAP_PX / 2;
    expect(drop.hunters.length).toBe(SUPPLY.bots);
    const bot = w.soldiers.get(drop.hunters[0])!;
    // Alone with it: the others would rather shoot each other first (sim/bots.ts).
    for (const o of w.soldiers.values()) if (o !== bot) o.x = o.y = MAP_PX / 2;
    bot.hp = 100; bot.brain = null;
    beside(bot, drop);
    run(w, SUPPLY.open + 1);
    expect(w.supply.mark?.id).toBe(bot.id);
    expect(w.supply.mark!.hunters).not.toContain(bot.id);
  });

  it('always holds a gun or a top attachment, and every table it rolls is real', () => {
    for (const t of SUPPLY_LOOT) expect(TABLES[t]).withContext(t).toBeDefined();
    const ids = (name: string): string[] => TABLES[name].rolls.flatMap(r => r.table ? ids(r.table) : [r.id!]);
    for (const id of ids('supplyPrize')) expect(['uncommon', 'rare', 'epic', 'legendary']).withContext(id).toContain(itemDef(id)!.rarity);
  });
});

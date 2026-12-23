import { itemDef } from './items';
import { kingFalls, KING, KING_PRIZE, kingBody, kingTick, newKing } from './king';
import { TABLES } from './loot';
import { attachCover } from './map';
import { applyKing, kingNow } from './online';
import { heatAt, MAP_PX, OUTPOSTS, TILE } from './rules';
import { TERRITORIES, TERRITORY } from './territory';
import { addSoldier, createWorld, step, type Soldier, type World, type Zombie } from './world';
import { clockAt, DAY_CYCLE_S, NIGHT_S, ZOMBIE_TYPES } from './zombies';

const DUSK = DAY_CYCLE_S - NIGHT_S, DT = 1 / 30;

function run(w: World, seconds: number, each?: () => void): void {
  for (let t = 0; t < seconds; t += DT) { step(w, DT); each?.(); }
}
const news = (w: World) => w.ledger.pending.filter(r => r.kind === 'king').map(r => r.name);

/** The King `dx` tiles east of a player on Haven's east road, nobody else about; `lone` keeps his horde away. */
function duel(dx: number): { w: World; me: Soldier; z: Zombie } {
  const w = createWorld(7, 0, DUSK + 100), me = addSoldier(w, 'p1', 'Ana', false);
  attachCover(w.map, []);
  w.zombies.length = 0; w.spawnCheckAt = Infinity; w.king.night = 0;
  me.x = MAP_PX / 2 + 640; me.y = MAP_PX / 2; me.inSafe = false; me.shieldUntil = 0;
  w.king.king = newKing({ x: me.x + dx * TILE, y: me.y }, w.time, w.time + 400);
  kingTick(w);
  const z = kingBody(w)!;
  w.zombies = [z]; w.king.king!.horde = [];
  w.king.king!.roarAt = Infinity;
  w.events.length = 0;
  return { w, me, z };
}

describe('Zombie King', () => {
  it('is called out at nightfall, rises in Heat 5 clear of the Outposts with his horde, once a night', () => {
    const w = createWorld(7, 0, DUSK - 1);
    run(w, 3);
    const k = w.king.king!;
    expect(news(w)).toEqual(['warn']);
    expect(heatAt(k.mark.x, k.mark.y)).toBe(5);
    for (const o of OUTPOSTS) expect(Math.hypot(o.x - k.mark.x, o.y - k.mark.y)).toBeGreaterThan(KING.outpostGap);
    for (const d of TERRITORIES) expect(Math.hypot(d.x - k.mark.x, d.y - k.mark.y)).toBeGreaterThan(TERRITORY.radius + KING.pointGap);
    expect(kingBody(w)).toBeUndefined();
    run(w, KING.warn);
    expect(kingBody(w)!.hp).toBe(ZOMBIE_TYPES.king.hp);
    expect(k.horde.length).toBeGreaterThanOrEqual(KING.horde - 2);
    w.zombies = w.zombies.filter(z => z.kind !== 'king'); // however he left
    run(w, 60);
    expect(w.king.king).toBeNull();
    expect(news(w).filter(n => n === 'warn').length).toBe(1);
  });

  it('never shows by day, nor when the night is nearly over', () => {
    const day = createWorld(7, 0, 600);
    run(day, 60);
    expect(day.king.king).toBeNull();
    const late = createWorld(7, 0, DAY_CYCLE_S - KING.least + 10);
    run(late, 2);
    expect(late.king.king).toBeNull();
  });

  it('goes with the dawn', () => {
    const w = createWorld(7, 0, DAY_CYCLE_S - KING.least - 2);
    run(w, KING.warn + 3);
    expect(kingBody(w)).toBeDefined();
    w.time = DAY_CYCLE_S - 0.5;
    run(w, 1);
    expect(clockAt(w.time).night).toBeFalse();
    expect(kingBody(w)).toBeUndefined();
    expect(news(w)).toContain('gone');
  });

  it('roams the hot streets, and the map only knows roughly where', () => {
    const w = createWorld(7, 0, DUSK - 1);
    run(w, KING.warn + 2);
    const from = { ...kingBody(w)! };
    let far = 0, off = 0;
    run(w, 90, () => {
      const z = kingBody(w)!;
      far = Math.max(far, Math.hypot(z.x - from.x, z.y - from.y));
      const { mark } = w.king.king!;
      off = Math.max(off, Math.hypot(z.x - mark.x, z.y - mark.y));
      expect((mark.x / KING.markGrid) % 1).toBe(0.5);
    });
    expect(far).toBeGreaterThan(12 * TILE);
    expect(off).toBeLessThan(KING.markGrid * 1.6);
  });

  it('slams whoever stays in the circle and misses whoever runs out of it', () => {
    for (const runs of [false, true]) {
      const { w, me } = duel(2);
      me.hp = 100;
      let warned = 0;
      run(w, 1.6, () => {
        const e = w.events.find(x => x.type === 'king' && x.what === 'slam');
        if (!e || e.type !== 'king') return;
        warned = e.lands! - e.at!;
        if (runs) me.input.mx = -1;
      });
      expect(warned).toBeCloseTo(KING.slam.wind, 5);
      if (runs) expect(me.hp).toBe(100);
      else expect(me.hp).toBeLessThanOrEqual(100 - KING.slam.damage);
    }
  });

  it('charges down the lane he showed; a step aside is enough, and a wall stuns him', () => {
    const { w, me, z } = duel(9);
    me.input.my = 0;
    run(w, 0.3);
    expect(w.king.king!.act?.move).toBe('charge');
    me.y += 3 * TILE; me.hp = 100;
    const from = z.x;
    run(w, KING.charge.wind + 0.8);
    expect(me.hp).toBe(100);
    expect(from - z.x).toBeGreaterThan(6 * TILE);
    // Straight at a wall: found by walking the lane until something solid.
    const b = duel(9);
    b.w.king.king!.act = { move: 'charge', at: b.w.time, lands: b.w.time, x: b.z.x, y: b.z.y, a: Math.PI / 2, hit: [] };
    run(b.w, 1.2);
    expect(b.w.ledger.pending.some(r => r.kind === 'king' && r.name === 'stun')).toBeTrue();
    expect(b.w.king.king!.stunnedUntil).toBeGreaterThan(b.w.time - 1.2);
  });

  it('a flash breaks off his wind-up and holds him for a moment', () => {
    const { w, me, z } = duel(2);
    me.hp = 100;
    run(w, 0.3);
    expect(w.king.king!.act?.move).toBe('slam');
    z.dazedUntil = w.time + 5;
    run(w, KING.slam.wind);
    expect(me.hp).toBeGreaterThan(100 - KING.slam.damage);
    expect(w.king.king!.act).toBeNull();
    expect(w.king.king!.stunnedUntil).toBeLessThan(w.time + KING.dazed);
  });

  it('roars up more dead, never past his most', () => {
    const { w } = duel(6);
    for (let i = 0; i < 5; i++) { w.king.king!.act = { move: 'roar', at: w.time, lands: w.time, x: 0, y: 0, a: 0, hit: [] }; step(w, DT); }
    expect(w.king.king!.horde.length).toBeGreaterThan(KING.roar.raise);
    expect(w.king.king!.horde.length).toBeLessThanOrEqual(KING.hordeMost);
  });

  it('comes for a shot from further than he sees', () => {
    const { w, me, z } = duel(24);
    me.guns[0].id = 'longreach'; me.guns[0].ammo = 5;
    me.input.aim = 0; me.aim = 0; me.input.fire = true;
    const hp = z.hp, x = z.x;
    for (let i = 0; i < 90 && z.hp === hp; i++) { me.input.fire = i % 2 === 0; step(w, DT); }
    me.input.fire = false;
    expect(z.hp).toBeLessThan(hp);
    run(w, 2);
    expect(x - z.x).toBeGreaterThan(3 * TILE);
  });

  it('pays the killing shot one Legendary, straight into the bag, and writes the slayer down', () => {
    const { w, me, z } = duel(3);
    z.hp = 1;
    me.input.aim = me.aim = 0;
    me.input.fire = true;
    step(w, DT);
    expect(kingBody(w)).toBeUndefined();
    const won = [...me.inv.items.values()].filter(i => itemDef(i.id)!.rarity === 'legendary');
    expect(won.length).toBe(1);
    const row = w.ledger.pending.find(r => r.kind === 'kingSlain')!;
    expect(row.actor).toBe('p1');
    expect(row.serial).toBe(me.guns[0].serial);
    expect(w.loot.piles.length).toBe(1);
    expect(w.events.some(e => e.type === 'king' && e.what === 'slain' && e.by === 'p1' && e.got?.[0] === won[0].id)).toBeTrue();
    step(w, DT);
    expect(w.fame.slayers[0]).toEqual(jasmine.objectContaining({ id: 'p1', weapon: me.guns[0].id })); // and up in the Hall of Fame
  });

  it('bots wear him down but leave the kill to players', () => {
    const { w, me, z } = duel(3);
    me.bot = true; me.brain = null; z.hp = z.maxHp * KING.botLeaves + 1;
    me.guns[0].ammo = 30;
    for (let i = 0; i < 3; i++) { me.nextShotAt = 0; me.aim = 0; me.input.fire = true; me.shieldUntil = Infinity; step(w, DT); z.x = me.x + 3 * TILE; z.y = me.y; }
    expect(z.hp).toBeGreaterThanOrEqual(z.maxHp * KING.botLeaves);
    expect(kingBody(w)).toBeDefined();
  });

  it('one killing shot in five wins a stray, whoever is dead or alive; a bot or a fire wins none', () => {
    const { w, me, z } = duel(3), king = w.king.king!;
    const falls = (by: typeof me | null, n: number) => { for (let i = 0; i < n; i++) { w.king.king = king; w.loot.piles = []; kingFalls(w, z, by); } };
    falls(me, 1000);
    const won = me.pets?.own.stray ?? 0;
    expect(won).toBeGreaterThan(150);
    expect(won).toBeLessThan(250);
    me.pets = undefined;
    falls(null, 50);
    me.bot = true;
    falls(me, 50);
    expect(me.pets).toBeUndefined();
  });

  it('every prize is Legendary', () => {
    for (const r of TABLES[KING_PRIZE].rolls) expect(itemDef(r.id!)!.rarity).withContext(r.id!).toBe('legendary');
  });

  it('online, everyone is told the rough mark and nothing finer', () => {
    const { w } = duel(6), other = createWorld(7, 0, w.time);
    applyKing(other, JSON.parse(JSON.stringify(kingNow(w))));
    expect(other.king.king!.mark).toEqual(w.king.king!.mark);
    expect(kingBody(other)).toBeUndefined();
    applyKing(other, null);
    expect(other.king.king).toBeNull();
  });
});

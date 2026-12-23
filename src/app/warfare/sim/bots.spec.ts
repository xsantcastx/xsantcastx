import { BOT_SKILL, GATE_TRUCE } from './bots';
import { drainLedger } from './ledger';
import { spill } from './loot';
import { circleFree, Tile } from './map';
import { centreOf, findPath, tileOf, walkable } from './nav';
import { accept, invite } from './party';
import { HAVEN_RADIUS, heatAt, MAP_PX, TILE } from './rules';
import { addSoldier, createWorld, drainEvents, type Soldier, step, type World } from './world';

const DT = 1 / 60;
const run = (w: World, s: number, each: () => boolean | void = () => {}) => { for (let i = 0; i < s * 60; i++) { step(w, DT); if (each()) return true; } return false; };

/** A front with one bot and one player who stands still, no dead, on an open street in rows 19 to 21. */
function street(crateAt?: number): { w: World; bot: Soldier; me: Soldier } {
  const w = createWorld(1, 1);
  w.zombies.length = 0; w.spawnCheckAt = Infinity;
  w.map.cover = []; w.map.coverCells = new Map();
  for (let y = 17; y <= 23; y++) for (let x = 16; x <= 46; x++) w.map.tiles[y * w.map.size + x] = y === 17 || y === 23 ? Tile.Wall : Tile.Ground;
  if (crateAt) w.map.tiles[20 * w.map.size + crateAt] = Tile.Crate;
  const bot = w.soldiers.get('bot-0')!, me = addSoldier(w, 'me', 'Tester', false);
  Object.assign(bot, { x: 28.5 * TILE, y: 20.5 * TILE, aim: 0, inSafe: false, brain: null });
  bot.input.aim = 0;
  Object.assign(me, { x: 36.5 * TILE, y: 20.5 * TILE, inSafe: false });
  return { w, bot, me };
}

describe('Warfare bots', () => {
  it('get harder with every Heat, and never react faster than a person', () => {
    for (let h = 2; h <= 5; h++) {
      expect(BOT_SKILL[h].react).toBeLessThan(BOT_SKILL[h - 1].react);
      expect(BOT_SKILL[h].steady).toBeLessThan(BOT_SKILL[h - 1].steady);
    }
    expect(BOT_SKILL[5].react).toBeGreaterThanOrEqual(0.3);
  });

  it('give you their reaction time before the first shot', () => {
    const { w, bot } = street();
    const t0 = w.time;
    let first = 0;
    run(w, 5, () => { if (drainEvents(w).some(e => e.type === 'shot' && e.by === bot.id)) first = w.time - t0; return first > 0; });
    expect(first).toBeGreaterThan(BOT_SKILL[heatAt(bot.x, bot.y)].react * 0.8);
    expect(first).toBeLessThan(3);
  });

  it('miss with the first burst at a player, then mean it', () => {
    const { w, bot, me } = street();
    const at: number[] = [];
    run(w, 15, () => { for (const e of drainEvents(w)) if (e.type === 'hit' && e.victim === 'me') at.push(w.time); return bot.brain?.warned === 'me'; });
    expect(bot.brain?.warned).toBe('me');
    expect(at.length).toBe(0);
    expect(run(w, 15, () => me.hp < 100)).toBeTrue();
  });

  it('throw their frag at a player who sits out of sight, but not in the gentle Heats', () => {
    const { w, bot, me } = street(34);
    w.ledger.stats.set('me', { ...w.ledger.stats.get('me')!, kills: 50 });
    me.hp = 1e6;
    expect(BOT_SKILL[1].lob).toBe(0);
    expect(BOT_SKILL[2].lob).toBe(0);
    expect(heatAt(bot.x, bot.y)).toBeGreaterThan(2);
    expect(run(w, 8, () => !!bot.brain?.foe?.seen)).toBeTrue();
    // Down flat behind the crate: bullets and eyes pass over.
    me.x = 35.4 * TILE; me.input = { ...me.input, stance: 'prone' };
    const got: string[] = [];
    run(w, 12, () => { for (const e of drainEvents(w)) if (e.type === 'throw') got.push(`${e.by} ${e.item} ${Math.round(Math.hypot(e.x - me.x, e.y - me.y) / TILE)}`); return got.length > 0; });
    expect(got).toEqual([jasmine.stringMatching(/^bot-0 frag [012]$/)] as unknown as string[]);
    expect(bot.alive).toBeTrue();
  });

  it('turn round on whoever shoots them in the back', () => {
    const { w, bot, me } = street();
    Object.assign(bot, { aim: Math.PI });
    bot.input.aim = Math.PI;
    me.input = { mx: 0, my: 0, aim: Math.PI, fire: true, reload: false, swap: null };
    run(w, 0.25);
    me.input = { ...me.input, fire: false };
    expect(run(w, 3, () => bot.brain?.foe?.id === 'me')).toBeTrue();
  });

  it('leave a player alone at the gate, until that player hurts them', () => {
    const w = createWorld(1, 1);
    w.zombies.length = 0; w.spawnCheckAt = Infinity;
    w.map.tiles.fill(Tile.Ground); w.map.cover = []; w.map.coverCells = new Map();
    const bot = w.soldiers.get('bot-0')!, me = addSoldier(w, 'me', 'Tester', false);
    const y = MAP_PX / 2, x = MAP_PX / 2 + HAVEN_RADIUS + GATE_TRUCE - TILE;
    Object.assign(me, { x, y, inSafe: false });
    Object.assign(bot, { x: x + 6 * TILE, y, inSafe: false, brain: null });
    bot.input.aim = Math.PI;
    expect(run(w, 4, () => drainEvents(w).some(e => e.type === 'shot'))).toBeFalse();
    Object.assign(bot, { x: x + 6 * TILE, y, aim: Math.PI });
    bot.input.aim = Math.PI;
    bot.brain!.hurtBy = 'me'; bot.brain!.hurtAt = w.time;
    expect(run(w, 4, () => drainEvents(w).some(e => e.type === 'shot' && e.by === bot.id))).toBeTrue();
  });

  it('take turns: no more of them shoot at one player than the Heat allows', () => {
    const w = createWorld(3, 6);
    w.zombies.length = 0; w.spawnCheckAt = Infinity;
    w.map.tiles.fill(Tile.Ground); w.map.cover = []; w.map.coverCells = new Map();
    const me = addSoldier(w, 'me', 'Tester', false);
    Object.assign(me, { x: MAP_PX / 2 + 700, y: MAP_PX / 2 + 200, inSafe: false });
    const heat = heatAt(me.x, me.y);
    const bots = [...w.soldiers.values()].filter(s => s.bot);
    bots.forEach((b, i) => {
      const a = i * 0.25;
      Object.assign(b, { x: me.x + Math.cos(a) * 220, y: me.y + Math.sin(a) * 220, inSafe: false, brain: null });
      b.input.aim = a + Math.PI;
      if (i) { invite(w, bots[0].id, b.id); accept(w, b.id); } // one side, so they only fight the player
    });
    let most = 0;
    run(w, 6, () => {
      me.hp = 100;
      const shooting = bots.filter(b => b.brain?.foe?.id === 'me' && b.brain.shootingUntil > w.time);
      most = Math.max(most, shooting.length);
    });
    expect(most).toBeGreaterThan(0);
    expect(most).toBeLessThanOrEqual(BOT_SKILL[Math.min(5, heat + 1)].shooters);
  });

  it('get down behind cover and bandage when badly hurt', () => {
    const { w, bot, me } = street(30);
    me.x = 38.5 * TILE;
    bot.hp = 30;
    let low = false;
    expect(run(w, 12, () => { me.hp = 100; low ||= bot.stance === 'crouch'; return drainLedger(w.ledger).some(r => r.kind === 'use' && r.actor === bot.id); })).toBeTrue();
    expect(low).toBeTrue();
  });

  it('never take the bag a player dropped', () => {
    const { w, bot, me } = street();
    me.x = me.y = MAP_PX / 2; me.inSafe = true;
    spill(w, bot.x + 2 * TILE, bot.y, [{ uid: w.loot.uids.n++, id: 'medkit', qty: 1 }], 600, 'me');
    run(w, 10);
    expect(w.loot.piles.length).toBe(1);
  });

  it('leave loot to a player who is near it, and take it when nobody is', () => {
    for (const near of [true, false]) {
      const { w, bot, me } = street();
      Object.assign(me, near ? { x: 36.5 * TILE, y: 20.5 * TILE, shieldUntil: Infinity } : { x: MAP_PX / 2, y: MAP_PX / 2 });
      spill(w, bot.x + 3 * TILE, bot.y, [{ uid: 999001, id: 'medkit', qty: 1 }]);
      expect(run(w, 20, () => !w.loot.piles.length)).withContext(near ? 'player near' : 'nobody near').toBe(!near);
    }
  });

  it('never come into Haven for what somebody laid down there', () => {
    const { w, bot, me } = street();
    me.x = me.y = MAP_PX / 2; me.inSafe = true;
    bot.x = MAP_PX / 2 + HAVEN_RADIUS + TILE; bot.y = MAP_PX / 2;
    spill(w, MAP_PX / 2 + HAVEN_RADIUS - 2 * TILE, MAP_PX / 2, [{ uid: w.loot.uids.n++, id: 'medkit', qty: 1 }], 600);
    run(w, 10);
    expect(w.loot.piles.length).toBe(1);
  });

  it('find a way from Haven to every tile they patrol, and never stand still against a wall', () => {
    const w = createWorld(1, 7);
    const from = tileOf(w.map, MAP_PX / 2 + TILE * 2, MAP_PX / 2 + TILE * 2);
    let tried = 0, reached = 0;
    for (let i = 0; i < w.map.tiles.length; i += 97) {
      if (!walkable(w.map, i)) continue;
      tried++;
      if (findPath(w.map, from, i).whole) reached++;
    }
    expect(reached / tried).toBeGreaterThan(0.95);
    for (const s of w.soldiers.values()) expect(circleFree(w.map, s.x, s.y, 11)).toBeTrue();
    expect(centreOf(w.map, 0)).toEqual({ x: TILE / 2, y: TILE / 2 });
  });
});

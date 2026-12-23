import { applyBagOp, handStats } from './bag';
import { drainLedger } from './ledger';
import { circleFree } from './map';
import { sanitizeBagOp } from './protocol';
import { grow, has, MAX_RANK, OFFERED, type PerkId, PERKS, POINTS, POWER, rankAt, rankOf, RANKS, RANK_HEAL, readGrowth, takePerk, toNext } from './ranks';
import { HAVEN_RADIUS, MAP_PX, SOLDIER_HP, TILE } from './rules';
import { loadSoldier, saveSoldier } from './save';
import { addSoldier, createWorld, drainEvents, idleInput, type Soldier, step, type World, type Zombie } from './world';

const DT = 1 / 60;
const dead = (id: number, x: number, y: number, hp = 1): Zombie => ({ id, x, y, hp, maxHp: 60, heat: 2, targetId: null, biteAt: 1e9, wander: 0, noiseX: 0, noiseY: 0, noiseUntil: 0, kind: 'walker' });
/** A quiet street east of Haven, facing east with room ahead. */
function street(...perks: PerkId[]): { w: World; me: Soldier } {
  const w = createWorld(7, 0, 100);
  w.zombies.length = 0; w.spawnCheckAt = Infinity;
  const me = addSoldier(w, 'me', 'me', false);
  me.x = MAP_PX / 2 + HAVEN_RADIUS + 3 * TILE; me.y = MAP_PX / 2;
  while (![0, 40, 80, 120, 160].every(d => circleFree(w.map, me.x + d, me.y, 12))) me.y += TILE;
  me.inSafe = false; me.shieldUntil = 0;
  if (perks.length) me.growth = { points: 0, perks, offer: [] };
  return { w, me };
}
const fire = (w: World, me: Soldier) => { me.input = { ...idleInput(), fire: true }; step(w, DT); me.input = idleInput(); };

describe('Warfare: ranks', () => {
  it('every life starts at Rank 1 and each rank asks for more than the last', () => {
    expect(rankAt(0)).toBe(1);
    for (let i = 2; i < RANKS.length; i++) expect(RANKS[i] - RANKS[i - 1]).toBeGreaterThan(RANKS[i - 1] - RANKS[i - 2]);
    expect(rankAt(1e6)).toBe(MAX_RANK);
    expect(MAX_RANK).toBe(10);
    expect(PERKS.length).toBeGreaterThan(MAX_RANK - 1 + 1); // a choice is left at the last rank
  });

  it('a kill in the street pays points; the new rank heals, fills the gun and offers three different powers', () => {
    const { w, me } = street();
    me.growth = { points: RANKS[1] - POINTS.walker, perks: [], offer: [] };
    me.hp = 30; me.guns[me.active].ammo = 3;
    w.zombies.push(dead(1, me.x + 40, me.y));
    fire(w, me);
    expect(rankOf(me)).toBe(2);
    expect(me.hp).toBeGreaterThanOrEqual(30 + RANK_HEAL);
    expect(me.guns[me.active].ammo).toBe(handStats(w, me).magazine);
    expect(new Set(me.growth.offer).size).toBe(OFFERED);
    expect(drainEvents(w).filter(e => e.type === 'rank').length).toBe(1);
    expect(drainLedger(w.ledger).find(r => r.kind === 'rank')!.n).toBe(2);
    expect(toNext(me)).toBe(0);
  });

  it('takes only what was offered, once, and owes a choice for every rank', () => {
    const { w, me } = street();
    grow(w, me, RANKS[2]); // two ranks at once
    const first = [...me.growth!.offer], other = PERKS.find(p => !first.includes(p))!;
    expect(takePerk(w, me, other)).toBeFalse();
    expect(applyBagOp(w, me, { op: 'perk', id: first[0] })).toBeTrue();
    expect(me.growth!.offer.length).toBe(OFFERED);
    expect(me.growth!.offer).not.toContain(first[0]);
    expect(takePerk(w, me, me.growth!.offer[1])).toBeTrue();
    expect(me.growth!.offer).toEqual([]);
    expect(me.growth!.perks.length).toBe(2);
    expect(drainLedger(w.ledger).filter(r => r.kind === 'perk').length).toBe(2);
  });

  it('bots do not grow, and death takes it all', () => {
    const { w, me } = street();
    const bot = addSoldier(w, 'b', 'b', true);
    expect(grow(w, bot, 500)).toBeFalse();
    expect(bot.growth).toBeFalsy();
    grow(w, me, 60);
    me.hp = 1;
    w.zombies.push({ ...dead(2, me.x + 20, me.y, 60), biteAt: 0 });
    for (let t = 0; t < 90 && (me.growth || me.risen || !me.alive); t += 0.1) step(w, 0.1);
    expect(me.alive).toBeTrue();
    expect(rankOf(me)).toBe(1);
  });

  it('nothing of it counts in the Arena: no points, no powers', () => {
    const { w, me } = street('legs', 'hide');
    me.pit = {} as Soldier['pit'];
    expect(has(me, 'legs')).toBeFalse();
    expect(grow(w, me, 50)).toBeFalse();
    me.pit = null;
    expect(has(me, 'legs')).toBeTrue();
  });

  it('gun powers: quicker reload, bigger magazine, tighter spread, faster fire', () => {
    const a = street(), b = street('hands', 'drum', 'steady', 'trigger');
    const p = handStats(a.w, a.me), q = handStats(b.w, b.me);
    expect(q.reloadS).toBeCloseTo(p.reloadS * POWER.hands, 5);
    expect(q.magazine).toBe(Math.round(p.magazine * POWER.drum));
    expect(q.spread).toBeCloseTo(p.spread * POWER.steady, 5);
    fire(a.w, a.me); fire(b.w, b.me);
    expect(b.me.nextShotAt - b.w.time).toBeLessThan(a.me.nextShotAt - a.w.time);
  });

  it('legs carry you further, and drinking blood heals', () => {
    const gone = (...p: PerkId[]) => { const { w, me } = street(...p), x = me.x; me.input = { ...idleInput(), mx: 1 }; for (let i = 0; i < 30; i++) step(w, DT); return me.x - x; };
    expect(gone('legs') / gone()).toBeCloseTo(POWER.legs, 2);
    const { w, me } = street('leech');
    me.hp = 50;
    w.zombies.push(dead(1, me.x + 40, me.y));
    fire(w, me);
    expect(me.hp).toBe(50 + POWER.leech);
  });

  it('piercing rounds hit those behind; without them the first body stops the shot', () => {
    for (const [perks, hits] of [[[], 1], [['pierce'], 3]] as [PerkId[], number][]) {
      const { w, me } = street('steady', ...perks);
      for (let i = 1; i <= 4; i++) w.zombies.push(dead(i, me.x + 35 * i, me.y, 1));
      fire(w, me);
      expect(4 - w.zombies.length).toBe(hits);
    }
  });

  it('grave burst takes the ones beside it and goes no further', () => {
    const { w, me } = street('burst');
    const x = me.x + 40;
    w.zombies.push(dead(1, x, me.y), dead(2, x + POWER.burstReach * TILE - 4, me.y), dead(3, x + 2 * POWER.burstReach * TILE - 8, me.y));
    fire(w, me);
    expect(w.zombies.map(z => z.id)).toEqual([3]);
    expect(drainEvents(w).filter(e => e.type === 'pop').length).toBe(1);
  });

  it('is saved with a living soldier and never trusted: junk, too many powers and unknown ones are dropped', () => {
    const { w, me } = street();
    grow(w, me, RANKS[3]);
    takePerk(w, me, me.growth!.offer[0]);
    const save = JSON.parse(JSON.stringify(saveSoldier(w, me)));
    const w2 = createWorld(7, 0, 100), you = addSoldier(w2, 'me', 'me', false);
    expect(loadSoldier(w2, you, save)).toBeTrue();
    expect(you.growth).toEqual(me.growth);
    expect(readGrowth({ points: RANKS[1], perks: [...PERKS], offer: ['nope'] })!.perks.length).toBe(1);
    for (const junk of [null, 5, 'x', [], {}, { points: NaN }, { points: -4 }, { points: '9' }]) expect(readGrowth(junk)).toBeUndefined();
    expect(sanitizeBagOp({ op: 'perk', id: 'legs', x: 1 })).toEqual({ op: 'perk', id: 'legs' });
    expect(sanitizeBagOp({ op: 'perk', id: '__proto__' })).toBeNull();
    expect(has(me, 'nope' as PerkId)).toBeFalse();
    expect(me.hp).toBeLessThanOrEqual(SOLDIER_HP);
  });
});

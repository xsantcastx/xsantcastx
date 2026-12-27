/** The zone battle: sides, taking zones, power and what it buys, the hive's monsters and their orders, and how it ends. */
import { applyBagOp } from './bag';
import { BATTLE, battleSeat, battleStart, battleView, boostOf, broodOf, hiveHp, SEATS, sideIn, SIDES, socketAt, wanted, wayTo, zoneDef } from './battle';
import { type Side, safeBase } from './battle-map';
import { BUILDING, BUILDS, hurtBuilding, kindsOf, maxHpOf } from './buildings';
import { isMachine, type MachineKind, MACHINES } from './machines';
import { circleFree } from './map';
import { sameParty } from './party';
import { sanitizeBagOp } from './protocol';
import { SOLDIER_RADIUS, TILE } from './rules';
import { addSoldier, createWorld, drainEvents, idleInput, step, type Soldier, type World } from './world';
import { clockAt } from './zombies';

const NOON = 1_782_300_000;
/** You among bots, before the start. The bots stand still unless told otherwise, so a test decides what happens. */
function field(bots = SEATS - 1, still = true): { w: World; me: Soldier } {
  const w = createWorld(7, bots, battleStart(NOON), 'battle');
  const me = addSoldier(w, 'me', 'You', false);
  if (still) for (const s of w.soldiers.values()) if (s.bot) { s.brain = null; s.input = idleInput(); }
  return { w, me };
}
const run = (w: World, s: number) => { for (let t = 0; t < s; t += 1 / 30) step(w, 1 / 30); };
const fight = (w: World) => { w.time = w.battle!.until; step(w, 1 / 30); w.battle!.thinkAt = Infinity; };
const stand = (w: World, s: Soldier, zone: string, k?: number) => { const z = k === undefined ? zoneDef(w, zone)! : socketAt(w, `${zone}:${k}`)!; s.x = z.x + (k === undefined ? 0 : TILE); s.y = z.y + (k === undefined ? 0 : TILE); };
const own = (w: World, zone: string, side: Side) => { w.battle!.zones.find(z => z.id === zone)!.owner = side; };
const hold = (w: World, zone: string) => w.battle!.zones.find(z => z.id === zone)!;
const join = (w: World, me: Soldier, side: Side) => { if (sideIn(w, me.id) !== side) expect(applyBagOp(w, me, { op: 'battle', do: 'side', side })).toBeTrue(); };

describe('Zone battle', () => {
  it('starts by day with even sides, everybody safe in a base of their own', () => {
    const { w, me } = field();
    const n = (side: Side) => [...w.soldiers.values()].filter(s => sideIn(w, s.id) === side).length;
    expect(SIDES.map(n)).toEqual([6, 6, 6]);
    expect(sideIn(w, me.id)).toBe('humans'); // whoever has not chosen gets the guns
    expect(clockAt(w.time).night).toBeFalse();
    expect(clockAt(w.time + BATTLE.readyS + BATTLE.lengthS).night).toBeFalse();
    for (const s of w.soldiers.values()) {
      expect(safeBase(w.map, s.x, s.y)?.side).toBe(sideIn(w, s.id));
      expect(!!s.risen).toBe(sideIn(w, s.id) === 'hive');
    }
  });

  it('lets you change sides with a bot until it starts', () => {
    const { w, me } = field();
    join(w, me, 'hive');
    expect(sideIn(w, me.id)).toBe('hive');
    expect(me.risen).toBeTruthy();
    expect(Math.round(me.hp)).toBe(BATTLE.hiveHp);
    expect([...w.soldiers.values()].filter(s => sideIn(w, s.id) === 'hive').length).toBe(BATTLE.team);
    fight(w);
    expect(applyBagOp(w, me, { op: 'battle', do: 'side', side: 'humans' })).toBeFalse();
  });

  it('gives a zone to whoever stands in it, and first makes it nobody\'s when it was theirs', () => {
    const { w, me } = field();
    fight(w); drainEvents(w);
    stand(w, me, 'west');
    run(w, BATTLE.takeS + 0.5);
    expect(hold(w, 'west').owner).toBe('humans');
    expect(w.battle!.taken.get('me')).toBe(1);
    expect(w.battle!.power.get('me')!).toBeGreaterThan(BATTLE.power + BATTLE.takePay - 1);
    own(w, 'west', 'hive');
    run(w, BATTLE.takeS * 0.5);
    expect(hold(w, 'west').owner).toBe('hive');
    run(w, BATTLE.takeS * 0.6);
    expect(hold(w, 'west').owner).toBeNull();
    run(w, BATTLE.takeS);
    expect(hold(w, 'west').owner).toBe('humans');
  });

  it('waits while as many stand on both sides', () => {
    const { w, me } = field(), foe = [...w.soldiers.values()].find(s => sideIn(w, s.id) === 'hive')!;
    fight(w);
    stand(w, me, 'west'); stand(w, foe, 'west'); foe.x += 3 * TILE;
    run(w, 3);
    expect(hold(w, 'west').t).toBe(0);
  });

  it('sells buildings on ground your side holds, within reach, one to a spot', () => {
    const { w, me } = field();
    fight(w);
    const b = w.battle!, build = (at: string, kind: 'turret' | 'nest') => applyBagOp(w, me, { op: 'battle', do: 'build', at, kind });
    stand(w, me, 'west', 0);
    b.power.set('me', 300);
    expect(build('west:0', 'turret')).withContext('nobody holds it').toBeFalse();
    own(w, 'west', 'humans');
    expect(build('west:2', 'turret')).withContext('too far').toBeFalse();
    expect(build('west:0', 'nest')).withContext('theirs').toBeFalse();
    expect(build('west:0', 'turret')).toBeTrue();
    expect(build('west:0', 'turret')).withContext('taken').toBeFalse();
    expect(b.power.get('me')).toBe(300 - BUILDS.turret.cost);
    const it = b.buildings.list[0], spot = socketAt(w, 'west:0')!;
    expect(circleFree(w.map, spot.x, spot.y, SOLDIER_RADIUS)).withContext('solid').toBeFalse();
    expect(applyBagOp(w, me, { op: 'battle', do: 'better', id: it.id })).toBeTrue();
    expect([it.level, it.hp]).toEqual([2, maxHpOf(it)]);
    b.power.set('me', 0);
    expect(applyBagOp(w, me, { op: 'battle', do: 'better', id: it.id })).withContext('no money').toBeFalse();
    hurtBuilding(w, b.buildings, it, 9999, 'x');
    expect(b.buildings.list.length).toBe(0);
    expect(circleFree(w.map, spot.x, spot.y, SOLDIER_RADIUS)).withContext('gone').toBeTrue();
  });

  it('hatches monsters that do as their owner says, never more than the crowd', () => {
    const { w, me } = field();
    join(w, me, 'hive');
    fight(w);
    for (const s of [...w.soldiers.values()]) if (s.bot) w.soldiers.delete(s.id); // nobody to shoot them
    own(w, 'south', 'hive');
    stand(w, me, 'south', 0);
    w.battle!.power.set('me', 500);
    expect(applyBagOp(w, me, { op: 'battle', do: 'build', at: 'south:0', kind: 'nest' })).toBeTrue();
    expect(applyBagOp(w, me, { op: 'battle', do: 'order', order: 'guard' })).toBeTrue();
    run(w, 25);
    const does = BUILDS.nest.does as { keep: number }, mine = broodOf(w, 'me');
    expect(mine.length).toBe(does.keep);
    expect(battleView(w, 'me')!.brood).toBe(does.keep);
    for (const z of mine) expect(Math.hypot(z.x - me.x, z.y - me.y)).toBeLessThan(8 * TILE);
    applyBagOp(w, me, { op: 'battle', do: 'order', order: 'attack', zone: 'middle' });
    const middle = zoneDef(w, 'middle')!, far = () => Math.min(...broodOf(w, 'me').map(z => Math.hypot(z.x - middle.x, z.y - middle.y)));
    const before = far();
    run(w, 6);
    expect(far()).toBeLessThan(before - 5 * TILE);
    expect(w.zombies.length).toBeLessThanOrEqual(BATTLE.crowd);
  });

  it('makes you stronger for a price that rises', () => {
    const { w, me } = field();
    fight(w);
    w.battle!.power.set('me', 999);
    for (let n = 1; n <= BATTLE.boosts; n++) expect(applyBagOp(w, me, { op: 'battle', do: 'boost' })).withContext(`${n}`).toBeTrue();
    expect(applyBagOp(w, me, { op: 'battle', do: 'boost' })).withContext('no more than that').toBeFalse();
    expect(w.battle!.power.get('me')).toBe(999 - BATTLE.boostCost * (1 + 2 + 3 + 4));
    expect(boostOf(w, 'me')).toBeCloseTo(1 + BATTLE.boosts * BATTLE.boostDmg);
    expect(hiveHp(w, 'me')).toBe(BATTLE.hiveHp + BATTLE.boosts * BATTLE.boostHp);
  });

  it('ends when one side holds everything, or with more zones on the clock, and begins again with the same people', () => {
    const { w, me } = field();
    fight(w);
    own(w, 'west', 'humans');
    stand(w, me, 'west', 0);
    expect(applyBagOp(w, me, { op: 'battle', do: 'build', at: 'west:0', kind: 'turret' })).toBeTrue();
    const spot = socketAt(w, 'west:0')!;
    for (const z of w.battle!.zones) z.owner = 'hive';
    step(w, 1 / 30);
    expect([w.battle!.phase, w.battle!.win]).toEqual(['over', 'hive']);
    expect(battleView(w, 'me')!.board!.length).toBe(w.soldiers.size);
    expect(applyBagOp(w, me, { op: 'battle', do: 'again' })).toBeTrue();
    step(w, 1 / 30);
    expect([w.battle!.round, w.battle!.phase, sideIn(w, 'me')]).toEqual([2, 'ready', 'humans']);
    expect(w.soldiers.size).toBe(SEATS);
    expect(circleFree(w.map, spot.x, spot.y, SOLDIER_RADIUS)).withContext('bare ground again').toBeTrue();
    fight(w);
    own(w, 'west', 'humans');
    w.time = w.battle!.until;
    step(w, 1 / 30);
    expect(w.battle!.win).toBe('humans');
  });

  it('seats a player on the emptier side in a bot\'s place, and fills the place of whoever leaves', () => {
    const { w } = field();
    const sides = ['a', 'b', 'c'].map(id => { const s = battleSeat(w, () => addSoldier(w, id, id, false))!; return sideIn(w, s.id); });
    expect(new Set(sides).size).withContext('one on each side').toBe(3);
    expect(w.soldiers.size).toBe(SEATS);
    fight(w);
    w.soldiers.delete('a');
    w.battle!.thinkAt = 0;
    run(w, 1.5);
    expect(w.soldiers.size).toBe(SEATS);
  });

  it('seats a friend on the same side while a bot holds a place there', () => {
    const { w } = field();
    const come = (id: string, friend?: string) => { const s = battleSeat(w, () => addSoldier(w, id, id, false), friend ? { id, side: sideIn(w, friend) } : undefined)!; return sideIn(w, s.id); };
    const side = come('a');
    come('b'); come('c');
    for (const id of ['d', 'e', 'f', 'g', 'h']) expect(come(id, 'a')).toBe(side);
    expect(w.battle!.power.get('d')).toBe(w.battle!.power.get('a'));
    expect(come('i', 'a')).withContext('six are a full side').not.toBe(side);
    const on = [...w.soldiers.keys()].map(id => sideIn(w, id));
    expect(SIDES.map(q => on.filter(o => o === q).length)).toEqual([6, 6, 6]);
  });

  it('knows a way from every base to every zone, and what to go for', () => {
    const { w } = field();
    for (const base of w.map.battle!.bases) for (const z of w.map.battle!.zones) expect(wayTo(w, z.id, base.spawns[0])).withContext(`${base.side} to ${z.id}`).not.toBeNull();
    const home = w.map.battle!.bases.find(b => b.side === 'humans')!;
    expect(wanted(w, 'humans', home)).not.toBe('gate_hive');
    for (const z of w.battle!.zones) z.owner = 'humans';
    hold(w, 'middle').by = 'hive';
    expect(wanted(w, 'humans', home)).toBe('middle');
  });

  it('gives the robots machines that march where their owner says and fight everybody but their own', () => {
    const { w, me } = field();
    join(w, me, 'robots');
    expect(!!me.risen).withContext('they carry guns').toBeFalse();
    fight(w);
    const foe = [...w.soldiers.values()].find(s => sideIn(w, s.id) === 'humans')!, mate = [...w.soldiers.values()].find(s => s !== me && sideIn(w, s.id) === 'robots')!;
    for (const s of [...w.soldiers.values()]) if (![me, foe, mate].includes(s)) w.soldiers.delete(s.id); else s.bot = false; // nobody moves by themselves
    own(w, 'gate_robots', 'robots');
    stand(w, me, 'gate_robots', 0);
    w.battle!.power.set('me', 500);
    expect(applyBagOp(w, me, { op: 'battle', do: 'build', at: 'gate_robots:0', kind: 'assembler' })).toBeTrue();
    expect(applyBagOp(w, me, { op: 'battle', do: 'order', order: 'attack', zone: 'middle' })).toBeTrue();
    const def = BUILDS.assembler, keep = (def.does as { keep: number }).keep, middle = zoneDef(w, 'middle')!;
    run(w, def.every + 2);
    applyBagOp(w, me, { op: 'battle', do: 'order', order: 'attack', zone: 'middle' });
    const mine = broodOf(w, 'me');
    expect(mine.length).toBeGreaterThan(0);
    for (const z of mine) expect([z.side, isMachine(z), z.maxHp]).toEqual(['robots', true, Math.round(MACHINES[z.kind as MachineKind].hp * BATTLE.machineHp)]);
    const far = () => Math.min(...broodOf(w, 'me').map(z => Math.hypot(z.x - middle.x, z.y - middle.y))), before = far();
    run(w, 8);
    expect(far()).toBeLessThan(before - 3 * TILE);
    expect(broodOf(w, 'me').length).toBeLessThanOrEqual(keep);
    // A friend beside it is left alone, a human is not.
    const z = broodOf(w, 'me')[0];
    applyBagOp(w, me, { op: 'battle', do: 'order', order: 'guard' });
    for (const [s, dx] of [[mate, 2], [foe, 4]] as const) Object.assign(s, { x: z.x + dx * TILE, y: z.y, hp: 100, shieldUntil: 0 });
    run(w, 5);
    expect(mate.hp).toBeGreaterThanOrEqual(100);
    expect(foe.hp < 100 || !foe.alive).toBeTrue();
  });

  it('lets a third side take a zone from under two, and needs one side ahead of both others', () => {
    const { w } = field(), one = (side: Side) => [...w.soldiers.values()].filter(s => sideIn(w, s.id) === side);
    fight(w);
    for (const side of SIDES) for (const s of one(side).slice(2)) w.soldiers.delete(s.id);
    for (const s of w.soldiers.values()) { s.bot = false; s.input = idleInput(); }
    const put = (s: Soldier, k: number) => { stand(w, s, 'west'); s.x += k * TILE; s.shieldUntil = Infinity; };
    put(one('humans')[0], 0); put(one('hive')[0], 1); put(one('robots')[0], 2);
    run(w, 3);
    expect(hold(w, 'west').t).toBe(0);
    put(one('robots')[1], -1);
    run(w, BATTLE.takeS + 1);
    expect(hold(w, 'west').owner).toBe('robots');
  });

  it('fights on when it ends level, until somebody is ahead', () => {
    const { w } = field();
    fight(w);
    own(w, 'west', 'humans'); own(w, 'east', 'robots');
    w.time = w.battle!.until - 1 / 60;
    drainEvents(w); step(w, 1 / 30);
    expect(w.battle!.phase).toBe('fight');
    expect(drainEvents(w).some(e => e.type === 'battle' && e.what === 'extra')).toBeTrue();
    own(w, 'south', 'robots');
    step(w, 1 / 30);
    expect([w.battle!.phase, w.battle!.win]).toEqual(['over', 'robots']);
  });

  it('takes only orders that make sense', () => {
    const { w, me } = field();
    for (const bad of [{ do: 'build', at: 'x', kind: 'turret' }, { do: 'build', at: 'west:0', kind: 'toString' }, { do: 'side', side: 'dogs' }, { do: 'order', order: 'win' }, { do: 'better', id: -1 }]) expect(sanitizeBagOp({ op: 'battle', ...bad })).withContext(JSON.stringify(bad)).toBeNull();
    fight(w);
    expect(applyBagOp(w, me, { op: 'battle', do: 'order', order: 'attack' })).withContext('a human has no monsters').toBeFalse();
    expect(kindsOf('humans').length).toBe(3);
    expect(BUILDING.levels).toBe(3);
    const mate = [...w.soldiers.values()].find(s => s !== me && sideIn(w, s.id) === 'humans')!;
    expect(sameParty(w, 'me', mate.id)).toBeTrue();
  });
});

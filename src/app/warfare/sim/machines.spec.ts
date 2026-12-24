import { attachCover, Tile } from './map';
import { behind, bootMachine, inShape, isMachine, MACHINE, type MachineEvent, machineHurt, type MachineKind, type MachineOrder, MACHINES, squad } from './machines';
import { openingBlocksMove } from './houses';
import { MAP_TILES, SOLDIER_HP, TILE } from './rules';
import { addSoldier, createWorld, inSafeZone, setInput, idleInput, step, type Soldier, type World, type Zombie } from './world';
import { DAZE_S } from './arms';
import { zombieHp } from './zombies';

const DT = 1 / 30;
/** The middle of the test field: open road, far from Haven and the Outposts. */
const X = 80.5 * TILE, Y = 30.5 * TILE;

/** An empty front by day. `field`: the whole city flattened to road, with walls and crates where the test puts them. */
function quiet(field: [number, number, Tile][] | null = []): World {
  const w = createWorld(7, 0, 600);
  w.zombies.length = 0; w.spawnCheckAt = Infinity; w.sky = 'clear'; w.foreman.at = Infinity; w.territory.raidAt = Infinity;
  if (field) {
    const tiles = new Uint8Array(MAP_TILES * MAP_TILES).fill(Tile.Road);
    for (const [x, y, t] of field) tiles[y * MAP_TILES + x] = t;
    w.map = { size: MAP_TILES, tiles, houses: [], houseOf: new Int16Array(tiles.length), openings: new Map(), furniture: new Map() };
    attachCover(w.map, []);
  }
  return w;
}

/** Awake at once, looking at `aim`. */
function machine(w: World, kind: MachineKind, dx: number, dy: number, aim = 0, order?: MachineOrder): Zombie {
  const z = bootMachine(w, kind, X + dx * TILE, Y + dy * TILE, { aim, order });
  z.mech!.ready = 0;
  return z;
}
function soldier(w: World, dx: number, dy: number, id = 'p1'): Soldier {
  const s = addSoldier(w, id, id, false);
  Object.assign(s, { x: X + dx * TILE, y: Y + dy * TILE, inSafe: false, shieldUntil: 0 });
  return s;
}
function dead(w: World, dx: number, dy: number, kind: 'walker' | 'runner' = 'walker'): Zombie {
  const hp = zombieHp(kind, 1, 0);
  const z: Zombie = { id: w.nextZombieId++, x: X + dx * TILE, y: Y + dy * TILE, hp, maxHp: hp, heat: 1, targetId: null, biteAt: 0, wander: 0, noiseX: 0, noiseY: 0, noiseUntil: 0, kind };
  w.zombies.push(z);
  return z;
}
function run(w: World, seconds: number, each?: () => boolean | void): void {
  for (let t = 0; t < seconds; t += DT) { step(w, DT); if (each?.()) return; }
}
const told = (w: World, what: MachineEvent['what']) => w.events.filter((e): e is MachineEvent => e.type === 'machine' && e.what === what);
const rows = (w: World, kind: string) => w.ledger.pending.filter(r => r.kind === kind);
const apart = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y) / TILE;
/** Until a machine draws a blow; the event that drew it. */
function drawn(w: World, what: 'aim' | 'stomp' | 'sweep'): MachineEvent {
  run(w, 6, () => told(w, what).length > 0);
  const [e] = told(w, what);
  expect(e).withContext(`no ${what}`).toBeDefined();
  return e;
}

describe('The machines', () => {
  it('a Sentinel draws its line, waits, and hits whoever is still in it and nobody else', () => {
    const w = quiet();
    machine(w, 'sentinel', 0, 0);
    const near = soldier(w, 6, 0), stays = soldier(w, 8, 0, 'p2'), beside = soldier(w, 6.5, 1, 'p3');
    const e = drawn(w, 'aim'), shape = { what: 'aim' as const, x: e.x, y: e.y, x2: e.x2!, y2: e.y2!, r: e.r! };
    expect(e.lands! - e.at!).toBeCloseTo(MACHINE.cannon.wind);
    expect([near, stays, beside].map(s => inShape(shape, s))).toEqual([true, true, false]);
    run(w, MACHINE.cannon.wind - 0.1);
    expect([near.hp, stays.hp, beside.hp]).toEqual([100, 100, 100]);
    near.y = Y - 0.8 * TILE; // one step off the line
    run(w, 0.2);
    expect([near.hp, stays.hp, beside.hp]).toEqual([SOLDIER_HP, SOLDIER_HP - MACHINE.cannon.damage, SOLDIER_HP]);
    expect(rows(w, 'machineHit').map(r => [r.actor, r.name, r.zombieType])).toEqual([['p2', 'cannon', 'sentinel']]);
  });

  it('a Colossus stomps whoever is close and rakes a lane at whoever is not, both shown a second or more; a wall shelters', () => {
    const w = quiet([[82, 31, Tile.Wall]]);
    machine(w, 'colossus', 0, 0);
    const inside = soldier(w, 2, 0), out = soldier(w, 0, 3.5, 'p2'), sheltered = soldier(w, 2.3, 1.7, 'p3');
    const e = drawn(w, 'stomp');
    expect(e.r).toBe(MACHINE.stomp.radius);
    expect(e.lands! - e.at!).toBeGreaterThanOrEqual(1);
    run(w, MACHINE.stomp.wind + 0.1);
    expect([inside.hp, out.hp, sheltered.hp]).toEqual([SOLDIER_HP - MACHINE.stomp.damage, SOLDIER_HP, SOLDIER_HP]);

    const v = quiet();
    machine(v, 'colossus', 0, 0);
    const lane = soldier(v, 7, 0), side = soldier(v, 7, 2, 'p2'), f = drawn(v, 'sweep');
    expect(f.lands! - f.at!).toBeGreaterThanOrEqual(1);
    run(v, MACHINE.sweep.wind + 0.1);
    expect([lane.hp, side.hp]).toEqual([SOLDIER_HP - MACHINE.sweep.damage, SOLDIER_HP]);
  });

  it('a flash or its death takes the blow back', () => {
    for (const end of ['flash', 'death']) {
      const w = quiet(), z = machine(w, 'sentinel', 0, 0), s = soldier(w, 6, 0);
      drawn(w, 'aim');
      if (end === 'flash') z.dazedUntil = w.time + DAZE_S; else w.zombies.length = 0;
      run(w, 2);
      expect(s.hp).withContext(end).toBe(SOLDIER_HP);
    }
  });

  it('a bullet in the back of a Sentinel or a Colossus counts double, in an Android it does not; an explosion half as much again', () => {
    for (const [kind, times] of [['sentinel', 2], ['colossus', 2], ['android', 1]] as const) {
      const hurt = (dx: number): number => {
        const w = quiet(), z = machine(w, kind, 0, 0), s = soldier(w, dx, 0);
        z.dazedUntil = Infinity; // it holds still
        s.input = { ...idleInput(), aim: dx > 0 ? Math.PI : 0, fire: true };
        run(w, 1, () => z.hp < z.maxHp);
        return z.maxHp - z.hp;
      };
      expect(hurt(3)).toBeGreaterThan(0);
      expect(hurt(-3) / hurt(3)).withContext(kind).toBeCloseTo(times);
    }
    const w = quiet(), z = machine(w, 'sentinel', 0, 0);
    expect(behind(z, z.x - 50, z.y)).toBeTrue();
    expect(behind(z, z.x, z.y - 50)).toBeFalse();
    expect(machineHurt(w, z, 100, { x: z.x - 50, y: z.y }, 'frag')).toBe(150);
    expect(machineHurt(w, dead(w, 5, 5), 100, z, 'frag')).toBe(100);
  });

  it('a Mender welds the worst hurt with a beam, and it ends when the Mender does; alone, one mends slowly after a while', () => {
    const w = quiet(), hurt = machine(w, 'sentinel', 0, 0), m = machine(w, 'mender', 3, 0);
    machine(w, 'android', 2, 2).hp -= 20;
    hurt.hp = 200; hurt.mech!.hurtAt = w.time;
    run(w, 3);
    expect(hurt.hp).toBeGreaterThan(200 + MACHINE.weld.perS * 2);
    expect(told(w, 'mend').length).toBe(1);
    const beams = told(w, 'beam');
    expect(beams.length).toBeGreaterThan(3);
    expect(beams.at(-1)!.lands).toBeGreaterThanOrEqual(w.time - DT);
    // Shot down by a rifle, like anything else.
    m.hp = 1;
    const s = soldier(w, 0, 0);
    Object.assign(s, { x: m.x + 3 * TILE, y: m.y });
    s.input = { ...idleInput(), aim: Math.PI, fire: true };
    run(w, 2, () => !w.zombies.includes(m));
    expect(w.zombies.includes(m)).toBeFalse();
    w.soldiers.delete(s.id);
    expect(rows(w, 'machine').some(r => r.name === 'mend' && r.n! > 40)).toBeTrue();
    const before = hurt.hp;
    hurt.mech!.hurtAt = w.time;
    run(w, MACHINE.calm - 0.5);
    expect(hurt.hp).toBe(before);
    run(w, 2.5);
    expect(hurt.hp).toBeGreaterThan(before);
    expect(hurt.hp - before).toBeLessThan(MACHINES.sentinel.repair * 3);
  });

  it('a Drone goes over crates and never through a wall; what walks goes round both', () => {
    for (const t of [Tile.Crate, Tile.Wall]) {
      const line = Array.from({ length: 9 }, (_, k): [number, number, Tile] => [84, 26 + k, t]);
      const on = (z: Zombie) => Math.floor(z.x / TILE) === 84 && Math.floor(z.y / TILE) >= 26 && Math.floor(z.y / TILE) <= 34;
      for (const kind of ['drone', 'android'] as const) {
        const w = quiet(line), z = machine(w, kind, 0, 0, 0, { do: 'attack', x: X + 8 * TILE, y: Y });
        let over = false, wide = 0;
        run(w, 12, () => { over ||= on(z); wide = Math.max(wide, Math.abs(z.y - Y) / TILE); });
        const name = `${kind}, tile ${t}`;
        expect(over).withContext(name).toBe(kind === 'drone' && t === Tile.Crate);
        expect(z.x).withContext(name).toBeGreaterThan(85 * TILE);
        if (!over) expect(wide).withContext(name).toBeGreaterThan(4);
      }
    }
  });

  it('a Drone lights somebody up, and every machine then hurts them a quarter more', () => {
    const w = quiet();
    machine(w, 'drone', 0, 0);
    const s = soldier(w, 3, 0);
    run(w, 3, () => told(w, 'mark').length > 0);
    const [e] = told(w, 'mark');
    expect(e.who).toBe('p1');
    expect(e.lands! - e.at!).toBe(MACHINE.zap.mark);
    expect(s.hp).toBeCloseTo(SOLDIER_HP - MACHINE.zap.damage * MACHINE.zap.more);
  });

  it('an Android fires three at a time from its range, and gives ground', () => {
    const w = quiet(), z = machine(w, 'android', 0, 0), s = soldier(w, 2, 0);
    let last = 0;
    run(w, 12, () => { s.hp = SOLDIER_HP; last = apart(z, s); });
    expect(last).toBeGreaterThan(MACHINES.android.near / TILE - 0.6);
    expect(last).toBeLessThan(MACHINES.android.range / TILE);
    const at = w.events.flatMap(e => (e.type === 'machine' && e.what === 'shot' ? [e] : []));
    expect(at.length % MACHINE.burst.rounds).toBeLessThan(MACHINE.burst.rounds);
    expect(at.length).toBeGreaterThan(12);
    // Out of its range, near its post: it comes closer, and no closer than it has to.
    const v = quiet(), y = machine(v, 'android', 0, 0), far = soldier(v, 11.5, 0);
    const post = y.mech!.post; post.x += 4 * TILE;
    run(v, 8, () => { far.hp = SOLDIER_HP; });
    expect(apart(y, far)).toBeLessThan(MACHINES.android.range / TILE + 0.5);
    expect(apart(y, far)).toBeGreaterThan(MACHINES.android.range / TILE - 3);
  });

  it('never looks behind: somebody quiet at its back is not seen until they come close or shoot', () => {
    const w = quiet(), z = machine(w, 'sentinel', 0, 0), s = soldier(w, -6, 0);
    run(w, 1);
    expect(z.targetId).toBeNull();
    s.input = { ...idleInput(), aim: 0, fire: true };
    run(w, 0.2);
    s.input = idleInput();
    run(w, 4);
    expect(z.targetId).toBe('p1');
  });

  it('follows a soldier, waits where they fell, and stays out of the safe zones', () => {
    const w = quiet(), s = soldier(w, 0, 0), five = squad(5, () => 0).map((k, i) => machine(w, k, i, 2, 0, { do: 'follow', id: 'p1' }));
    setInput(w, 'p1', { ...idleInput(), mx: 0.3 });
    run(w, 14);
    setInput(w, 'p1', idleInput());
    run(w, 12);
    for (const z of five) expect(apart(z, s)).withContext(z.kind!).toBeLessThan(6);
    // Not in a pile (a Drone hovers over the others' heads).
    for (const a of five) for (const b of five) if (a !== b && a.kind !== 'drone' && b.kind !== 'drone') expect(apart(a, b)).toBeGreaterThan(0.6);
    s.alive = false; s.respawnAt = Infinity;
    const x = s.x; s.x = 0;
    run(w, 5);
    for (const z of five) expect(Math.abs(z.x - x) / TILE).toBeLessThan(6);
    // Into Haven: they wait outside.
    Object.assign(s, { alive: true, x: MAP_TILES / 2 * TILE, y: MAP_TILES / 2 * TILE });
    run(w, 25, () => { for (const z of five) expect(inSafeZone(z.x, z.y, w.time)).toBeFalse(); });
    expect(Math.min(...five.map(z => apart(z, s)))).toBeLessThan(12);
  });

  it('guards a spot: fights near it, chases nobody far, and goes back', () => {
    const w = quiet(), spot = { x: X, y: Y }, z = machine(w, 'android', 0, 0, 0, { do: 'guard', ...spot }), s = soldier(w, 6, 0);
    setInput(w, 'p1', { ...idleInput(), mx: 0.8 });
    let far = 0;
    run(w, 20, () => { s.hp = SOLDIER_HP; far = Math.max(far, apart(z, spot)); });
    expect(rows(w, 'machineHit').length).toBeGreaterThan(0);
    expect(far).toBeLessThan(MACHINE.leash / TILE + 1);
    expect(apart(z, spot)).toBeLessThan(5);
  });

  it('a squad crosses the city to attack, in step, on one search, and a Colossus with it never stands in a house', () => {
    const w = quiet(null), at = { x: 73.5 * TILE, y: 25.5 * TILE }, to = { x: 25.5 * TILE, y: 73.5 * TILE };
    const ks: MachineKind[] = ['android', 'android', 'sentinel', 'mender', 'drone'];
    const five = ks.map((k, i) => { const z = bootMachine(w, k, at.x + (i - 2) * 30, at.y, { home: 'core', order: { do: 'attack', ...to } }); z.mech!.ready = 0; return z; });
    const big = bootMachine(w, 'colossus', at.x, at.y + 40, { home: 'other', order: { do: 'attack', ...to } });
    const plans = new Set<unknown>();
    let spread = 0, steps = 0, indoors = 0;
    run(w, 100, () => {
      for (const p of w.machines!.plans) if (p.key.startsWith('to:')) plans.add(p);
      if (five.every(z => z.mech!.left > 4)) { steps++; spread += Math.max(...five.map(z => z.mech!.left)) - Math.min(...five.map(z => z.mech!.left)); }
      if (w.map.houseOf![Math.floor(big.y / TILE) * MAP_TILES + Math.floor(big.x / TILE)]) indoors++;
    });
    for (const z of [...five, big]) expect(apart(z, to)).withContext(z.kind!).toBeLessThan(6);
    expect(plans.size).toBeLessThanOrEqual(4);
    expect(steps).toBeGreaterThan(300);
    expect(spread / steps).toBeLessThan(9); // the rows of the column alone make six
    expect(indoors).toBe(0);
  });

  it('a Colossus shoved into an alley too narrow for its own ways finds the way out', () => {
    // Two tiles wide with a bend: room for its feet down the middle, and for no tile it would plan a way over.
    const inside = (x: number, y: number) => (x >= 80 && x <= 81 && y >= 27 && y <= 33) || (x >= 82 && x <= 86 && y >= 27 && y <= 28);
    const walls: [number, number, Tile][] = [];
    for (let x = 79; x <= 86; x++) for (let y = 26; y <= 34; y++) if (!inside(x, y)) walls.push([x, y, Tile.Wall]);
    const w = quiet(walls), z = machine(w, 'colossus', 0.5, 2, 0, { do: 'attack', x: X - 12 * TILE, y: Y });
    run(w, 60, () => apart(z, { x: X - 12 * TILE, y: Y }) < 2);
    expect(apart(z, { x: X - 12 * TILE, y: Y })).toBeLessThan(2);
  });

  it('an Android opens the door it needs', () => {
    const w = quiet(null), door = [...w.map.openings!.values()].find(o => o.kind === 'door' && openingBlocksMove(o) && o.planks === 0 && !inSafeZone((o.i % MAP_TILES) * TILE, Math.floor(o.i / MAP_TILES) * TILE, w.time))!;
    attachCover(w.map, []);
    const c = { x: (door.i % MAP_TILES + 0.5) * TILE, y: (Math.floor(door.i / MAP_TILES) + 0.5) * TILE };
    const z = bootMachine(w, 'android', c.x + door.ox * 2 * TILE, c.y + door.oy * 2 * TILE, { order: { do: 'attack', x: c.x - door.ox * 1.2 * TILE, y: c.y - door.oy * 1.2 * TILE } });
    run(w, 12);
    expect(openingBlocksMove(door)).toBeFalse();
    expect(w.map.houseOf![Math.floor(z.y / TILE) * MAP_TILES + Math.floor(z.x / TILE)]).toBeGreaterThan(0);
  });

  it('kills an ordinary death: nobody is bitten, infected or rises', () => {
    const w = quiet(), s = soldier(w, 5, 0);
    machine(w, 'android', 0, 0);
    s.hp = 5;
    run(w, 6, () => !s.alive);
    run(w, 0.5);
    expect(s.alive).toBeFalse();
    expect(s.risen ?? null).toBeNull();
    expect(s.infection ?? null).toBeNull();
    expect(w.events.some(e => e.type === 'death' && e.by === 'machine')).toBeTrue();
    expect(w.events.some(e => e.type === 'infected' || e.type === 'bitten' || e.type === 'bite')).toBeFalse();
    const [row] = rows(w, 'death'), stats = w.ledger.stats.get('p1')!;
    expect([row.name, row.zombieType]).toEqual(['android', undefined]);
    expect([stats.deathsToMachines, stats.deathsToZombies]).toEqual([1, 0]);
  });

  it('breaks as a machine: a row of its own, points for the rank, and nothing the dead would leave', () => {
    const w = quiet(), z = machine(w, 'android', 0, 0), s = soldier(w, 3, 0);
    z.hp = 1; z.dazedUntil = Infinity;
    s.input = { ...idleInput(), aim: Math.PI, fire: true };
    run(w, 1);
    expect(w.zombies.length).toBe(0);
    const [row] = rows(w, 'machineKill');
    expect([row.actor, row.target, row.zombieType, row.weapon]).toEqual(['p1', `z:${z.id}`, 'android', 'ridgeback']);
    expect(rows(w, 'zombieKill').length).toBe(0);
    expect(w.loot.piles.length).toBe(0);
    expect([s.zombieKills, s.growth!.points]).toEqual([0, MACHINES.android.worth]);
    expect(told(w, 'down').map(e => e.who)).toEqual(['p1']);
    expect(w.ledger.stats.get('p1')!.machineKills).toEqual({ android: 1 });
  });

  it('the dead and the machines fight each other, but nothing with teeth reaches a Drone', () => {
    const w = quiet(), z = machine(w, 'mender', 0, 0), q = dead(w, 2, 0, 'runner');
    run(w, 10);
    expect(rows(w, 'machineHit').some(r => r.name === 'bite' && r.target === `z:${z.id}`)).toBeTrue();
    expect(z.hp).toBeLessThan(z.maxHp);
    expect(q.hp).toBe(q.maxHp);
    Object.assign(machine(w, 'android', 0, 0), { x: z.x - 3 * TILE, y: z.y });
    run(w, 10);
    expect(w.zombies.includes(q)).toBeFalse();
    expect(rows(w, 'zombieKill').map(r => [r.actor, r.name])).toEqual([['world', 'android:burst']]);
    const v = quiet(), d = machine(v, 'drone', 0, 0);
    dead(v, 1, 0);
    run(v, 5);
    expect(d.hp).toBe(d.maxHp);
  });

  it('builds a good mix', () => {
    const count = (n: number, r = 0) => squad(n, () => r).reduce<Partial<Record<MachineKind, number>>>((m, k) => ({ ...m, [k]: (m[k] ?? 0) + 1 }), {});
    for (let n = 1; n <= 20; n++) for (const r of [0, 0.9]) expect(squad(n, () => r).length).toBe(n);
    expect(count(5)).toEqual({ android: 2, drone: 1, sentinel: 1, mender: 1 });
    expect(count(12).colossus).toBe(1);
    expect(count(20).colossus).toBe(1);
    expect(squad(1, () => 0)).toEqual(['android']);
  });

  it('changes nothing in a war without them: step for step the same', () => {
    const play = (touched: boolean) => {
      const w = createWorld(11, 6, 600), seen: string[] = [];
      if (touched) {
        // One was here and is gone: the state stays, and must cost nobody a roll or a step.
        const id = w.nextZombieId, seq = w.ledger.nextSeq;
        bootMachine(w, 'android', X, Y, { aim: 0 });
        w.zombies.pop(); w.events.pop(); w.ledger.pending.pop();
        w.nextZombieId = id; w.ledger.nextSeq = seq;
        w.ledger.stats.delete('world');
      }
      run(w, 40, () => { seen.push(JSON.stringify([w.zombies, w.events, [...w.soldiers.values()].map(s => [s.x, s.y, s.aim, s.hp])])); w.events.length = 0; });
      return { w, seen };
    };
    const a = play(false), b = play(true);
    expect(a.w.machines).toBeUndefined();
    expect(a.w.zombies.some(z => isMachine(z) || z.side || z.mech)).toBeFalse();
    expect(a.seen.findIndex((s, k) => s !== b.seen[k])).toBe(-1);
    expect(a.w.ledger.pending).toEqual(b.w.ledger.pending);
  });

  it('costs well under a tenth of a millisecond each a step', () => {
    const w = quiet(null);
    for (let k = 0; k < 8; k++) {
      const from = [25.5, 37.5, 61.5, 73.5][k % 4] * TILE, y = (k < 4 ? 25.5 : 73.5) * TILE;
      squad(5, w.rand).forEach((kind, i) => bootMachine(w, kind, from + (i - 2) * 25, y, { home: `c${k}`, order: { do: 'attack', x: MAP_TILES * TILE - from, y: MAP_TILES * TILE - y } }));
    }
    const n = w.zombies.length, t = performance.now();
    run(w, 30);
    const ms = (performance.now() - t) / (30 / DT) / n;
    console.log(`machines: ${ms.toFixed(4)} ms each a step (${n} of them, the whole front counted in)`);
    expect(ms).toBeLessThan(0.1);
  });
});

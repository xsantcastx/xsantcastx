import { drainLedger, statsOf } from './ledger';
import { circleFree } from './map';
import { activeOutpost, HAVEN_RADIUS, heatAt, OUTPOST_RADIUS, OUTPOSTS, MAP_PX, TILE, WEAPONS } from './rules';
import { addSoldier, createWorld, inHaven, step, type Soldier, type SoldierInput, type World, type Zombie } from './world';
import { BLOAT_BLAST, CAMP_S, clockAt, DAY_CYCLE_S, INFECTION, NIGHT_S, pickKind, rise, RISEN, ZOMBIE_TYPES, zombieSpeed, type ZombieKind } from './zombies';

const input = (over: Partial<SoldierInput> = {}): SoldierInput => ({ mx: 0, my: 0, aim: 0, fire: false, reload: false, swap: null, ...over });

/** A clear street spot east of Haven at least `ring` px out, with room `gap` px further east. */
function clearSpot(w: World, ring = 3 * TILE, gap = 80): { x: number; y: number } {
  const x = MAP_PX / 2 + HAVEN_RADIUS + ring;
  let y = MAP_PX / 2;
  while (!circleFree(w.map, x, y, 12) || !circleFree(w.map, x + gap, y, 12)) y += TILE;
  return { x, y };
}

function zombie(id: number, x: number, y: number, kind: ZombieKind = 'walker', hp = 60): Zombie {
  return { id, x, y, hp, maxHp: hp, heat: 2, targetId: null, biteAt: 0, wander: 0, noiseX: 0, noiseY: 0, noiseUntil: 0, kind };
}

function outside(w: World, id: string, x: number, y: number, bot = false): Soldier {
  const s = addSoldier(w, id, id, bot);
  s.x = x; s.y = y; s.inSafe = false; s.shieldUntil = 0;
  return s;
}

/** A quiet world: no bots, no zombies, and the spawner held off. */
function quiet(startTime = 100): World {
  const w = createWorld(7, 0, startTime);
  w.zombies.length = 0;
  w.spawnCheckAt = Infinity;
  return w;
}

describe('Warfare zombies', () => {
  it('runs a 40-minute day on the wall clock: 30 of day, 10 of night, faster dead at night', () => {
    expect(DAY_CYCLE_S).toBe(2400);
    expect(NIGHT_S).toBe(600);
    expect(clockAt(5 * 60).night).toBeFalse();
    expect(clockAt(15 * 60).daylight).toBe(1);
    expect(clockAt(35 * 60).night).toBeTrue();
    expect(clockAt(35 * 60).daylight).toBe(0);
    expect(clockAt(DAY_CYCLE_S * 1000 + 35 * 60).night).toBeTrue(); // the same for any day
    expect(clockAt(29 * 60 + 50).daylight).toBeGreaterThan(0);      // dusk fades
    expect(clockAt(29 * 60 + 50).daylight).toBeLessThan(1);
    const z = zombie(1, 0, 0);
    expect(zombieSpeed(z, 35 * 60) / zombieSpeed(z, 15 * 60)).toBeCloseTo(1.25, 5);
  });

  it('mixes Walkers, Runners and Bloaters by Heat, with distinct stats', () => {
    for (let r = 0; r < 1; r += 0.05) expect(pickKind(1, r)).toBe('walker');
    const hot = new Set<ZombieKind>();
    for (let r = 0; r < 1; r += 0.01) hot.add(pickKind(5, r));
    expect([...hot].sort()).toEqual(['bloater', 'runner', 'walker']);
    expect(ZOMBIE_TYPES.runner.speed).toBeGreaterThan(ZOMBIE_TYPES.walker.speed * 1.5);
    expect(ZOMBIE_TYPES.runner.hp).toBeLessThan(ZOMBIE_TYPES.walker.hp);
    expect(ZOMBIE_TYPES.bloater.hp).toBeGreaterThan(ZOMBIE_TYPES.walker.hp * 2);
    // A fresh front spawns every type, each matching its spot's Heat.
    const w = createWorld(3, 0, 100);
    const kinds = new Set(w.zombies.map(z => z.kind));
    expect(kinds.has('walker')).toBeTrue();
    expect(kinds.has('runner') || kinds.has('bloater')).toBeTrue();
    for (const z of w.zombies) expect(z.heat).toBe(heatAt(z.x, z.y));
  });

  it('draws the dead with noise: the rifle carries further than the pistol', () => {
    for (const [slot, heard] of [[0, true], [1, false]] as const) {
      const w = quiet();
      const p = clearSpot(w);
      const me = outside(w, 'me', p.x, p.y);
      w.zombies.push(zombie(1, p.x, p.y + 460));
      me.active = slot;
      me.input = input({ fire: true, aim: Math.PI }); // fire away from it
      step(w, 1 / 60);
      expect(w.zombies[0].noiseUntil > w.time).toBe(heard);
    }
  });

  it('pulls the nearest dead to anyone standing still for 45 s above Heat 1', () => {
    const w = quiet();
    const p = clearSpot(w, 10 * TILE);
    expect(heatAt(p.x, p.y)).toBeGreaterThan(1);
    const me = outside(w, 'me', p.x, p.y);
    w.zombies.push(zombie(1, p.x + 2000, p.y), zombie(2, p.x - 1500, p.y + 900));
    w.hordes.clocks.set('me', { open: 0, need: Infinity }); // no horde in this one
    for (let t = 0; t < CAMP_S - 2; t += 0.5) step(w, 0.5);
    expect(w.zombies.every(z => z.noiseUntil <= w.time)).toBeTrue();
    for (let t = 0; t < 4; t += 0.5) step(w, 0.5);
    expect(w.zombies.every(z => z.noiseUntil > w.time && z.noiseX === me.x)).toBeTrue();
    const row = drainLedger(w.ledger).find(r => r.kind === 'restless')!;
    expect(row.actor).toBe('me');
    expect(row.n).toBe(2);
    expect(statsOf(w.ledger, 'me').restless).toBe(1);
  });

  it('a soldier killed by a zombie rises as one for 60 s, logged with the zombie type, then respawns', () => {
    const w = quiet();
    const p = clearSpot(w);
    const me = outside(w, 'me', p.x, p.y);
    me.hp = 5;
    w.zombies.push(zombie(4, p.x + 20, p.y, 'runner', 35));
    for (let i = 0; i < 120 && !me.risen; i++) step(w, 1 / 60);
    expect(me.risen).toBeTruthy();
    expect(me.alive).toBeTrue();
    expect(me.hp).toBe(RISEN.hp);
    const rows = drainLedger(w.ledger);
    const bite = rows.find(r => r.kind === 'bite')!;
    expect(bite.zombieType).toBe('runner');
    expect(rows.find(r => r.kind === 'death')!.zombieType).toBe('runner');
    const inf = rows.find(r => r.kind === 'infected')!;
    expect(inf.actor).toBe('me');
    expect(inf.target).toBe('z:4');
    const st = statsOf(w.ledger, 'me');
    expect(st.infections).toBe(1);
    expect(st.deathsByZombieType.runner).toBe(1);
    // Zombies leave a risen soldier alone; it cannot shoot.
    me.input = input({ fire: true });
    const ammo = me.guns[0].ammo;
    for (let t = 0; t < RISEN.seconds + 1; t += 0.25) step(w, 0.25);
    expect(me.guns[0].ammo).toBe(ammo);
    expect(me.risen).toBeNull();
    expect(inHaven(me.x, me.y)).toBeTrue();
    expect(drainLedger(w.ledger).some(r => r.kind === 'riseEnd' && r.actor === 'me')).toBeTrue();
  });

  it('a bite you live through infects you; Doc Ivy in Haven cures it, logged both ways', () => {
    const w = quiet();
    const p = clearSpot(w);
    const me = outside(w, 'me', p.x, p.y);
    const z = zombie(5, p.x + 20, p.y);
    w.zombies.push(z);
    // Healthy, the first bite is only a wound.
    for (let i = 0; i < 120 && me.hp === 100; i++) step(w, 1 / 60);
    expect(me.hp).toBeLessThan(100);
    expect(me.infection).toBeFalsy();
    me.hp = INFECTION.below + 5;
    for (let i = 0; i < 120 && !me.infection; i++) step(w, 1 / 60);
    expect(me.alive).toBeTrue();
    expect(me.infection).toBeTruthy();
    expect(me.infection!.until).toBeCloseTo(me.infection!.since + INFECTION.seconds, 5);
    expect(me.infection!.by).toBe('z:5');
    const until = me.infection!.until;
    // More bites don't restart the clock.
    for (let i = 0; i < 60; i++) step(w, 1 / 60);
    expect(me.infection!.until).toBe(until);
    w.zombies.length = 0;
    // Reaching Haven: Doc Ivy cures it.
    me.x = MAP_PX / 2; me.y = MAP_PX / 2 + TILE * 2;
    step(w, 1 / 60);
    expect(me.infection).toBeNull();
    const rows = drainLedger(w.ledger);
    expect(rows.filter(r => r.kind === 'bitten' && r.actor === 'me').length).toBe(1);
    expect(rows.find(r => r.kind === 'cured')!.target).toBe('z:5');
    const st = statsOf(w.ledger, 'me');
    expect(st.bitten).toBe(1);
    expect(st.cured).toBe(1);
    expect(st.turned).toBe(0);
  });

  it('an infection that runs out kills you where you stand and you rise as the dead', () => {
    const w = quiet();
    const p = clearSpot(w);
    const me = outside(w, 'me', p.x, p.y);
    me.hp = INFECTION.below + 5;
    w.zombies.push(zombie(6, p.x + 20, p.y, 'runner', 35));
    for (let i = 0; i < 120 && !me.infection; i++) step(w, 1 / 60);
    expect(me.infection).toBeTruthy();
    w.zombies.length = 0;
    me.hp = 100;
    // An Outpost is safe, but Doc Ivy is only in Haven: stay out here until the clock runs out.
    for (let t = 0; t < INFECTION.seconds + 1 && !me.risen; t += 0.25) step(w, 0.25);
    expect(me.risen).toBeTruthy();
    expect(me.infection).toBeNull();
    const rows = drainLedger(w.ledger);
    expect(rows.some(r => r.kind === 'turned' && r.actor === 'me' && r.target === 'z:6')).toBeTrue();
    expect(rows.find(r => r.kind === 'death' && r.actor === 'me')!.zombieType).toBe('runner');
    expect(rows.some(r => r.kind === 'infected' && r.actor === 'me')).toBeTrue();
    expect(statsOf(w.ledger, 'me').turned).toBe(1);
    // A fresh life starts clean.
    for (let t = 0; t < RISEN.seconds + 1; t += 0.25) step(w, 0.25);
    expect(me.infection).toBeNull();
  });

  it('a risen soldier lunges at prey in front, out of plain reach, and every press swings', () => {
    const w = quiet();
    const p = clearSpot(w, 3 * TILE, 120);
    const me = outside(w, 'me', p.x, p.y);
    me.hp = 1;
    w.zombies.push(zombie(9, p.x + 20, p.y));
    for (let i = 0; i < 120 && !me.risen; i++) step(w, 1 / 60);
    w.zombies.length = 0;
    me.x = p.x; me.y = p.y;
    // Prey two tiles off, behind you: the swipe whiffs (no lunge backwards) but still swings.
    const prey = outside(w, 'prey', me.x - RISEN.reach - 30, me.y);
    me.input = input({ fire: true, aim: 0 });
    step(w, 1 / 60);
    expect(me.risen!.swings).toBe(1);
    expect(me.risen!.bites).toBe(0);
    // In front, out of reach but inside the lunge: you leap and bite.
    prey.x = me.x + RISEN.reach + 30; prey.y = me.y;
    const x0 = me.x;
    for (let i = 0; i < 60 && me.risen!.bites === 0; i++) step(w, 1 / 60);
    expect(me.risen!.bites).toBe(1);
    expect(me.x).toBeGreaterThan(x0 + 20);
    expect(prey.hp).toBeLessThan(100);
  });

  it('a risen soldier bites with no guns; its kills count, and its victim rises too', () => {
    const w = quiet();
    const p = clearSpot(w);
    const me = outside(w, 'me', p.x, p.y);
    me.hp = 1;
    w.zombies.push(zombie(9, p.x + 20, p.y));
    for (let i = 0; i < 120 && !me.risen; i++) step(w, 1 / 60);
    w.zombies.length = 0;
    const prey = outside(w, 'prey', me.x + 20, me.y);
    prey.hp = 40;
    me.input = input({ fire: true });
    for (let i = 0; i < 240 && !prey.risen; i++) step(w, 1 / 60);
    expect(prey.risen?.byKind).toBe('risen');
    expect(me.risen!.kills).toBe(1);
    expect(me.kills).toBe(0);
    const st = statsOf(w.ledger, 'me');
    expect(st.risenKills).toBe(1);
    expect(st.risenBites).toBe(2);
    expect(st.kills).toBe(0);
    const kill = drainLedger(w.ledger).find(r => r.kind === 'kill')!;
    expect(kill.asZombie).toBeTrue();
    expect(kill.zombieType).toBe('risen');
  });

  it('lets the dead walk out of an Outpost that opened round them, and stops them at its edge from outside', () => {
    const w = quiet();
    const i = activeOutpost(w.time).index, o = OUTPOSTS[i];
    const out = (b: { x: number; y: number }) => Math.hypot(b.x - o.x, b.y - o.y);
    let x = o.x, y = o.y;
    for (let a = 0; !circleFree(w.map, x, y, 14); a++) { x = o.x + Math.cos(a) * a * 3; y = o.y + Math.sin(a) * a * 3; }
    const z = zombie(1, x, y);
    w.zombies.push(z);
    const s = outside(w, 'bot-9', x, y, true);
    rise(w, s, 'z:1', 'walker');
    s.risen!.until = Infinity;
    for (let k = 0; k < 60 * 25; k++) step(w, 1 / 60);
    expect(out(z)).toBeGreaterThan(OUTPOST_RADIUS - 1);
    expect(out(s)).toBeGreaterThan(OUTPOST_RADIUS - 1);
  });

  it('shooting down a risen soldier is a zombie kill of type risen', () => {
    const w = quiet();
    const p = clearSpot(w, 3 * TILE, 120);
    const me = outside(w, 'me', p.x, p.y);
    const other = outside(w, 'other', p.x + 120, p.y);
    other.hp = 1;
    w.zombies.push(zombie(5, other.x + 20, other.y));
    for (let i = 0; i < 120 && !other.risen; i++) step(w, 1 / 60);
    w.zombies.length = 0;
    other.input = input();
    other.x = p.x + 120; other.y = p.y;
    other.hp = 30;
    me.input = input({ fire: true, aim: 0 });
    for (let i = 0; i < 120 && other.alive; i++) step(w, 1 / 60);
    expect(other.alive).toBeFalse();
    expect(other.risen).toBeNull();
    const st = statsOf(w.ledger, 'me');
    expect(st.zombieKillsByType.risen).toBe(1);
    expect(st.kills).toBe(0);
  });

  it('a Bloater bursts when shot down and hurts everyone near, logged as a blast', () => {
    const w = quiet();
    const p = clearSpot(w, 3 * TILE, 50);
    const me = outside(w, 'me', p.x, p.y);
    w.zombies.push(zombie(6, p.x + 50, p.y, 'bloater', 10));
    me.input = input({ fire: true, aim: 0 });
    for (let i = 0; i < 30 && w.zombies.length; i++) step(w, 1 / 60);
    expect(w.zombies.length).toBe(0);
    expect(me.hp).toBeLessThan(100);
    const rows = drainLedger(w.ledger);
    const blast = rows.find(r => r.kind === 'blast')!;
    expect(blast.actor).toBe('me');
    expect(blast.dmg).toBeLessThanOrEqual(BLOAT_BLAST.damage);
    expect(rows.find(r => r.kind === 'zombieKill')!.zombieType).toBe('bloater');
    expect(statsOf(w.ledger, 'me').blastsTaken).toBe(1);
    expect(WEAPONS.ridgeback.damage).toBeGreaterThan(10);
  });
});

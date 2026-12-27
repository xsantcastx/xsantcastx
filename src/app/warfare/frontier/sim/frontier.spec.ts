import {
  army, away, type Building, canPlace, claim, createFrontier, freeLands, type Frontier, grown, heartOf, hero, landOf, load, make, ME, order, pick, place, raid,
  recycle, save, step, transform, upgrade,
} from './frontier';
import { BALANCE, BUILDINGS, COMBOS, combosOf, heroGain, kindFor, MUTATIONS, type Mutations, type Side, SIDES, TITAN, UNITS } from './kit';

const run = (w: Frontier, s: number, each?: () => void): void => { for (let t = 0; t < s; t += 1 / 30) { step(w, 1 / 30); each?.(); } };
const rich = (side: Side, n = 5000): Frontier => { const w = createFrontier(3); claim(w, side, 0); w.bases.at(-1)!.salvage = n; run(w, 3); return w; };
const put = (w: Frontier, job: Parameters<typeof kindFor>[1], dx: number, dy: number): Building => {
  const l = landOf(w, ME), b = place(w, ME, kindFor(w.bases.find(x => x.id === ME)!.side, job), l.x + dx, l.y + dy);
  if (typeof b === 'string') throw new Error(b);
  return b;
};
/** A beginner's base: a mine, a maker, an army as large as fits. */
const armed = (side: Side): Frontier => {
  const w = rich(side);
  put(w, 'small', -8, 5);
  run(w, 6);
  const small = BUILDINGS[kindFor(side, 'small')].makes!;
  while (make(w, ME, small) === null) { /* until it is full */ }
  run(w, 40);
  return w;
};

describe('Frontier', () => {
  it('starts with neighbours and free land, and a claim puts your heart on it once', () => {
    const w = createFrontier(1);
    expect(w.bases.length).toBe(4);
    expect(freeLands(w).length).toBe(3);
    expect(claim(w, 'hive', w.bases[0].land)).toBeNull();
    expect(claim(w, 'hive', 0)).not.toBeNull();
    expect(claim(w, 'human', 2)).toBeNull();
    expect(heartOf(w, ME)!.kind).toBe('mother');
    expect(hero(w)).toBeTruthy();
  });

  it('places on the plot only, with room and salvage, and says why not', () => {
    const w = rich('human', 100), l = landOf(w, ME);
    expect(place(w, ME, 'maw', l.x + 8, l.y)).toBe('kind');
    expect(place(w, ME, 'crane', l.x, l.y)).toBe('room');
    expect(canPlace(w, ME, 'crane', l.x + 40, l.y)).toBe('outside');
    const b = put(w, 'mine', 9, -8);
    expect(w.bases.at(-1)!.salvage).toBeLessThan(35);
    expect(place(w, ME, 'crane', l.x - 8, l.y)).toBe('poor');
    expect(b.x % 2).toBe(0); // on the grid
  });

  it('trains units to the army limit, giants only after wins', () => {
    for (const side of SIDES) {
      const w = armed(side), a = army(w, ME);
      expect(a.used).withContext(side).toBe(BALANCE.army);
      expect(make(w, ME, TITAN[side])).toBe('wins');
      expect(make(w, ME, UNITS.rifle.side === side ? 'runner' : 'rifle')).toBe('kind');
    }
  });

  it('a first army beats the weakest neighbour, for every side, and gets loot and three cards', () => {
    for (const side of SIDES) {
      const w = armed(side), had = w.bases.find(b => b.id === ME)!.salvage;
      expect(raid(w, 'b1')).toBeNull();
      run(w, 90, () => { if (w.draft) w.events = []; });
      expect(w.wins).withContext(side).toBe(1);
      expect(w.bases.find(b => b.id === ME)!.salvage).toBeGreaterThan(had);
      expect(w.draft!.length).toBe(3);
      expect(raid(w, 'b1')).toBe('shield');
      expect(pick(w, w.draft![0])).toBeTrue();
      expect(w.draft).toBeNull();
    }
  });

  it('nobody raids alone: a raid needs at least one fighter', () => {
    const w = armed('human');
    w.units = w.units.filter(u => u.owner !== ME || u.kind === 'hero');
    expect(raid(w, 'b1')).toBe('noArmy');
    expect(w.raids).toEqual([]);
  });

  it('a first army does not beat the strongest neighbour', () => {
    const w = armed('human');
    raid(w, 'b4');
    run(w, 90);
    expect(w.wins).toBe(0);
    expect(w.raids.length).toBe(0);
  });

  it('a lost raid on you costs a fifth at most, breaks nothing for good, and earns you peace', () => {
    const w = rich('machine', 1000);
    put(w, 'mine', 9, -8);
    w.wins = 6;
    w.nextRaidAt = w.time + BALANCE.raidWarning;
    let robbed = 0, warned = false;
    run(w, 150, () => { for (const e of w.events) { if (e.type === 'robbed') robbed = e.loss; if (e.type === 'warning') warned = true; } w.events = []; });
    expect(warned).toBeTrue();
    expect(robbed).toBeGreaterThan(0);
    expect(robbed).toBeLessThan(0.21 * 1300);
    expect(w.buildings.filter(b => b.owner === ME).every(b => b.hp > 0)).toBeTrue();
    expect(w.bases.at(-1)!.shieldUntil).toBeGreaterThan(w.time);
  });

  it('nobody raids you before your first win', () => {
    const w = rich('hive');
    run(w, BALANCE.raidEvery + 60);
    expect(w.raids.length).toBe(0);
  });

  it('every mutation, full, keeps bodies and salvage sane', () => {
    for (const side of SIDES) {
      const w = armed(side), all: Mutations = {};
      for (const m of MUTATIONS) all[m] = 3;
      w.bases.find(b => b.id === ME)!.mutations = all;
      expect(combosOf(all).length).toBe(Object.keys(COMBOS).length);
      raid(w, 'b3');
      let most = 0;
      run(w, 60, () => { most = Math.max(most, w.units.filter(u => u.owner === ME).length); w.events = []; });
      expect(most).toBeLessThanOrEqual(BALANCE.bodies + 1);
      expect(w.units.every(u => Number.isFinite(u.x + u.y + u.hp))).toBeTrue();
      expect(w.bases.every(b => b.salvage >= 0)).toBeTrue();
    }
  });

  it('you turn into your giant and back', () => {
    const w = rich('hive');
    expect(transform(w)).toBeFalse();
    w.formReadyAt = 0;
    expect(transform(w)).toBeTrue();
    expect(hero(w)!.max).toBe(UNITS.behemoth.hp);
    run(w, BALANCE.formTime + 1);
    expect(hero(w)!.max).toBeLessThan(500);
    expect(transform(w)).toBeFalse();
  });

  it('upgrades and takes down', () => {
    const w = rich('human'), b = put(w, 'gun', -1, 11);
    expect(upgrade(w, b.id)).toBe('busy');
    run(w, 5);
    expect(upgrade(w, b.id)).toBeNull();
    expect(b.max).toBeGreaterThan(BUILDINGS.turret.hp);
    expect(recycle(w, heartOf(w, ME)!.id)).toBeFalse();
    expect(recycle(w, b.id)).toBeTrue();
    expect(w.buildings.includes(b)).toBeFalse();
  });

  it('saves and loads, and refuses what it cannot read', () => {
    const w = armed('machine');
    order(w, 'follow');
    const back = load(JSON.parse(JSON.stringify(save(w, 1000))))!;
    expect(back.w.units.length).toBe(w.units.length);
    run(back.w, 5);
    expect(load(null)).toBeNull();
    expect(load({ v: 99 })).toBeNull();
    expect(load({ v: 1, at: 5, w: { time: 1, bases: [{ side: 'cats' }] } })).toBeNull();
  });

  it('a walk to Haven keeps the fight as it was, and raiders who set out meanwhile are announced first', () => {
    const w = armed('human');
    w.wins = 1;
    w.nextRaidAt = w.time + 60;
    const units = w.units.length;
    expect(away(w, 240)).toBeNull();
    expect(w.units.length).toBe(units);
    w.events = [];
    run(w, 1);
    expect(w.events.some(e => e.type === 'warning')).toBeTrue();
    expect(w.raids.length).toBe(0);
    run(w, BALANCE.raidWarning);
    expect(w.raids.length).toBe(1);
  });

  it('a night away: mines give eight hours at most, and guards face one raid', () => {
    const w = armed('human');
    put(w, 'mine', 9, -8);
    run(w, 4);
    w.wins = 1;
    const r = away(w, 3 * 86400)!;
    expect(r.mined).toBe(BALANCE.awayPerHour * BALANCE.awayHours);
    expect(r.raid?.held).toBeTrue();
    run(w, 1);
    expect(hero(w)).toBeTruthy();
    expect(w.raids.length).toBe(0);
  });

  it('a player with nothing left still earns, and a hero home alone is never stuck', () => {
    const w = rich('hive', 0);
    run(w, 130);
    expect(w.bases.find(b => b.id === ME)!.salvage).toBeGreaterThan(BUILDINGS.maw.cost);
  });

  it('beating the neighbour who is raiding you mends your base, and others still come later', () => {
    const w = armed('human'), heart = heartOf(w, 'b1')!;
    w.raids.push({ by: 'b1', on: ME, at: w.time });
    w.nextRaidAt = Infinity;
    w.buildings.find(b => b.owner === ME && BUILDINGS[b.kind].job === 'small')!.hp = 0;
    heart.hp = 1;
    raid(w, 'b1');
    run(w, 60, () => { if (w.draft) pick(w, w.draft[0]); });
    expect(w.wins).toBe(1);
    expect(Number.isFinite(w.nextRaidAt)).toBeTrue();
    expect(w.buildings.every(b => b.owner !== ME || b.hp > 0)).toBeTrue();
  });

  it('falling as a giant does not hand out the next one, and being away as one gives your own body back', () => {
    for (const how of ['fall', 'away']) {
      const w = rich('machine');
      w.formReadyAt = 0;
      expect(transform(w)).toBeTrue();
      if (how === 'fall') { hero(w)!.hp = 1; hero(w)!.burnUntil = w.time + 5; hero(w)!.burn = 99; run(w, 8); } else away(w, 600);
      expect(hero(w)!.max).withContext(how).toBe(UNITS.hero.hp);
      if (how === 'fall') expect(transform(w)).toBeFalse();
    }
  });

  it('a unit you paid for always comes, even on a field full of copies', () => {
    const w = rich('hive');
    w.bases.at(-1)!.mutations = { twins: 3 };
    const h = heartOf(w, ME)!;
    h.level = 3;
    put(w, 'small', -8, 5);
    run(w, 6);
    while (make(w, ME, 'runner') === null) { /* until it is full */ }
    run(w, 60);
    expect(army(w, ME).used).toBe(army(w, ME).room);
    expect(w.units.filter(u => u.owner === ME).length).toBeLessThanOrEqual(BALANCE.bodies + 1);
  });

  it('your level in the war makes you a little stronger, never the giant, and never more than a quarter', () => {
    expect([1, 6, 26, 40, 9999, 0, NaN].map(heroGain)).toEqual([1, 1.05, 1.25, 1.25, 1.25, 1, 1]);
    const w = rich('machine');
    grown(w, 40);
    expect(hero(w)!.max).toBe(UNITS.hero.hp * 1.25);
    expect(hero(w)!.hp).toBe(hero(w)!.max);
    hero(w)!.hp = 1; hero(w)!.burnUntil = w.time + 5; hero(w)!.burn = 99;
    run(w, 8);
    expect(hero(w)!.max).withContext('back on your feet').toBe(UNITS.hero.hp * 1.25);
    w.formReadyAt = 0;
    transform(w);
    expect(hero(w)!.max).toBe(UNITS.colossus.hp);
    grown(w, 1);
    expect(hero(w)!.max).withContext('told while a giant').toBe(UNITS.colossus.hp);
    run(w, BALANCE.formTime + 1);
    expect(hero(w)!.max).toBe(UNITS.hero.hp);
    expect(load(JSON.parse(JSON.stringify(save(w, 0))))).not.toBeNull();
  });
});

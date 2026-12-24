/** Zombies vs Humans: the round from the count to the next night, who turns, what comes, and who takes whose place. */
import { applyBagOp } from './bag';
import { applyOpeningState, openingState } from './houses';
import { sanitizeBagOp } from './protocol';
import { SOLDIER_HP, TILE } from './rules';
import { DEAD, howl, humansOf, isHuman, maul, SIEGE, siegeStart, siegeView, takeSeat, waveOf } from './siege';
import { addSoldier, createWorld, drainEvents, step, type Soldier, type WarEvent, type World, type Zombie } from './world';
import { clockAt, NIGHT_S } from './zombies';

const NOON = 1_782_300_000;
/** You among bots that stand still, so every test decides what happens. */
function round(bots = 5): { w: World; me: Soldier } {
  const w = createWorld(7, bots, siegeStart(NOON), 'siege');
  return { w, me: addSoldier(w, 'me', 'You', false) };
}
/** Straight to the night, with the first zombie chosen by the dice of the sim. */
function dusk(w: World): Soldier[] {
  w.time = w.siege!.until;
  step(w, 1 / 60);
  return [...w.soldiers.values()].filter(s => s.risen);
}
const news = (w: World) => drainEvents(w).filter((e): e is Extract<WarEvent, { type: 'siege' }> => e.type === 'siege').map(e => e.what);

describe('Zombies vs Humans', () => {
  it('starts with everybody human, inside the fence, just before a night', () => {
    const { w } = round();
    expect(humansOf(w).length).toBe(6);
    expect(clockAt(w.time).night).toBeFalse();
    expect(clockAt(w.time + SIEGE.readyS + 1).night).toBeTrue();
    for (const s of w.soldiers.values()) {
      expect(s.x / TILE).toBeGreaterThan(SIEGE.x0); expect(s.x / TILE).toBeLessThan(SIEGE.x1);
      expect(s.y / TILE).toBeGreaterThan(SIEGE.y0); expect(s.y / TILE).toBeLessThan(SIEGE.y1);
    }
    step(w, 1 / 60);
    expect(w.zombies.length).toBe(0);
  });

  it('turns one bot at dusk, never a player who did not ask', () => {
    for (let k = 0; k < 6; k++) {
      const { w, me } = round();
      for (let i = 0; i < k * 5; i++) w.rand();
      const first = dusk(w);
      expect(first.length).toBe(1);
      expect(first[0].bot).toBeTrue();
      expect(first[0].hp).toBe(SIEGE.firstHp);
      expect(isHuman(me)).toBeTrue();
      expect(news(w)).toContain('first');
    }
  });

  it('turns whoever asked for it, and two in a big round', () => {
    const { w, me } = round(11);
    expect(applyBagOp(w, me, { op: 'siege', do: 'first', on: true })).toBeTrue();
    expect(siegeView(w, 'me')!.eager).toBeTrue();
    const first = dusk(w);
    expect(first.length).toBe(2);
    expect(first).toContain(me);
    expect(applyBagOp(w, me, { op: 'siege', do: 'first', on: false })).toBeFalse(); // too late
  });

  it('gives a human who dies to the dead, for good', () => {
    const { w } = round();
    dusk(w);
    const s = humansOf(w).find(h => h.bot)!;
    s.hp = 1; s.armour = 0;
    const z: Zombie = { id: 900, x: s.x + 10, y: s.y, hp: 50, maxHp: 50, heat: 1, targetId: null, biteAt: 0, wander: 0, noiseX: 0, noiseY: 0, noiseUntil: 0 };
    w.zombies.push(z);
    for (let i = 0; i < 60 * 4 && !s.risen; i++) { z.x = s.x + 12; z.y = s.y; step(w, 1 / 60); }
    expect(s.risen).toBeTruthy();
    expect(news(w)).toContain('turned');
    // Shot down, they are back as one of the dead.
    s.alive = false; s.respawnAt = w.time + 0.1;
    for (let i = 0; i < 60; i++) step(w, 1 / 60);
    expect(s.alive && !!s.risen).toBeTrue();
  });

  it('sends bigger waves with new kinds in them, fewer against fewer humans', () => {
    const { w } = round(), kinds = (n: number) => new Set(waveOf(n, 12, w.rand));
    expect([...kinds(1)]).toEqual(['walker']);
    expect(kinds(3).has('howler')).toBeTrue();
    expect(kinds(5).has('brute')).toBeTrue();
    expect(waveOf(4, 12, w.rand).length).toBeGreaterThan(waveOf(2, 12, w.rand).length);
    expect(waveOf(4, 2, w.rand).length).toBeLessThan(waveOf(4, 12, w.rand).length);
    dusk(w);
    w.time = w.siege!.waveAt;
    step(w, 1 / 60);
    expect(news(w)).toContain('wave');
    expect(w.siege!.queue.length + w.zombies.length).toBeGreaterThan(0);
  });

  it('has a crawler hold your legs, a brute throw you back and a howler rouse the others', () => {
    const { w, me } = round();
    const z = (kind: Zombie['kind'], x: number, y: number): Zombie => ({ id: 1, x, y, hp: 9, maxHp: 9, heat: 1, targetId: null, biteAt: 0, wander: 0, noiseX: 0, noiseY: 0, noiseUntil: 0, kind });
    maul(w, z('crawler', me.x, me.y), me);
    expect(me.slowUntil).toBeCloseTo(w.time + DEAD.grabS);
    const x = me.x;
    maul(w, z('brute', me.x - 10, me.y), me);
    expect(me.x).toBeGreaterThan(x);
    const other = z('walker', me.x, me.y);
    w.zombies.push(other);
    expect(howl(w, z('howler', me.x + 4 * TILE, me.y), me)).toBeTrue();
    expect(other.rageUntil).toBeGreaterThan(w.time);
    expect(drainEvents(w).some(e => e.type === 'howl')).toBeTrue();
  });

  it('is won by the humans at dawn, and by the dead when nobody is left', () => {
    const a = round().w;
    dusk(a);
    a.time = a.siege!.dusk + NIGHT_S;
    step(a, 1 / 60);
    expect(a.siege!.win).toBe('humans');
    expect(a.siege!.board!.length).toBe(6);
    const b = round().w;
    dusk(b);
    for (const s of humansOf(b)) s.alive = false;
    step(b, 1 / 60);
    expect(b.siege!.win).toBe('dead');
  });

  it('gives the last human away', () => {
    const { w, me } = round();
    dusk(w);
    for (const s of humansOf(w)) if (s !== me) { s.alive = false; s.respawnAt = Infinity; }
    step(w, 1 / 60);
    expect(news(w)).toContain('last');
    expect(siegeView(w, 'bot-0')!.last!.id).toBe('me');
  });

  it('begins the next night by itself: all human, the city as it was, the places filled', () => {
    const { w, me } = round();
    dusk(w);
    const door = [...w.map.openings!.values()].find(o => o.kind === 'door')!, was = w.siege!.doors.find(([i]) => i === door.i)![1];
    applyOpeningState(door, 2);
    me.zombieKills = 9;
    for (const s of humansOf(w)) s.alive = false;
    step(w, 1 / 60);
    const over = w.siege!, then = w.time;
    expect(over.phase).toBe('over');
    w.time = over.until;
    step(w, 1 / 60);
    expect(w.siege!.phase).toBe('ready');
    expect(w.siege!.round).toBe(2);
    expect(w.time).toBeGreaterThan(then);
    expect(w.soldiers.size).toBe(SIEGE.seats);
    expect(humansOf(w).length).toBe(SIEGE.seats);
    expect(me.hp).toBe(SOLDIER_HP);
    expect(openingState(door)).toBe(was);
    expect(clockAt(w.time + SIEGE.readyS + 1).night).toBeTrue();
  });

  it('lets somebody alone skip the result, but not while others read it', () => {
    const { w, me } = round();
    dusk(w);
    for (const s of humansOf(w)) s.alive = false;
    step(w, 1 / 60);
    const other = addSoldier(w, 'friend', 'Friend', false);
    expect(applyBagOp(w, me, { op: 'siege', do: 'again' })).toBeFalse();
    w.soldiers.delete(other.id);
    expect(applyBagOp(w, me, { op: 'siege', do: 'again' })).toBeTrue();
    step(w, 1 / 60);
    expect(w.siege!.round).toBe(2);
  });

  it('gives a player a bot’s place on its side, and none when every place is taken', () => {
    const w = createWorld(7, SIEGE.seats, siegeStart(NOON), 'siege');
    const join = (id: string) => takeSeat(w, () => addSoldier(w, id, id, false));
    expect(isHuman(join('a')!)).toBeTrue();
    expect(w.soldiers.size).toBe(SIEGE.seats);
    dusk(w);
    for (const s of [...w.soldiers.values()]) if (s.bot && isHuman(s)) w.soldiers.delete(s.id);
    expect(join('late')!.risen).toBeTruthy();
    while ([...w.soldiers.values()].some(s => s.bot) || w.soldiers.size < SIEGE.seats) join(`p${w.nextZombieId++}`);
    expect(join('late2')).toBeNull();
  });

  it('takes only what the mode offers from the wire', () => {
    expect(sanitizeBagOp({ op: 'siege', do: 'first', on: true, x: 1 })).toEqual({ op: 'siege', do: 'first', on: true });
    expect(sanitizeBagOp({ op: 'siege', do: 'again' })).toEqual({ op: 'siege', do: 'again' });
    expect(sanitizeBagOp({ op: 'siege', do: 'first', on: 1 })).toBeNull();
    expect(sanitizeBagOp({ op: 'siege', do: 'win' })).toBeNull();
    const war = createWorld(7, 0, NOON), me = addSoldier(war, 'me', 'You', false);
    expect(applyBagOp(war, me, { op: 'siege', do: 'first', on: true })).toBeFalse();
  });
});

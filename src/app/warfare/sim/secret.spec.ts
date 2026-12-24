/** The Lamplighter's secret, step by step, and the two small things beside it. */
import { anvilAt, ashOf, levelInHand } from './anvil';
import { SOLDIER_HP, TILE } from './rules';
import { hide, lanternHere, SECRET, type SecretNews, secretFall, secretShot, secretView } from './secret';
import { SIEGE, siegeStart } from './siege';
import { addSoldier, createWorld, drainEvents, step, type Soldier, type World, type Zombie } from './world';

function night(): { w: World; me: Soldier; news: () => SecretNews[] } {
  const w = createWorld(7, 5, siegeStart(1_782_300_000), 'siege');
  for (const s of w.soldiers.values()) s.brain = null;
  const me = addSoldier(w, 'me', 'You', false);
  w.time = w.siege!.until;
  step(w, 1 / 60);
  drainEvents(w);
  return { w, me, news: () => drainEvents(w).flatMap(e => (e.type === 'secret' ? [e.what] : [])) };
}
const secret = (w: World) => w.siege!.secret!;
function light(w: World, me: Soldier): void {
  for (const l of secret(w).lanterns) {
    me.x = l.x; me.y = l.y;
    me.input = { ...me.input, use: true }; step(w, 1 / 60);
    me.input = { ...me.input, use: false }; step(w, 1 / 60);
  }
}
const body = (w: World, at: { x: number; y: number }): Zombie => ({ id: w.nextZombieId++, ...at, hp: 0, maxHp: 1, heat: 1, targetId: null, biteAt: 0, wander: 0, noiseX: 0, noiseY: 0, noiseUntil: 0, kind: 'walker' });

describe('the Lamplighter\'s secret', () => {
  it('hides everything apart, reachable, and somewhere else another night', () => {
    const { w } = night(), a = hide(w), b = hide(w), all = [...a.lanterns, ...a.drummers, a.machine];
    expect(all.length).toBe(SECRET.lanterns + SECRET.drummers + 1);
    for (const s of all) {
      expect(Math.hypot(s.x - a.anvil.x, s.y - a.anvil.y)).toBeGreaterThan(3 * TILE);
      expect(all.filter(o => Math.hypot(o.x - s.x, o.y - s.y) < 3 * TILE).length).toBe(1);
    }
    expect(b.lanterns).not.toEqual(a.lanterns);
  });

  it('three lanterns wake the Anvil, the dead feed it, he comes, and his fall burns them all', () => {
    const { w, me, news } = night();
    light(w, me);
    expect(news()).toEqual(['lantern', 'lantern', 'lantern', 'awake']);
    expect(secret(w).stage).toBe(1);
    secretFall(w, body(w, { x: anvilAt(w)!.x + SECRET.feedReach * 1.2, y: anvilAt(w)!.y }), me);
    expect(secret(w).fed).toBe(0); // too far
    for (let k = secret(w).need; k > 0; k--) secretFall(w, body(w, anvilAt(w)!), me);
    expect(news()).toContain('called');
    w.time = secret(w).comesAt;
    step(w, 1 / 60);
    const boss = w.zombies.find(z => z.kind === 'lamplighter')!;
    expect(boss).toBeDefined();
    expect(secretView(w, me)!.boss).toBeDefined();
    me.hp = 20;
    secretFall(w, boss, me);
    expect(news()).toContain('laid');
    expect([w.zombies.length, me.hp, levelInHand(w, me)]).toEqual([0, SOLDIER_HP, 3]);
    expect(w.siege!.waveAt).toBeGreaterThan(w.time + SECRET.quietS - 1);
  });

  it('the dead cannot light a lantern, and a lit one is done', () => {
    const { w, me } = night(), l = secret(w).lanterns[0];
    me.x = l.x; me.y = l.y;
    expect(lanternHere(w, me)).not.toBeNull();
    me.risen = { until: Infinity, kills: 0 } as Soldier['risen'];
    expect(lanternHere(w, me)).toBeNull();
    me.risen = undefined;
    l.lit = true;
    expect(lanternHere(w, me)).toBeNull();
  });

  it('three drummers pay Ash once, and the machine gives in once', () => {
    const { w, me, news } = night(), before = w.loot.piles.length;
    const at = (o: { x: number; y: number }) => secretShot(w, me, o.x - 2 * TILE, o.y, 1, 0, 4 * TILE);
    for (let k = 0; k < 2; k++) secret(w).drummers.forEach(at);
    expect(news()).toEqual(['drummer', 'drummer', 'drummer', 'march']);
    expect(ashOf(w, 'me')).toBe(SECRET.march);
    for (let k = 0; k < SECRET.knocks + 3; k++) at(secret(w).machine);
    expect(news().filter(n => n === 'gave').length).toBe(1);
    expect(w.loot.piles.length).toBeGreaterThan(before);
  });

  it('tells a player only about what is near them', () => {
    const { w, me } = night(), l = secret(w).lanterns[0];
    me.x = SIEGE.x0 * TILE; me.y = SIEGE.y0 * TILE;
    const there = secretView(w, me)!.near.length;
    me.x = l.x; me.y = l.y;
    const near = secretView(w, me)!.near;
    expect(near.some(t => t[0] === 'lantern' && t[1] === l.x && t[2] === l.y)).toBeTrue();
    expect(near.length).toBeLessThan(SECRET.lanterns + SECRET.drummers + 1);
    expect(there).toBeLessThan(SECRET.lanterns + SECRET.drummers + 1);
  });
});

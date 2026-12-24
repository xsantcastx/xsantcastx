/** The Anvil: Ash for hurting the dead, a better gun for Ash, and nothing of it in the war. */
import { ANVIL, anvilAt, ashOf, forge, levelInHand, payAsh, roundAnvil } from './anvil';
import { applyBagState, bagState, handStats } from './bag';
import { circleFree } from './map';
import { SOLDIER_RADIUS, TILE } from './rules';
import { siegeStart } from './siege';
import { addSoldier, createWorld, step, type Soldier, type World, type Zombie } from './world';

function night(): { w: World; me: Soldier } {
  const w = createWorld(7, 0, siegeStart(1_782_300_000), 'siege');
  const me = addSoldier(w, 'me', 'You', false);
  addSoldier(w, 'other', 'Other', false);
  step(w, 1 / 60);
  return { w, me };
}
function atAnvil(w: World, s: Soldier): void { const a = anvilAt(w)!; s.x = a.x + 1.2 * TILE; s.y = a.y; }
function press(w: World, s: Soldier): void { s.input = { ...s.input, use: true }; step(w, 1 / 60); s.input = { ...s.input, use: false }; step(w, 1 / 60); }
/** One of the dead, `n` tiles to the right, standing still. */
const dead = (w: World, me: Soldier, n: number, hp = 1000): Zombie => {
  const z: Zombie = { id: w.nextZombieId++, x: me.x + n * TILE, y: me.y, hp, maxHp: hp, heat: 1, targetId: null, biteAt: 1e12, wander: 0, noiseX: 0, noiseY: 0, noiseUntil: 0, kind: 'walker' };
  w.zombies.push(z);
  return z;
};
/** Fire until the first of them is hit; how much each lost. */
function shoot(w: World, me: Soldier, zs: Zombie[]): number[] {
  const at = zs.map(z => ({ x: z.x, y: z.y }));
  for (let k = 0; k < 400 && zs[0].hp === zs[0].maxHp; k++) {
    zs.forEach((z, i) => Object.assign(z, at[i]));
    me.input = { ...me.input, aim: 0, fire: true };
    step(w, 1 / 60);
  }
  me.input = { ...me.input, fire: false };
  return zs.map(z => z.maxHp - z.hp);
}
/** Open street with room to the right for a shot. */
function range(w: World, me: Soldier): void {
  for (let k = 0; k < 40_000; k++) {
    const x = (36 + (k % 36)) * TILE, y = (60 + (Math.floor(k / 36) % 36)) * TILE;
    if ([0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5].every(d => circleFree(w.map, x + d * TILE, y, SOLDIER_RADIUS + 6)) && Math.hypot(anvilAt(w)!.x - x, anvilAt(w)!.y - y) > 8 * TILE) { me.x = x; me.y = y; return; }
  }
  throw new Error('no open street');
}

describe('the Black Anvil', () => {
  it('stands in the open, and is not there in the war', () => {
    const { w } = night(), a = anvilAt(w)!;
    expect(circleFree(w.map, a.x, a.y, TILE)).toBeTrue();
    expect(anvilAt(createWorld(7, 0, 1_782_300_000))).toBeNull();
  });

  it('takes the Ash and makes the gun in hand better, three times and no more', () => {
    const { w, me } = night(), before = handStats(w, me).magazine;
    atAnvil(w, me);
    press(w, me);
    expect(levelInHand(w, me)).toBe(0); // no Ash, no work
    payAsh(w, me, 10_000);
    for (const k of [1, 2, 3]) { press(w, me); expect(levelInHand(w, me) as number).toBe(k); }
    press(w, me);
    expect(ashOf(w, 'me')).toBe(10_000 - ANVIL.cost[0] - ANVIL.cost[1] - ANVIL.cost[2]);
    expect(handStats(w, me).magazine).toBe(Math.round(before * ANVIL.mag[3]));
    me.active = me.active ? 0 : 1;
    expect(levelInHand(w, me)).toBe(0); // the other gun is as it was
  });

  it('is out of reach across the street', () => {
    const { w, me } = night(), a = anvilAt(w)!;
    payAsh(w, me, 10_000);
    me.x = a.x + 4 * TILE; me.y = a.y;
    press(w, me);
    expect(levelInHand(w, me)).toBe(0);
  });

  it('pays for health shot off the dead, and hits harder and further through them once forged', () => {
    const { w, me } = night();
    range(w, me);
    const plain = shoot(w, me, [dead(w, me, 2.5), dead(w, me, 4)]);
    expect(plain[0]).toBeGreaterThan(0);
    expect(plain[1]).toBe(0);
    expect(ashOf(w, 'me')).toBe(Math.floor(plain[0] * ANVIL.perHp));
    w.zombies.length = 0;
    forge(w, me, 3);
    const forged = shoot(w, me, [dead(w, me, 2.5), dead(w, me, 4)]);
    expect(forged[0]).toBeGreaterThan(plain[0] * (ANVIL.dmg[3] - 0.7));
    expect(forged[1]).toBeGreaterThan(0);
  });

  it('nobody stands inside it', () => {
    const { w } = night(), a = anvilAt(w)!, o = { x: a.x + 3, y: a.y };
    roundAnvil(w, o);
    expect(Math.hypot(o.x - a.x, o.y - a.y)).toBeGreaterThan(ANVIL.radius);
  });

  it('reaches the owner of the gun over the wire', () => {
    const { w, me } = night();
    forge(w, me, 2);
    const there = night();
    // The browser knows the same guns by the numbers the server gave them.
    there.me.guns.forEach((g, i) => { const r = there.w.armory.guns.get(g.serial)!; there.w.armory.guns.set(me.guns[i].serial, r); g.serial = me.guns[i].serial; });
    applyBagState(there.w, there.me, bagState(w, me));
    expect(levelInHand(there.w, there.me)).toBe(2);
  });
});

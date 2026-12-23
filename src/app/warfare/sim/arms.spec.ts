import { blade, blinded, BUTT, inHand, smokeReach, STAGGER_S } from './arms';
import { applyBagOp, reserveAmmo } from './bag';
import { addToBag, equipped } from './inventory';
import { itemDef } from './items';
import { statsOf } from './ledger';
import { sizer } from './loot';
import { Tile } from './map';
import { accept, invite } from './party';
import { sanitizeInput } from './protocol';
import { HAVEN_RADIUS, MAP_PX, TILE } from './rules';
import { addSoldier, canSeeSoldier, createWorld, drainEvents, idleInput, type Soldier, step, visionFan, type WarEvent, type World, type Zombie } from './world';

const C = MAP_PX / 2;
/** An open street front with nobody on it; `me` stands outside Haven facing east. */
const front = () => {
  const w = createWorld(7, 0, 600);
  w.zombies.length = 0; w.spawnCheckAt = Infinity;
  w.map.tiles.fill(0); w.map.openings?.clear(); w.map.coverCells = undefined;
  const me = soldier(w, 'me', 0);
  return { w, me };
};
const soldier = (w: World, id: string, tiles: number): Soldier => {
  const s = addSoldier(w, id, id, false);
  s.x = C + HAVEN_RADIUS + (6 + tiles) * TILE; s.y = C; s.inSafe = false;
  return s;
};
const walker = (w: World, me: Soldier, tiles: number, hp = 60): Zombie => {
  const z: Zombie = { id: w.nextZombieId++, x: me.x + tiles * TILE, y: me.y, hp, maxHp: hp, heat: 1, targetId: null, biteAt: 0, wander: 0, noiseX: 0, noiseY: 0, noiseUntil: 0 };
  w.zombies.push(z);
  return z;
};
/** Run the front, keeping still and pressing nothing unless told; returns everything that happened. */
const run = (w: World, seconds: number, each?: () => void): WarEvent[] => {
  const out: WarEvent[] = [];
  for (let t = 0; t < seconds; t += 1 / 60) { each?.(); step(w, 1 / 60); out.push(...drainEvents(w)); }
  return out;
};
const toss = (w: World, s: Soldier, tiles: number) => { s.input = { ...idleInput(), toss: tiles * TILE }; step(w, 1 / 60); s.input = idleInput(); };
const hit = (w: World, s: Soldier) => { s.input = { ...idleInput(), strike: true }; step(w, 1 / 60); s.input = idleInput(); step(w, 1 / 60); };
const give = (w: World, s: Soldier, id: string) => {
  addToBag(s.inv, sizer(w), id, 1);
  const uid = [...s.inv.items.values()].find(i => i.id === id)!.uid;
  expect(applyBagOp(w, s, { op: 'equip', uid, slot: itemDef(id)!.slot as 'melee' | 'throwable' })).toBeTrue();
};

describe('Warfare: grenades', () => {
  it('tells the thrower what each body took, and whether armour took it', () => {
    const { w, me } = front();
    const plated = soldier(w, 'plated', 8), thin = soldier(w, 'thin', 9);
    plated.armour = 500; thin.armour = 5;
    walker(w, me, 7).biteAt = Infinity;
    toss(w, me, 8);
    const hits = run(w, 3).filter(e => e.type === 'hit');
    expect(hits).toContain(jasmine.objectContaining({ victim: 'plated', by: 'me', armour: 'soak' }));
    expect(hits).toContain(jasmine.objectContaining({ victim: 'thin', by: 'me', armour: 'broke' }));
    expect(hits.some(e => e.zombie && e.by === 'me' && (e.dmg ?? 0) > 0)).toBeTrue();
  });

  it('starts you with one frag in the throwing hand and refills it from the bag', () => {
    const { w, me } = front();
    expect(inHand(me)?.id).toBe('frag');
    addToBag(me.inv, sizer(w), 'molotov', 1);
    toss(w, me, 6);
    expect(inHand(me)?.id).toBe('molotov');
    expect(statsOf(w.ledger, 'me').throws).toBe(1);
  });

  it('goes off after its fuse, kills in the middle and hurts less at the edge', () => {
    const { w, me } = front();
    const near = soldier(w, 'near', 8), edge = soldier(w, 'edge', 11);
    toss(w, me, 8);
    expect(run(w, 1).some(e => e.type === 'burst')).toBeFalse();
    const seen = run(w, 2);
    expect(seen.filter(e => e.type === 'burst').length).toBe(1);
    expect(near.alive).toBeFalse();
    expect(edge.alive).toBeTrue();
    expect(edge.hp).toBeLessThan(70);
    expect(edge.hp).toBeGreaterThan(40);
    expect(me.hp).toBe(100);
    expect(seen).toContain(jasmine.objectContaining({ type: 'kill', killer: 'me', victim: 'near', tool: 'frag' }));
  });

  it('counts as your kill and leaves the gun out of it', () => {
    const { w, me } = front();
    walker(w, me, 6); walker(w, me, 7);
    for (const z of w.zombies) z.biteAt = Infinity;
    toss(w, me, 3.5);
    run(w, 2.5);
    expect(w.zombies.length).toBe(0);
    expect(me.zombieKills).toBe(2);
    expect(statsOf(w.ledger, 'me').killsByTool).toEqual({ frag: 2 });
    expect(w.armory.guns.get(me.guns[0].serial)!.kp).toBe(0);
    expect(me.skins ?? {}).toEqual({});
  });

  it('is stopped by a wall, and the wall shields whoever is behind it', () => {
    const { w, me } = front();
    const foe = soldier(w, 'foe', 6), n = w.map.size;
    const tx = Math.floor(me.x / TILE) + 4, ty = Math.floor(me.y / TILE);
    for (let dy = -8; dy <= 8; dy++) w.map.tiles[(ty + dy) * n + tx] = Tile.Wall;
    toss(w, me, 6);
    const lands = w.arms.live[0];
    expect(lands.x).toBeLessThan(tx * TILE);
    run(w, 2.5);
    expect(foe.hp).toBe(100);
  });

  it('reaches someone crouched behind a crate, which bullets do not', () => {
    const { w, me } = front();
    const foe = soldier(w, 'foe', 6), n = w.map.size;
    foe.stance = 'prone';
    w.map.tiles[Math.floor(me.y / TILE) * n + Math.floor(foe.x / TILE) - 1] = Tile.Crate;
    toss(w, me, 7);
    run(w, 2.5);
    expect(foe.alive).toBeFalse();
  });

  it('hurts you if you stand on it, and nobody is paid for that', () => {
    const { w, me } = front();
    toss(w, me, 1);
    const seen = run(w, 2.4);
    expect(me.alive).toBeFalse();
    expect(me.risen).toBeFalsy();
    expect(seen.some(e => e.type === 'kill')).toBeFalse();
    expect(seen).toContain(jasmine.objectContaining({ type: 'death', victim: 'me', by: 'me' }));
  });

  it('leaves no Scrap behind when you do, or dying would print it', () => {
    const { w, me } = front();
    toss(w, me, 1);
    run(w, 2.4);
    expect(w.loot.piles.flatMap(p => p.items).some(i => i.id === 'scrap')).toBeFalse();
  });

  it('hurts no soldier once whoever threw it is safe inside', () => {
    const { w, me } = front();
    const foe = soldier(w, 'foe', 8);
    toss(w, me, 8);
    me.x = C; me.y = C; me.inSafe = true;
    run(w, 2.5);
    expect(foe.hp).toBe(100);
  });

  it('waits for the hands: pressed in the middle of a burst, it still leaves where it was aimed', () => {
    const { w, me } = front();
    me.nextShotAt = w.time + 1;
    toss(w, me, 6);
    me.input = { ...idleInput(), aim: 2 };
    const t = run(w, 1.2).find(e => e.type === 'throw') as Extract<WarEvent, { type: 'throw' }>;
    expect(t.y).toBeCloseTo(me.y, 0);
    expect(t.x).toBeGreaterThan(me.x);
  });

  it('spares your party, as bullets do', () => {
    const { w, me } = front();
    const mate = soldier(w, 'mate', 8);
    invite(w, 'me', 'mate'); accept(w, 'mate');
    toss(w, me, 8);
    run(w, 2.5);
    expect(mate.hp).toBe(100);
  });

  it('cannot be thrown in a safe zone', () => {
    const { w, me } = front();
    me.x = C; me.y = C; me.inSafe = true;
    toss(w, me, 6);
    expect(w.arms.live.length).toBe(0);
    expect(inHand(me)?.qty).toBe(1);
  });

  it('burns whoever stays in a fire, then goes out', () => {
    const { w, me } = front();
    give(w, me, 'molotov');
    const foe = soldier(w, 'foe', 7);
    toss(w, me, 7);
    run(w, 2.7);
    expect(foe.hp).toBeLessThan(65);
    expect(foe.alive).toBeTrue();
    foe.x += 6 * TILE;
    const left = foe.hp;
    run(w, 7);
    expect(foe.hp).toBe(left);
    expect(w.arms.live.length).toBe(0);
  });

  it('draws the dead to a noise lure and away from you', () => {
    const { w, me } = front();
    give(w, me, 'noise_lure');
    const z = walker(w, me, 9);
    z.y += 12 * TILE;
    toss(w, me, 9);
    run(w, 6);
    expect(Math.abs(z.y - me.y)).toBeLessThan(10 * TILE);
    expect(z.noiseX).toBeCloseTo(me.x + 9 * TILE, 0);
  });

  it('makes bots run from a frag at their feet', () => {
    const { w, me } = front();
    const bot = addSoldier(w, 'bot-9', 'Bot', true);
    Object.assign(bot, { x: me.x + 7 * TILE, y: me.y, inSafe: false });
    toss(w, me, 7);
    run(w, 2.6);
    expect(bot.alive).toBeTrue();
    expect(Math.hypot(bot.x - me.x - 7 * TILE, bot.y - me.y)).toBeGreaterThan(2.5 * TILE);
  });
});

describe('Warfare: melee', () => {
  it('hits with the rifle butt when you carry no blade, and a knife kills a Walker in two', () => {
    const { w, me } = front();
    const z = walker(w, me, 1.2);
    hit(w, me);
    expect(z.hp).toBe(60 - BUTT.damage);
    expect(z.biteAt).toBeGreaterThan(w.time + STAGGER_S - 0.1);
    run(w, 1);
    give(w, me, 'knife');
    expect(blade(me)?.id).toBe('knife');
    hit(w, me);
    expect(w.zombies.length).toBe(0);
    expect(statsOf(w.ledger, 'me').killsByTool).toEqual({ knife: 1 });
  });

  it('only reaches what is in front of you and close', () => {
    const { w, me } = front();
    const behind = walker(w, me, -1.3), far = walker(w, me, 4);
    hit(w, me);
    expect(behind.hp).toBe(60);
    expect(far.hp).toBe(60);
  });

  it('sweeps three with the fire axe', () => {
    const { w, me } = front();
    give(w, me, 'fire_axe');
    for (const dy of [-18, 0, 18, 40]) walker(w, me, 1.1, 200).y += dy;
    hit(w, me);
    expect(w.zombies.filter(z => z.hp < 200).length).toBe(3);
  });

  it('spends no rounds and cannot be used while the last swing is still going', () => {
    const { w, me } = front();
    const z = walker(w, me, 1.2, 500), ammo = me.guns[0].ammo, spare = reserveAmmo(me);
    hit(w, me); hit(w, me); hit(w, me);
    expect(z.hp).toBe(500 - BUTT.damage);
    me.input = { ...idleInput(), fire: true };
    step(w, 1 / 60);
    expect(me.guns[0].ammo).toBe(ammo);
    expect(reserveAmmo(me)).toBe(spare);
  });

  it('goes on an empty belt by itself when you pick one up', () => {
    const { w, me } = front();
    w.loot.piles.push({ id: 1, x: me.x, y: me.y, items: [{ uid: w.loot.uids.n++, id: 'machete', qty: 1 }], until: Infinity });
    expect(applyBagOp(w, me, { op: 'take', pile: 1 })).toBeTrue();
    expect(equipped(me.inv, 'melee')?.id).toBe('machete');
  });
});

describe('Warfare: the throw and hit keys on the wire', () => {
  it('clamps nonsense', () => {
    const base = { seq: 1, mx: 0, my: 0, aim: 0 };
    expect(sanitizeInput({ ...base, toss: 1e9 })!.toss).toBe(2000);
    expect(sanitizeInput({ ...base, toss: -5 })!.toss).toBe(0);
    expect(sanitizeInput({ ...base, toss: 'x', strike: 'yes' })).toEqual(jasmine.objectContaining({ toss: 0, strike: false }));
  });
});

describe('Warfare: smoke and flash', () => {
  it('smoke shuts the view across it for soldiers, bots and the dead, then blows away', () => {
    const { w, me } = front();
    const foe = soldier(w, 'foe', 10), z = walker(w, me, 9);
    w.soldiers.get('foe')!.input = idleInput();
    expect(canSeeSoldier(w, me, foe)).toBeTrue();
    give(w, me, 'smoke');
    toss(w, me, 5);
    run(w, 2);
    expect(canSeeSoldier(w, me, foe)).toBeFalse();
    expect(visionFan(w, me)[48].x - me.x).toBeLessThan(8.2 * TILE);
    expect(z.targetId).not.toBe('me');
    run(w, 11);
    foe.x = me.x + 10 * TILE; foe.y = me.y;
    expect(canSeeSoldier(w, me, foe)).toBeTrue();
  });

  it('inside smoke you still make out who stands beside you', () => {
    const { w, me } = front();
    const foe = soldier(w, 'foe', 1);
    give(w, me, 'smoke'); toss(w, me, 1);
    run(w, 2);
    expect(canSeeSoldier(w, me, foe)).toBeTrue();
    foe.x = me.x + 2.5 * TILE;
    expect(canSeeSoldier(w, me, foe)).toBeFalse();
  });

  it('two thin edges of smoke add up', () => {
    const { w, me } = front();
    const cloud = (tiles: number, up: number) => w.arms.live.push({ id: w.arms.nextId++, item: 'smoke', by: 'x', x0: 0, y0: 0, x: me.x + tiles * TILE, y: me.y + up * TILE, at: w.time - 3, land: w.time - 3, ends: w.time + 9, next: Infinity });
    cloud(5, 2.95);
    const one = smokeReach(w, me.x, me.y, 1, 0, 14 * TILE);
    cloud(9, 2.95);
    expect(one).toBe(14 * TILE);
    expect(smokeReach(w, me.x, me.y, 1, 0, 14 * TILE)).toBeLessThan(10 * TILE);
  });

  it('a flash blinds who looks at it longer than who turned away, spares the party, and dazes the dead', () => {
    const { w, me } = front();
    const looks = soldier(w, 'looks', 10), away = soldier(w, 'away', 10), mate = soldier(w, 'mate', 9);
    looks.input = { ...idleInput(), aim: Math.PI }; away.y += TILE * 2; mate.input = { ...idleInput(), aim: Math.PI };
    invite(w, 'me', 'mate'); accept(w, 'mate');
    const z = walker(w, me, 4);
    give(w, me, 'flashbang');
    toss(w, me, 7);
    me.input = { ...idleInput(), aim: Math.PI };
    const news = run(w, 1.75);
    const left = (s: Soldier) => (s.blindUntil ?? 0) - w.time;
    expect(news.filter(e => e.type === 'blinded').length).toBe(3);
    expect(left(looks)).toBeGreaterThan(1.5);
    expect(left(away)).toBeLessThan(left(looks) / 2);
    expect(blinded(w, mate)).toBeFalse();
    expect(canSeeSoldier(w, looks, me)).toBeFalse();
    const x = z.x; run(w, 1); expect(z.x).toBe(x);
    expect(w.ledger.pending.some(r => r.kind === 'blinded' && r.actor === 'looks' && r.target === 'me')).toBeTrue();
    run(w, 3);
    expect(blinded(w, looks)).toBeFalse();
  });

  it('a wall or a smoke keeps the flash out of your eyes', () => {
    const { w, me } = front();
    const foe = soldier(w, 'foe', 10);
    foe.input = { ...idleInput(), aim: Math.PI };
    w.arms.live.push({ id: 99, item: 'smoke', by: 'x', x0: 0, y0: 0, x: me.x + 8 * TILE, y: me.y, at: w.time, land: w.time, ends: w.time + 12, next: Infinity });
    give(w, me, 'flashbang'); toss(w, me, 5);
    run(w, 2.2);
    expect(blinded(w, foe)).toBeFalse();
  });
});

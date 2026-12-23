import { buildAshfall, circleFree, Tile, tileAt } from './map';
import { activeOutpost, AWARENESS, HAVEN_RADIUS, MAP_PX, OUTPOST_ROTATE_S, OUTPOSTS, TILE, WEAPONS } from './rules';
import { drainLedger, statsOf } from './ledger';
import { addSoldier, canSee, canSeeSoldier, createWorld, drainEvents, inSafeZone, step, type SoldierInput, type World } from './world';

const input = (over: Partial<SoldierInput> = {}): SoldierInput => ({ mx: 0, my: 0, aim: 0, fire: false, reload: false, swap: null, ...over });

describe('Warfare sim', () => {
  it('builds the same Ashfall from the same seed, with open paving at Haven and every Outpost', () => {
    const a = buildAshfall(42), b = buildAshfall(42);
    expect(a.tiles).toEqual(b.tiles);
    const c = Math.floor(MAP_PX / 2 / TILE);
    expect(tileAt(a, c, c)).toBe(Tile.Plaza);
    for (const o of OUTPOSTS) expect(tileAt(a, Math.floor(o.x / TILE), Math.floor(o.y / TILE))).toBe(Tile.Plaza);
    expect(tileAt(a, 0, 0)).toBe(Tile.Wall);
  });

  it('spawns you in Haven, where you cannot fire', () => {
    const w = createWorld(1, 0);
    const me = addSoldier(w, 'me', 'Tester', false);
    expect(me.inSafe).toBeTrue();
    me.input = input({ fire: true });
    for (let i = 0; i < 30; i++) step(w, 1 / 60);
    expect(me.guns[0].ammo).toBe(WEAPONS.ridgeback.magazine);
  });

  it('a rifle burst outside the safe zones kills a Walker and counts it', () => {
    const w = createWorld(1, 0);
    const me = addSoldier(w, 'me', 'Tester', false);
    // A clear spot on a street, east of Haven.
    let x = MAP_PX / 2 + HAVEN_RADIUS + 3 * TILE, y = MAP_PX / 2;
    while (!circleFree(w.map, x, y, 12) || !circleFree(w.map, x + 80, y, 12)) y += TILE;
    me.x = x; me.y = y; me.inSafe = false;
    w.zombies.length = 0;
    w.zombies.push({ id: 1, x: x + 80, y, hp: 40, maxHp: 40, heat: 2, targetId: null, biteAt: 0, wander: 0, noiseX: 0, noiseY: 0, noiseUntil: 0 });
    me.input = input({ fire: true, aim: 0 });
    for (let i = 0; i < 60 && me.zombieKills === 0; i++) step(w, 1 / 60);
    expect(me.zombieKills).toBe(1);
    expect(drainEvents(w).some(e => e.type === 'zombieKill')).toBeTrue();
    // Only a fight between soldiers shuts Haven: you may run home from the dead.
    expect(me.combatUntil).toBeLessThanOrEqual(w.time);
    // The ledger kept every shot, hit and the kill, with the gun, and the totals agree with the rows.
    const st = statsOf(w.ledger, 'me');
    const rows = drainLedger(w.ledger).filter(r => r.actor === 'me');
    expect(rows.filter(r => r.kind === 'shot').length).toBe(st.shots);
    expect(st.shots).toBeGreaterThanOrEqual(st.hits);
    expect(st.hitsOnZombies).toBe(st.hits);
    expect(st.damageDealt).toBe(st.hits * WEAPONS.ridgeback.damage);
    expect(st.zombieKills).toBe(1);
    expect(st.byWeapon.ridgeback?.zombieKills).toBe(1);
    const kill = rows.find(r => r.kind === 'zombieKill')!;
    expect(kill.target).toBe('z:1');
    expect(kill.weapon).toBe('ridgeback');
    expect(rows.map(r => r.seq)).toEqual([...rows.map(r => r.seq)].sort((a, b) => a - b));
  });

  it('shuts Haven to both soldiers for a while after a hit', () => {
    const w = createWorld(1, 0);
    const me = addSoldier(w, 'me', 'Tester', false), foe = addSoldier(w, 'foe', 'Other', false);
    let x = MAP_PX / 2 + HAVEN_RADIUS + 3 * TILE, y = MAP_PX / 2;
    while (!circleFree(w.map, x, y, 12) || !circleFree(w.map, x + 80, y, 12)) y += TILE;
    Object.assign(me, { x, y, inSafe: false });
    Object.assign(foe, { x: x + 80, y, inSafe: false });
    w.zombies.length = 0;
    me.input = input({ fire: true, aim: 0 });
    for (let i = 0; i < 60 && foe.hp === 100; i++) step(w, 1 / 60);
    expect(foe.hp).toBeLessThan(100);
    expect(me.combatUntil).toBeGreaterThan(w.time);
    expect(foe.combatUntil).toBeGreaterThan(w.time);
  });

  it('keeps exactly one Outpost safe at a time and rotates it on the hour', () => {
    const t = 10 * OUTPOST_ROTATE_S + 5;
    const now = activeOutpost(t).index;
    const next = activeOutpost(t + OUTPOST_ROTATE_S).index;
    expect(next).not.toBe(now);
    const safe = OUTPOSTS.filter(o => inSafeZone(o.x, o.y, t));
    expect(safe.length).toBe(1);
    expect(inSafeZone(MAP_PX / 2, MAP_PX / 2, t)).toBeTrue();
  });

  it('sees only the cone you face, plus a small circle round you, and never through walls', () => {
    const w = createWorld(1, 0);
    const me = addSoldier(w, 'me', 'Tester', false);
    const c = MAP_PX / 2;
    me.x = c; me.y = c; me.aim = 0; // facing +x, in the open Haven square
    me.inSafe = false;              // (inside a safe zone the cone is off; this checks the cone itself)
    expect(canSee(w, me, c + 5 * TILE, c)).toBeTrue();            // ahead
    expect(canSee(w, me, c - 5 * TILE, c)).toBeFalse();           // behind
    expect(canSee(w, me, c - AWARENESS / 2, c)).toBeTrue();       // right at your back
    expect(canSee(w, me, c, c + 5 * TILE)).toBeFalse();           // 90° to the side
    // A wall between you and the point blocks it.
    const map = w.map;
    let tx = Math.floor(c / TILE) + 9;
    while (map.tiles[Math.floor(c / TILE) * map.size + tx] !== Tile.Wall && tx < map.size - 1) tx++;
    if (tx < map.size - 2) expect(canSee(w, me, (tx + 1.5) * TILE, c)).toBeFalse();
  });

  // A clear street (rows 19–21, columns 18–44) with one crate at column 30, far from every safe zone.
  const crateStreet = (w: World) => {
    for (let y = 19; y <= 21; y++) for (let x = 18; x <= 44; x++) w.map.tiles[y * w.map.size + x] = Tile.Ground;
    w.map.tiles[20 * w.map.size + 30] = Tile.Crate;
    w.zombies.length = 0;
  };
  const at = (tx: number) => ({ x: (tx + 0.5) * TILE, y: 20.5 * TILE });

  it('crates are low cover: standing you see over them, crouched or prone behind one you are hidden', () => {
    const w = createWorld(1, 0, 600); // broad daylight: at night bare eyes reach less far (NIGHT_KIT)
    crateStreet(w);
    const me = addSoldier(w, 'me', 'Tester', false);
    const foe = addSoldier(w, 'foe', 'Foe', false);
    Object.assign(me, at(19), { aim: 0, inSafe: false });
    Object.assign(foe, at(31), { inSafe: false });
    expect(canSeeSoldier(w, me, foe)).toBeTrue();
    foe.stance = 'crouch';
    expect(canSeeSoldier(w, me, foe)).toBeFalse();
    foe.stance = 'prone';
    expect(canSeeSoldier(w, me, foe)).toBeFalse();
    // Crouched right behind the crate yourself, you can't see over it either: stand up to look.
    foe.stance = 'stand';
    Object.assign(me, at(29), { stance: 'crouch' });
    Object.assign(foe, at(42));
    expect(canSeeSoldier(w, me, foe)).toBeFalse();
    me.stance = 'stand';
    expect(canSeeSoldier(w, me, foe)).toBeTrue();
  });

  it('shots fly over a crate at a standing target and stop in it when the target is crouched behind it', () => {
    const w = createWorld(1, 0);
    crateStreet(w);
    const me = addSoldier(w, 'me', 'Tester', false);
    const foe = addSoldier(w, 'foe', 'Foe', false);
    Object.assign(me, at(19), { inSafe: false });
    Object.assign(foe, at(31), { inSafe: false, stance: 'crouch', shieldUntil: 0 });
    foe.input = input({ stance: 'crouch' });
    me.input = input({ fire: true, aim: 0 });
    for (let i = 0; i < 30; i++) step(w, 1 / 60);
    expect(foe.hp).toBe(100);
    foe.input = input({ stance: 'stand' });
    for (let i = 0; i < 30; i++) step(w, 1 / 60);
    expect(foe.hp).toBeLessThan(100);
  });

  it('crouching and prone are slower, and inside Haven you see the whole zone, cone or not', () => {
    const w = createWorld(1, 0);
    const me = addSoldier(w, 'me', 'Tester', false);
    const c = MAP_PX / 2;
    me.x = c; me.y = c; me.aim = 0;
    expect(canSee(w, me, c - HAVEN_RADIUS + TILE, c)).toBeTrue();       // behind you, but inside Haven
    expect(canSee(w, me, c - HAVEN_RADIUS - 4 * TILE, c)).toBeFalse();  // behind you, outside it
    const run = (stance: 'stand' | 'crouch' | 'prone') => {
      me.x = c; me.y = c; me.input = input({ mx: 1, stance });
      for (let i = 0; i < 30; i++) step(w, 1 / 60);
      return me.x - c;
    };
    const stand = run('stand'), crouch = run('crouch'), prone = run('prone');
    expect(crouch).toBeLessThan(stand * 0.7);
    expect(prone).toBeLessThan(crouch);
    expect(me.stance).toBe('prone');
  });
});

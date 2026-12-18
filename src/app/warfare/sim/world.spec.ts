import { buildAshfall, circleFree, Tile, tileAt } from './map';
import { activeOutpost, AWARENESS, HAVEN_RADIUS, MAP_PX, OUTPOST_ROTATE_S, OUTPOSTS, TILE, WEAPONS } from './rules';
import { drainLedger, statsOf } from './ledger';
import { addSoldier, canSee, createWorld, drainEvents, inSafeZone, step, type SoldierInput } from './world';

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
    // Shooting tagged you: the Haven border now blocks you.
    expect(me.combatUntil).toBeGreaterThan(w.time);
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
});

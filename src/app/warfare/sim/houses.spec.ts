import { circleFree, Tile, tileAt } from './map';
import { BARRICADE_S, DOOR_HP, MAX_PLANKS, type Opening, PREFABS, turnRows } from './houses';
import { addSoldier, canSee, createWorld, drainEvents, lineOfSight, step, type World, type Zombie } from './world';
import { TILE, ZOMBIE_RADIUS } from './rules';
import { nearestOpening } from './openings';

const px = (w: World, i: number) => ({ x: ((i % w.map.size) + 0.5) * TILE, y: (Math.floor(i / w.map.size) + 0.5) * TILE });
const outerDoor = (w: World): Opening => [...w.map.openings!.values()].find(o => o.kind === 'door' && !o.inner)!;
const idle = { mx: 0, my: 0, aim: 0, fire: false, reload: false, swap: null };

describe('Warfare houses', () => {
  it('stamps houses into Ashfall with doors, windows and furniture, the same for every seed replay', () => {
    const a = createWorld(20261218, 0), b = createWorld(20261218, 0);
    expect(a.map.houses!.length).toBeGreaterThan(4);
    expect(Array.from(a.map.tiles)).toEqual(Array.from(b.map.tiles));
    const kinds = new Set(Array.from(a.map.tiles));
    for (const t of [Tile.Door, Tile.Window, Tile.Furniture]) expect(kinds.has(t)).toBeTrue();
    // Every house has a way in from outside.
    for (const h of a.map.houses!) expect(h.ways.length).toBeGreaterThan(0);
  });

  it('turns plans clockwise', () => {
    expect(turnRows(['ab', 'cd'], 1)).toEqual(['ca', 'db']);
    expect(turnRows(PREFABS['cottage'], 4)).toEqual([...PREFABS['cottage']]);
  });

  it('a shut door blocks walking and sight; open, it lets both through', () => {
    const w = createWorld(20261218, 0);
    const o = outerDoor(w);
    o.open = false; o.broken = false; o.planks = 0;
    const c = px(w, o.i);
    const out = { x: c.x + o.ox * TILE, y: c.y + o.oy * TILE }, inn = { x: c.x - o.ox * TILE, y: c.y - o.oy * TILE };
    expect(circleFree(w.map, c.x, c.y, 8)).toBeFalse();
    expect(lineOfSight(w, out.x, out.y, inn.x, inn.y, 0.92, 0.95)).toBeFalse();
    o.open = true;
    expect(circleFree(w.map, c.x, c.y, 8)).toBeTrue();
    expect(lineOfSight(w, out.x, out.y, inn.x, inn.y, 0.92, 0.95)).toBeTrue();
  });

  it('you see through glass but cannot walk through it; three planks block sight too', () => {
    const w = createWorld(20261218, 0);
    const o = [...w.map.openings!.values()].find(q => q.kind === 'window')!;
    o.broken = false; o.planks = 0;
    const c = px(w, o.i);
    const out = { x: c.x + o.ox * TILE, y: c.y + o.oy * TILE }, inn = { x: c.x - o.ox * TILE, y: c.y - o.oy * TILE };
    expect(circleFree(w.map, c.x, c.y, 8)).toBeFalse();
    expect(lineOfSight(w, out.x, out.y, inn.x, inn.y, 0.92, 0.95)).toBeTrue();
    o.planks = MAX_PLANKS;
    expect(lineOfSight(w, out.x, out.y, inn.x, inn.y, 0.92, 0.95)).toBeFalse();
  });

  it('E opens and shuts a door; holding F nails planks on it', () => {
    const w = createWorld(20261218, 0);
    const o = outerDoor(w);
    o.open = false; o.broken = false; o.planks = 0; o.hp = DOOR_HP;
    const c = px(w, o.i);
    const s = addSoldier(w, 'me', 'Me', false);
    s.x = c.x + o.ox * TILE; s.y = c.y + o.oy * TILE; s.inSafe = false;
    expect(nearestOpening(w, s.x, s.y)).toBe(o);
    s.input = { ...idle, use: true };
    step(w, 1 / 60);
    expect(o.open).toBeTrue();
    s.input = { ...idle };
    step(w, 1 / 60);
    s.input = { ...idle, use: true };
    step(w, 1 / 60);
    expect(o.open).toBeFalse();
    s.input = { ...idle, barricade: true };
    for (let i = 0; i < Math.ceil((BARRICADE_S * 2 + 0.1) * 60); i++) step(w, 1 / 60);
    expect(o.planks).toBe(2);
    expect(drainEvents(w).some(e => e.type === 'opening' && e.why === 'plank')).toBeTrue();
  });

  it('a risen soldier claws a shut door down when nobody is in reach', () => {
    const w = createWorld(20261218, 0, 0);
    w.zombies.length = 0; w.spawnCheckAt = Infinity;
    const o = outerDoor(w);
    o.open = false; o.broken = false; o.hp = DOOR_HP; o.planks = 1; o.plankHp = 40;
    const c = px(w, o.i);
    const s = addSoldier(w, 'me', 'Me', false);
    s.x = c.x + o.ox * TILE * 0.9; s.y = c.y + o.oy * TILE * 0.9; s.inSafe = false; s.shieldUntil = 0;
    s.risen = { until: 1e9, kind: 'walker', by: 'z:1', byKind: 'walker', bites: 0, kills: 0, damage: 0, biteAt: 0 };
    const aim = Math.atan2(c.y - s.y, c.x - s.x);
    let broke = false;
    for (let i = 0; i < 60 * 60 && !broke; i++) {
      s.input = { ...idle, aim, fire: true };
      step(w, 1 / 60);
      for (const e of drainEvents(w)) if (e.type === 'opening' && e.why === 'break') broke = true;
    }
    expect(o.planks).toBe(0);
    expect(broke).toBeTrue();
  });

  it('a zombie hunting someone inside batters the door down, planks first', () => {
    const w = createWorld(20261218, 0, 0);
    w.zombies.length = 0;
    const o = outerDoor(w);
    o.open = false; o.broken = false; o.hp = DOOR_HP; o.planks = 1; o.plankHp = 90;
    // Shut every other way into this house so the door is the only way in.
    const house = w.map.houses![o.house];
    for (const i of house.ways) { const q = w.map.openings!.get(i)!; if (q !== o) { q.broken = false; q.open = false; q.planks = MAX_PLANKS; q.plankHp = 1e9; } }
    const c = px(w, o.i);
    const s = addSoldier(w, 'me', 'Me', false);
    // Stand inside, a tile in from the door, and keep still so only the zombie acts.
    s.x = c.x - o.ox * TILE * 1.2; s.y = c.y - o.oy * TILE * 1.2;
    expect(circleFree(w.map, s.x, s.y, 11)).toBeTrue();
    const z: Zombie = { id: 1, x: c.x + o.ox * TILE * 2, y: c.y + o.oy * TILE * 2, hp: 1e6, maxHp: 1e6, heat: 3, targetId: 'me', biteAt: 0, wander: 0, noiseX: 0, noiseY: 0, noiseUntil: 0, kind: 'walker' };
    expect(circleFree(w.map, z.x, z.y, ZOMBIE_RADIUS)).toBeTrue();
    w.zombies.push(z);
    let broke = false, bitten = false;
    for (let i = 0; i < 60 * 60 && !bitten; i++) {
      s.input = { ...idle };
      s.hp = 100;
      step(w, 1 / 60);
      for (const e of drainEvents(w)) {
        if (e.type === 'opening' && e.why === 'break') broke = true;
        if (e.type === 'bite') bitten = true;
      }
      z.hp = 1e6;
    }
    expect(o.planks).toBe(0);
    expect(broke).toBeTrue();
    expect(bitten).toBeTrue();
  });

  it('a shot through a window breaks the glass', () => {
    const w = createWorld(20261218, 0);
    const o = [...w.map.openings!.values()].find(q => q.kind === 'window' && !q.broken)!;
    const c = px(w, o.i);
    const s = addSoldier(w, 'me', 'Me', false);
    s.x = c.x + o.ox * TILE * 2.5; s.y = c.y + o.oy * TILE * 2.5; s.inSafe = false;
    expect(tileAt(w.map, Math.floor(s.x / TILE), Math.floor(s.y / TILE))).not.toBe(Tile.Wall);
    s.input = { ...idle, aim: Math.atan2(c.y - s.y, c.x - s.x), fire: true };
    s.guns[s.active].ammo = 30;
    // Bots and zombies are not needed; only the shot.
    w.zombies.length = 0;
    for (let i = 0; i < 30 && !o.broken; i++) step(w, 1 / 60);
    expect(o.broken).toBeTrue();
    expect(canSee(w, s, c.x - o.ox * TILE, c.y - o.oy * TILE)).toBeTrue();
  });
});

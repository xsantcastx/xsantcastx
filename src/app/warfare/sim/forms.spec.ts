import { APEX, applyBeast, applyOther, BEAST, beastView, FORM_IDS, type FormId, formOf, FORMS, formTool, leaveBeast, otherBeast, toughness, turnInto } from './forms';
import { drainLedger } from './ledger';
import { spill } from './loot';
import { Tile } from './map';
import { accept, invite } from './party';
import { sanitizeInput } from './protocol';
import { HAVEN_RADIUS, MAP_PX, SOLDIER_HP, TILE } from './rules';
import { SKILLS } from './skill-tree';
import { LEVELS, MAX_LEVEL } from './skills';
import { infect } from './zombies';
import { addSoldier, createWorld, drainEvents, idleInput, type Soldier, type SoldierInput, step, type WarEvent, type World, type Zombie } from './world';

const C = MAP_PX / 2, DT = 1 / 60;
/** An open street with nobody on it, no walls: `me` stands well outside Haven, facing east, with these skills. */
function street(form: FormId | null, ...more: string[]): { w: World; me: Soldier } {
  const w = createWorld(7, 0, 600);
  w.zombies.length = 0; w.spawnCheckAt = Infinity;
  w.map.tiles.fill(0); w.map.openings?.clear(); w.map.coverCells = undefined;
  const me = soldier(w, 'me', 0);
  if (form) me.skills = { xp: LEVELS[MAX_LEVEL - 1], got: [`${form}.form`, ...more] };
  return { w, me };
}
const soldier = (w: World, id: string, tiles: number): Soldier => {
  const s = addSoldier(w, id, id, false);
  s.x = C + HAVEN_RADIUS + (10 + tiles) * TILE; s.y = C; s.inSafe = false; s.shieldUntil = 0; s.armour = 0;
  return s;
};
const dead = (w: World, me: Soldier, tiles: number, hp = 60, up = 0): Zombie => {
  const z: Zombie = { id: w.nextZombieId++, x: me.x + tiles * TILE, y: me.y + up * TILE, hp, maxHp: hp, heat: 1, targetId: null, biteAt: 1e9, wander: 0, noiseX: 0, noiseY: 0, noiseUntil: 0, kind: 'walker' };
  w.zombies.push(z);
  return z;
};
const run = (w: World, seconds: number): WarEvent[] => { const out: WarEvent[] = []; for (let t = 0; t < seconds; t += DT) { step(w, DT); out.push(...drainEvents(w)); } return out; };
/** One press, let go again. */
const press = (w: World, s: Soldier, keys: Partial<SoldierInput>): WarEvent[] => { s.input = { ...idleInput(), aim: s.aim, ...keys }; step(w, DT); const e = drainEvents(w); s.input = { ...idleInput(), aim: s.aim }; step(w, DT); return [...e, ...drainEvents(w)]; };
const turn = (w: World, s: Soldier) => { const e = press(w, s, { morph: true }); run(w, 0.6); return e; };

describe('Warfare: turning into a creature', () => {
  it('takes one skill and one key, the first time at once, and the same key brings you back with charge left', () => {
    const { w, me } = street('wolf');
    expect(formOf(me)).toBe('wolf');
    expect(turn(w, me)).toContain(jasmine.objectContaining({ type: 'beast', what: 'on', by: 'me', form: 'wolf' }));
    expect(me.beast!.on!.hp).toBe(FORMS.wolf.hp);
    press(w, me, { morph: true });
    expect(me.beast!.on).toBeUndefined();
    expect(me.beast!.charge).toBeGreaterThan(0.7);
    press(w, me, { morph: true });
    expect(me.beast!.on).withContext('not charged yet').toBeUndefined();
    expect(drainLedger(w.ledger).filter(r => r.kind === 'form' || r.kind === 'formEnd').map(r => r.kind)).toEqual(['form', 'formEnd']);
  });

  it('does nothing without the skill, for the risen, or in the Arena', () => {
    const none = street(null);
    turn(none.w, none.me);
    expect(none.me.beast?.on).toBeUndefined();
    const { w, me } = street('bat');
    me.pit = {} as Soldier['pit'];
    expect(formOf(me)).toBeNull();
    expect(turnInto(w, me)).toBeFalse();
    me.pit = null;
    me.risen = {} as Soldier['risen'];
    expect(turnInto(w, me)).toBeFalse();
    me.risen = null;
    expect(turnInto(w, me)).toBeTrue();
  });

  it('ends by the clock, waits in a safe zone, and charges by itself and faster with kills', () => {
    const { w, me } = street('ghoul');
    turn(w, me);
    run(w, BEAST.seconds);
    expect(me.beast!.on).toBeUndefined();
    const before = me.beast!.charge;
    run(w, 7.5);
    expect(me.beast!.charge - before).toBeCloseTo(0.1, 1);
    const still = me.beast!.charge;
    dead(w, me, 3, 1);
    press(w, me, { fire: true });
    expect(me.beast!.charge).toBeGreaterThan(still + BEAST.perPoint * 0.9);
    me.beast!.charge = 1;
    turn(w, me);
    me.x = C; me.y = C;
    run(w, BEAST.seconds + 2);
    expect(me.beast!.on).withContext('Haven stops the clock').toBeDefined();
  });

  it('takes the blows for the soldier inside, and breaking leaves you whole with a moment to run', () => {
    const { w, me } = street('wolf'), foe = soldier(w, 'foe', 6);
    turn(w, me);
    foe.aim = Math.PI;
    let broke = false;
    for (let t = 0; t < 12 && !broke; t += DT) { foe.input = { ...idleInput(), aim: Math.PI, fire: true, reload: foe.guns[foe.active].ammo === 0 }; step(w, DT); broke = drainEvents(w).some(e => e.type === 'beast' && e.what === 'broke'); }
    expect(broke).toBeTrue();
    expect(me.hp).toBe(SOLDIER_HP);
    expect(me.shieldUntil).toBeGreaterThan(w.time);
  });
});

describe('Warfare: what each creature does', () => {
  it('bites, claws or shoots with the fire key, holds no gun, and its kills count as yours', () => {
    for (const id of FORM_IDS) {
      const { w, me } = street(id), z = dead(w, me, 1.4, 20), ammo = me.guns[me.active].ammo;
      turn(w, me);
      z.x = me.x + 1.4 * TILE; z.y = me.y;
      me.input = { ...idleInput(), fire: true };
      const e = run(w, 1);
      expect(w.zombies).withContext(id).not.toContain(z);
      expect(me.guns[me.active].ammo).withContext(id).toBe(ammo);
      expect(me.beast!.on!.hits).withContext(id).toBeGreaterThan(0);
      expect(e).withContext(id).toContain(jasmine.objectContaining({ type: 'hit', by: 'me', zombie: true }));
      expect(me.zombieKills).withContext(id).toBe(1);
    }
  });

  it('has a big move on the throw key or the hit key, with a rest between two', () => {
    const news = { ghoul: 'scream', brute: 'slam', wolf: 'leap', spider: 'web', bat: 'dive', machine: 'rocket' } as const;
    for (const id of FORM_IDS) for (const key of [{ toss: 5 * TILE }, { strike: true }]) {
      const { w, me } = street(id);
      turn(w, me);
      expect(press(w, me, key)).withContext(id).toContain(jasmine.objectContaining({ type: 'beast', what: news[id] }));
      expect(press(w, me, key).some(e => e.type === 'beast' && e.what === news[id])).withContext(id).toBeFalse();
    }
  });

  it('the wolf leaps and lands on them, the bat goes over crates and through a crowd', () => {
    const wolf = street('wolf');
    turn(wolf.w, wolf.me);
    const x = wolf.me.x, z = dead(wolf.w, wolf.me, 5, 50);
    press(wolf.w, wolf.me, { toss: 5 * TILE });
    run(wolf.w, 0.5);
    expect(wolf.me.x - x).toBeGreaterThan(4 * TILE);
    expect(wolf.w.zombies).not.toContain(z);
    const bat = street('bat');
    turn(bat.w, bat.me);
    const row = [2, 3.5, 5].map(d => dead(bat.w, bat.me, d, 50));
    press(bat.w, bat.me, { toss: 7 * TILE });
    run(bat.w, 0.5);
    for (const r of row) expect(bat.w.zombies).not.toContain(r);
  });

  it('no leap goes through a wall', () => {
    const { w, me } = street('wolf');
    turn(w, me);
    const tx = Math.floor(me.x / TILE) + 3;
    for (let ty = -6; ty <= 6; ty++) w.map.tiles[(Math.floor(me.y / TILE) + ty) * w.map.size + tx] = Tile.Wall;
    press(w, me, { toss: 6 * TILE });
    run(w, 0.6);
    expect(me.x).toBeLessThan(tx * TILE);
  });

  it('the spider\'s web holds a soldier, and lets go', () => {
    const { w, me } = street('spider'), foe = soldier(w, 'foe', 5);
    turn(w, me);
    press(w, me, { toss: 5 * TILE });
    run(w, 0.3);
    const x = foe.x;
    foe.input = { ...idleInput(), my: 1, aim: 0 };
    const y = foe.y;
    run(w, 0.5);
    const slow = foe.y - y;
    expect(foe.x).toBeCloseTo(x, 0);
    run(w, 4);
    const y2 = foe.y;
    run(w, 0.5);
    expect(slow).toBeLessThan((foe.y - y2) * 0.6);
  });

  it('the dead let a ghoul pass until it bites them, and its scream sends them where it points', () => {
    const { w, me } = street('ghoul'), z = dead(w, me, 4);
    z.targetId = 'me';
    turn(w, me);
    run(w, 2);
    expect(z.targetId).toBeNull();
    press(w, me, { toss: 10 * TILE });
    expect(z.noiseUntil).toBeGreaterThan(w.time);
    expect(z.noiseX).toBeGreaterThan(me.x + 8 * TILE);
  });

  it('never hurts a friend', () => {
    const { w, me } = street('brute'), pal = soldier(w, 'pal', 1.5);
    invite(w, 'me', 'pal'); accept(w, 'pal');
    turn(w, me);
    pal.x = me.x + 1.5 * TILE;
    me.input = { ...idleInput(), fire: true };
    run(w, 1);
    press(w, me, { strike: true });
    expect(pal.hp).toBe(SOLDIER_HP);
  });

  it('the skills behind each one change it', () => {
    const plain = street('brute'), tough = street('brute', 'brute.x');
    expect(toughness(tough.me, 'brute')).toBeGreaterThan(toughness(plain.me, 'brute'));
    const g = street('ghoul', 'ghoul.x', 'ghoul.key');
    turn(g.w, g.me);
    const until = g.me.beast!.on!.until;
    dead(g.w, g.me, 1.2, 1);
    press(g.w, g.me, { fire: true });
    expect(g.me.beast!.on!.until).toBeCloseTo(until + APEX.feast, 1);
    const wild = street('wolf', 'wolf.x', 'wolf.key');
    turn(wild.w, wild.me);
    run(wild.w, BEAST.seconds * 2);
    expect(wild.me.beast!.on).withContext('no clock').toBeDefined();
    const m = street('machine', 'machine.x', 'machine.key'), z = dead(m.w, m.me, 2, 60);
    turn(m.w, m.me);
    z.x = m.me.x + 2 * TILE;
    m.me.beast!.on!.hp = 1;
    const foe = soldier(m.w, 'foe', -6);
    foe.input = { ...idleInput(), aim: 0, fire: true };
    expect(run(m.w, 1).some(e => e.type === 'beast' && e.what === 'wreck')).toBeTrue();
    expect(m.w.zombies).not.toContain(z);
  });
});

describe('Warfare: a creature and everything else in the city', () => {
  it('opens doors and searches, but nails no planks', () => {
    const { w, me } = street('wolf'), i = Math.floor(me.y / TILE) * w.map.size + Math.floor(me.x / TILE) + 1;
    w.map.tiles[i] = Tile.Door;
    const door = { i, kind: 'door' as const, house: 0, inner: false, ox: 0, oy: 1, hp: 100, planks: 0, plankHp: 0, open: false, broken: false };
    w.map.openings!.set(i, door);
    turn(w, me);
    press(w, me, { use: true });
    expect(door.open).toBeTrue();
    me.input = { ...idleInput(), barricade: true };
    run(w, 6);
    expect(door.planks).toBe(0);
    const uid = w.loot.uids.n++;
    spill(w, me.x, me.y, [{ uid, id: 'medkit', qty: 1 }]);
    w.map.openings!.clear();
    press(w, me, { use: true });
    expect([...me.inv.items.values()].some(q => q.id === 'medkit')).toBeTrue();
  });

  it('is never infected by a bite, its kill counts for the day, the price on a head and the charge', () => {
    const { w, me } = street('brute'), foe = soldier(w, 'foe', 1);
    turn(w, me);
    infect(w, me, 'z:1', 'walker');
    expect(me.infection ?? null).toBeNull();
    foe.hp = 1;
    foe.x = me.x + TILE;
    press(w, me, { fire: true });
    expect(foe.alive).toBeFalse();
    expect(me.kills).toBe(1);
    expect(drainLedger(w.ledger)).toContain(jasmine.objectContaining({ kind: 'kill', actor: 'me', target: 'foe', name: 'form_brute' }));
  });

  it('dies back into a soldier with no charge', () => {
    const { w, me } = street('bat');
    turn(w, me);
    me.beast!.on!.hp = 1; me.hp = 1;
    const foe = soldier(w, 'foe', 4);
    for (let t = 0; t < 6 && me.alive; t += DT) { foe.input = { ...idleInput(), aim: Math.PI, fire: true, reload: foe.guns[0].ammo === 0 }; step(w, DT); }
    expect(me.alive).toBeFalse();
    expect(me.beast!.on).toBeUndefined();
    expect(me.beast!.charge).toBeLessThan(0.2);
  });

  it('leaves the creature at the door of the Arena, and keeps some of the charge', () => {
    const { w, me } = street('wolf');
    turn(w, me);
    leaveBeast(w, me);
    expect(me.beast).toEqual(jasmine.objectContaining({ on: undefined }));
    expect(me.beast!.charge).toBeGreaterThan(0.7);
  });
});

describe('Warfare: creatures on the wire', () => {
  it('your own and the next soldier\'s arrive as they were sent', () => {
    const { w, me } = street('bat');
    turn(w, me);
    const twin = soldier(w, 'twin', 3);
    applyBeast(twin, beastView(w, me), w.time);
    expect(twin.beast!.on).toEqual(jasmine.objectContaining({ id: 'bat', hp: FORMS.bat.hp, max: FORMS.bat.hp }));
    applyOther(twin, otherBeast(me.beast!.on!));
    expect(twin.beast!.on!.id).toBe('bat');
    applyOther(twin, undefined);
    expect(twin.beast).toBeUndefined();
    applyOther(twin, [99, 1, 1, 1]);
    expect(twin.beast).toBeUndefined();
  });

  it('the key is a yes or a no', () => {
    const msg = { seq: 1, mx: 0, my: 0, aim: 0, fire: false };
    expect(sanitizeInput({ ...msg, morph: true })!.morph).toBeTrue();
    expect(sanitizeInput({ ...msg, morph: 'yes' })!.morph).toBeFalse();
  });

  it('every creature has its skill, its rule-changer and its name', () => {
    for (const id of FORM_IDS) {
      expect(SKILLS.get(`${id}.form`)!.fx[id]).toBe(1);
      expect(SKILLS.get(`${id}.key`)!.fx[`${id}Apex`]).toBe(1);
      expect(formTool(id)).toBe(`form_${id}`);
    }
  });
});

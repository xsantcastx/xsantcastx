/** The Raid: who goes in with what, the ways out, and what becomes of it all (sim/raid.ts). */
import { applyBagOp } from './bag';
import { unclaimed } from './bounty';
import { gunRecord } from './guns';
import { allItems, type ItemInst, placeInBag } from './inventory';
import { materialise, searchCrate, sizer } from './loot';
import { circleFree, holdsLoot } from './map';
import { floorKind, tileOf } from './nav';
import { sanitizeBagOp } from './protocol';
import { atExit, ENTRIES, EXITS, exitsFrom, inDistrict, RAID, raidOver, raidView, unsettled } from './raid';
import { SOLDIER_RADIUS, TILE } from './rules';
import { loadSoldier, saveSoldier } from './save';
import { type BuildId, BUILDS } from './builds';
import { join } from './party';
import { grow, levelOf, pointsLeft } from './skills';
import { stashOf } from './stash';
import { addSoldier, createWorld, drainEvents, quitRaid, type Soldier, step, type World } from './world';

const NOON = 1_782_300_000, DT = 1 / 60;
/** You at the gate, alone unless bots are asked for, and none of the dead. */
function gate(bots = 0): { w: World; me: Soldier } {
  const w = createWorld(7, bots, NOON, 'raid');
  if (!bots) { w.zombies.length = 0; w.raid!.deadAt = 1e12; }
  return { w, me: addSoldier(w, 'me', 'You', false) };
}
function goIn(w: World, me: Soldier, own = false): void {
  applyBagOp(w, me, { op: 'raid', do: 'go', own });
  step(w, DT);
  me.shieldUntil = 0;
}
function find(w: World, s: Soldier, id: string, qty = 1): ItemInst {
  const it = materialise(w, [{ id, qty }], s)[0];
  expect(placeInBag(s.inv, sizer(w), it)).withContext(`room for ${id}`).toBeTruthy();
  return it;
}
function getOut(w: World, me: Soldier): void {
  [me.x, me.y] = me.raid!.exits[0];
  for (let k = 0; k < (RAID.holdS + 0.5) / DT && me.raid!.phase === 'in'; k++) step(w, DT);
}
const airOut = (w: World, me: Soldier) => { me.raid!.until = w.time; step(w, DT); };
const count = (s: Soldier, id: string) => allItems(s.inv).filter(i => i.id === id).reduce((n, i) => n + i.qty, 0);
const inStash = (w: World, s: Soldier, id: string) => stashOf(w, s).pages.flatMap(p => [...p.items.values()]).filter(i => i.id === id).length;

describe('the Raid', () => {
  it('stands every way in and out on open ground, joined to one another, with crates between', () => {
    const { w } = gate(), n = w.map.size, seen = new Set<number>(), q = [tileOf(w.map, ...EXITS[0])];
    for (const i of q) for (const j of [i - 1, i + 1, i - n, i + n]) {
      if (seen.has(j) || !(floorKind(w.map, j) || w.map.openings?.get(j)?.kind === 'door')) continue;
      seen.add(j); q.push(j);
    }
    for (const [x, y] of [...EXITS, ...ENTRIES]) {
      expect(circleFree(w.map, x, y, SOLDIER_RADIUS)).withContext(`${x / TILE},${y / TILE}`).toBeTrue();
      expect(seen.has(tileOf(w.map, x, y))).withContext(`joined ${x / TILE},${y / TILE}`).toBeTrue();
    }
    for (const i of seen) expect(inDistrict(i % n, Math.floor(i / n))).withContext('nobody walks out through the wall').toBeTrue();
    expect(w.map.tiles.filter((_t, i) => holdsLoot(w.map, i) && !w.map.stash?.has(i) && inDistrict(i % n, Math.floor(i / n))).length).toBeGreaterThan(11);
  });

  it('gives you the two ways out on the far side', () => {
    for (const [x, y] of ENTRIES) for (const [ex, ey] of exitsFrom(x, y)) expect(Math.hypot(ex - x, ey - y) / TILE).toBeGreaterThan(30);
  });

  it('waits at the gate, where nobody can touch you, until you choose', () => {
    const { w, me } = gate(3);
    for (let k = 0; k < 120; k++) step(w, DT);
    expect(raidView(w, 'me')!.phase).toBe('ready');
    expect(me.alive).toBeFalse();
    goIn(w, me);
    expect(me.alive && me.raid!.phase === 'in').toBeTrue();
    expect(drainEvents(w).some(e => e.type === 'raid' && e.what === 'in' && e.who === 'me')).toBeTrue();
  });

  it('free kit: your own things and skills stay home, and what you find goes to the stash', () => {
    const { w, me } = gate();
    find(w, me, 'vigil'); me.skills = { xp: 40, got: [] };
    const mine = me.inv, level = levelOf(me);
    goIn(w, me);
    expect(count(me, 'vigil')).toBe(0);
    expect(levelOf(me)).toBe(1);
    find(w, me, 'mule12'); find(w, me, 'scrap', 30);
    expect(raidView(w, 'me')!.finds).toBe(1);
    getOut(w, me);
    const r = raidView(w, 'me')!;
    expect(r.phase).toBe('home');
    expect(r.result!.finds).toEqual([{ id: 'mule12', qty: 1, to: 'stash' }]);
    expect(r.result!.scrap).toBe(30);
    expect(me.scrap).toBe(30);
    expect(me.inv).toBe(mine);
    expect(levelOf(me)).toBe(level);
    expect([count(me, 'vigil'), inStash(w, me, 'mule12')]).toEqual([1, 1]);
  });

  it('creatures: with your own skills you may turn, the free kit leaves it at home, and nobody comes back as one', () => {
    const { w, me } = gate();
    me.skills = { xp: 40, got: ['wolf.form'] };
    const turn = () => { me.input.morph = true; step(w, DT); me.input.morph = false; step(w, DT); };
    me.beast = { charge: 0.4 };
    goIn(w, me); turn();
    expect(me.beast?.on).withContext('free kit').toBeUndefined();
    getOut(w, me);
    expect(me.beast?.charge).toBe(0.4);
    applyBagOp(w, me, { op: 'raid', do: 'ready' }); step(w, DT);
    me.beast = { charge: 1 };
    goIn(w, me, true); turn();
    expect(me.beast.on?.id).withContext('own gear').toBe('wolf');
    getOut(w, me);
    expect([me.raid!.phase, me.beast.on]).toEqual(['home', undefined]);
  });

  it('free kit: falling costs only what you found', () => {
    const { w, me } = gate();
    find(w, me, 'vigil'); me.skills = { xp: 40, got: [] };
    const guns = me.guns.map(g => g.serial);
    goIn(w, me); find(w, me, 'mule12');
    airOut(w, me);
    const r = raidView(w, 'me')!;
    expect([r.phase, r.result!.late, r.result!.finds[0].to]).toEqual(['lost', true, 'lost']);
    expect([count(me, 'vigil'), count(me, 'mule12'), inStash(w, me, 'mule12'), levelOf(me) > 1]).toEqual([1, 0, 0, true]);
    expect(me.guns.map(g => g.serial)).toEqual(guns);
  });

  for (const how of ['air', 'page'] as const) it(`own gear: all of it is gone, both guns too, when ${how === 'air' ? 'the air runs out' : 'the page is closed for good'}`, () => {
    const { w, me } = gate();
    find(w, me, 'vigil'); me.scrap = 80; me.skills = { xp: 40, got: [] };
    const guns = me.guns.map(g => g.serial);
    goIn(w, me, true);
    expect(count(me, 'vigil')).toBe(1);
    if (how === 'air') airOut(w, me); else quitRaid(w, me);
    expect(me.raid!.phase).toBe('lost');
    for (const g of guns) expect(gunRecord(w.armory, g)?.holder ?? null).toBeNull();
    expect(me.guns.some(g => guns.includes(g.serial))).toBeFalse();
    expect([count(me, 'vigil'), me.scrap, levelOf(me)]).toEqual([0, 80, 1]);
  });

  it('writes nothing down that is not settled, and saves you as you are at home', () => {
    const { w, me } = gate();
    find(w, me, 'vigil');
    goIn(w, me); find(w, me, 'mule12');
    expect(unsettled(me)).toBeTrue();
    getOut(w, me);
    expect(unsettled(me)).toBeFalse();
    const war = createWorld(7, 0, NOON), back = addSoldier(war, 'me', 'You', false);
    loadSoldier(war, back, JSON.parse(JSON.stringify(saveSoldier(w, me))));
    expect([back.alive, count(back, 'vigil'), inStash(war, back, 'mule12')]).toEqual([true, 1, 1]);
    expect(back.raid).toBeUndefined();
  });

  it('lets everybody out with what they carry when the server goes down', () => {
    const { w, me } = gate();
    goIn(w, me); find(w, me, 'mule12');
    raidOver(w);
    expect([me.raid!.phase, inStash(w, me, 'mule12')]).toEqual(['home', 1]);
  });

  for (const how of ['home', 'air', 'page'] as const) it(`free kit: what you learn in there is yours at home (${how})`, () => {
    const { w, me } = gate();
    const build = Object.keys(BUILDS)[0] as BuildId;
    me.skills = { xp: 3, got: [], build };
    goIn(w, me);
    expect([me.skills?.xp ?? 0, me.skills?.got.length ?? 0]).withContext('the kit fights without your skills').toEqual([0, 0]);
    grow(w, me, 9);
    drainEvents(w);
    if (how === 'home') getOut(w, me); else if (how === 'air') airOut(w, me); else quitRaid(w, me);
    expect(me.raid!.result!.xp).toBe(9);
    expect([me.skills!.xp, me.skills!.build]).toEqual([12, build]);
    expect(pointsLeft(me)).withContext('a build spends them').toBe(0);
    expect(drainEvents(w).some(e => e.type === 'rank')).toBeFalse();
    // Again, with nothing learnt: nothing is counted twice.
    applyBagOp(w, me, { op: 'raid', do: 'ready' }); step(w, DT);
    goIn(w, me); getOut(w, me);
    expect([me.raid!.result!.xp, me.skills!.xp]).toEqual([undefined, 12]);
  });

  it('own gear: getting out counts only what this raid taught, and death leaves none of it', () => {
    const { w, me } = gate();
    me.skills = { xp: 40, got: [] };
    goIn(w, me, true); grow(w, me, 6); getOut(w, me);
    expect([me.raid!.result!.xp, me.skills!.xp]).toEqual([6, 46]);
    applyBagOp(w, me, { op: 'raid', do: 'ready' }); step(w, DT);
    goIn(w, me, true); grow(w, me, 6); airOut(w, me);
    expect([me.raid!.result!.xp, me.skills?.xp ?? 0]).toEqual([undefined, 0]);
  });

  it('friends come in beside one another, with the same ways out', () => {
    const { w, me } = gate(), pal = addSoldier(w, 'pal', 'Pal', false), other = addSoldier(w, 'other', 'Other', false);
    join(w, 'pal', 'me');
    goIn(w, me);
    applyBagOp(w, pal, { op: 'raid', do: 'go', own: false }); applyBagOp(w, other, { op: 'raid', do: 'go', own: false }); step(w, DT);
    expect(Math.hypot(pal.x - me.x, pal.y - me.y)).toBeLessThan(3 * TILE);
    expect(pal.raid!.exits).toEqual(me.raid!.exits);
    expect(Math.hypot(other.x - me.x, other.y - me.y)).toBeGreaterThan(8 * TILE);
  });

  it('holds the way out for five seconds, and starts over when you step off', () => {
    const { w, me } = gate();
    goIn(w, me);
    [me.x, me.y] = me.raid!.exits[1];
    for (let k = 0; k < 120; k++) step(w, DT);
    expect(atExit(me) && me.raid!.outAt > w.time).toBeTrue();
    me.x += (me.x > 80 * TILE ? -1 : 1) * 4 * TILE;
    step(w, DT);
    expect(me.raid!.outAt).toBe(0);
  });

  it('a head at home is still yours', () => {
    const { w, me } = gate();
    const h = { id: 5, target: 'x', name: 'X', lines: [] } as unknown as Parameters<typeof w.bounties.heads.set>[1];
    w.bounties.heads.set(5, h);
    const it = find(w, me, 'bandage'); it.head = 5;
    expect(unclaimed(w)).toEqual([]);
    goIn(w, me);
    expect(unclaimed(w)).toEqual([]);
  });

  it('puts better things in its crates than the war does', () => {
    const { w, me } = gate(), n = w.map.size;
    const crate = w.map.tiles.findIndex((_t, i) => holdsLoot(w.map, i) && !w.map.stash?.has(i) && inDistrict(i % n, Math.floor(i / n)));
    for (let k = 0; k < 20; k++) expect(searchCrate(w, me, crate)!.items.length).toBeGreaterThan(0);
  });

  it('bots go in, meet and get out', () => {
    const w = createWorld(7, RAID.raiders, NOON, 'raid');
    let out = 0;
    const was = new Map<string, string>();
    for (let k = 0; k < 8 * 60 * 20; k++) {
      step(w, 1 / 20); w.events.length = 0;
      for (const s of w.soldiers.values()) { if (was.get(s.id) === 'in' && s.raid!.phase === 'home') out++; was.set(s.id, s.raid!.phase); }
    }
    expect(out).toBeGreaterThan(3);
    expect(w.zombies.length).toBeLessThanOrEqual(RAID.dead);
  });

  it('takes no nonsense from the page', () => {
    expect(sanitizeBagOp({ op: 'raid', do: 'go', own: 'yes' })).toBeNull();
    expect(sanitizeBagOp({ op: 'raid', do: 'home' })).toBeNull();
  });
});

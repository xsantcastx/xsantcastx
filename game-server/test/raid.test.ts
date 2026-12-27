/**
 * The Raid online: the saved soldier of the war goes in, and whatever happens (home, dead, gone from the page, the server
 * down) their things are in exactly one place afterwards. Real server, real sockets; time is moved by hand.
 */
import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { Client, type Room as ClientRoom } from '@colyseus/sdk';
import { matchMaker, type Server } from '@colyseus/core';
import { ExchangeKeeper } from '../src/exchange-store';
import { frontConfig, type FrontRoom } from '../src/front-room';
import { startServer } from '../src/index';
import { RaidRoom } from '../src/raid-room';
import { MemorySoldiers, SoldierVault } from '../src/soldier-store';
import { FRONT_ROOM, RAID_ROOM, type SnapshotMsg } from '../../src/app/warfare/sim/protocol';
import { type ItemInst, placeInBag } from '../../src/app/warfare/sim/inventory';
import { materialise, sizer } from '../../src/app/warfare/sim/loot';
import { RAID, type RaidView } from '../../src/app/warfare/sim/raid';
import { grow } from '../../src/app/warfare/sim/skills';
import { stashOf, stow } from '../../src/app/warfare/sim/stash';
import { snapshotFor } from '../src/visibility';
import type { Soldier, WarEvent } from '../../src/app/warfare/sim/world';

const port = 21000 + Math.floor(Math.random() * 11000);
const secret = (c: string) => c.repeat(48);
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
let server: Server, store: MemorySoldiers;
async function until(what: string, ok: () => boolean, ms = 4000): Promise<void> {
  for (const end = Date.now() + ms; !ok(); await sleep(15)) if (Date.now() > end) assert.fail(`timed out waiting for: ${what}`);
}

class Tab {
  room!: ClientRoom;
  id = '';
  view: RaidView | null = null;
  snap: SnapshotMsg | null = null;
  left = false;
  readonly events: WarEvent[] = [];
  static all: Tab[] = [];
  static async join(where: string, token: string): Promise<Tab> {
    const t = new Tab();
    t.room = await new Client(`ws://127.0.0.1:${port}`).joinOrCreate(where, { name: `P${token[0]}`, token });
    t.room.reconnection.enabled = false;
    t.room.onMessage('*', (type, m) => {
      if (type === 'welcome') t.id = m.id;
      else if (type === 'raid') t.view = m;
      else if (type === 'snap') { t.snap = m; t.events.push(...m.e); }
    });
    t.room.onLeave(() => { t.left = true; });
    Tab.all.push(t);
    await until('the welcome', () => !!t.id && !!t.snap);
    if (where === RAID_ROOM) t.alone();
    return t;
  }
  get front(): FrontRoom { return matchMaker.getLocalRoomById(this.room.roomId) as unknown as FrontRoom; }
  get w() { return this.front.world; }
  get me(): Soldier { return this.w.soldiers.get(this.id)!; }
  /** No bots and no dead: what happens is what the test does. */
  alone(): void {
    this.w.raid!.deadAt = Infinity;
    this.w.zombies.length = 0;
    for (const s of [...this.w.soldiers.values()]) if (s.bot) this.w.soldiers.delete(s.id);
  }
  async go(own: boolean): Promise<this> {
    this.room.send('bag', { op: 'raid', do: 'go', own });
    await until('they are in', () => this.view?.phase === 'in');
    this.me.shieldUntil = 0;
    return this;
  }
  give(id: string): ItemInst {
    const it = materialise(this.w, [{ id, qty: 1 }], this.me)[0];
    assert.ok(placeInBag(this.me.inv, sizer(this.w), it), `room for ${id}`);
    return it;
  }
  async home(): Promise<void> {
    [this.me.x, this.me.y] = this.me.raid!.exits[0];
    await until('standing in the exit', () => !!this.me.raid!.outAt);
    this.me.raid!.outAt = this.w.time;
    await until('home', () => this.view?.phase === 'home');
  }
  async fall(): Promise<void> {
    this.me.raid!.until = this.w.time;
    await until('lost', () => this.view?.phase === 'lost');
  }
  /** Gone from the page, and the grace over. */
  async vanish(): Promise<void> {
    const { front, id } = this;
    await this.room.leave();
    await until('the server noticed', () => front.players.get(id)?.client === null);
    front.players.get(id)!.goneAt = 0;
    await until('the grace is over', () => !front.players.has(id));
  }
}

before(async () => { frontConfig.bots = 0; server = await startServer(port, false); });
beforeEach(() => {
  store = new MemorySoldiers();
  frontConfig.soldiers = new SoldierVault(store);
  frontConfig.exchange = new ExchangeKeeper(store, frontConfig.soldiers);
});
test.afterEach(async () => { for (const t of Tab.all.splice(0)) { const f = t.front; await t.room.leave().catch(() => {}); await f?.disconnect().catch(() => {}); } });
after(async () => { await server.gracefullyShutdown(false); });

const saved = (id: string) => JSON.parse(store.saves.get(id) ?? 'null');
const inBag = (id: string, item: string): number => ((saved(id)?.items ?? []) as ItemInst[]).filter(i => i.id === item).length;
const inStash = (id: string, item: string): number => ((saved(id)?.stash?.items ?? []) as ItemInst[]).filter(i => i.id === item).length;
/** What they carry, by name: serials and uids are new on every front. */
const gear = (id: string): string => JSON.stringify([(saved(id).items as ItemInst[]).map(i => `${i.id}x${i.qty}`).sort(), saved(id).guns.map((g: { id: string }) => g.id)]);

/** A soldier of the war: a gun and a vest in the bag, a gun in the stash, some Scrap. Leaves the front saved. */
async function veteran(token: string): Promise<{ id: string; gear: string }> {
  const t = await Tab.join(FRONT_ROOM, token);
  t.me.scrap = 500;
  t.give('vigil'); t.give('vest_soft');
  assert.equal(stow(t.w, t.me, materialise(t.w, [{ id: 'hornet', qty: 1 }], t.me)[0]), 'stash');
  await t.room.leave();
  await until('the save', () => inBag(t.id, 'vigil') === 1);
  return { id: t.id, gear: gear(t.id) };
}

test('two friends are in one district, each told of their own raid; between raids nobody sees or is seen', async () => {
  const a = await Tab.join(RAID_ROOM, secret('a')), b = await Tab.join(RAID_ROOM, secret('b'));
  assert.ok(a.front instanceof RaidRoom);
  assert.equal(a.room.roomId, b.room.roomId);
  await until('both may choose', () => a.view?.phase === 'ready' && b.view?.phase === 'ready');
  await a.go(false);
  Object.assign(b.me, { x: a.me.x + 20, y: a.me.y });
  a.events.length = b.events.length = 0;
  await sleep(200);
  assert.deepEqual([a.snap!.s, b.snap!.s, b.snap!.z], [[], [], []], 'side by side, and neither sees the other');
  const shot: WarEvent = { type: 'shot', by: a.id, weapon: 'ridgeback', x1: a.me.x, y1: a.me.y, x2: a.me.x + 50, y2: a.me.y } as WarEvent;
  assert.equal(snapshotFor(b.w, b.me, 0, [shot]).msg.e.length, 0, 'nor hears a shot');
  await b.go(false);
  Object.assign(b.me, { x: a.me.x + 20, y: a.me.y });
  await until('they meet', () => a.snap!.s.some(v => v[0] === b.id) && b.snap!.s.some(v => v[0] === a.id));
  assert.ok(a.events.some(e => e.type === 'raid' && e.what === 'in' && e.who === b.id), 'who went in is for everyone');
});

test('home with the free kit: the find is in the saved stash at once, their own gear is as it was, and no kit comes with it', async () => {
  const v = await veteran(secret('a')), was = store.saves.get(v.id);
  const a = await Tab.join(RAID_ROOM, secret('a'));
  await a.go(false);
  a.give('mule12');
  assert.ok(grow(a.w, a.me, 5));
  a.front.players.get(a.id)!.savedAt = 0; // the everyday save is due, and must wait
  await sleep(700);
  assert.equal(store.saves.get(v.id), was, 'nothing is written during the raid');
  await a.home();
  assert.deepEqual([a.view!.result!.finds[0].id, a.view!.result!.xp], ['mule12', 5]);
  await until('the save', () => inStash(v.id, 'mule12') === 1);
  assert.equal(gear(v.id), v.gear);
  assert.deepEqual([inStash(v.id, 'hornet'), saved(v.id).stash.items.length, saved(v.id).scrap, saved(v.id).skills.xp], [1, 2, 500, 5]);
  // Back in Haven: it is there to take out.
  const back = await Tab.join(FRONT_ROOM, secret('a'));
  assert.equal(stashOf(back.w, back.me).pages.flatMap(p => [...p.items.values()]).filter(i => i.id === 'mule12').length, 1);
  assert.equal(back.me.skills!.xp, 5);
});

test('dead with their own gear: a fresh soldier, with Scrap and stash kept', async () => {
  const v = await veteran(secret('a')), a = await Tab.join(RAID_ROOM, secret('a'));
  await a.go(true);
  await a.fall();
  await until('the save', () => inBag(v.id, 'vigil') === 0);
  const s = saved(v.id);
  assert.ok(!s.dead && s.items.length > 0, 'alive, with the start kit');
  assert.deepEqual([inBag(v.id, 'vest_soft'), inStash(v.id, 'hornet'), s.scrap], [0, 1, 500]);
});

test('dead with the free kit: their own gear is untouched', async () => {
  const v = await veteran(secret('a')), a = await Tab.join(RAID_ROOM, secret('a'));
  await a.go(false);
  a.give('mule12');
  grow(a.w, a.me, 5);
  await a.fall();
  await a.room.leave();
  await frontConfig.soldiers.flush();
  assert.equal(gear(v.id), v.gear);
  assert.deepEqual([inBag(v.id, 'mule12'), inStash(v.id, 'mule12'), inStash(v.id, 'hornet'), saved(v.id).scrap, saved(v.id).skills.xp], [0, 0, 1, 500, 5]);
});

test('off the page in the middle of a raid: back in time it goes on, gone for longer it is lost', async () => {
  const v = await veteran(secret('a')), was = store.saves.get(v.id);
  const a = await Tab.join(RAID_ROOM, secret('a'));
  await a.go(true);
  const { front } = a;
  await a.room.leave();
  await until('the server noticed', () => front.players.get(a.id)?.client === null);
  await sleep(100);
  assert.equal(store.saves.get(v.id), was, 'leaving writes nothing yet');
  const again = await Tab.join(RAID_ROOM, secret('a'));
  assert.equal(again.front, front);
  await until('the same raid', () => again.view?.phase === 'in');
  assert.ok(again.view!.until - again.w.time < RAID.lastS);
  await again.vanish();
  await until('the save', () => inBag(v.id, 'vigil') === 0);
  assert.deepEqual([inBag(v.id, 'vest_soft'), inStash(v.id, 'hornet'), saved(v.id).scrap], [0, 1, 500]);
});

test('with several districts open, whoever comes back is sent to their own', async () => {
  const first = await matchMaker.createRoom(RAID_ROOM, {}), other = await matchMaker.createRoom(RAID_ROOM, {});
  const f = matchMaker.getLocalRoomById(first.roomId), o = matchMaker.getLocalRoomById(other.roomId);
  await f.lock(); // full while they came in
  const a = await Tab.join(RAID_ROOM, secret('a'));
  assert.equal(a.room.roomId, other.roomId);
  await a.go(true);
  await f.unlock(); // and somebody left it since
  await a.room.leave();
  const again = await Tab.join(RAID_ROOM, secret('a'));
  assert.equal(again.room.roomId, other.roomId);
  assert.equal(again.me.raid!.phase, 'in');
  await Promise.all([f.disconnect(), o.disconnect()]);
});

for (const how of ['shut down', 'closed'] as const) test(`the server is ${how} in the middle of a raid: they are out with what they carry`, async () => {
  const v = await veteran(secret('a'));
  const a = await Tab.join(RAID_ROOM, secret('a'));
  await a.go(true);
  a.give('mule12');
  if (how === 'closed') await a.front.disconnect(); else a.front.onBeforeShutdown();
  await until('everybody is out', () => a.left && !a.front);
  await frontConfig.soldiers.flush();
  assert.match(store.saves.get(v.id)!, /"id":"mule12"/);
});

test('war, raid, war with one token: everything exactly once', async () => {
  const war = await Tab.join(FRONT_ROOM, secret('a')), id = war.id;
  war.me.scrap = 500;
  war.give('vigil');
  assert.equal(stow(war.w, war.me, materialise(war.w, [{ id: 'hornet', qty: 1 }], war.me)[0]), 'stash');
  frontConfig.exchange.book.box.push({ n: 900, to: id, why: 'sold', id: 'vigil', price: 70, scrap: 70 });
  // Straight over, the first page still open.
  const raid = await Tab.join(RAID_ROOM, secret('a')), count = (s: Soldier, item: string) => [...s.inv.items.values(), ...stashOf(raid.w, s).pages.flatMap(p => [...p.items.values()])].filter(i => i.id === item).length;
  await until('the war let go', () => war.left);
  assert.ok(!war.w?.soldiers.has(id), 'one soldier, one place');
  assert.deepEqual([raid.me.scrap, count(raid.me, 'vigil'), count(raid.me, 'hornet')], [500, 1, 1]);
  assert.equal(raid.w.exchange, frontConfig.exchange.book);
  await raid.go(true);
  raid.give('mule12');
  const { fame } = raid.w;
  await raid.home();
  const back = await Tab.join(FRONT_ROOM, secret('a'));
  await until('the raid let go', () => raid.left);
  assert.deepEqual([back.me.scrap, count(back.me, 'vigil'), count(back.me, 'hornet'), count(back.me, 'mule12')], [500, 1, 1, 1]);
  assert.equal(back.w.fame, fame, 'one Hall of Fame: neither room can write an old one over it');
  assert.equal(back.w.exchange.box.filter(b => b.to === id).length, 1, 'what waits at the Broker is neither lost nor doubled');
  // Off to the war in the middle of a raid: it is lost, and never comes along.
  const twice = await Tab.join(RAID_ROOM, secret('a'));
  await twice.go(true);
  const end = await Tab.join(FRONT_ROOM, secret('a'));
  assert.deepEqual([end.me.scrap, count(end.me, 'vigil'), count(end.me, 'mule12'), count(end.me, 'hornet')], [500, 0, 0, 1]);
  assert.ok(end.me.alive && !end.me.raid);
});

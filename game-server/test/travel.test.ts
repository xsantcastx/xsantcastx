/**
 * One soldier through every gate on a real server, quicker than anybody can walk: join, leave, join, with a store that
 * takes its time. Whatever happens on the way, there is one of them, and everything they own is there exactly once.
 */
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { Client, type Room as ClientRoom } from '@colyseus/sdk';
import { matchMaker, type Server } from '@colyseus/core';
import { startServer } from '../src/index';
import { ExchangeKeeper } from '../src/exchange-store';
import { frontConfig, live, type FrontRoom } from '../src/front-room';
import { MemorySoldiers, type SoldierStore, soldierId, SoldierVault } from '../src/soldier-store';
import { placeInBag } from '../../src/app/warfare/sim/inventory';
import { materialise, sizer } from '../../src/app/warfare/sim/loot';
import { GATES } from '../../src/app/warfare/sim/places';
import { BATTLE_ROOM, FRONT_ROOM, RAID_ROOM, SIEGE_ROOM } from '../../src/app/warfare/sim/protocol';
import { MAP_PX, TILE } from '../../src/app/warfare/sim/rules';
import { stashOf, stow } from '../../src/app/warfare/sim/stash';
import type { Soldier } from '../../src/app/warfare/sim/world';

const port = 21000 + Math.floor(Math.random() * 11000), url = `ws://127.0.0.1:${port}`;
const secret = (c: string) => c.repeat(48);
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
let server: Server, store: MemorySoldiers;
const open: ClientRoom[] = [];
async function until(what: string, ok: () => boolean, ms = 6000): Promise<void> {
  for (const end = Date.now() + ms; !ok(); await sleep(15)) if (Date.now() > end) assert.fail(`timed out waiting for: ${what}`);
}
async function join(where: string, token: string, extra: object = {}): Promise<ClientRoom> {
  const room = await new Client(url).joinOrCreate(where, { name: 'Ana', token, ...extra });
  room.reconnection.enabled = false;
  room.onMessage('*', () => { /* not looked at here */ });
  open.push(room);
  return room;
}
const frontOf = (r: ClientRoom): FrontRoom => matchMaker.getLocalRoomById(r.roomId) as unknown as FrontRoom;
/** In that room and nowhere else. */
async function settled(r: ClientRoom, id: string): Promise<Soldier> {
  await until('the soldier', () => !!frontOf(r)?.players.has(id));
  assert.equal(live.get(id), frontOf(r));
  const rooms = await matchMaker.query({});
  const with_ = rooms.map(q => matchMaker.getLocalRoomById(q.roomId) as unknown as FrontRoom).filter(f => f?.world?.soldiers.has(id));
  assert.deepEqual(with_.map(f => f.roomId), [r.roomId], 'one soldier, one place');
  return frontOf(r).world.soldiers.get(id)!;
}
const slowly = (ms: number): SoldierStore => ({
  load: async id => { const v = await store.load(id); await sleep(Math.random() * ms); return v; }, // what was there when it was asked
  save: async (id, n, j) => { await sleep(Math.random() * ms); await store.save(id, n, j); },
});
function keepIn(s: SoldierStore): void { frontConfig.soldiers = new SoldierVault(s); frontConfig.exchange = new ExchangeKeeper(s, frontConfig.soldiers); }

before(async () => { frontConfig.bots = 0; server = await startServer(port, false); });
beforeEach(() => { store = new MemorySoldiers(); keepIn(store); });
test.afterEach(async () => { for (const r of open.splice(0)) { const f = frontOf(r); await r.leave().catch(() => {}); await f?.disconnect().catch(() => {}); } });
after(async () => { await server.gracefullyShutdown(false); });

/** Scrap, two guns in the bag and one in the stash. */
async function veteran(token: string): Promise<{ room: ClientRoom; id: string; has: string }> {
  const room = await join(FRONT_ROOM, token), id = soldierId(token)!, s = await settled(room, id), w = frontOf(room).world;
  s.scrap = 500;
  for (const g of ['vigil', 'mule12']) assert.ok(placeInBag(s.inv, sizer(w), materialise(w, [{ id: g, qty: 1 }], s)[0]));
  assert.equal(stow(w, s, materialise(w, [{ id: 'hornet', qty: 1 }], s)[0]), 'stash');
  return { room, id, has: owns(room, s) };
}
/** All they own, by name. */
function owns(r: ClientRoom, s: Soldier): string {
  const inv = s.raid?.away?.inv ?? s.inv, n: Record<string, number> = {};
  for (const i of [...inv.items.values(), ...stashOf(frontOf(r).world, s).pages.flatMap(p => [...p.items.values()])]) n[i.id] = (n[i.id] ?? 0) + i.qty;
  return JSON.stringify([s.scrap, Object.entries(n).sort(), s.guns.map(g => g.id)]);
}

for (const ms of [0, 250]) test(`through every gate at once, the store ${ms ? 'slow' : 'quick'}: nothing lost, nothing doubled`, async () => {
  if (ms) keepIn(slowly(ms));
  const { id, has } = await veteran(secret('a'));
  let last: ClientRoom | null = null;
  for (let lap = 0; lap < 4; lap++) for (const where of [RAID_ROOM, FRONT_ROOM, SIEGE_ROOM, FRONT_ROOM, BATTLE_ROOM, RAID_ROOM, SIEGE_ROOM, FRONT_ROOM]) {
    // Some leave first, some just go; some do not wait to be let in (a double press, a reload), and are turned away or not.
    if (lap % 2 && last) void last.leave().catch(() => {});
    const going = join(where, secret('a')).catch(() => null);
    if (lap < 2) last = await going ?? last; else await sleep(20 + lap * 15);
  }
  await sleep(ms * 3 + 200);
  const home = await join(FRONT_ROOM, secret('a')), s = await settled(home, id);
  assert.equal(owns(home, s), has);
  const w = frontOf(home).world;
  assert.ok(s.guns.every(g => w.armory.guns.get(g.serial)?.holder === id), 'their guns are theirs');
  await home.leave();
  frontOf(home).players.get(id)!.goneAt = 0;
  await until('off the front', () => !live.has(id));
  await frontConfig.soldiers.flush();
  await sleep(ms * 2);
  const back = await join(FRONT_ROOM, secret('a'));
  assert.equal(owns(back, await settled(back, id)), has, 'and what was written says the same');
});

test('a save made elsewhere while the first door is still reading is not run over by what it read', async () => {
  const { id } = await veteran(secret('a'));
  const war = open.pop()!, f = frontOf(war);
  await war.leave(); await f.disconnect();
  await until('gone', () => !live.has(id));
  let hold = 700;
  keepIn({ load: async i => { const v = await store.load(i), ms = hold; hold = 0; await sleep(ms); return v; }, save: (i, n, j) => store.save(i, n, j) });
  const first = join(FRONT_ROOM, secret('a')).catch(() => null); // reads the old one, slowly
  await sleep(150);
  const raid = await join(RAID_ROOM, secret('a')), s = await settled(raid, id);
  s.scrap = 777;
  const home = await join(FRONT_ROOM, secret('a'));
  await first;
  assert.equal((await settled(home, id)).scrap, 777);
});

test('the vault: what was saved while somebody was reading is what they get', async () => {
  const v = new SoldierVault({ load: async i => { const was = await store.load(i); await sleep(60); return was; }, save: (i, n, j) => store.save(i, n, j) });
  await store.save('p1', 'Ana', '{"scrap":1}');
  const reading = v.load('p1');
  await sleep(10);
  await v.save('p1', 'Ana', '{"scrap":2}');
  assert.deepEqual(await reading, { scrap: 2 });
});

test('home from a trip you stand at its gate; still standing on the front you stay where you are; nonsense is ignored', async () => {
  const { room, id } = await veteran(secret('a'));
  await join(RAID_ROOM, secret('a'));
  await until('the war let go', () => !frontOf(room)?.world.soldiers.has(id));
  const g = GATES.find(q => q.id === 'raid')!, home = await join(FRONT_ROOM, secret('a'), { from: 'raid' }), s = await settled(home, id);
  assert.ok(Math.hypot(s.x - g.x, s.y - g.y) < 1.5 * TILE, 'at the gate');
  assert.ok(Math.cos(s.aim - Math.atan2(MAP_PX / 2 - s.y, MAP_PX / 2 - s.x)) > 0.99, 'facing the camp');
  // Out in the streets the line drops; whoever comes back says they come from a gate.
  Object.assign(s, { x: MAP_PX / 2 + 700, y: MAP_PX / 2, inSafe: false, shieldUntil: Infinity });
  home.connection.close(4999);
  await until('the server noticed', () => frontOf(home).players.get(id)?.client === null);
  const back = await join(FRONT_ROOM, secret('a'), { from: 'siege' });
  assert.equal(await settled(back, id), s, 'the same soldier');
  assert.ok(Math.hypot(s.x - MAP_PX / 2 - 700, s.y - MAP_PX / 2) < TILE);
  for (const from of ['war', 7, { x: 1 }, ['raid'], 'x'.repeat(5000)]) await settled(await join(FRONT_ROOM, secret('b'), { from }), soldierId(secret('b'))!);
});

test('no gate is a way out of a fight', async () => {
  const { room, id, has } = await veteran(secret('a')), s = await settled(room, id), w = frontOf(room).world;
  Object.assign(s, { x: MAP_PX / 2 + 700, y: MAP_PX / 2, inSafe: false, shieldUntil: Infinity, combatUntil: w.time + 60 });
  for (const where of [RAID_ROOM, SIEGE_ROOM, BATTLE_ROOM]) await assert.rejects(join(where, secret('a'), { from: 'raid' }), where);
  assert.equal(await settled(room, id), s, 'still there');
  // The page gone, and back at the same front: the same fight.
  await room.leave();
  const again = await join(FRONT_ROOM, secret('a'), { from: 'raid' });
  assert.equal(await settled(again, id), s);
  s.combatUntil = 0;
  const raid = await join(RAID_ROOM, secret('a'));
  assert.equal(owns(raid, await settled(raid, id)), has);
});

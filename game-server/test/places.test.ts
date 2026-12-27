/** Haven hears how many players are in the other places and what is on there: numbers only, only in Haven, only when it changed. */
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { Client, type Room as ClientRoom } from '@colyseus/sdk';
import { matchMaker, type Server } from '@colyseus/core';
import { BATTLE_ROOM, FRONT_ROOM, RAID_ROOM, SIEGE_ROOM } from '../../src/app/warfare/sim/protocol';
import { cleanPlaces, type PlacesMsg } from '../../src/app/warfare/sim/places-news';
import { MAP_PX } from '../../src/app/warfare/sim/rules';
import { SIEGE } from '../../src/app/warfare/sim/siege';
import { frontConfig, type FrontRoom } from '../src/front-room';
import { startServer } from '../src/index';
import { placesNow, rooms } from '../src/places';
import { MemorySoldiers, SoldierVault } from '../src/soldier-store';

const port = 28000 + Math.floor(Math.random() * 2000);
interface Seat { room: ClientRoom; id: string; told: PlacesMsg[] }
let server: Server;
const seats: Seat[] = [];

async function join(where: string, c: string): Promise<Seat> {
  const room = await new Client(`ws://127.0.0.1:${port}`).joinOrCreate(where, { name: `Secret${c}`, token: c.repeat(48) });
  room.reconnection.enabled = false;
  const seat: Seat = { room, id: '', told: [] };
  room.onMessage('*', () => {});
  room.onMessage('welcome', (m: { id: string }) => { seat.id = m.id; });
  room.onMessage('places', (m: PlacesMsg) => { seat.told.push(m); });
  seats.push(seat);
  await until('the welcome', () => !!seat.id);
  return seat;
}
async function until(what: string, ok: () => boolean): Promise<void> {
  for (let i = 0; i < 400; i++) { if (ok()) return; await new Promise(r => setTimeout(r, 20)); }
  assert.fail(`never: ${what}`);
}
const front = (s: Seat) => matchMaker.getLocalRoomById(s.room.roomId) as unknown as FrontRoom;
const last = (s: Seat): PlacesMsg => s.told[s.told.length - 1] ?? {};
/** Look at the other places now, not in five seconds. */
const look = (s: Seat) => { front(s).players.get(s.id)!.placesAt = -Infinity; };

before(async () => {
  frontConfig.soldiers = new SoldierVault(new MemorySoldiers());
  server = await startServer(port, false);
});
after(async () => { for (const s of seats) await s.room.leave().catch(() => 0); await server?.gracefullyShutdown(false); });

test('nobody out there: nothing is said', async () => {
  const me = await join(FRONT_ROOM, 'a');
  await new Promise(r => setTimeout(r, 400));
  assert.equal(me.told.length, 0);
});

test('players in the other places are counted, bots are not, and nobody is named', async () => {
  const [me] = seats, a = await join(SIEGE_ROOM, 'b');
  await join(SIEGE_ROOM, 'c');
  await join(BATTLE_ROOM, 'd');
  await join(RAID_ROOM, 'e');
  look(me);
  await until('all three places', () => { look(me); return !!last(me).raid && !!last(me).battle && last(me).siege?.[0] === 2; });
  const m = last(me);
  assert.deepEqual(m.raid, [1]);
  assert.equal(m.battle![0], 1);
  assert.equal(m.battle![4] + m.battle![5] + m.battle![6], 1, 'one player on one side, whatever the bots do');
  const left = m.siege![2] - front(me).world.time;
  assert.ok(m.siege![1] === 0 && left > 0 && left <= SIEGE.readyS + 1, `the night begins in ${left} s on Haven's own clock`);
  assert.deepEqual(cleanPlaces(m), m, 'the browser takes it as it is');
  const said = JSON.stringify(m);
  for (const s of seats) assert.ok(!said.includes(s.id) && !said.includes('Secret'));
  assert.ok(said.length < 120, `${said.length} characters`);
  assert.equal(a.told.length, 0, 'only Haven is told');
});

test('the same again is not sent, and out in the streets nothing is', async () => {
  const [me] = seats, n = me.told.length;
  for (let i = 0; i < 10; i++) { look(me); await new Promise(r => setTimeout(r, 40)); }
  assert.equal(me.told.length, n);
  const s = front(me).world.soldiers.get(me.id)!;
  s.x = MAP_PX / 2 + 640;
  await seats[4].room.leave();
  await until('the raid is empty', () => !placesNow(0).raid);
  look(me);
  await new Promise(r => setTimeout(r, 300));
  assert.equal(me.told.length, n);
  s.x = MAP_PX / 2;
  await until('told on coming home', () => !last(me).raid && !!last(me).siege);
});

test('a closed room is forgotten', async () => {
  const gone = front(seats[3]);
  assert.ok(rooms.has(gone));
  await gone.disconnect();
  await until('it is gone', () => !rooms.has(gone));
  assert.equal(placesNow(0).battle, undefined);
});

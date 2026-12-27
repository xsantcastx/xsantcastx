/** Zombies vs Humans online: two friends land in one round among bots, know what they may, and only its pay is saved (trip.test.ts). */
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { Client, type Room as ClientRoom } from '@colyseus/sdk';
import { matchMaker, type Server } from '@colyseus/core';
import { type BagStateMsg, SIEGE_ROOM, type RosterMsg, type SnapshotMsg } from '../../src/app/warfare/sim/protocol';
import { forge, payAsh } from '../../src/app/warfare/sim/anvil';
import { lightLantern } from '../../src/app/warfare/sim/secret';
import type { LookMsg } from '../../src/app/warfare/sim/online';
import { randomLook } from '../../src/app/warfare/sim/zombie-look';
import { humansOf, SIEGE, type SiegeView } from '../../src/app/warfare/sim/siege';
import { frontConfig } from '../src/front-room';
import { startServer } from '../src/index';
import type { SiegeRoom } from '../src/siege-room';
import { MemorySoldiers, soldierId, SoldierVault } from '../src/soldier-store';

const port = 26000 + Math.floor(Math.random() * 2000);
const token = (c: string) => c.repeat(48);
interface Seat { room: ClientRoom; id: string; view: SiegeView | null; roster: RosterMsg; events: string[]; secret: string[]; bag: BagStateMsg | null; looks: LookMsg }
let server: Server, room: SiegeRoom, a: Seat, b: Seat;

async function join(name: string, secret: string): Promise<Seat> {
  const r = await new Client(`ws://127.0.0.1:${port}`).joinOrCreate(SIEGE_ROOM, { name, token: secret });
  const seat: Seat = { room: r, id: '', view: null, roster: {}, events: [], secret: [], bag: null, looks: {} };
  r.onMessage('*', () => {});
  r.onMessage('welcome', (m: { id: string }) => { seat.id = m.id; });
  r.onMessage('roster', (m: RosterMsg) => { seat.roster = m; });
  r.onMessage('siege', (m: SiegeView) => { seat.view = m; });
  r.onMessage('snap', (m: SnapshotMsg) => { for (const e of m.e) { if (e.type === 'siege') seat.events.push(e.what); if (e.type === 'secret') seat.secret.push(e.what); } });
  r.onMessage('look', (m: LookMsg) => { Object.assign(seat.looks, m); });
  r.onMessage('bag', (m: BagStateMsg) => { seat.bag = m; });
  return seat;
}
async function until(what: string, ok: () => boolean): Promise<void> {
  for (let i = 0; i < 150; i++) { if (ok()) return; await new Promise(r => setTimeout(r, 20)); }
  assert.fail(`never: ${what}`);
}

before(async () => {
  frontConfig.soldiers = new SoldierVault(new MemorySoldiers());
  server = await startServer(port, false);
  a = await join('Alpha', token('a'));
  b = await join('Bravo', token('b'));
  room = matchMaker.getLocalRoomById(a.room.roomId) as unknown as SiegeRoom;
});
after(async () => { await a?.room.leave(); await b?.room.leave(); await server?.gracefullyShutdown(false); });

test('friends share a round, in the places of two bots', async () => {
  assert.equal(a.room.roomId, b.room.roomId);
  await until('both know the round', () => !!a.view && !!b.view && !!b.id);
  assert.equal(a.view!.phase, 'ready');
  assert.equal(a.view!.humans, SIEGE.seats);
  assert.equal(room.world.soldiers.size, SIEGE.seats);
  assert.ok(a.roster[b.id], 'each is on the other\'s roster');
});

test('each knows their own Ash, the Anvil\'s place, their gun\'s level, and only the secrets near them', async () => {
  const w = room.world, me = w.soldiers.get(a.id)!, q = w.siege!.secret!;
  payAsh(w, me, 300);
  await until('the Ash', () => a.view?.ash === 300 && b.view?.ash === 0);
  assert.deepEqual(a.view!.anvil, [q.anvil.x, q.anvil.y]);
  me.x = q.lanterns[0].x; me.y = q.lanterns[0].y;
  await until('the lantern beside you', () => !!a.view?.secret?.near.some(t => t[0] === 'lantern' && t[1] === q.lanterns[0].x));
  assert.ok(a.view!.secret!.near.length < 7, 'never the whole list');
  forge(w, me, 1);
  await until('the level', () => Object.values(a.bag?.forged ?? {}).includes(1));
  me.usePressed = false;
  lightLantern(w, me);
  await until('everybody hears of a lantern', () => a.secret.includes('lantern') && b.secret.includes('lantern'));
});

test('you start with a copy of your own gun, and a friend is told which zombie you made', async () => {
  const look = randomLook(() => 0.99);
  a.room.send('bag', { op: 'bring', gun: { weapon: 'hornet', atts: { optic: 'red_dot' } }, look });
  await until('the gun', () => room.world.soldiers.get(a.id)!.guns[0].id === 'hornet');
  await until('the bag says so', () => !!a.bag && JSON.stringify(a.bag).includes('red_dot'));
  room.world.soldiers.get(b.id)!.x = room.world.soldiers.get(a.id)!.x;
  room.world.soldiers.get(b.id)!.y = room.world.soldiers.get(a.id)!.y;
  await until('the friend sees the gun', () => b.looks[a.id]?.guns[0] === 'hornet');
  assert.equal(b.looks[a.id].zombie, undefined, 'still a human');
});

test('whoever asks turns first, and everybody hears it', async () => {
  a.room.send('bag', { op: 'siege', do: 'first', on: true });
  await until('the server heard', () => a.view?.eager === true);
  assert.equal(b.view!.eager, undefined, 'nobody else is told who asked');
  room.world.time = room.world.siege!.until;
  await until('the news', () => a.events.includes('first') && b.events.includes('first'));
  assert.ok(room.world.soldiers.get(a.id)!.risen);
  Object.assign(room.world.soldiers.get(b.id)!, { x: room.world.soldiers.get(a.id)!.x, y: room.world.soldiers.get(a.id)!.y });
  await until('the friend knows my zombie', () => b.looks[a.id]?.zombie?.body === randomLook(() => 0.99).body);
  await until('the dead smell the living', () => !!a.view?.scent);
  assert.equal(b.view!.scent, undefined, 'the living do not');
});

test('the next night begins for the same friends, and only the pay of the last one is in the store', async () => {
  for (const s of humansOf(room.world)) s.alive = false;
  await until('the result', () => b.view?.phase === 'over' && !!b.view.board);
  assert.equal(b.view!.win, 'dead');
  a.room.send('bag', { op: 'siege', do: 'again' });
  await new Promise(r => setTimeout(r, 100));
  assert.equal(room.world.siege!.round, 1, 'nobody skips it for the others');
  room.world.siege!.until = room.world.time;
  await until('a new night', () => a.view?.phase === 'ready' && b.view?.phase === 'ready');
  assert.equal(humansOf(room.world).length, SIEGE.seats);
  await frontConfig.soldiers.flush();
  const kept = await frontConfig.soldiers.load(soldierId(token('a'))!) as { dead?: boolean; scrap: number; items?: unknown };
  assert.ok(kept.dead && kept.scrap > 0 && !kept.items, 'their pay, and none of what they had in here');
});

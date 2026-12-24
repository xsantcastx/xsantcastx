/** Zombies vs Humans online: two friends land in one round among bots, know what they may, and nothing of it is saved. */
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { Client, type Room as ClientRoom } from '@colyseus/sdk';
import { matchMaker, type Server } from '@colyseus/core';
import { SIEGE_ROOM, type RosterMsg, type SnapshotMsg } from '../../src/app/warfare/sim/protocol';
import { humansOf, SIEGE, type SiegeView } from '../../src/app/warfare/sim/siege';
import { frontConfig } from '../src/front-room';
import { startServer } from '../src/index';
import type { SiegeRoom } from '../src/siege-room';
import { MemorySoldiers, soldierId, SoldierVault } from '../src/soldier-store';

const port = 26000 + Math.floor(Math.random() * 2000);
const token = (c: string) => c.repeat(48);
interface Seat { room: ClientRoom; id: string; view: SiegeView | null; roster: RosterMsg; events: string[] }
let server: Server, room: SiegeRoom, a: Seat, b: Seat;

async function join(name: string, secret: string): Promise<Seat> {
  const r = await new Client(`ws://127.0.0.1:${port}`).joinOrCreate(SIEGE_ROOM, { name, token: secret });
  const seat: Seat = { room: r, id: '', view: null, roster: {}, events: [] };
  r.onMessage('*', () => {});
  r.onMessage('welcome', (m: { id: string }) => { seat.id = m.id; });
  r.onMessage('roster', (m: RosterMsg) => { seat.roster = m; });
  r.onMessage('siege', (m: SiegeView) => { seat.view = m; });
  r.onMessage('snap', (m: SnapshotMsg) => { for (const e of m.e) if (e.type === 'siege') seat.events.push(e.what); });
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

test('whoever asks turns first, and everybody hears it', async () => {
  a.room.send('bag', { op: 'siege', do: 'first', on: true });
  await until('the server heard', () => a.view?.eager === true);
  assert.equal(b.view!.eager, undefined, 'nobody else is told who asked');
  room.world.time = room.world.siege!.until;
  await until('the news', () => a.events.includes('first') && b.events.includes('first'));
  assert.ok(room.world.soldiers.get(a.id)!.risen);
  await until('the dead smell the living', () => !!a.view?.scent);
  assert.equal(b.view!.scent, undefined, 'the living do not');
});

test('the next night begins for the same friends, and leaves nothing in the store', async () => {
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
  assert.equal(await frontConfig.soldiers.load(soldierId(token('a'))!), null);
});

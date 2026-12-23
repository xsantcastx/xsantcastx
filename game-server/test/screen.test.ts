/** Haven's war screen online: only whoever asked and stands safe in Haven gets pictures, a minute old, never of their own party's ground. */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { Client, type Room as ClientRoom } from '@colyseus/sdk';
import { matchMaker, type Server } from '@colyseus/core';
import { startServer } from '../src/index';
import { frontConfig, type FrontRoom } from '../src/front-room';
import { MemorySink } from '../src/ledger-sink';
import { FRONT_ROOM, type WelcomeMsg } from '../../src/app/warfare/sim/protocol';
import { STREAK_KILLS } from '../../src/app/warfare/sim/bounty';
import type { RecapView } from '../../src/app/warfare/sim/recap';
import { MAP_PX, TILE } from '../../src/app/warfare/sim/rules';
import { type CamMsg, SCREEN } from '../../src/app/warfare/sim/warscreen';
import { step } from '../../src/app/warfare/sim/world';

const port = 21000 + Math.floor(Math.random() * 11000);
let server: Server;
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
before(async () => { frontConfig.sink = new MemorySink(); frontConfig.bots = 0; server = await startServer(port, false); });
after(async () => { await server.gracefullyShutdown(false); });

interface Seat { room: ClientRoom; id: string; cams: CamMsg[]; recap: RecapView | null; looks: Set<string>; kinds: Set<string> }
async function join(name: string): Promise<Seat> {
  const room = await new Client(`ws://127.0.0.1:${port}`).joinOrCreate(FRONT_ROOM, { name });
  const seat: Seat = { room, id: '', cams: [], recap: null, looks: new Set(), kinds: new Set() };
  room.onMessage('*', (type, m) => {
    seat.kinds.add(type as string);
    if (type === 'welcome') seat.id = (m as WelcomeMsg).id;
    else if (type === 'cam') seat.cams.push(m as CamMsg);
    else if (type === 'recap') seat.recap = m as RecapView;
    else if (type === 'look') for (const id of Object.keys(m as object)) seat.looks.add(id);
  });
  for (const end = Date.now() + 4000; !seat.id; await sleep(15)) if (Date.now() > end) assert.fail('no welcome');
  return seat;
}

test('the war screen: asked for, in Haven, a minute late, and dark where your party was', async () => {
  const ana = await join('Ana'), vex = await join('Vex');
  const front = matchMaker.getLocalRoomById(ana.room.roomId) as unknown as FrontRoom, w = front.world, C = MAP_PX / 2;
  w.zombies.length = 0; w.spawnCheckAt = Infinity;
  const me = w.soldiers.get(ana.id)!, them = w.soldiers.get(vex.id)!;
  Object.assign(them, { x: C + 38 * TILE, y: C, inSafe: false, shieldUntil: Infinity, kills: STREAK_KILLS });
  for (let i = 0; i < (SCREEN.delay + 2) * 60; i++) step(w, 1 / 60);
  await sleep(400);
  assert.equal(ana.kinds.has('cam'), false, 'nobody gets pictures without asking');

  for (const junk of [null, 'on', { on: 'yes' }, { next: true }]) ana.room.send('watch', junk);
  await sleep(200);
  assert.equal(ana.kinds.has('cam'), false);

  ana.room.send('watch', { on: true, next: false });
  await sleep(700);
  const pics = ana.cams.flatMap(m => m.pics);
  assert.ok(pics.length >= 3, `${pics.length} pictures`);
  assert.ok(pics.every(p => p.t <= w.time - SCREEN.delay + 0.01), 'all a minute old');
  assert.equal(pics.at(-1)!.on?.id, vex.id);
  assert.ok(ana.looks.has(vex.id), 'told how they are dressed');
  assert.equal(ana.recap?.me.kills, 0);

  // Out in the streets the pictures stop.
  me.inSafe = false; me.x = C - 20 * TILE;
  await sleep(150);
  ana.cams.length = 0;
  await sleep(500);
  assert.equal(ana.cams.length, 0);

  // Home again, but having just been beside them: that ground stays dark.
  Object.assign(me, { x: them.x - 12 * TILE, y: C });
  for (let i = 0; i < 120; i++) step(w, 1 / 60);
  Object.assign(me, { x: C, y: C, inSafe: true, combatUntil: 0 });
  await sleep(700);
  const after = ana.cams.flatMap(m => m.pics);
  assert.ok(after.length >= 2);
  assert.ok(after.every(p => !p.on && p.yours === 1 && !p.s.length));

  ana.room.send('watch', { on: false, next: false });
  await sleep(200);
  ana.cams.length = 0;
  await sleep(400);
  assert.equal(ana.cams.length, 0, 'getting up ends it');
  await ana.room.leave(); await vex.room.leave();
});

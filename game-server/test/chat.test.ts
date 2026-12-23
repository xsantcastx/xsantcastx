/**
 * Chat and parties through a real front server and two real Colyseus clients:
 *  1. A Front line reaches both; the ledger keeps its channel and length, the moderation log the words.
 *  2. The rate limit lets three through at once, then asks the sender to slow down.
 *  3. Swearing is masked before anyone sees it.
 *  4. Party: invite, accept, the member's position sent through a wall, no friendly fire; a forged
 *     accept without an invite does nothing; leave; report.
 */
import { test, after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Client, type Room as ClientRoom } from '@colyseus/sdk';
import { matchMaker, type Server } from '@colyseus/core';
import { startServer } from '../src/index';
import { frontConfig, type FrontRoom } from '../src/front-room';
import { MemorySink } from '../src/ledger-sink';
import { MemoryModerationSink } from '../src/moderation-sink';
import { circleFree } from '../../src/app/warfare/sim/map';
import { AWARENESS, MAP_PX, SOLDIER_RADIUS, TILE, VISION_RANGE } from '../../src/app/warfare/sim/rules';
import { inSafeZone, lineOfSight, type World } from '../../src/app/warfare/sim/world';
import { partyOf } from '../../src/app/warfare/sim/party';
import { FRONT_ROOM, type ChatLineMsg, type InviteMsg, type SnapshotMsg, type SysMsg } from '../../src/app/warfare/sim/protocol';

const sink = new MemorySink();
const mod = new MemoryModerationSink();
// Below the range the system hands to outgoing connections: a taken port makes the server wait for ever.
const port = 21000 + Math.floor(Math.random() * 11000);
let server: Server;
let a: ClientRoom, b: ClientRoom, room: FrontRoom;
const chats = new Map<string, ChatLineMsg[]>();
const sys = new Map<string, SysMsg[]>();
const invites = new Map<string, InviteMsg[]>();
const lastSnap = new Map<string, SnapshotMsg>();
const aims = new Map<string, number>();
const fire = new Map<string, boolean>();
let seq = 0;
let pump: NodeJS.Timeout;

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
async function until(what: string, ok: () => boolean, ms = 4000): Promise<void> {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) assert.fail(`timed out waiting for: ${what}`);
    await sleep(20);
  }
}
const list = <T>(m: Map<string, T[]>, id: string) => m.get(id) ?? (m.set(id, []), m.get(id)!);

const open = (w: World, x: number, y: number) =>
  x > TILE * 3 && y > TILE * 3 && x < MAP_PX - TILE * 3 && y < MAP_PX - TILE * 3 &&
  circleFree(w.map, x, y, SOLDIER_RADIUS + 2) && !inSafeZone(x, y, w.time) && !inSafeZone(x, y, w.time + 60);

function wallPair(w: World): { ax: number; ay: number; bx: number; by: number } {
  for (let ay = TILE * 4; ay < MAP_PX - TILE * 4; ay += TILE / 2) {
    for (let ax = TILE * 4; ax < MAP_PX - TILE * 4; ax += TILE / 2) {
      if (!open(w, ax, ay)) continue;
      const bx = ax + TILE * 6, by = ay;
      if (TILE * 6 > AWARENESS && TILE * 6 < VISION_RANGE && open(w, bx, by) && !lineOfSight(w, ax, ay, bx, by)) return { ax, ay, bx, by };
    }
  }
  throw new Error('no pair found');
}

before(async () => {
  frontConfig.sink = sink;
  frontConfig.moderation = mod;
  frontConfig.bots = 0;
  frontConfig.ledgerFlushMs = 200;
  server = await startServer(port, false);
  a = await new Client(`ws://127.0.0.1:${port}`).joinOrCreate(FRONT_ROOM, { name: 'Alpha' });
  b = await new Client(`ws://127.0.0.1:${port}`).joinOrCreate(FRONT_ROOM, { name: 'Bravo' });
  for (const r of [a, b]) {
    r.onMessage('chat', (m: ChatLineMsg) => list(chats, r.sessionId).push(m));
    r.onMessage('sys', (m: SysMsg) => list(sys, r.sessionId).push(m));
    r.onMessage('invite', (m: InviteMsg) => list(invites, r.sessionId).push(m));
    r.onMessage('snap', (m: SnapshotMsg) => lastSnap.set(r.sessionId, m));
    r.onMessage('welcome', () => {});
    r.onMessage('roster', () => {});
  }
  room = matchMaker.getLocalRoomById(a.roomId) as unknown as FrontRoom;
  room.world.zombies.length = 0;
  room.world.spawnCheckAt = Infinity;
  pump = setInterval(() => {
    seq++;
    for (const r of [a, b]) r.send('input', { seq, mx: 0, my: 0, aim: aims.get(r.sessionId) ?? 0, fire: fire.get(r.sessionId) ?? false, reload: false, swap: null });
  }, 16);
});

after(async () => {
  clearInterval(pump);
  await a?.leave();
  await b?.leave();
  await server?.gracefullyShutdown(false);
});

test('a Front line reaches both; the ledger keeps the length, the moderation log the words', async () => {
  a.send('chat', { ch: 'front', text: '  hold the north gate\u0007 ' });
  await until('both hear it', () => list(chats, a.sessionId).length === 1 && list(chats, b.sessionId).length === 1);
  const got = list(chats, b.sessionId)[0];
  assert.equal(got.text, 'hold the north gate');
  assert.equal(got.name, 'Alpha');
  assert.equal(got.ch, 'front');
  await until('the chat row in the ledger', () => sink.rows.some(r => r.kind === 'chat'));
  const row = sink.rows.find(r => r.kind === 'chat')!;
  assert.equal(row.channel, 'front');
  assert.equal(row.n, 'hold the north gate'.length);
  assert.ok(!JSON.stringify(sink.rows).includes('north gate'), 'the words never reach the ledger');
  assert.equal(mod.lines[0].text, 'hold the north gate');
});

test('rate limit: three at once, then slow down', async () => {
  await sleep(3100); // a full bucket
  chats.clear(); sys.clear();
  for (let i = 0; i < 5; i++) b.send('chat', { ch: 'front', text: `line ${i}` });
  await until('the slow-down line', () => list(sys, b.sessionId).some(m => m.key === 'warfare.chat.slow'));
  await sleep(150);
  assert.equal(list(chats, a.sessionId).length, 3);
  // Over 140 characters is cut, not refused.
  await sleep(1100);
  b.send('chat', { ch: 'front', text: 'x'.repeat(400) });
  await until('the long line', () => list(chats, a.sessionId).length === 4);
  assert.equal(list(chats, a.sessionId)[3].text.length, 140);
});

test('swearing is masked before anyone sees it', async () => {
  await sleep(1100);
  chats.clear();
  a.send('chat', { ch: 'front', text: 'what the fuck was that' });
  await until('the masked line', () => list(chats, b.sessionId).length === 1);
  assert.equal(list(chats, b.sessionId)[0].text, 'what the *** was that');
  assert.ok(mod.lines.some(l => l.masked && l.text.includes('fuck')), 'moderators see what was typed');
});

test('party: invite, accept, position through a wall, no friendly fire, leave, report', async () => {
  await sleep(3100);
  sys.clear();
  // A forged accept with no invite does nothing.
  b.send('party', { op: 'accept' });
  await until('expired line', () => list(sys, b.sessionId).some(m => m.key === 'warfare.party.expired'));
  assert.equal(partyOf(room.world, b.sessionId), null);

  a.send('party', { op: 'invite', to: b.sessionId });
  await until('the invite', () => list(invites, b.sessionId).length === 1);
  assert.equal(list(invites, b.sessionId)[0].name, 'Alpha');
  b.send('party', { op: 'accept' });
  await until('both in one party', () => !!partyOf(room.world, a.sessionId) && partyOf(room.world, a.sessionId) === partyOf(room.world, b.sessionId));
  assert.ok(list(sys, a.sessionId).some(m => m.key === 'warfare.party.joined' && m.vars?.['name'] === 'Bravo'));

  // Behind a wall: not in A's soldiers, but in A's party view with its position.
  const p = wallPair(room.world);
  const sa = room.world.soldiers.get(a.sessionId)!, sb = room.world.soldiers.get(b.sessionId)!;
  sa.x = p.ax; sa.y = p.ay; sb.x = p.bx; sb.y = p.by;
  aims.set(a.sessionId, 0);
  lastSnap.delete(a.sessionId);
  await until('a snapshot', () => lastSnap.has(a.sessionId));
  lastSnap.delete(a.sessionId);
  await until('a second snapshot', () => lastSnap.has(a.sessionId));
  const snap = lastSnap.get(a.sessionId)!;
  assert.ok(!snap.s.some(v => v[0] === b.sessionId), 'B is behind a wall');
  const mate = snap.party?.m.find(m => m[0] === b.sessionId);
  assert.ok(mate, 'B is in the party view');
  assert.ok(Math.abs(mate![2] - p.bx) < 1 && Math.abs(mate![3] - p.by) < 1, 'with B\'s position');
  assert.equal(mate!.length, 5, 'position only: id, name, x, y, alive');

  // No friendly fire: A empties a burst into B in the open.
  sb.x = sa.x + 60; sb.y = sa.y;
  if (!circleFree(room.world.map, sb.x, sb.y, SOLDIER_RADIUS)) { sb.x = sa.x; sb.y = sa.y; }
  sb.shieldUntil = 0; sa.shieldUntil = 0;
  const hp = sb.hp;
  fire.set(a.sessionId, true);
  await sleep(400);
  fire.set(a.sessionId, false);
  assert.ok(sa.guns[sa.active].ammo < 30 || sa.reloadUntil > 0, 'A did fire');
  assert.equal(sb.hp, hp, 'a party member is never hurt by a party member');

  // Leave: both told, party gone (a party of one disbands).
  sys.clear();
  b.send('party', { op: 'leave' });
  await until('left lines', () => list(sys, a.sessionId).some(m => m.key === 'warfare.party.left'));
  assert.equal(partyOf(room.world, a.sessionId), null);
  await until('party rows', () => ['partyCreate', 'partyJoin', 'partyLeave', 'partyInvite'].every(k => sink.rows.some(r => r.kind === k)));

  // Report: a row with B's recent lines, and the reporter is told.
  await sleep(1100);
  a.send('report', { id: b.sessionId });
  await until('the report row', () => mod.reports.length === 1);
  assert.equal(mod.reports[0].targetName, 'Bravo');
  assert.ok(mod.reports[0].recent.length > 0);
});

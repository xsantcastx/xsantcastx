/**
 * End-to-end: a real front server on a local port, two real Colyseus clients.
 *  1. A soldier hidden behind a wall is absent from the other client's snapshot (no wallhack).
 *  2. The same soldier in clear sight is present.
 *  3. A kill reaches the ledger sink.
 */
import { test, after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Client, type Room as ClientRoom } from '@colyseus/sdk';
import { matchMaker, type Server } from '@colyseus/core';
import { startServer } from '../src/index';
import { frontConfig, type FrontRoom } from '../src/front-room';
import { MemorySink } from '../src/ledger-sink';
import { circleFree } from '../../src/app/warfare/sim/map';
import { AWARENESS, MAP_PX, SOLDIER_RADIUS, TILE, VISION_RANGE } from '../../src/app/warfare/sim/rules';
import { canSee, inSafeZone, lineOfSight, type World } from '../../src/app/warfare/sim/world';
import { applyMeDelta, FRONT_ROOM, meDelta, sanitizeInput, type MeView, type SnapshotMsg } from '../../src/app/warfare/sim/protocol';

const sink = new MemorySink();
// Below the range the system hands to outgoing connections: a taken port makes the server wait for ever.
const port = 21000 + Math.floor(Math.random() * 11000);
let server: Server;
let a: ClientRoom, b: ClientRoom, room: FrontRoom;
const lastSnap = new Map<string, SnapshotMsg>();
const meViews = new Map<string, MeView>();
const aims = new Map<string, number>();
const fire = new Map<string, boolean>();
let seq = 0;
let pump: NodeJS.Timeout;

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
async function until(what: string, ok: () => boolean, ms = 4000): Promise<void> {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) assert.fail(`timed out waiting for: ${what} (ticks ${(room as any)?.ticks}, snaps ${[...lastSnap.keys()]})`);
    await sleep(20);
  }
}
/** A snapshot for `r` that the server sent after this call. */
async function freshSnap(r: ClientRoom): Promise<SnapshotMsg> {
  lastSnap.delete(r.sessionId);
  await until('a snapshot', () => lastSnap.has(r.sessionId));
  // One more, so it reflects a full step with the latest inputs.
  lastSnap.delete(r.sessionId);
  await until('a second snapshot', () => lastSnap.has(r.sessionId));
  return lastSnap.get(r.sessionId)!;
}

const open = (w: World, x: number, y: number) =>
  x > TILE * 3 && y > TILE * 3 && x < MAP_PX - TILE * 3 && y < MAP_PX - TILE * 3 &&
  circleFree(w.map, x, y, SOLDIER_RADIUS + 2) && !inSafeZone(x, y, w.time) && !inSafeZone(x, y, w.time + 60);

/** Two open spots in cone range of each other, with a wall between (hidden) or without (seen). */
function findPair(w: World, wall: boolean): { ax: number; ay: number; bx: number; by: number } {
  for (let ay = TILE * 4; ay < MAP_PX - TILE * 4; ay += TILE / 2) {
    for (let ax = TILE * 4; ax < MAP_PX - TILE * 4; ax += TILE / 2) {
      if (!open(w, ax, ay)) continue;
      for (const d of [TILE * 5, TILE * 7]) {
        const bx = ax + d, by = ay;
        if (d <= AWARENESS || d >= VISION_RANGE || !open(w, bx, by)) continue;
        if (lineOfSight(w, ax, ay, bx, by) !== wall) return { ax, ay, bx, by };
      }
    }
  }
  throw new Error('no pair found on the map');
}

function place(id: string, x: number, y: number): void {
  const s = room.world.soldiers.get(id)!;
  s.x = x; s.y = y;
}

/** At once after joining: the first snapshot has the whole soldier, the rest only what changed. */
function listen(r: ClientRoom): void {
  r.onMessage('snap', (m: SnapshotMsg) => {
    // Like the real client: fold your soldier's delta into the full view (sim/protocol.ts).
    meViews.set(r.sessionId, applyMeDelta(meViews.get(r.sessionId) ?? null, m.me)!);
    lastSnap.set(r.sessionId, m);
  });
  r.onMessage('welcome', () => {});
  r.onMessage('roster', () => {});
}

before(async () => {
  frontConfig.sink = sink;
  frontConfig.bots = 0;
  frontConfig.ledgerFlushMs = 200;
  server = await startServer(port, false);
  const ca = new Client(`ws://127.0.0.1:${port}`);
  const cb = new Client(`ws://127.0.0.1:${port}`);
  a = await ca.joinOrCreate(FRONT_ROOM, { name: 'Alpha' });
  listen(a);
  b = await cb.joinOrCreate(FRONT_ROOM, { name: 'Bravo' });
  listen(b);
  assert.equal(a.roomId, b.roomId, 'both clients share one front');
  room = matchMaker.getLocalRoomById(a.roomId) as unknown as FrontRoom;
  // A quiet front: no Walkers in the way.
  room.world.zombies.length = 0;
  room.world.spawnCheckAt = Infinity;
  // Both clients send inputs every 16 ms like a real client: stand still, aim where told.
  pump = setInterval(() => {
    seq++;
    for (const r of [a, b]) {
      r.send('input', { seq, mx: 0, my: 0, aim: aims.get(r.sessionId) ?? 0, fire: fire.get(r.sessionId) ?? false, reload: false, swap: null });
    }
  }, 16);
});

after(async () => {
  clearInterval(pump);
  await a?.leave();
  await b?.leave();
  await server?.gracefullyShutdown(false);
});

test('a soldier behind a wall is not in the other client\'s snapshot', async () => {
  const p = findPair(room.world, true);
  place(a.sessionId, p.ax, p.ay);
  place(b.sessionId, p.bx, p.by);
  aims.set(a.sessionId, 0); // facing straight at B, through the wall
  const snap = await freshSnap(a);
  const me = room.world.soldiers.get(a.sessionId)!;
  assert.equal(canSee(room.world, me, p.bx, p.by), false, 'the sim agrees B is hidden');
  assert.ok(!snap.s.some(v => v[0] === b.sessionId), 'B must not be sent to A');
  assert.ok(Math.abs(meViews.get(a.sessionId)!.x - p.ax) < 1, 'A sees itself where it was put');
});

test('the same soldier in clear sight is in the snapshot', async () => {
  const p = findPair(room.world, false);
  place(a.sessionId, p.ax, p.ay);
  place(b.sessionId, p.bx, p.by);
  aims.set(a.sessionId, 0);
  const snap = await freshSnap(a);
  assert.ok(snap.s.some(v => v[0] === b.sessionId), 'B is sent to A');
  // B faces away from A (aim 0, A is behind it, out of the awareness circle): A is not sent to B.
  aims.set(b.sessionId, 0);
  const snapB = await freshSnap(b);
  assert.ok(!snapB.s.some(v => v[0] === a.sessionId), 'A is behind B and not sent to B');
});

test('a kill reaches the ledger sink', async () => {
  const p = findPair(room.world, false);
  place(a.sessionId, p.ax, p.ay);
  place(b.sessionId, p.ax + 60, p.ay);
  aims.set(a.sessionId, 0);
  await sleep(100); // both leave the safe zone and get the walk-out shield; then drop it
  const victim = room.world.soldiers.get(b.sessionId)!;
  victim.shieldUntil = 0;
  victim.hp = 1;
  fire.set(a.sessionId, true);
  await until('the kill row in the sink', () => sink.rows.some(r => r.kind === 'kill' && r.actor === a.sessionId && r.target === b.sessionId));
  fire.set(a.sessionId, false);
  const kill = sink.rows.find(r => r.kind === 'kill')!;
  assert.equal(kill.front, a.roomId);
  assert.equal(kill.weapon, 'ridgeback');
  assert.ok(sink.rows.some(r => r.kind === 'death' && r.actor === b.sessionId), 'the death is stored too');
  assert.ok(sink.rows.some(r => r.kind === 'shot' && r.actor === a.sessionId), 'shots are stored');
  // Rows arrive in order and none is lost.
  const seqs = sink.rows.map(r => r.seq);
  assert.deepEqual(seqs, [...seqs].sort((x, y) => x - y));
  assert.equal(new Set(seqs).size, seqs.length);
  assert.equal(seqs[seqs.length - 1] - seqs[0] + 1, seqs.length, 'no gaps in the stored rows');
});

test('inputs are clamped and junk is rejected', () => {
  assert.equal(sanitizeInput(null), null);
  assert.equal(sanitizeInput({ mx: 1 }), null, 'no seq');
  assert.equal(sanitizeInput({ seq: 1.5 }), null);
  const i = sanitizeInput({ seq: 3, mx: 50, my: 50, aim: Infinity, fire: 'yes', reload: 1, swap: 7 })!;
  assert.ok(Math.hypot(i.mx, i.my) <= 1 + 1e-9, 'no speed hack');
  assert.equal(i.aim, 0);
  assert.equal(i.fire, false);
  assert.equal(i.reload, false);
  assert.equal(i.swap, null);
});

test('your own soldier is sent whole once, then only what changed', () => {
  const full: MeView = {
    x: 10, y: 20, aim: 0.5, hp: 100, alive: true, respawnAt: 0, guns: [['ridgeback', 30], ['warden', 12]], active: 0,
    nextShotAt: 0, reloadUntil: 0, combatUntil: 0, shieldUntil: 0, inSafe: true, kills: 0, zombieKills: 0, killedBy: null, infectedUntil: 0,
    stance: 'stand', armour: 0, maxArmour: 0, planks: 0, risen: null, busy: null, daily: [0, 0, 0, 0],
  };
  assert.deepEqual(meDelta(null, full), full, 'the first snapshot is complete');
  const moved: MeView = { ...full, x: 11, guns: [['ridgeback', 29], ['warden', 12]] };
  const d = meDelta(full, moved);
  assert.deepEqual(Object.keys(d).sort(), ['guns', 'x'], 'only the changed fields travel');
  assert.deepEqual(applyMeDelta(full, d), moved, 'the client rebuilds the full view');
  assert.equal(applyMeDelta(null, d), null, 'a delta without a full view first is not trusted');
});

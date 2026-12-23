/** The Arena with friends: a real server, two browsers with Lucky. The front's clock is wound on by hand. */
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { Client, type Room as ClientRoom } from '@colyseus/sdk';
import { matchMaker, type Server } from '@colyseus/core';
import { startServer } from '../src/index';
import { frontConfig, type FrontRoom } from '../src/front-room';
import { MemorySink } from '../src/ledger-sink';
import { MemorySoldiers, SoldierVault } from '../src/soldier-store';
import { FRONT_ROOM, type SnapshotMsg, type WelcomeMsg } from '../../src/app/warfare/sim/protocol';
import type { ArenaMsg } from '../../src/app/warfare/sim/arena';
import { inPit } from '../../src/app/warfare/sim/rules';

const port = 21000 + Math.floor(Math.random() * 11000);
let server: Server, store: MemorySoldiers;
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
async function until(what: string, ok: () => boolean, ms = 4000): Promise<void> {
  for (const end = Date.now() + ms; !ok(); await sleep(15)) if (Date.now() > end) assert.fail(`timed out waiting for: ${what}`);
}

class Tab {
  room!: ClientRoom;
  id = '';
  arena: ArenaMsg | null = null;
  snap!: SnapshotMsg;
  static all: Tab[] = [];
  static async join(name: string): Promise<Tab> {
    const t = new Tab();
    t.room = await new Client(`ws://127.0.0.1:${port}`).joinOrCreate(FRONT_ROOM, { name, token: name[0].repeat(48) });
    t.room.reconnection.enabled = false;
    t.room.onMessage('*', (type, m) => {
      if (type === 'welcome') t.id = (m as WelcomeMsg).id;
      if (type === 'snap') t.snap = m as SnapshotMsg;
      if (type === 'arena') t.arena = m as ArenaMsg;
    });
    Tab.all.push(t);
    await until('the welcome', () => !!t.id && !!t.snap);
    return t;
  }
  op(o: object): void { this.room.send('bag', { op: 'arena', ...o }); }
  get front(): FrontRoom { return matchMaker.getLocalRoomById(this.room.roomId) as unknown as FrontRoom; }
  get me() { return this.front.world.soldiers.get(this.id)!; }
}

before(async () => {
  frontConfig.sink = new MemorySink();
  frontConfig.bots = 0;
  server = await startServer(port, false);
});
beforeEach(() => { store = new MemorySoldiers(); frontConfig.soldiers = new SoldierVault(store); });
test.afterEach(async () => { for (const t of Tab.all.splice(0)) { const f = t.front; await t.room.leave().catch(() => {}); await f?.disconnect().catch(() => {}); } });
after(async () => { await server.gracefullyShutdown(false); });

test('two friends and a bystander: bets go in, the fight is seen by whoever watches, the winner\'s side is paid', async () => {
  const [ana, ben, cid] = [await Tab.join('Ana'), await Tab.join('Ben'), await Tab.join('Cid')], w = ana.front.world;
  for (const t of [ana, ben, cid]) t.me.scrap = 200;
  for (const t of [ana, ben]) t.op({ do: 'watch' });
  await until('the first fight on the board', () => ana.arena?.phase === 'bets' && ana.arena.crowd[0] > 0);
  assert.equal(cid.arena, null, 'nobody else is told');
  cid.op({ do: 'watch' });
  await until('the bystander sees it', () => !!cid.arena);
  ana.op({ do: 'fight', size: 1 });
  await until('Ana in red', () => ben.arena?.sides[0][0]?.id === ana.id);
  ben.op({ do: 'fight', size: 1 });
  await until('Ben in blue', () => cid.arena?.sides[1][0]?.id === ben.id);
  ben.op({ do: 'bet', side: 0, pay: 50 }); // against himself: no
  ana.op({ do: 'bet', side: 0, pay: 50 });
  cid.op({ do: 'bet', side: 1, pay: 100 });
  await until('both bets', () => ana.arena?.bets.length === 2);
  assert.equal(ben.me.scrap, 200);
  w.arena.until = w.time;
  await until('the pit', () => !!ana.me.pit && !!ben.me.pit);
  await until('the bystander sees both', () => cid.snap.s.filter(v => inPit(v[1], v[2])).length === 2);
  assert.ok(!inPit(cid.me.x, cid.me.y));
  for (let n = 0; w.arena.phase === 'fight'; await sleep(20)) { assert.ok(++n < 400); if (w.time > w.arena.goAt && !w.arena.next) ben.me.alive = false; else if (w.arena.next) w.arena.next = w.time; else w.arena.goAt = w.time; }
  assert.equal(ana.me.scrap, 150 + Math.floor(150 * 0.95));
  assert.equal(cid.me.scrap, 100);
  w.arena.until = w.time;
  await until('back in Haven', () => !ana.me.pit && !ben.me.pit && ben.me.alive && ben.me.inSafe);
});

test('the server sleeps in the middle of a fight: bets back, and the saved soldier has their own guns', async () => {
  const ana = await Tab.join('Ana'), w = ana.front.world, front = ana.front;
  ana.me.scrap = 200;
  ana.op({ do: 'watch' });
  await until('bets', () => ana.arena?.phase === 'bets');
  ana.op({ do: 'fight', size: 1 });
  await until('a seat', () => ana.arena?.sides[0][0]?.id === ana.id);
  w.arena.until = w.time;
  await until('the pit', () => !!ana.me.pit);
  const id = ana.id;
  front.onBeforeShutdown();
  await until('the save', () => store.saves.has(id));
  const save = JSON.parse(JSON.stringify(store.saves.get(id)));
  assert.ok(JSON.stringify(save).includes('ridgeback'));
  assert.ok(!JSON.stringify(save).includes('"pit"'));
});

test('a line that drops in a fight: the soldier fights on, and is saved whole when nobody comes back', async () => {
  const [ana, ben] = [await Tab.join('Ana'), await Tab.join('Ben')], w = ana.front.world, front = ana.front;
  for (const t of [ana, ben]) { t.me.scrap = 200; t.op({ do: 'watch' }); }
  await until('bets', () => ana.arena?.phase === 'bets');
  ana.op({ do: 'fight', size: 1 }); ben.op({ do: 'fight', size: 1 });
  await until('two seats', () => ana.arena?.sides.flat().filter(q => q.house === undefined).length === 2);
  w.arena.until = w.time;
  await until('the pit', () => !!ana.me.pit);
  const p = front.players.get(ana.id)!, id = ana.id;
  ana.room.connection.close(4999);
  await until('the server noticing', () => p.client === null);
  p.goneAt -= 60_000;
  await sleep(1200);
  assert.ok(w.soldiers.has(id), 'still in it');
  ben.op({ do: 'leave' }); // gives it up
  await until('the end of it', () => w.arena.phase === 'result');
  await until('off the front', () => !w.soldiers.has(id));
  await until('the save', () => store.saves.has(id));
  assert.ok(!JSON.stringify(store.saves.get(id)).includes('"serial":"pit"'));
});

/** The day's Scrap from your base (sim/basepay.ts), over real sockets: once a day, kept with the soldier, and a liar gets nothing more. */
import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { Client, type Room as ClientRoom } from '@colyseus/sdk';
import { matchMaker, type Server } from '@colyseus/core';
import { ExchangeKeeper } from '../src/exchange-store';
import { frontConfig, type FrontRoom } from '../src/front-room';
import { startServer } from '../src/index';
import { MemorySoldiers, SoldierVault } from '../src/soldier-store';
import { BASE_PAY } from '../../src/app/warfare/sim/basepay';
import { FRONT_ROOM } from '../../src/app/warfare/sim/protocol';
import { MAP_PX } from '../../src/app/warfare/sim/rules';
import type { WarEvent } from '../../src/app/warfare/sim/world';

const port = 21000 + Math.floor(Math.random() * 11000), token = 'b'.repeat(48);
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
let server: Server, store: MemorySoldiers;
async function until(what: string, ok: () => boolean, ms = 4000): Promise<void> {
  for (const end = Date.now() + ms; !ok(); await sleep(15)) if (Date.now() > end) assert.fail(`timed out waiting for: ${what}`);
}

class Tab {
  room!: ClientRoom;
  id = '';
  readonly paid: number[] = [];
  static all: Tab[] = [];
  static async join(who = token): Promise<Tab> {
    const t = new Tab();
    t.room = await new Client(`ws://127.0.0.1:${port}`).joinOrCreate(FRONT_ROOM, { name: 'Bea', token: who });
    t.room.reconnection.enabled = false;
    t.room.onMessage('*', (type, m) => {
      if (type === 'welcome') t.id = m.id;
      else if (type === 'snap') for (const e of m.e as WarEvent[]) if (e.type === 'basePay') t.paid.push(e.n);
    });
    Tab.all.push(t);
    await until('the welcome', () => !!t.id);
    return t;
  }
  get front(): FrontRoom { return matchMaker.getLocalRoomById(this.room.roomId) as unknown as FrontRoom; }
  get me() { return this.front.world.soldiers.get(this.id)!; }
  haven(): this { Object.assign(this.me, { x: MAP_PX / 2, y: MAP_PX / 2 }); return this; }
}

before(async () => { frontConfig.bots = 0; server = await startServer(port, false); });
beforeEach(() => {
  store = new MemorySoldiers();
  frontConfig.soldiers = new SoldierVault(store);
  frontConfig.exchange = new ExchangeKeeper(store, frontConfig.soldiers);
});
test.afterEach(async () => { for (const t of Tab.all.splice(0)) { const f = t.front; await t.room.leave().catch(() => {}); await f?.disconnect().catch(() => {}); } });
after(async () => { await server.gracefullyShutdown(false); });

test('your base pays once a day, also after you left and came back', async () => {
  const a = (await Tab.join()).haven(), had = a.me.scrap ?? 0;
  a.room.send('bag', { op: 'basepay', level: 99 }); // nonsense is thrown away
  a.room.send('bag', { op: 'basepay', level: 2 });
  a.room.send('bag', { op: 'basepay', level: 3 });
  await until('both answers', () => a.paid.length === 2);
  assert.deepEqual(a.paid, [BASE_PAY[1], 0]);
  assert.equal(a.me.scrap, had + BASE_PAY[1]);
  const id = a.id, day = a.me.basePay;
  await a.room.leave();
  await until('the save', () => JSON.parse(store.saves.get(id) ?? '{}').basePay === day);
  const b = (await Tab.join()).haven();
  assert.equal(b.me.scrap, had + BASE_PAY[1]);
  b.room.send('bag', { op: 'basepay', level: 3 });
  await until('the answer', () => b.paid.length === 1);
  assert.equal(b.paid[0], 0);
  assert.equal(b.me.scrap, had + BASE_PAY[1]);
  b.me.basePay = day! - 1; // yesterday
  b.room.send('bag', { op: 'basepay', level: 1 });
  await until('a new day', () => b.paid.length === 2);
  assert.equal(b.me.scrap, had + BASE_PAY[1] + BASE_PAY[0]);
});

test('nobody else hears of it, and outside Haven there is none', async () => {
  const a = (await Tab.join()).haven(), b = (await Tab.join('c'.repeat(48))).haven(), had = b.me.scrap ?? 0;
  a.room.send('bag', { op: 'basepay', level: 1 });
  await until('the pay', () => a.paid.length === 1);
  b.me.x = 200;
  b.room.send('bag', { op: 'basepay', level: 1 });
  await sleep(200);
  assert.deepEqual(b.paid, []);
  assert.equal(b.me.scrap ?? 0, had);
});

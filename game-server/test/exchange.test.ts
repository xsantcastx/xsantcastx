/**
 * The Exchange between two real players, and the one thing it must never do: leave a gun or its Scrap in two places,
 * or in none, when the server dies in the middle of a deal.
 */
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { Client, type Room as ClientRoom } from '@colyseus/sdk';
import { matchMaker, type Server } from '@colyseus/core';
import { startServer } from '../src/index';
import { ExchangeKeeper } from '../src/exchange-store';
import { frontConfig, type FrontRoom } from '../src/front-room';
import { MemorySink } from '../src/ledger-sink';
import { MemorySoldiers, SoldierVault, type SoldierStore } from '../src/soldier-store';
import { FRONT_ROOM } from '../../src/app/warfare/sim/protocol';
import type { MarketMsg } from '../../src/app/warfare/sim/exchange';
import { placeInBag } from '../../src/app/warfare/sim/inventory';
import { statsOf } from '../../src/app/warfare/sim/ledger';
import { materialise, sizer } from '../../src/app/warfare/sim/loot';
import { HAVEN_KEEPERS, MAP_PX, TILE } from '../../src/app/warfare/sim/rules';
import type { WarEvent } from '../../src/app/warfare/sim/world';

const port = 21000 + Math.floor(Math.random() * 11000);
let server: Server, store: MemorySoldiers;
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
async function until(what: string, ok: () => boolean, ms = 4000): Promise<void> {
  for (const end = Date.now() + ms; !ok(); await sleep(15)) if (Date.now() > end) assert.fail(`timed out waiting for: ${what}`);
}

class Tab {
  room!: ClientRoom;
  id = '';
  market: MarketMsg | null = null;
  readonly events: WarEvent[] = [];
  static all: Tab[] = [];
  static async join(name: string, token?: string): Promise<Tab> {
    const t = new Tab();
    t.room = await new Client(`ws://127.0.0.1:${port}`).joinOrCreate(FRONT_ROOM, { name, token });
    t.room.reconnection.enabled = false;
    t.room.onMessage('*', (type, m) => {
      if (type === 'welcome') t.id = m.id;
      else if (type === 'market') t.market = m;
      else if (type === 'snap') t.events.push(...m.e);
    });
    Tab.all.push(t);
    await until('the welcome', () => !!t.id);
    return t;
  }
  get front(): FrontRoom { return matchMaker.getLocalRoomById(this.room.roomId) as unknown as FrontRoom; }
  get me() { return this.front.world.soldiers.get(this.id)!; }
  /** Beside the Broker, with service behind them. */
  atBroker(scrap = 0): this {
    const k = HAVEN_KEEPERS.find(q => q.id === 'broker')!;
    Object.assign(this.me, { x: MAP_PX / 2 + (k.dx + 1) * TILE, y: MAP_PX / 2 + k.dy * TILE, scrap });
    statsOf(this.front.world.ledger, this.id).zombieKills = 50;
    return this;
  }
  gun(id = 'vigil'): number {
    const w = this.front.world, inst = materialise(w, [{ id, qty: 1 }], this.me)[0];
    assert.ok(placeInBag(this.me.inv, sizer(w), inst));
    return inst.uid;
  }
  guns(id = 'vigil') { return [...this.me.inv.items.values()].filter(i => i.id === id); }
}

before(async () => { frontConfig.sink = new MemorySink(); frontConfig.bots = 0; server = await startServer(port, false); });
beforeEach(() => {
  store = new MemorySoldiers();
  frontConfig.soldiers = new SoldierVault(store);
  frontConfig.exchange = new ExchangeKeeper(store, frontConfig.soldiers);
});
test.afterEach(async () => { for (const t of Tab.all.splice(0)) { const f = t.front; await t.room.leave().catch(() => {}); await f?.disconnect().catch(() => {}); } });
after(async () => { await server.gracefullyShutdown(false); });

const secret = (c: string) => c.repeat(48);
const saved = (id: string) => JSON.parse(store.saves.get(id) ?? 'null');

test('one player sells a gun, another buys it: it moves once, the tax is gone, and both files say so', async () => {
  const a = (await Tab.join('Ana', secret('a'))).atBroker(), b = (await Tab.join('Ben', secret('b'))).atBroker(5000);
  const uid = a.gun();
  a.room.send('bag', { op: 'xsell', uid, price: 700 });
  await until('the offer on the other screen', () => !!b.market?.offers.some(o => o.id === 'vigil' && o.name === 'Ana' && !o.bot));
  assert.equal(a.guns().length, 0, 'it left the seller at once');
  assert.ok(!JSON.stringify(b.market).includes(a.id), 'nobody learns the seller\'s id');
  const offer = b.market!.offers.find(o => o.name === 'Ana')!;
  b.room.send('bag', { op: 'xbuy', n: offer.n });
  b.room.send('bag', { op: 'xbuy', n: offer.n }); // twice, as a double click does
  await until('the gun', () => b.guns().length === 1);
  assert.equal(b.me.scrap, 4300);
  assert.equal(b.front.world.armory.guns.get(b.guns()[0].serial!)?.owners.at(-1)?.how, 'bought');
  await until('the news', () => a.events.some(e => e.type === 'market' && e.what === 'sold' && e.n === 686));
  assert.ok(!b.events.some(e => e.type === 'market' && e.who === a.id), 'and only the seller hears it');
  a.room.send('bag', { op: 'xcollect' });
  await until('the Scrap', () => a.me.scrap === 686);
  await until('both files', () => saved(a.id)?.scrap === 686 && saved(b.id)?.scrap === 4300);
  assert.ok(saved(b.id).items.some((i: { id: string }) => i.id === 'vigil') && !saved(a.id).items.some((i: { id: string }) => i.id === 'vigil'));
  await frontConfig.exchange.run();
  const file = saved('exchange');
  assert.deepEqual(file.owed, {});
  assert.ok(!file.book.offers.some((o: { by: string | null }) => o.by) && !file.book.box.length);
});

test('a player who is not saved cannot trade, and a fresh one needs service first', async () => {
  const g = (await Tab.join('Nobody')).atBroker(5000), f = (await Tab.join('Fresh', secret('f'))).atBroker(5000);
  statsOf(f.front.world.ledger, f.id).zombieKills = 0;
  await until('the Broker\'s answer', () => g.market?.closed === 'guest' && f.market?.closed === 'service');
  for (const t of [g, f]) t.room.send('bag', { op: 'xbuy', n: t.market!.offers[0].n });
  await sleep(150);
  assert.deepEqual([g.me.scrap, f.me.scrap], [5000, 5000]);
});

test('an offer outlives its owner\'s visit and the server, and what it earned waits for them', async () => {
  const a = (await Tab.join('Ana', secret('a'))).atBroker();
  a.room.send('bag', { op: 'xsell', uid: a.gun(), price: 700 });
  await until('the offer', () => !!a.market?.offers.some(o => o.mine));
  const front = a.front;
  await a.room.leave();
  await front.disconnect();
  await frontConfig.exchange.run();
  frontConfig.exchange = new ExchangeKeeper(store, frontConfig.soldiers); // the server slept and woke
  await frontConfig.exchange.open();
  const b = (await Tab.join('Ben', secret('b'))).atBroker(700);
  await until('the offer', () => !!b.market?.offers.some(o => o.name === 'Ana'));
  b.room.send('bag', { op: 'xbuy', n: b.market!.offers.find(o => o.name === 'Ana')!.n });
  await until('the gun', () => b.guns().length === 1);
  const back = await Tab.join('Ana', secret('a'));
  assert.equal(back.guns().length, 0);
  await until('the news', () => back.events.some(e => e.type === 'market' && e.what === 'sold'));
});

test('the server dies at any write of a deal: the gun and the Scrap are each in exactly one place', async () => {
  // A disk that stops for good after `n` writes, then a new server on what it holds.
  for (let n = 0; n < 5; n++) {
    const disk = new MemorySoldiers();
    let left = n;
    const dying: SoldierStore = { load: id => disk.load(id), save: async (id, name, json) => { if (left-- <= 0) throw new Error('dead'); await disk.save(id, name, json); } };
    await disk.save('pA', 'Ana', JSON.stringify({ has: 'gun' }));
    const vault = new SoldierVault(dying), keeper = new ExchangeKeeper(dying, vault), quiet = console.error;
    console.error = () => {};
    keeper.book.offers.push({ n: 1, side: 'sell', by: 'pA', name: 'Ana', goods: { id: 'vigil' }, price: 700, at: 0 });
    keeper.book.rev++;
    keeper.deal('pA', 'Ana', JSON.stringify({ has: 'nothing' }));
    assert.ok(keeper.takes('pA', 'Ana', JSON.stringify({ has: 'nothing', later: true })), 'an everyday save waits for the deal');
    await keeper.run();
    console.error = quiet;
    const again = new SoldierVault(disk), woken = new ExchangeKeeper(disk, again);
    await woken.open();
    const inBook = woken.book.offers.length, inBag = ((await again.load('pA')) as { has: string }).has === 'gun' ? 1 : 0;
    assert.equal(inBook + inBag, 1, `after ${n} writes`);
  }
});

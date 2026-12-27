/**
 * What the Long Night and the Front pay the soldier kept in Haven: once a round, onto their newest save and nothing
 * else on it, wherever they went and whatever the disk is doing. Real server, real sockets; time is moved by hand.
 */
import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { Client, type Room as ClientRoom } from '@colyseus/sdk';
import { matchMaker, type Server } from '@colyseus/core';
import { ExchangeKeeper } from '../src/exchange-store';
import { frontConfig, type FrontRoom, live } from '../src/front-room';
import { startServer } from '../src/index';
import { MemorySink } from '../src/ledger-sink';
import { MemorySoldiers, soldierId, SoldierVault } from '../src/soldier-store';
import { BATTLE_ROOM, FRONT_ROOM, SIEGE_ROOM } from '../../src/app/warfare/sim/protocol';
import { humansOf } from '../../src/app/warfare/sim/siege';
import { battlePay, creditSave, siegePay, type TripPay } from '../../src/app/warfare/sim/trip';

const port = 21000 + Math.floor(Math.random() * 11000);
const secret = (c: string) => c.repeat(48);
const idOf = (c: string) => soldierId(secret(c))!;
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
async function until(what: string, ok: () => boolean, ms = 4000): Promise<void> {
  for (const end = Date.now() + ms; !ok(); await sleep(15)) if (Date.now() > end) assert.fail(`timed out waiting for: ${what}`);
}

/** A disk that can be made to wait. */
class SlowSoldiers extends MemorySoldiers {
  hold: Promise<void> | null = null;
  readHold: Promise<void> | null = null;
  override async save(id: string, name: string, json: string): Promise<void> { await this.hold; await super.save(id, name, json); }
  override async load(id: string): Promise<unknown> { const was = await super.load(id); await this.readHold; return was; }
}
const gate = () => { let open!: () => void; const wait = new Promise<void>(r => { open = r; }); return { open, wait }; };

let server: Server, store: SlowSoldiers, sink: MemorySink;
const tabs: Tab[] = [];
class Tab {
  id = '';
  private constructor(readonly room: ClientRoom) {}
  static async join(where: string, c?: string): Promise<Tab> {
    const room = await new Client(`ws://127.0.0.1:${port}`).joinOrCreate(where, { name: `P${c ?? ''}`, ...(c ? { token: secret(c) } : {}) });
    const t = new Tab(room);
    room.reconnection.enabled = false;
    room.onMessage('*', (type, m) => { if (type === 'welcome') t.id = m.id; });
    tabs.push(t);
    await until('the welcome', () => !!t.id);
    return t;
  }
  get host(): FrontRoom { return matchMaker.getLocalRoomById(this.room.roomId) as unknown as FrontRoom; }
}
const saved = (id: string) => JSON.parse(store.saves.get(id) ?? 'null');
const rows = () => sink.rows.filter(r => r.kind === 'tripPay');

/** The round under way ends now; what it pays each soldier by the board everybody sees. */
async function end(host: FrontRoom): Promise<(id: string) => TripPay> {
  const w = host.world, g = w.siege, b = w.battle;
  if (g) {
    if (g.phase === 'ready') { g.until = w.time; await until('the night', () => w.siege!.phase === 'night'); }
    g.until = w.time;
    await until('the end', () => w.siege!.phase === 'over');
    const alive = new Set(humansOf(w).map(s => s.id));
    return id => siegePay(g.board!.find(r => r[0] === id), g.win, alive.has(id) ? 'humans' : 'dead');
  }
  if (b!.phase === 'ready') { b!.until = w.time; await until('the fight', () => w.battle!.phase === 'fight'); }
  b!.zones[0].owner = 'humans';
  b!.until = w.time;
  await until('the end', () => w.battle!.phase === 'over');
  return id => battlePay(b!.board!.find(r => r[0] === id), b!.win);
}
async function next(host: FrontRoom): Promise<void> {
  const r = () => host.world.siege ?? host.world.battle!, n = r().round;
  r().until = host.world.time;
  await until('the next round', () => r().round === n + 1);
}

before(async () => { frontConfig.bots = 0; server = await startServer(port, false); });
beforeEach(() => {
  frontConfig.sink = sink = new MemorySink();
  store = new SlowSoldiers();
  frontConfig.soldiers = new SoldierVault(store);
  frontConfig.exchange = new ExchangeKeeper(store, frontConfig.soldiers);
});
test.afterEach(async () => { for (const t of tabs.splice(0)) { const h = t.host; await t.room.leave().catch(() => {}); await h?.disconnect().catch(() => {}); } });
after(async () => { await server.gracefullyShutdown(false); });

for (const where of [SIEGE_ROOM, BATTLE_ROOM]) {
  test(`${where}: each round pays once, onto the save and nothing else on it`, async () => {
    // A soldier with a life in the war behind them.
    const war = await Tab.join(FRONT_ROOM, 'a'), front = war.host;
    front.world.soldiers.get(war.id)!.scrap = 700;
    await war.room.leave(); await front.disconnect(); await frontConfig.soldiers.flush();
    const old = saved(idOf('a'));
    assert.equal(old.scrap, 700);
    assert.ok(old.items.length);

    const a = await Tab.join(where, 'a'), b = await Tab.join(where, 'b'), guest = await Tab.join(where), host = a.host;
    assert.notEqual(host.world.soldiers.get(a.id)!.scrap, 700, 'the soldier of the war is not the one in here');
    const pay = await end(host), first = pay(a.id), hers = pay(b.id);
    assert.ok(first.scrap > 0 && hers.scrap > 0);
    await until('both files', () => saved(a.id)?.scrap === 700 + first.scrap && !!saved(b.id));
    assert.deepEqual(saved(a.id), JSON.parse(JSON.stringify(creditSave(old, first))), 'everything else as it was, names and all');
    assert.deepEqual(saved(b.id), JSON.parse(JSON.stringify(creditSave(null, hers))), 'somebody new has it waiting');
    assert.equal(saved(guest.id), null);
    await sleep(150);
    assert.equal(saved(a.id).scrap, 700 + first.scrap, 'once');
    await host.flushLedger();
    assert.deepEqual(rows().map(r => [r.actor, r.name, r.n]).sort(), [[a.id, where === SIEGE_ROOM ? 'siege' : 'battle', first.scrap], [b.id, where === SIEGE_ROOM ? 'siege' : 'battle', hers.scrap]].sort());

    await next(host);
    const again = (await end(host))(a.id);
    await until('the second pay', () => saved(a.id).scrap === 700 + first.scrap + again.scrap);

    // And the war finds it.
    const home = await Tab.join(FRONT_ROOM, 'a');
    assert.equal(home.host.world.soldiers.get(a.id)!.scrap, 700 + first.scrap + again.scrap);
  });
}

test('away for a moment is paid, gone before the end is not, and whoever comes for the result alone gets nothing', async () => {
  const a = await Tab.join(SIEGE_ROOM, 'a'), b = await Tab.join(SIEGE_ROOM, 'b'), c = await Tab.join(SIEGE_ROOM, 'c'), host = a.host;
  await a.room.leave();
  await b.room.leave();
  await until('both are away', () => !host.players.get(a.id)!.client && !host.players.get(b.id)!.client);
  host.players.get(b.id)!.goneAt = 0;
  await until('one is gone for good', () => !host.players.has(b.id));
  const pay = await end(host);
  const late = await Tab.join(SIEGE_ROOM, 'd');
  assert.equal(late.host, host);
  await sleep(150);
  assert.equal(saved(a.id)?.scrap, pay(a.id).scrap);
  assert.equal(saved(c.id)?.scrap, pay(c.id).scrap);
  assert.equal(saved(b.id), null);
  assert.equal(saved(late.id), null);
});

test('whoever went on to the war is not paid late, and what they did there is never written over', async () => {
  const a = await Tab.join(SIEGE_ROOM, 'a'), keep = await Tab.join(SIEGE_ROOM, 'b'), night = a.host;
  const war = await Tab.join(FRONT_ROOM, 'a');
  assert.equal(live.get(a.id), war.host);
  await end(night);
  await until('the other one\'s pay', () => !!saved(keep.id));
  assert.ok(!saved(a.id)?.scrap);
  war.host.world.soldiers.get(a.id)!.scrap = 900;
  await next(night);
  const back = await Tab.join(SIEGE_ROOM, 'a'); // straight back: the war writes them down on the way
  assert.equal(back.host, night);
  const pay = (await end(night))(a.id);
  await until('the pay on the newest save', () => saved(a.id).scrap === 900 + pay.scrap);
  assert.ok(saved(a.id).items.length, 'with all they carried');
});

test('a deal still on its way to the disk carries the pay with it', async () => {
  const id = idOf('a'), disk = gate();
  store.hold = disk.wait;
  frontConfig.exchange.deal(id, 'Pa', JSON.stringify({ v: 1, dead: true, scrap: 500, pity: 2 }));
  const a = await Tab.join(BATTLE_ROOM, 'a');
  const pay = (await end(a.host))(id);
  assert.equal((frontConfig.exchange.waiting(id) as { scrap: number }).scrap, 500 + pay.scrap);
  disk.open();
  await frontConfig.exchange.run();
  assert.equal(saved(id).scrap, 500 + pay.scrap);
  assert.equal(saved(id).pity, 2);
  assert.equal(frontConfig.exchange.waiting(id), null);
});

test('a save nobody can read stays as it is', async () => {
  const odd = JSON.stringify({ v: 99, treasure: 'yes' });
  store.saves.set(idOf('a'), odd);
  const a = await Tab.join(SIEGE_ROOM, 'a');
  await end(a.host);
  await sleep(100);
  assert.equal(store.saves.get(a.id), odd);
  await a.host.flushLedger();
  assert.equal(rows().length, 0);
});

test('experience from before the skill book is still theirs', async () => {
  store.saves.set(idOf('a'), JSON.stringify({ v: 1, dead: true, scrap: 5, pity: 0, growth: { points: 400, perks: {} } }));
  const a = await Tab.join(SIEGE_ROOM, 'a'), pay = (await end(a.host))(a.id);
  await until('the pay', () => saved(a.id).scrap === 5 + pay.scrap);
  assert.equal(saved(a.id).skills.xp, 400 + pay.xp);
});

test('the server goes down the moment a round is over: the pay is on the disk before the players leave', async () => {
  const a = await Tab.join(SIEGE_ROOM, 'a'), host = a.host, disk = gate();
  let gone = false;
  a.room.onLeave(() => { gone = true; });
  store.hold = disk.wait;
  const pay = (await end(host))(a.id);
  host.onBeforeShutdown();
  await sleep(100);
  assert.ok(!gone && !saved(a.id));
  disk.open();
  await until('they are let go', () => gone);
  assert.equal(saved(a.id).scrap, pay.scrap);
  assert.equal(rows().length, 1);
});

test('a save written while an older one is being read is the one that is read', async () => {
  const disk = gate(), vault = frontConfig.soldiers;
  store.saves.set('p1', '{"n":1}');
  store.readHold = disk.wait;
  const read = vault.load('p1');
  await vault.save('p1', 'P', '{"n":2}');
  assert.ok(!vault.has('p1'));
  disk.open();
  assert.deepEqual(await read, { n: 2 });
});

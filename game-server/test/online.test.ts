/**
 * Playing with friends on a server that sleeps: who you are, what is kept, and that the browser's world is told
 * everything the solo game would show. Real server, real sockets; time is moved by hand where a wait would be long.
 */
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { Client, type Room as ClientRoom } from '@colyseus/sdk';
import { matchMaker, type Server } from '@colyseus/core';
import { startServer } from '../src/index';
import { frontConfig, type FrontRoom } from '../src/front-room';
import { Firestore, FirestoreLedger, FirestoreSoldiers } from '../src/firestore';
import { MemorySink } from '../src/ledger-sink';
import { FileSoldiers, MemorySoldiers, soldierId, SoldierVault, type SoldierStore } from '../src/soldier-store';
import { FRONT_ROOM, LEAVE, type RosterMsg, type SnapshotMsg, type WelcomeMsg } from '../../src/app/warfare/sim/protocol';
import type { BoardMsg, GroundMsg, LookMsg, RecordMsg, SupplyMsg } from '../../src/app/warfare/sim/online';
import { newKing } from '../../src/app/warfare/sim/king';
import { carried, postBounty, total } from '../../src/app/warfare/sim/bounty';
import { placeInBag } from '../../src/app/warfare/sim/inventory';
import { materialise, sizer } from '../../src/app/warfare/sim/loot';
import { transferGun } from '../../src/app/warfare/sim/guns';
import { record } from '../../src/app/warfare/sim/ledger';
import { circleFree } from '../../src/app/warfare/sim/map';
import { MAP_PX, TILE } from '../../src/app/warfare/sim/rules';
import { TERRITORIES } from '../../src/app/warfare/sim/territory';
import { canSeeSoldier, inSafeZone, lineOfSight, type WarEvent } from '../../src/app/warfare/sim/world';

// Below the range the system hands to outgoing connections: a taken port makes the server wait for ever.
const port = 21000 + Math.floor(Math.random() * 11000);
let server: Server, store: MemorySoldiers;
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
async function until(what: string, ok: () => boolean, ms = 4000): Promise<void> {
  for (const end = Date.now() + ms; !ok(); await sleep(15)) if (Date.now() > end) assert.fail(`timed out waiting for: ${what}`);
}
const secret = (c: string) => c.repeat(48);

/** One browser: joins, sends inputs, remembers the last of every message. */
class Tab {
  room!: ClientRoom;
  welcome: WelcomeMsg | null = null;
  readonly got: Record<string, any> = {};
  readonly looks: LookMsg = {};
  readonly events: WarEvent[] = [];
  readonly sent: number[] = [];
  left: number | null = null;
  input = { mx: 0, my: 0, aim: 0, fire: false };
  private seq = 0;
  private pump: NodeJS.Timeout | null = null;
  static all: Tab[] = [];

  static async join(name: string, token?: string): Promise<Tab> {
    const t = new Tab();
    t.room = await new Client(`ws://127.0.0.1:${port}`).joinOrCreate(FRONT_ROOM, { name, token });
    t.room.reconnection.enabled = false; // like ours: net.ts comes back by joining again
    t.room.onMessage('*', (type, m) => {
      if (type === 'welcome') t.welcome = m as WelcomeMsg;
      else if (type === 'look') Object.assign(t.looks, m);
      else t.got[type as string] = m;
      if (type === 'snap') t.events.push(...(m as SnapshotMsg).e);
    });
    t.room.onLeave(code => { t.left = code; t.stop(); });
    t.pump = setInterval(() => t.send(), 16);
    Tab.all.push(t);
    await until('the welcome and the first bag', () => !!t.welcome && !!t.got['bag'] && !!t.got['snap']);
    return t;
  }
  send(extra: object = {}): void { if (this.left === null) this.room.send('input', { seq: ++this.seq, reload: false, swap: null, ...this.input, ...extra }); }
  stop(): void { if (this.pump) clearInterval(this.pump); this.pump = null; }
  get id(): string { return this.welcome!.id; }
  get front(): FrontRoom { return matchMaker.getLocalRoomById(this.room.roomId) as unknown as FrontRoom; }
  get me() { return this.front.world.soldiers.get(this.id)!; }
  /** The line breaks: no goodbye. */
  drop(): void { this.stop(); this.room.connection.close(4999); }
}

/** Two players side by side in the open, looking at each other, nobody else about. */
function faceOff(a: Tab, b: Tab): void {
  const w = a.front.world;
  w.zombies.length = 0;
  w.spawnCheckAt = Infinity;
  const free = (x: number, y: number) => circleFree(w.map, x, y, 14) && !inSafeZone(x, y, w.time) && !inSafeZone(x, y, w.time + 60);
  for (let y = TILE * 4; ; y += TILE / 2) {
    if (y > MAP_PX - TILE * 4) assert.fail('no open ground');
    let x = TILE * 4;
    while (x < MAP_PX - TILE * 12 && !(free(x, y) && free(x + TILE * 6, y) && lineOfSight(w, x, y, x + TILE * 6, y))) x += TILE / 2;
    if (x < MAP_PX - TILE * 12) { a.me.x = x; b.me.x = x + TILE * 6; a.me.y = b.me.y = y; break; }
  }
  a.input.aim = 0; b.input.aim = Math.PI;
}

before(async () => {
  frontConfig.sink = new MemorySink();
  frontConfig.bots = 0;
  server = await startServer(port, false);
});
beforeEach(() => { store = new MemorySoldiers(); frontConfig.soldiers = new SoldierVault(store); });
// Every test gets a front of its own.
test.afterEach(async () => {
  for (const t of Tab.all.splice(0)) { t.stop(); if (t.left === null) { const f = t.front; await t.room.leave(); await f?.disconnect().catch(() => {}); } }
});
after(async () => { await server.gracefullyShutdown(false); });

test('a soldier comes back with everything after the front has closed', async () => {
  const a = await Tab.join('Ana', secret('a'));
  assert.equal(a.id, soldierId(secret('a')));
  a.me.scrap = 777;
  const serial = a.me.guns[0].serial, front = a.front;
  await a.room.leave();
  await front.disconnect();
  await until('the save', () => store.saves.has(a.id));
  const again = await Tab.join('Ana', secret('a'));
  assert.notEqual(again.room.roomId, a.room.roomId, 'a new front');
  assert.equal(again.id, a.id);
  assert.equal(again.me.scrap, 777);
  assert.equal(again.me.guns.length, 2);
  assert.ok(serial && again.front.world.armory.guns.get(again.me.guns[0].serial)?.holder === again.id, 'the gun is theirs');
  assert.equal(again.got['bag'].scrap, 777, 'and the browser is told');
});

test('the stash: stored loot outlives your death and the front, and the browser is told once per change', async () => {
  const a = await Tab.join('Ana', secret('a')), w = a.front.world;
  assert.equal(a.got['stash'].pages.length, 2, 'told on joining');
  Object.assign(a.me, { x: MAP_PX / 2, y: MAP_PX / 2, inSafe: true });
  const [gun] = materialise(w, [{ id: 'hornet', qty: 1 }], a.me);
  placeInBag(a.me.inv, sizer(w), gun);
  transferGun(w.armory, w.ledger, w.time, gun.serial!, a.me, 'found');
  delete a.got['stash'];
  // Asked for twice at once: it still lies in one place.
  a.room.send('bag', { op: 'stash', uid: gun.uid, page: 1 });
  a.room.send('bag', { op: 'stash', uid: gun.uid, page: 0 });
  await until('the stash', () => !!a.got['stash']);
  assert.deepEqual(a.got['stash'].pages.map((p: unknown[]) => p.length), [0, 1]);
  assert.ok(!a.me.inv.items.has(gun.uid));
  assert.deepEqual(a.got['stash'].kits, [null, null, null]);
  delete a.got['stash'];
  a.room.send('bag', { op: 'kitSave', n: 1 });
  await until('the kit', () => !!a.got['stash']?.kits[1]);
  delete a.got['stash'];
  await sleep(300);
  assert.ok(!a.got['stash'], 'nothing changed, nothing sent');
  a.me.alive = false; a.me.respawnAt = w.time + 60; // dead, and the page closed on it
  const { front } = a;
  await a.room.leave();
  await front.disconnect();
  await until('the save', () => store.saves.has(a.id));
  const again = await Tab.join('Ana', secret('a'));
  await until('the stash again', () => !!again.got['stash']);
  assert.deepEqual(again.got['stash'].pages.map((p: unknown[]) => p.length), [0, 1]);
  assert.equal(again.got['stash'].items[0][1], 'hornet');
  assert.ok(again.got['stash'].kits[1].wear.gun1, 'the kit too');
});

test('the secret itself is never stored or sent to anyone', async () => {
  const a = await Tab.join('Ana', secret('a')), b = await Tab.join('Ben', secret('b'));
  await until('the roster', () => a.id in ((b.got['roster'] as RosterMsg) ?? {}));
  await a.room.leave();
  await until('the save', () => store.saves.size > 0);
  assert.ok(!JSON.stringify([...store.saves, b.got, b.looks]).includes(secret('a')));
});

test('a dropped line: the soldier stands there, can be hurt, and is picked up again', async () => {
  const a = await Tab.join('Ana', secret('a')), b = await Tab.join('Ben', secret('b'));
  a.me.x += 90; a.me.scrap = 50;
  const { x } = a.me, front = a.front;
  a.drop();
  await until('the server noticing', () => front.players.get(a.id)?.client === null);
  assert.ok(front.world.soldiers.has(a.id), 'the body stays');
  front.world.soldiers.get(a.id)!.hp = 61;
  const back = await Tab.join('Ana', secret('a'));
  assert.equal(back.room.roomId, b.room.roomId);
  assert.ok(Math.abs(back.me.x - x) < 1, 'same place');
  assert.ok(back.me.hp >= 61 && back.me.hp < 100, 'no free healing');
  assert.equal(back.me.scrap, 50);
  assert.equal([...front.world.soldiers.keys()].filter(id => id === a.id).length, 1);
});

test('nobody comes back: saved and taken off the front after the grace', async () => {
  const a = await Tab.join('Ana', secret('a')), b = await Tab.join('Ben', secret('b'));
  a.me.scrap = 12;
  const front = b.front;
  a.drop();
  await until('the server noticing', () => front.players.get(a.id)?.client === null);
  front.players.get(a.id)!.goneAt -= 21_000;
  await until('the soldier leaving', () => !front.world.soldiers.has(a.id));
  await until('the roster', () => !(a.id in b.got['roster']));
  assert.equal((JSON.parse(store.saves.get(a.id)!) as { scrap: number }).scrap, 12);
  assert.equal([...front.world.armory.guns.values()].filter(g => g.holder === a.id).length, 0, 'their guns went with them');
});

test('a second tab takes over; the first is told why; nothing is doubled', async () => {
  const a = await Tab.join('Ana', secret('a'));
  a.me.scrap = 300;
  const two = await Tab.join('Ana', secret('a'));
  await until('the first tab leaving', () => a.left !== null);
  assert.equal(a.left, LEAVE.elsewhere);
  assert.equal(two.front.world.soldiers.size, 1);
  assert.equal(two.me.scrap, 300);
  await sleep(60);
  assert.ok(two.front.players.get(two.id)!.client, 'the first tab leaving does not send the second away');
});

test('two tabs at the very same moment are still one soldier', async () => {
  const [a, b] = await Promise.all([Tab.join('Ana', secret('a')), Tab.join('Ana', secret('a'))]).catch(() => [null, null]);
  await sleep(100);
  const front = [...Tab.all].find(t => t.left === null)!.front;
  assert.equal(front.world.soldiers.size, 1);
  assert.ok(!a || !b || (a.left === null) !== (b.left === null), 'exactly one of them plays');
});

test('when the saved soldiers cannot be read, the join is refused and nothing is overwritten', async () => {
  let writes = 0;
  const broken: SoldierStore = { load: async () => { throw new Error('down'); }, save: async () => { writes++; } };
  frontConfig.soldiers = new SoldierVault(broken);
  const err = console.error; console.error = () => {};
  try { await assert.rejects(Tab.join('Ana', secret('a'))); } finally { console.error = err; }
  await sleep(50);
  assert.equal(writes, 0);
});

test('a player with no usable secret plays, unsaved', async () => {
  const a = await Tab.join('Ana', 'short');
  assert.equal(a.id, a.room.sessionId);
  await a.room.leave();
  await sleep(50);
  assert.equal(store.saves.size, 0);
});

test('a forgotten tab is let go', async () => {
  const a = await Tab.join('Ana', secret('a'));
  a.front.players.get(a.id)!.activeAt -= 11 * 60_000;
  await until('being let go', () => a.left !== null);
  assert.equal(a.left, LEAVE.idle);
});

test('a silent line stops the soldier instead of walking on', async () => {
  const a = await Tab.join('Ana', secret('a'));
  a.input.mx = 1;
  await sleep(100);
  a.stop();
  await sleep(400);
  const { x, y } = a.me;
  await sleep(150);
  assert.deepEqual([a.me.x, a.me.y], [x, y]);
});

test('others are seen dressed and armed as they are, without what is in their bag', async () => {
  const a = await Tab.join('Ana', secret('a')), b = await Tab.join('Ben', secret('b'));
  faceOff(a, b);
  a.front.world.armory.guns.get(b.me.guns[0].serial)!.skin = 'test-skin';
  await until('the look', () => a.looks[b.id]?.skins[0] === 'test-skin');
  const l = a.looks[b.id];
  assert.deepEqual(l.guns, b.me.guns.map(g => g.id));
  assert.ok(!JSON.stringify(l).includes(b.me.guns[0].serial), 'no serials of other people\'s guns');
});

test('the parts on a gun are told once, again when one changes, and only to those who see it', async () => {
  const a = await Tab.join('Ana', secret('a')), b = await Tab.join('Ben', secret('b'));
  faceOff(a, b);
  let told = 0;
  a.room.onMessage('look', (m: LookMsg) => { if (b.id in m) told++; Object.assign(a.looks, m); });
  const rec = a.front.world.armory.guns.get(b.me.guns[0].serial)!;
  rec.attachments = [{ id: 'barrel_long', dmgPct: 0 }, { id: 'red_dot', dmgPct: 0 }];
  await until('the parts', () => a.looks[b.id]?.parts[0].length === 2);
  assert.deepEqual(a.looks[b.id].parts, [['barrel_long', 'red_dot'], []]);
  const was = told;
  await sleep(300);
  assert.equal(told, was, 'nothing changed, nothing sent');
  // Turned away: what he does to his gun behind your back is not told.
  const w = a.front.world;
  a.input.aim = Math.PI;
  await until('losing sight', () => !canSeeSoldier(w, a.me, b.me));
  await sleep(150);
  rec.attachments = [];
  await sleep(300);
  assert.equal(a.looks[b.id].parts[0].length, 2);
  a.input.aim = 0;
  await until('seeing him again', () => a.looks[b.id].parts[0].length === 0);
});

test('a grenade and a blade swing reach both players', async () => {
  const a = await Tab.join('Ana', secret('a')), b = await Tab.join('Ben', secret('b'));
  faceOff(a, b);
  const uid = 9001;
  a.me.inv.items.set(uid, { uid, id: 'frag', qty: 2 });
  a.me.inv.equip.throwable = uid;
  a.me.invRev = (a.me.invRev ?? 0) + 1;
  await sleep(120);
  a.send({ toss: TILE * 4 });
  await until('the thrower seeing it', () => a.events.some(e => e.type === 'throw'));
  await until('the other seeing it', () => b.events.some(e => e.type === 'throw'));
  await until('the blast', () => b.events.some(e => e.type === 'burst'), 6000);
  a.send({ strike: true });
  await until('the swing', () => a.events.some(e => e.type === 'swing'));
});

test('a poster on your head, loot at your feet and your own record arrive', async () => {
  const a = await Tab.join('Ana', secret('a')), b = await Tab.join('Ben', secret('b'));
  a.me.scrap = 5000;
  assert.ok(postBounty(a.front.world, a.me, b.id, 500));
  await until('the price on Ben', () => (b.got['board'] as BoardMsg)?.onMe.some(l => l.pay === 500));
  await until('Ben wanted, for Ana', () => (a.got['board'] as BoardMsg)?.wanted.some(p => p.id === b.id));
  a.front.world.loot.piles.push({ id: 77, x: b.me.x - Math.sign(b.me.x - MAP_PX / 2 || 1) * TILE * 3, y: b.me.y, until: a.front.world.time + 100, items: [{ uid: 9100, id: 'bandage', qty: 3 }] });
  a.front.world.loot.rev++;
  await until('the loot', () => (b.got['ground'] as GroundMsg)?.piles.some(p => p[0] === 77));
  b.room.send('record');
  await until('the record', () => !!(b.got['record'] as RecordMsg));
  await until('the supply drop', () => 'drop' in ((b.got['supply'] as SupplyMsg) ?? {}));
});

test('the Zombie King: everyone learns roughly where, only whoever is near sees him strike', async () => {
  const a = await Tab.join('Ana', secret('a')), b = await Tab.join('Ben', secret('b'));
  const w = a.front.world, c = MAP_PX / 2;
  w.zombies.length = 0; w.spawnCheckAt = Infinity;
  a.me.x = c + 640; a.me.y = c; a.me.inSafe = false; a.me.hp = 1e6;
  b.me.x = c; b.me.y = c;
  w.king.king = newKing({ x: c + 700, y: c }, w.time, w.time + 300);
  await until('his mark, for Ben', () => Array.isArray(b.got['king']));
  await until('him, for Ana', () => a.events.some(e => e.type === 'king' && e.what === 'rose') && b.events.some(e => e.type === 'king' && e.what === 'rose'));
  await until('an attack, for Ana', () => a.events.some(e => e.type === 'king' && e.lands !== undefined));
  assert.ok(!b.events.some(e => e.type === 'king' && e.lands !== undefined));
  w.king.king = null; w.zombies.length = 0;
  await until('he is gone', () => b.got['king'] === null);
});

test('a new name reaches everyone, cleaned', async () => {
  const a = await Tab.join('Ana', secret('a')), b = await Tab.join('Ben', secret('b'));
  a.room.send('name', '  Santi\u202e\n ');
  await until('the name', () => b.got['roster'][a.id] === 'Santi');
  a.room.send('name', { evil: 1 }); a.room.send('name', '   ');
  await sleep(100);
  assert.equal(a.me.name, 'Santi');
});

test('your own news and nobody else\'s', async () => {
  const a = await Tab.join('Ana', secret('a')), b = await Tab.join('Ben', secret('b'));
  const w = a.front.world;
  record(w.ledger, { t: w.time, kind: 'kill', actor: a.id, target: b.id, x: 1, y: 1 });
  await until('the news', () => !!a.got['news']);
  assert.equal(a.got['news'][0].actor, a.id);
  await sleep(100);
  assert.ok(!(b.got['news'] ?? []).some((r: { actor: string }) => r.actor === a.id));
});

/** Close the front the way a deploy does, and open the next one for these players, in this order. */
async function restart(tabs: Tab[], order: [string, string][]): Promise<Tab[]> {
  const front = tabs[0].front;
  front.onBeforeShutdown();
  await until('everyone leaving', () => tabs.every(t => t.left !== null));
  await until('the front closing', () => !matchMaker.getLocalRoomById(front.roomId));
  const back: Tab[] = [];
  for (const [n, c] of order) back.push(await Tab.join(n, secret(c)));
  return back;
}
const priceOn = (t: Tab, id: string) => total(t.front.world.bounties.posted.get(id) ?? []);

test('a poster is worth the same after a restart, whoever comes back first', async () => {
  for (const order of [[['Ben', 'b'], ['Ana', 'a']], [['Ana', 'a'], ['Ben', 'b']]] as [string, string][][]) {
    const a = await Tab.join('Ana', secret('a')), b = await Tab.join('Ben', secret('b'));
    a.front.world.bounties.posted.clear();
    a.me.scrap = 1000;
    assert.ok(postBounty(a.front.world, a.me, b.id, 500));
    const [x] = await restart([a, b], order);
    await sleep(600); // the board's own sweep
    assert.equal(priceOn(x, b.id), 500);
    for (const t of Tab.all) if (t.left === null) await t.room.leave();
    await x.front?.disconnect();
  }
});

test('a poster waits while its target is away, and leaves with who paid', async () => {
  const a = await Tab.join('Ana', secret('a')), b = await Tab.join('Ben', secret('b')), front = a.front;
  a.me.scrap = 1000;
  postBounty(front.world, a.me, b.id, 500);
  await b.room.leave();
  front.players.get(b.id)!.goneAt = 0;
  await until('Ben leaving', () => !front.world.soldiers.has(b.id));
  await sleep(1100);
  assert.equal(priceOn(a, b.id), 500, 'still up');
  const back = await Tab.join('Ben', secret('b'));
  assert.equal(priceOn(back, b.id), 500, 'and not doubled');
  await a.room.leave();
  front.players.get(a.id)!.goneAt = 0;
  await until('Ana leaving', () => !front.world.soldiers.has(a.id));
  assert.equal(priceOn(back, b.id), 0);
  await Tab.join('Ana', secret('a'));
  assert.equal(priceOn(back, b.id), 500);
});

test('a head in the bag survives a restart once, before or after its target is back', async () => {
  const a = await Tab.join('Ana', secret('a')), b = await Tab.join('Ben', secret('b')), w = a.front.world;
  w.bounties.heads.set(50, { id: 50, target: 'p-away', name: 'Dan', lines: [{ from: 'soldier', pay: 500, by: a.id, byName: 'Ana' }] });
  assert.ok(placeInBag(b.me.inv, sizer(w), { uid: 9200, id: 'bounty_sack', qty: 1, head: 50 }));
  const [ben] = await restart([a, b], [['Ben', 'b'], ['Ana', 'a']]);
  await sleep(600);
  assert.deepEqual(carried(ben.front.world, ben.me).map(h => [h.name, total(h.lines)]), [['Dan', 500]]);
  assert.equal(priceOn(ben, 'p-away'), 0, 'not on the board as well');
});

test('nobody can open a second front to copy a soldier', async () => {
  const a = await Tab.join('Ana', secret('a'));
  const client = new Client(`ws://127.0.0.1:${port}`);
  await assert.rejects(client.create(FRONT_ROOM, { name: 'Ana', token: secret('a') }));
  await assert.rejects(client.joinById(a.room.roomId, { name: 'Eve', token: secret('e') }));
  // Two fronts can exist when one is full: the soldier is let go by the first, with the latest Scrap.
  a.me.scrap = 444;
  const first = a.front;
  await first.lock();
  const two = await Tab.join('Ana', secret('a'));
  assert.notEqual(two.room.roomId, a.room.roomId);
  assert.ok(!first.world.soldiers.has(a.id));
  assert.equal(two.me.scrap, 444);
  await until('the first being told', () => a.left === LEAVE.elsewhere);
});

test('a slow store: nobody is sent away before their soldier is written', async () => {
  const slow: SoldierStore = { load: id => store.load(id), save: async (id, n, j) => { await sleep(400); await store.save(id, n, j); } };
  frontConfig.soldiers = new SoldierVault(slow);
  const a = await Tab.join('Ana', secret('a'));
  a.me.scrap = 9000;
  let atLeave = 0;
  a.room.onLeave(() => { atLeave = (JSON.parse(store.saves.get(a.id) ?? '{}') as { scrap: number }).scrap; });
  a.front.onBeforeShutdown();
  await until('leaving', () => a.left !== null);
  assert.equal(atLeave, 9000);
});

test('a reload and picking up rounds show in the browser\'s bag', async () => {
  const a = await Tab.join('Ana', secret('a')), rounds = (items: { id: string; qty: number }[]) => items.reduce((n, i) => n + (i.id.startsWith('ammo') ? i.qty : 0), 0);
  const ours = () => rounds([...a.me.inv.items.values()]);
  const before = ours();
  assert.ok(before > 0);
  a.me.guns[a.me.active].ammo = 0;
  a.send({ reload: true });
  await until('the reload', () => ours() < before);
  await sleep(200);
  assert.equal(rounds((a.got['bag'].items as [number, string, number][]).map(([, id, qty]) => ({ id, qty }))), ours());
});

test('a hiccup on the line: nobody is thrown out and the delay goes away again', async () => {
  const a = await Tab.join('Ana', secret('a')), p = a.front.players.get(a.id)!;
  a.stop();
  await sleep(200);
  for (let i = 0; i < 12; i++) a.send();
  const pump = setInterval(() => a.send(), 1000 / 60);
  await sleep(2500);
  // What never drains is delay; a busy machine delivering in bunches is not.
  let low = Infinity;
  for (let i = 0; i < 60; i++) { low = Math.min(low, p.queue.length); await sleep(15); }
  clearInterval(pump);
  assert.equal(a.left, null);
  assert.ok(low <= 1, `still ${low} inputs behind`);
});

test('a friend who left and came back is described again', async () => {
  const a = await Tab.join('Ana', secret('a')), b = await Tab.join('Ben', secret('b'));
  faceOff(a, b);
  await until('Ben seen', () => !!a.looks[b.id]);
  await b.room.leave();
  a.front.players.get(b.id)!.goneAt = 0;
  await until('Ben gone', () => !a.front.players.has(b.id));
  delete a.looks[b.id];
  faceOff(a, await Tab.join('Ben', secret('b')));
  await until('Ben seen again', () => !!a.looks[b.id]);
});

test('closing the page in a fight leaves the soldier standing in it', async () => {
  const a = await Tab.join('Ana', secret('a')), front = a.front;
  faceOff(a, await Tab.join('Ben', secret('b')));
  a.me.combatUntil = front.world.time + 2;
  await a.room.leave();
  front.players.get(a.id)!.goneAt = 0;
  await sleep(1200);
  assert.ok(front.world.soldiers.has(a.id));
  await until('the fight being over', () => !front.world.soldiers.has(a.id));
});

test('only the shooter learns who hit and how hard', async () => {
  const a = await Tab.join('Ana', secret('a')), b = await Tab.join('Ben', secret('b')), w = a.front.world;
  faceOff(a, b);
  await sleep(200);
  w.events.push({ type: 'hit', x: b.me.x, y: b.me.y, zombie: false, victim: b.id, fromX: a.me.x, fromY: a.me.y, silenced: true, by: a.id, dmg: 21, armour: 'soak' });
  const hit = (t: Tab) => t.events.find(e => e.type === 'hit') as Extract<WarEvent, { type: 'hit' }> | undefined;
  await until('both being told', () => !!hit(a) && !!hit(b));
  assert.deepEqual([hit(a)!.by, hit(a)!.dmg, hit(a)!.armour], [a.id, 21, 'soak']);
  assert.ok(!('by' in hit(b)!) && !('dmg' in hit(b)!) && !('armour' in hit(b)!));
  assert.notEqual(hit(b)!.fromX, a.me.x, 'only roughly where from');
});

test('a price on a head nobody took is not lost when everyone goes home', async () => {
  const a = await Tab.join('Ana', secret('a')), b = await Tab.join('Ben', secret('b')), front = a.front, w = front.world;
  w.bounties.posted.clear();
  w.bounties.heads.set(60, { id: 60, target: b.id, name: 'Ben', lines: [{ from: 'soldier', pay: 300, by: a.id, byName: 'Ana' }] });
  w.bounties.bodies.push({ head: 60, x: a.me.x, y: a.me.y, until: w.time + 100 });
  for (const t of [a, b]) { await t.room.leave(); front.players.get(t.id)!.goneAt = 0; await until('leaving', () => !front.players.has(t.id)); }
  assert.ok(!w.bounties.heads.has(60) && !w.bounties.bodies.some(q => q.head === 60));
  await front.disconnect();
  const back = await Tab.join('Ana', secret('a'));
  assert.equal(priceOn(back, b.id), 300);
});

test('a price outlives its payer leaving and the carrier dying', async () => {
  const b = await Tab.join('Ben', secret('b')), front = b.front, w = front.world;
  w.bounties.posted.clear();
  w.bounties.heads.set(61, { id: 61, target: b.id, name: 'Ben', lines: [{ from: 'soldier', pay: 300, by: 'gone', byName: 'Ana' }] });
  w.bounties.bodies.push({ head: 61, x: 0, y: 0, until: w.time + 100 });
  const [again] = await restart([b], [['Ben', 'b']]);
  assert.equal(priceOn(again, b.id), 300);
});

test('a press at the end of a stall still counts', async () => {
  const a = await Tab.join('Ana', secret('a'));
  a.stop();
  await sleep(450);
  const other = a.me.active === 0 ? 1 : 0;
  for (let i = 0; i < 60; i++) a.send(i === 58 ? { swap: other } : {});
  await until('the swap', () => a.me.active === other);
});

test('loot behind a wall is not sent until you have seen it', async () => {
  const a = await Tab.join('Ana', secret('a')), b = await Tab.join('Ben', secret('b')), w = a.front.world;
  faceOff(a, b);
  a.me.inSafe = false;
  let spot: { x: number; y: number } | null = null;
  for (let k = 0; k < 400 && !spot; k++) { const x = a.me.x + Math.cos(k) * 500, y = a.me.y + Math.sin(k) * 500; if (!lineOfSight(w, a.me.x, a.me.y, x, y)) spot = { x, y }; }
  w.loot.piles.push({ id: 80, ...spot!, until: w.time + 100, items: [{ uid: 9300, id: 'bandage', qty: 1 }] }, { id: 81, x: a.me.x + TILE * 3, y: a.me.y, until: w.time + 100, items: [{ uid: 9301, id: 'bandage', qty: 1 }] });
  w.loot.rev++;
  const ids = () => ((a.got['ground'] as GroundMsg)?.piles ?? []).map(p => p[0]);
  await until('the pile in front', () => ids().includes(81));
  assert.ok(!ids().includes(80));
  a.input.aim = Math.PI;
  await sleep(300);
  assert.ok(ids().includes(81), 'looking away does not make it vanish');
});

test('the vault keeps a soldier it could not write, hands it back, and writes it later', async () => {
  let down = true;
  const under = new MemorySoldiers();
  const v = new SoldierVault({ load: id => under.load(id), save: async (id, n, j) => { if (down) throw new Error('down'); await under.save(id, n, j); } });
  const err = console.error; console.error = () => {};
  await v.save('p1', 'Ana', '{"n":1}');
  console.error = err;
  assert.deepEqual(await v.load('p1'), { n: 1 }, 'the newer one, not the empty store');
  down = false;
  await v.flush();
  assert.equal(under.saves.get('p1'), '{"n":1}');
});

test('the vault writes the newest last', async () => {
  const order: string[] = [];
  const v = new SoldierVault({ load: async () => null, save: async (_i, _n, j) => { await sleep(10); order.push(j); } });
  void v.save('p', 'A', '1'); void v.save('p', 'A', '2');
  await v.save('p', 'A', '3');
  assert.deepEqual(order, ['1', '3']);
});

test('soldiers on disk', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'soldiers-')), f = new FileSoldiers(join(dir, 'new'));
  assert.equal(await f.load('p1'), null);
  await f.save('p1', 'Ana', '{"n":2}');
  assert.deepEqual(await f.load('p1'), { n: 2 });
  assert.deepEqual(await readdir(join(dir, 'new')), ['p1.json']);
});

test('Firestore: a soldier goes out and comes back, a missing one is new, an error is not', async () => {
  const docs = new Map<string, string>();
  let fail = 0, tokens = 0;
  const fake = (async (url: string, init: RequestInit) => {
    if (url.includes('metadata')) { tokens++; return Response.json({ access_token: 't', expires_in: 3600 }); }
    assert.equal((init.headers as Record<string, string>)['Authorization'], 'Bearer t');
    if (fail) return new Response('no', { status: fail });
    if (init.method === 'GET') return docs.has(url) ? new Response(docs.get(url)) : new Response('{}', { status: 404 });
    docs.set(url, init.body as string);
    return Response.json({});
  }) as unknown as typeof fetch;
  const db = new Firestore('proj', fake), s = new FirestoreSoldiers(db);
  assert.equal(await s.load('p1'), null);
  await s.save('p1', 'Ana', '{"scrap":5}');
  assert.deepEqual(await s.load('p1'), { scrap: 5 });
  fail = 503;
  await assert.rejects(s.load('p1'), 'an outage must never look like a new player');
  fail = 0;
  const rows = [{ seq: 4 }, { seq: 5 }] as never[];
  await new FirestoreLedger(db).write(rows, { front: 'f', region: 'eu' });
  await new FirestoreLedger(db).write(rows, { front: 'f', region: 'eu' });
  const led = [...docs].filter(([u]) => u.includes('warfare-ledger'));
  assert.equal(led.length, 1, 'the same batch twice is one document');
  assert.deepEqual(JSON.parse(gunzipSync(Buffer.from(JSON.parse(led[0][1]).fields.rows.bytesValue, 'base64')).toString()), rows);
  assert.equal(tokens, 1);
});

test('a territory, its banner and the day\'s board reach a friend, and the board outlives the front', async () => {
  const a = await Tab.join('Ana', secret('a')), b = await Tab.join('Ben', secret('b')), front = a.front, w = front.world, d = TERRITORIES[0];
  w.zombies.length = 0; w.spawnCheckAt = Infinity; w.territory.raidAt = Infinity;
  Object.assign(a.me, { x: d.x + TILE, y: d.y + TILE, inSafe: false });
  w.territory.holds[0] = { ...w.territory.holds[0], by: null, name: '', up: 0.9, rising: a.id };
  await until('the capture', () => w.territory.holds[0].by === a.id && w.territory.holds[0].up === 1);
  await until('the news', () => a.events.some(e => e.type === 'territory' && e.what === 'taken'));
  await until('the friend\'s map', () => JSON.stringify(b.got['points'] ?? '').includes(a.id));
  record(w.ledger, { t: w.time, kind: 'kill', actor: a.id, target: b.id, weapon: 'longreach', serial: a.me.guns[0].serial, x: 0, y: 0 });
  await until('the board', () => (b.got['fame']?.top ?? []).some((r: unknown[]) => r[1] === a.id), 8000);
  for (const t of [a, b]) await t.room.leave();
  await front.disconnect();
  await until('the save', () => store.saves.has('front-fame'));
  frontConfig.soldiers = new SoldierVault(store); // the server slept and woke up
  const back = await Tab.join('Ana', secret('a'));
  await until('the board again', () => (back.got['fame']?.top ?? []).some((r: unknown[]) => r[1] === back.id), 8000);
});

test('skills and hordes: your level, skills and horde are yours alone, and only what you can pay for is taken', async () => {
  const a = await Tab.join('Ana', secret('a')), b = await Tab.join('Ben', secret('b'));
  const w = a.front.world;
  a.me.skills = { xp: 6, got: [] }; // Level 4, three points
  await until('the level', () => JSON.stringify(a.got).includes('"skills":{"xp":6,"got":[]}'));
  assert.ok(!JSON.stringify(b.got).includes('"skills":{"xp":6'), 'nobody else is told');
  a.room.send('bag', { op: 'skill', id: 'iron.key' });
  a.room.send('bag', { op: 'skill', id: 'reaper.ax1' });
  await until('the skill', () => a.me.skills!.got.length > 0);
  assert.deepEqual(a.me.skills!.got, ['reaper.r1', 'reaper.a0', 'reaper.ax1']);
  await until('the skill at home', () => JSON.stringify(a.got).includes('"reaper.ax1"'));
  a.me.inSafe = true;
  a.room.send('bag', { op: 'unskill', id: null });
  await until('the points back', () => !a.me.skills!.got.length);
  w.events.push({ type: 'rank', who: a.id, n: 3, x: a.me.x, y: a.me.y }, { type: 'horde', what: 'coming', who: a.id, n: 6, x: a.me.x + 400, y: a.me.y });
  await until('the news', () => a.events.some(e => e.type === 'horde') && a.events.some(e => e.type === 'rank'));
  assert.ok(!b.events.some(e => e.type === 'rank'), 'another soldier\'s level is not told');
});

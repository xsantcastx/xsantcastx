/** The zone battle online: friends take bots' places, pick sides, build, order the monsters about, and both browsers know the same field. */
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { Client, type Room as ClientRoom } from '@colyseus/sdk';
import { matchMaker, type Server } from '@colyseus/core';
import { BATTLE, broodOf, SEATS, SIDES, socketAt } from '../../src/app/warfare/sim/battle';
import { bootMachine } from '../../src/app/warfare/sim/machines';
import { BUILDS } from '../../src/app/warfare/sim/buildings';
import { applyBattle, type BattleMsg } from '../../src/app/warfare/sim/online';
import { BATTLE_ROOM, FRONT_SEED, type RosterMsg, sanitizeBagOp, type SnapshotMsg } from '../../src/app/warfare/sim/protocol';
import { addSoldier, createWorld, type WarEvent, type World } from '../../src/app/warfare/sim/world';
import type { BattleRoom } from '../src/battle-room';
import { frontConfig } from '../src/front-room';
import { startServer } from '../src/index';
import { MemorySoldiers, SoldierVault } from '../src/soldier-store';
import { eventsFor, visibleTo } from '../src/visibility';

const port = 28000 + Math.floor(Math.random() * 2000);
const token = (c: string) => c.repeat(48);
/** `world`: what the browser makes of it (client/net.ts puts the messages in with applyBattle). */
interface Seat { room: ClientRoom; id: string; world: World; roster: RosterMsg; events: string[] }
let server: Server, room: BattleRoom, a: Seat, b: Seat;

async function join(name: string, secret: string): Promise<Seat> {
  const r = await new Client(`ws://127.0.0.1:${port}`).joinOrCreate(BATTLE_ROOM, { name, token: secret });
  const seat: Seat = { room: r, id: '', world: createWorld(FRONT_SEED, 0, 0, 'battle'), roster: {}, events: [] };
  r.onMessage('*', () => {});
  r.onMessage('welcome', (m: { id: string }) => { seat.id = m.id; });
  r.onMessage('roster', (m: RosterMsg) => { seat.roster = m; });
  r.onMessage('battle', (m: BattleMsg) => applyBattle(seat.world, seat.id, m));
  r.onMessage('snap', (m: SnapshotMsg) => { for (const e of m.e) if (e.type === 'battle') seat.events.push(e.what); });
  return seat;
}
async function until(what: string, ok: () => boolean): Promise<void> {
  for (let i = 0; i < 200; i++) { if (ok()) return; await new Promise(r => setTimeout(r, 20)); }
  assert.fail(`never: ${what}`);
}
const told = (s: Seat) => s.world.battle!.told;
const battle = () => room.world.battle!;
/** Put a player on a spot to build on. */
function stand(s: Seat, at: string): void {
  const me = room.world.soldiers.get(s.id)!, spot = socketAt(room.world, at)!;
  Object.assign(me, { x: spot.x + 45, y: spot.y, alive: true, shieldUntil: Infinity });
}

before(async () => {
  frontConfig.soldiers = new SoldierVault(new MemorySoldiers());
  server = await startServer(port, false);
  a = await join('Alpha', token('a'));
  b = await join('Bravo', token('b'));
  room = matchMaker.getLocalRoomById(a.room.roomId) as unknown as BattleRoom;
});
after(async () => { await a?.room.leave(); await b?.room.leave(); await server?.gracefullyShutdown(false); });

test('friends share a battle, in the places of two bots', async () => {
  assert.equal(a.room.roomId, b.room.roomId);
  await until('both know the battle', () => !!told(a) && !!told(b));
  assert.equal(told(a)!.phase, 'ready');
  assert.equal(room.world.soldiers.size, SEATS);
  assert.equal([...room.world.soldiers.values()].filter(s => !s.bot).length, 2);
  assert.ok(a.roster[b.id], 'each is on the other\'s roster');
  assert.equal(a.world.battle!.zones.length, 7);
});

test('they choose sides before it starts, and each knows where everybody stands', async () => {
  a.room.send('bag', { op: 'battle', do: 'side', side: 'humans' });
  b.room.send('bag', { op: 'battle', do: 'side', side: 'hive' });
  await until('both are where they asked', () => told(a)!.side === 'humans' && told(b)!.side === 'hive' && a.world.battle!.side.get(b.id) === 'hive' && b.world.battle!.side.get(a.id) === 'humans');
  for (const side of SIDES) assert.equal([...a.world.battle!.side.values()].filter(s => s === side).length, BATTLE.team);
  assert.ok(room.world.soldiers.get(b.id)!.risen);
});

test('what one builds stands for both, and nothing goes up where it may not', async () => {
  const kinds = () => [a, b].map(s => s.world.battle!.buildings.list.filter(q => q.owner === a.id).map(q => q.kind).join());
  const solid = a.world.map.cover!.length;
  stand(a, 'humans:1');
  a.room.send('bag', { op: 'battle', do: 'build', at: 'humans:1', kind: 'turret' });
  await until('both see it', () => kinds().every(k => k === 'turret'));
  assert.equal(a.world.map.cover!.length, solid + 1, 'and walk into it');
  assert.equal(battle().power.get(a.id), BATTLE.power - BUILDS.turret.cost);

  const refused = async (why: string, at: string, kind: string) => {
    const n = battle().buildings.list.filter(q => q.owner === a.id).length, power = battle().power.get(a.id)!;
    a.room.send('bag', { op: 'battle', do: 'build', at, kind });
    await new Promise(r => setTimeout(r, 120));
    assert.equal(battle().buildings.list.filter(q => q.owner === a.id).length, n, why);
    assert.ok(battle().power.get(a.id)! >= power, why);
  };
  await refused('no money', 'humans:2', 'turret');
  battle().power.set(a.id, 900);
  await refused('taken already', 'humans:1', 'turret');
  await refused('too far', 'humans:3', 'turret');
  await refused('the hive\'s', 'humans:2', 'nest');
  battle().zones.find(z => z.id === 'west')!.owner = 'hive';
  stand(a, 'west:0');
  await refused('an enemy zone', 'west:0', 'turret');
});

test('the monsters hear their owner, and nobody else is told', async () => {
  stand(b, 'hive:0');
  b.room.send('bag', { op: 'battle', do: 'build', at: 'hive:0', kind: 'nest' });
  battle().until = room.world.time;
  await until('the fight is on', () => told(b)!.phase === 'fight' && b.events.includes('start'));
  battle().buildings.list.find(q => q.owner === b.id)!.nextAt = 0;
  await until('something hatched', () => told(b)!.brood > 0);
  b.room.send('bag', { op: 'battle', do: 'order', order: 'attack', zone: 'south' });
  await until('the order', () => told(b)!.order.zone === 'south');
  assert.deepEqual(battle().orders.get(b.id), { do: 'attack', zone: 'south' });
  assert.ok(broodOf(room.world, b.id).length > 0);
  assert.deepEqual(told(a)!.order, { do: 'attack' });
});

test('nobody trades at the war\'s Haven: it is an open street here', () => {
  const me = room.world.soldiers.get(a.id)!;
  Object.assign(me, { x: 49.5 * 32, y: 49.5 * 32, scrap: 5000 });
  a.room.send('bag', { op: 'buy', id: 'medkit' });
  return new Promise<void>(r => setTimeout(() => { assert.equal(me.scrap, 5000); r(); }, 120));
});

test('the next battle begins for the same friends, on bare ground', async () => {
  battle().until = room.world.time;
  await until('the result', () => told(a)?.phase === 'over' && !!told(a)!.board);
  a.room.send('bag', { op: 'battle', do: 'again' });
  await new Promise(r => setTimeout(r, 100));
  assert.equal(battle().round, 1, 'nobody skips it for the others');
  battle().until = room.world.time;
  await until('a new one', () => [a, b].every(s => told(s)!.phase === 'ready'));
  assert.equal(told(a)!.board, undefined);
  assert.equal(a.world.battle!.buildings.list.length, 0);
  assert.equal(a.world.map.cover!.length, room.world.map.cover!.length);
  assert.deepEqual([told(a)!.side, told(b)!.side], ['humans', 'hive']);
  assert.equal(room.world.soldiers.size, SEATS);
});

test('a gun\'s shot is for whoever is near either end; who holds what is for all', () => {
  const w = createWorld(FRONT_SEED, 0, 0, 'battle'), me = addSoldier(w, 'me', 'Me', false);
  const shot = (dx: number): WarEvent => ({ type: 'fired', build: 'turret', x1: me.x + dx, y1: me.y, x2: me.x + dx + 200, y2: me.y });
  assert.equal(eventsFor(w, me, [shot(100)]).length, 1);
  assert.equal(eventsFor(w, me, [shot(-600)]).length, 1, 'aimed this way');
  assert.equal(eventsFor(w, me, [shot(3000)]).length, 0);
  assert.equal(eventsFor(w, me, [{ type: 'battle', what: 'taken', zone: 'south', side: 'hive', n: 1 }]).length, 1);
});

test('machines come with what they are and where they aim, their blows to whoever is near', () => {
  const w = createWorld(FRONT_SEED, 0, 0, 'battle'), me = addSoldier(w, 'me', 'Me', false);
  const z = bootMachine(w, 'sentinel', me.x + 100, me.y, { aim: 1.5 });
  const view = visibleTo(w, me).z.find(v => v[0] === z.id)!;
  assert.equal(view[6], 'sentinel');
  assert.equal(view[8], 1.5);
  const blow = (dx: number): WarEvent => ({ type: 'machine', what: 'beam', id: z.id, kind: 'sentinel', x: me.x + dx, y: me.y, at: 0, lands: 0 } as WarEvent);
  assert.equal(eventsFor(w, me, [blow(100)]).length, 1);
  assert.equal(eventsFor(w, me, [blow(5000)]).length, 0);
});

test('only what the battle knows comes off the wire', () => {
  const op = (o: object) => sanitizeBagOp({ op: 'battle', junk: 1, ...o });
  assert.deepEqual(op({ do: 'side', side: 'hive', id: 3 }), { op: 'battle', do: 'side', side: 'hive' });
  assert.deepEqual(op({ do: 'build', at: 'gate_hive:7', kind: 'nest' }), { op: 'battle', do: 'build', at: 'gate_hive:7', kind: 'nest' });
  assert.deepEqual(op({ do: 'better', id: 4 }), { op: 'battle', do: 'better', id: 4 });
  assert.deepEqual(op({ do: 'order', order: 'guard' }), { op: 'battle', do: 'order', order: 'guard' });
  assert.deepEqual([op({ do: 'boost' }), op({ do: 'again' })], [{ op: 'battle', do: 'boost' }, { op: 'battle', do: 'again' }]);
  for (const bad of [{ do: 'side', side: 'dogs' }, { do: 'build', at: 'dogs:0', kind: 'turret' }, { do: 'build', at: 'middle:8', kind: 'turret' }, { do: 'build', at: 'middle:0', kind: 'toString' }, { do: 'better', id: 1.5 }, { do: 'order', order: 'attack', zone: 'moon' }, { do: 'win' }]) assert.equal(op(bad), null, JSON.stringify(bad));
});

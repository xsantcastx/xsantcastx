/** A party stays a party through the gates: who is told, who lands where, and on whose side. Real server, real sockets. */
import { after, afterEach, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { Client, type Room as ClientRoom } from '@colyseus/sdk';
import { matchMaker, type Server } from '@colyseus/core';
import { startServer } from '../src/index';
import { frontConfig, type FrontRoom } from '../src/front-room';
import { MemorySink } from '../src/ledger-sink';
import { folk, matesOf, parties } from '../src/party-book';
import { partyCode, soldierId } from '../src/soldier-store';
import { sideIn } from '../../src/app/warfare/sim/battle';
import { BATTLE_ROOM, FRONT_ROOM, type MateView, RAID_ROOM, sanitizePartyOp, SIEGE_ROOM, type SnapshotMsg, type SysMsg, type WelcomeMsg } from '../../src/app/warfare/sim/protocol';

const port = 21000 + Math.floor(Math.random() * 11000);
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
let server: Server, game = 0;
const all: Tab[] = [];

async function until(what: string, ok: () => boolean, ms = 5000): Promise<void> {
  for (const end = Date.now() + ms; !ok(); await sleep(20)) if (Date.now() > end) assert.fail(`timed out waiting for: ${what}`);
}

/** One player's browser, on its way from place to place with one secret. */
class Tab {
  room!: ClientRoom;
  code = '';
  mates: MateView[] | null = null;
  party: SnapshotMsg['party'];
  chat: string[] = [];
  sys: SysMsg[] = [];
  readonly token: string;
  readonly id: string;
  constructor(readonly name: string) { this.token = `${name}${game}`.padEnd(40, 'x'); this.id = soldierId(this.token)!; all.push(this); }
  async go(where: string, party?: string): Promise<this> {
    void this.room?.leave(); // as the page does: it hangs up here, then calls there
    this.mates = null; this.code = ''; this.party = undefined;
    const r = this.room = await new Client(`ws://127.0.0.1:${port}`).joinOrCreate(where, { name: this.name, token: this.token, party });
    r.reconnection.enabled = false;
    r.onMessage('welcome', (m: WelcomeMsg) => { this.code = m.code!; });
    r.onMessage('mates', (m: MateView[]) => { this.mates = m; });
    r.onMessage('snap', (m: SnapshotMsg) => { this.party = m.party; });
    r.onMessage('chat', (m: { text: string }) => { this.chat.push(m.text); });
    r.onMessage('sys', (m: SysMsg) => { this.sys.push(m); });
    r.onMessage('*', () => { /* the rest of the war */ });
    await until(`${this.name} welcomed`, () => !!this.code && !!this.mates);
    return this;
  }
  get front(): FrontRoom { return matchMaker.getLocalRoomById(this.room.roomId) as unknown as FrontRoom; }
  sees(who: Tab, place: string | null): boolean { return !!this.mates?.some(([id, name, at]) => id === who.id && name === who.name && at === place); }
  beside(...who: Tab[]): boolean { return who.every(o => this.party?.m.some(m => m[0] === o.id)); }
}

before(async () => { frontConfig.sink = new MemorySink(); frontConfig.bots = 0; server = await startServer(port, false); });
afterEach(async () => {
  game++;
  const rooms = new Set(all.map(t => t.front));
  for (const t of all.splice(0)) await t.room.leave().catch(() => 0);
  for (const r of rooms) await r?.disconnect().catch(() => 0);
});
after(async () => { await server?.gracefullyShutdown(false); });

test('through every gate and home again: the others are told where, and are beside them the moment they follow', async () => {
  const ana = await new Tab('Ana').go(FRONT_ROOM), beto = await new Tab('Beto').go(FRONT_ROOM, ana.code), cruz = await new Tab('Cruz').go(FRONT_ROOM, ana.code);
  await until('a party of three', () => ana.beside(beto, cruz));
  assert.deepEqual(ana.mates, [], 'nobody is away');
  for (const [where, place] of [[SIEGE_ROOM, 'siege'], [BATTLE_ROOM, 'battle'], [RAID_ROOM, 'raid'], [FRONT_ROOM, 'war']] as const) {
    const party = parties.of.get(ana.id);
    await ana.go(where);
    await until(`told: ${place}`, () => beto.sees(ana, place) && cruz.sees(ana, place));
    assert.equal(ana.mates!.length, 2);
    beto.room.send('chat', { ch: 'party', text: `to ${place}` });
    await until('words cross the gates', () => ana.chat.includes(`to ${place}`));
    await beto.go(where);
    await cruz.go(where);
    assert.ok(beto.room.roomId === ana.room.roomId && cruz.room.roomId === ana.room.roomId, 'one room');
    assert.deepEqual([parties.of.get(ana.id), matesOf(ana.id).length], [party, 2], 'the same party');
    if (place === 'raid') {
      for (const t of [ana, beto]) t.room.send('bag', { op: 'raid', do: 'go', own: false });
      await until('side by side in the district', () => ana.beside(beto) && !ana.beside(cruz) && ana.sees(cruz, 'raid'));
      const [a, b] = [ana, beto].map(t => ana.front.world.soldiers.get(t.id)!);
      assert.deepEqual(a.raid!.exits, b.raid!.exits);
      beto.front.world.soldiers.get(beto.id)!.raid!.phase = ana.front.world.soldiers.get(ana.id)!.raid!.phase = 'home';
    } else await until('beside each other', () => ana.beside(beto, cruz) && !ana.mates!.length);
    if (place === 'battle') assert.equal(new Set([ana, beto, cruz].map(t => sideIn(ana.front.world, t.id))).size, 1, 'one side');
    await sleep(1100); // the chat's allowance
  }
  assert.ok(![ana, beto, cruz].some(t => t.sys.some(m => /left|Left/.test(m.key))), 'nobody left at any time');
});

test('friends share a district even when another has a place too', async () => {
  const ana = await new Tab('Ana').go(FRONT_ROOM), beto = await new Tab('Beto').go(FRONT_ROOM, ana.code);
  const early = await new Tab('Early').go(RAID_ROOM);
  early.front.maxClients = 1;
  await early.front.lock();
  await ana.go(RAID_ROOM);
  assert.notEqual(ana.room.roomId, early.room.roomId);
  early.front.maxClients = 12;
  await early.front.unlock();
  await beto.go(RAID_ROOM);
  assert.equal(beto.room.roomId, ana.room.roomId);
  // And with no place there: another district, like anybody else, still one party.
  await ana.front.lock();
  await beto.go(FRONT_ROOM);
  await beto.go(RAID_ROOM);
  assert.notEqual(beto.room.roomId, ana.room.roomId);
  await until('told', () => beto.sees(ana, 'raid') && ana.sees(beto, 'raid'));
});

test('a link to a friend who is away: in the party in Haven, and told where they are; who waits for a friend is still waiting after a gate', async () => {
  const ana = await new Tab('Ana').go(FRONT_ROOM);
  await ana.go(SIEGE_ROOM);
  const beto = await new Tab('Beto').go(FRONT_ROOM, ana.code);
  await until('told on arrival', () => beto.sees(ana, 'siege'));
  await until('Ana is told', () => ana.sees(beto, 'war') && ana.sys.some(m => m.key === 'warfare.party.joined'));

  const late = new Tab('Late');
  const eva = await new Tab('Eva').go(FRONT_ROOM, partyCode(late.token, Math.floor(Date.now() / 86_400_000)));
  await eva.go(BATTLE_ROOM);
  await late.go(FRONT_ROOM);
  await until('in', () => eva.sees(late, 'war') && late.sees(eva, 'battle'));
});

test('at their base; leaving from afar is the end of it; whoever is gone for good is forgotten', async () => {
  const ana = await new Tab('Ana').go(FRONT_ROOM), beto = await new Tab('Beto').go(FRONT_ROOM, ana.code), cruz = await new Tab('Cruz').go(FRONT_ROOM, ana.code);
  ana.room.send('party', { op: 'base' });
  await ana.room.leave();
  await until('at her base', () => beto.sees(ana, 'base'));
  await ana.go(FRONT_ROOM);
  await until('back', () => ana.beside(beto, cruz) && !beto.mates!.length);

  await ana.go(BATTLE_ROOM);
  await until('Beto knows', () => beto.sees(ana, 'battle'));
  beto.room.send('party', { op: 'leave' });
  await until('told across the gate', () => ana.sys.some(m => m.key === 'warfare.party.left' && m.vars?.['name'] === 'Beto') && !beto.mates!.length);
  assert.deepEqual([matesOf(ana.id), matesOf(beto.id)], [[cruz.id], []]);

  await cruz.room.leave(); // no word of where to
  const p = cruz.front.players.get(cruz.id)!;
  await until('noticed', () => p.client === null);
  p.goneAt = 0;
  await until('on the way, or gone', () => ana.sees(cruz, null));
  folk.get(cruz.id)!.until = 0;
  await until('forgotten', () => !matesOf(ana.id).length && !folk.has(cruz.id) && !ana.mates!.length);
});

test('the wire: only known words, and never more than the chat allows', async () => {
  for (const junk of [null, 7, 'base', {}, { op: 'steal' }, { op: 'invite' }, { op: 'invite', to: 'a b' }, { op: 'invite', to: 'x'.repeat(65) }, { op: ['base'] }]) assert.equal(sanitizePartyOp(junk), null);
  assert.deepEqual(sanitizePartyOp({ op: 'base', to: 'x', more: 1 }), { op: 'base' });
  const ana = await new Tab('Ana').go(FRONT_ROOM), beto = await new Tab('Beto').go(FRONT_ROOM, ana.code);
  for (let i = 0; i < 8; i++) ana.room.send('party', { op: 'base' });
  await until('slow down', () => ana.sys.some(m => m.key === 'warfare.chat.slow'));
  assert.ok(ana.front.players.has(ana.id), 'saying it does not take anybody off the front');
  // From the battle it means nothing: there is no such gate.
  await beto.go(BATTLE_ROOM);
  beto.room.send('party', { op: 'base' });
  await sleep(200);
  assert.equal(beto.front.players.get(beto.id)!.toBase, false);
});

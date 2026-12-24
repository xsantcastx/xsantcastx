/** Invite links: whoever joins with a friend's code lands in their party, whichever of the two is here first. */
import { test, after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Client, type Room as ClientRoom } from '@colyseus/sdk';
import { matchMaker, type Server } from '@colyseus/core';
import { startServer } from '../src/index';
import { frontConfig, type FrontRoom } from '../src/front-room';
import { MemorySink } from '../src/ledger-sink';
import { partyCode, soldierId } from '../src/soldier-store';
import { partyOf } from '../../src/app/warfare/sim/party';
import { FRONT_ROOM, PARTY_CODE, type SysMsg, type WelcomeMsg } from '../../src/app/warfare/sim/protocol';

const port = 21000 + Math.floor(Math.random() * 11000);
const today = Math.floor(Date.now() / 86_400_000);
const secret = (name: string) => name.padEnd(40, 'x');
const id = (name: string) => soldierId(secret(name))!;
let server: Server, room: FrontRoom;
const open: ClientRoom[] = [];

async function until(what: string, ok: () => boolean, ms = 4000): Promise<void> {
  for (const end = Date.now() + ms; !ok(); await new Promise(r => setTimeout(r, 20))) if (Date.now() > end) assert.fail(`timed out waiting for: ${what}`);
}

async function come(name: string, party?: unknown) {
  const r = await new Client(`ws://127.0.0.1:${port}`).joinOrCreate(FRONT_ROOM, { name, token: secret(name), party });
  open.push(r);
  const sys: SysMsg[] = [];
  let code = '';
  r.onMessage('welcome', (m: WelcomeMsg) => { code = m.code!; });
  r.onMessage('sys', (m: SysMsg) => sys.push(m));
  r.onMessage('*', () => { /* the rest of the war */ });
  room = matchMaker.getLocalRoomById(r.roomId) as unknown as FrontRoom;
  await until(`${name} welcomed`, () => !!code);
  return { r, code, told: (key: string, who?: string) => sys.some(m => m.key === `warfare.party.${key}` && (!who || m.vars?.['name'] === who)) };
}
const mates = (name: string) => partyOf(room.world, id(name))?.members ?? [];

before(async () => {
  frontConfig.sink = new MemorySink();
  frontConfig.bots = 0;
  server = await startServer(port, false);
});
after(async () => {
  for (const r of open) await r.leave().catch(() => 0);
  await server?.gracefullyShutdown(false);
});

test('the friend is in the party on arrival, and both are told', async () => {
  const ana = await come('Ana');
  assert.match(ana.code, PARTY_CODE);
  assert.ok(!JSON.stringify([...room.world.soldiers.keys()]).includes(ana.code), 'the code is not something others can see');
  const beto = await come('Beto', ana.code);
  await until('both told', () => beto.told('youJoined', 'Ana') && ana.told('joined', 'Beto'));
  assert.deepEqual(mates('Beto'), [id('Ana'), id('Beto')]);
});

test('who opens the link first waits, and is in as soon as the friend comes; leaving is the end of it', async () => {
  const beto = await come('Early', partyCode(secret('Late'), today - 1)); // sent yesterday
  await until('told to wait', () => beto.told('linkWait'));
  assert.deepEqual(mates('Early'), []);
  let late = await come('Late');
  await until('in', () => beto.told('youJoined', 'Late') && late.told('joined', 'Early'));
  late.r.send('party', { op: 'leave' });
  await until('over', () => !mates('Early').length);
  await late.r.leave();
  late = await come('Late');
  await new Promise(r => setTimeout(r, 200));
  assert.deepEqual(mates('Early'), []);
});

test('a fresh link takes you from one party to the other; your own, a full, an old or a made-up one does not', async () => {
  const cruz = await come('Cruz'), dani = await come('Dani');
  const eva = await come('Eva', cruz.code);
  await until('with Cruz', () => mates('Eva').length === 2);
  await eva.r.leave();
  await come('Eva', dani.code);
  await until('with Dani', () => mates('Eva').includes(id('Dani')));
  assert.deepEqual(mates('Cruz'), []);

  await come('Fer', dani.code);
  await come('Gil', dani.code);
  const hugo = await come('Hugo', dani.code);
  await until('full', () => hugo.told('linkFull', 'Dani'));
  assert.equal(mates('Dani').length, 4);

  const self = await come('Self', partyCode(secret('Self'), today));
  await until('self', () => self.told('linkSelf'));
  const old = await come('Old', partyCode(secret('Cruz'), today - 2));
  await until('no such friend', () => old.told('linkWait'));
  for (const junk of [{ a: 1 }, 7, 'x'.repeat(5000), id('Dani')]) {
    const j = await come(`Junk${open.length}`, junk);
    assert.ok(!j.told('linkWait') && !j.told('youJoined'));
  }
});

/**
 * Warfare front server. One process per region (EU, US); each process hosts as many fronts
 * (rooms of up to 100) as players need. Config comes from the environment:
 *
 *   PORT=2567            listen port
 *   REGION=eu            tag stored on every ledger row
 *   LEDGER_DIR=./ledger  where the JSON-lines ledger files go
 *   WARFARE_BOTS=0       stand-in bots per front
 *   LEDGER_FLUSH_MS=3000 how often the ledger is drained to storage
 *   MODERATION_DIR=./moderation  chat words and player reports (JSON lines, apart from the ledger)
 *   SOLDIERS_DIR=./soldiers      each player's soldier between visits, one file each, and the Broker's book (exchange.json)
 *   STARTER_URL=         the address that woke this machine (api/front.ts): asked every minute to keep it awake or put it to sleep
 *   FIRESTORE_PROJECT=   keep all of the above in this Google project's Firestore instead of on disk (firestore.ts)
 */
import { matchMaker, Server } from '@colyseus/core';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { BATTLE_ROOM, FRONT_ROOM, PROTOCOL_VERSION, SIEGE_ROOM } from '../../src/app/warfare/sim/protocol';
import { Firestore, FirestoreLedger, FirestoreModeration, FirestoreSoldiers } from './firestore';
import { BattleRoom } from './battle-room';
import { ExchangeKeeper } from './exchange-store';
import { frontConfig, FrontRoom } from './front-room';
import { JsonlFileSink } from './ledger-sink';
import { JsonlModerationSink } from './moderation-sink';
import { joinTheirMates } from './party-book';
import { SiegeRoom } from './siege-room';
import { RAID_ROOM } from '../../src/app/warfare/sim/protocol';
import { backToTheirRoom, RaidRoom } from './raid-room';
import { FileSoldiers, SoldierVault } from './soldier-store';

export async function startServer(port: number, gracefullyShutdown = true): Promise<Server> {
  await frontConfig.exchange.open();
  const server = new Server({
    transport: new WebSocketTransport(), gracefullyShutdown,
    // What the starter reads to know whether this machine is up, and whether it may sleep.
    express: app => { app.get('/awake', (_req: unknown, res: { json(body: object): void }) => res.json({ v: PROTOCOL_VERSION, fronts: matchMaker.stats.local.roomCount, up: Math.floor(process.uptime()) })); },
  });
  server.define(FRONT_ROOM, FrontRoom);
  server.define(SIEGE_ROOM, SiegeRoom);
  server.define(BATTLE_ROOM, BattleRoom);
  server.define(RAID_ROOM, RaidRoom);
  joinTheirMates();
  backToTheirRoom(); // asked first: where they are still standing comes before friends
  // Players are put on a front; nobody opens or picks one.
  matchMaker.controller.exposedMethods = ['joinOrCreate'];
  await server.listen(port);
  return server;
}

if (require.main === module) {
  frontConfig.region = process.env['REGION'] || 'local';
  frontConfig.bots = Math.max(0, Math.min(20, Number(process.env['WARFARE_BOTS'] ?? 0) || 0));
  frontConfig.ledgerFlushMs = Math.max(500, Number(process.env['LEDGER_FLUSH_MS'] ?? 3000) || 3000);
  const project = process.env['FIRESTORE_PROJECT'];
  if (project) {
    const db = new Firestore(project);
    frontConfig.sink = new FirestoreLedger(db);
    frontConfig.moderation = new FirestoreModeration(db);
    frontConfig.soldiers = new SoldierVault(new FirestoreSoldiers(db));
  } else {
    frontConfig.sink = new JsonlFileSink(process.env['LEDGER_DIR'] || './ledger');
    frontConfig.moderation = new JsonlModerationSink(process.env['MODERATION_DIR'] || './moderation');
    frontConfig.soldiers = new SoldierVault(new FileSoldiers(process.env['SOLDIERS_DIR'] || './soldiers'));
  }
  frontConfig.exchange = new ExchangeKeeper(frontConfig.soldiers.store, frontConfig.soldiers);
  const port = Number(process.env['PORT'] || 2567);
  void startServer(port).then(() => console.log(`[warfare] region ${frontConfig.region} listening on :${port}`));
  const starter = process.env['STARTER_URL'];
  // Without an answer nothing breaks: the machine stops at its own deadline, and the next player wakes it.
  if (starter) setInterval(() => void fetch(`${starter}?check`).catch(err => console.error('[warfare] the starter does not answer', err)), 60_000);
}

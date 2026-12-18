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
 */
import { Server } from '@colyseus/core';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { FRONT_ROOM } from '../../src/app/warfare/sim/protocol';
import { frontConfig, FrontRoom } from './front-room';
import { JsonlFileSink } from './ledger-sink';
import { JsonlModerationSink } from './moderation-sink';

export async function startServer(port: number, gracefullyShutdown = true): Promise<Server> {
  const server = new Server({ transport: new WebSocketTransport(), gracefullyShutdown });
  server.define(FRONT_ROOM, FrontRoom);
  await server.listen(port);
  return server;
}

if (require.main === module) {
  frontConfig.region = process.env['REGION'] || 'local';
  frontConfig.bots = Math.max(0, Math.min(20, Number(process.env['WARFARE_BOTS'] ?? 0) || 0));
  frontConfig.ledgerFlushMs = Math.max(500, Number(process.env['LEDGER_FLUSH_MS'] ?? 3000) || 3000);
  frontConfig.sink = new JsonlFileSink(process.env['LEDGER_DIR'] || './ledger');
  frontConfig.moderation = new JsonlModerationSink(process.env['MODERATION_DIR'] || './moderation');
  const port = Number(process.env['PORT'] || 2567);
  void startServer(port).then(() => console.log(`[warfare] region ${frontConfig.region} listening on :${port}`));
}

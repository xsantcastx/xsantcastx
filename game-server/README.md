# Warfare front server

The server-authoritative game server for XsantcastX Warfare (`/play/warfare`). **Not deployed.**
The site stays offline-with-bots until `WARFARE_SERVER_URL` in `src/app/warfare/client/net.ts` is set.

- **Colyseus 0.18** (`@colyseus/core` + `@colyseus/ws-transport`), Node 24, TypeScript.
- **One room = one front** of up to 100 soldiers on Ashfall (room name `front`; `joinOrCreate` fills a
  front before opening the next one).
- **Same rules as the client:** it compiles and runs `src/app/warfare/sim/` (pure TS) directly. A balance
  change in `sim/rules.ts` changes both sides at once.
- **The server decides everything.** It steps the sim at a fixed 60 Hz; clients send inputs only
  (`move`, `aim`, `fire`, `reload`, `swap`, each with a sequence number). Snapshots go out at 20 Hz.
- **No wallhacks.** Each client's snapshot holds only the soldiers and Walkers that pass the sim's
  `canSee` for that client's soldier (the same cone + walls + awareness circle the client paints).
  Tracers from the dark are cut back to where they enter your sight and lose the shooter's id.
  Kills and deaths are public (the kill feed).
- **Inputs are checked:** malformed messages are dropped, movement is clamped to the unit circle (no speed
  hack), aim is wrapped, `swap` is 0/1/null. Per-client token bucket (75/s, burst 30); 600 over-limit
  messages in a row disconnects; Colyseus' own hard cap is 240 messages/s. Each client's input queue is
  capped at 8 (older inputs are folded into the next, keeping reload/swap presses).
- **The ledger** (`sim/ledger.ts`: every spawn, shot, hit, kill, death, bite, reload, swap, safe-zone
  crossing) is drained every `LEDGER_FLUSH_MS` to a pluggable `LedgerSink`. Today: `JsonlFileSink`, one
  JSON object per line in `LEDGER_DIR/ledger-<region>-<front>-<YYYY-MM-DD>.jsonl`, each row tagged with
  `front` and `region`. A failed write keeps the rows and retries; the last flush runs when a front closes.
  Later: a Firestore sink (server service account only; clients never write ledger rows).
- **Chat and parties** (`sim/chat.ts`, `sim/party.ts`): `chat`, `party` and `report` messages. Lines are
  cleaned (control characters out, 140 characters max), rate limited (1 a second, bursts of 3, shared
  with party actions), swear-masked with `***`, and sent to Front (everyone), Nearby (25 tiles) or Party.
  Party claims are never trusted: every invite/accept/leave is checked against the server's party table,
  party members are sent to each other every snapshot (`party`: position only, even through walls), and
  the sim blocks friendly fire. The ledger gets a row per line (channel and length, never the words) and
  per party create/invite/join/leave; the words and player reports go to `MODERATION_DIR`
  (`chat-<region>-<front>-<day>.jsonl`, `reports-<region>-<day>.jsonl`). Mute is client-side.

## Files

| File | What it does |
| --- | --- |
| `src/index.ts` | Boot: env config, `Server` + WebSocket transport, defines the `front` room. |
| `src/front-room.ts` | The room: input queue, rate limit, fixed 60 Hz step, 20 Hz snapshots, ledger flush. |
| `src/visibility.ts` | Per-client snapshot: `canSee` filter for soldiers, Walkers and events. |
| `src/ledger-sink.ts` | `LedgerSink` interface, `JsonlFileSink`, `MemorySink` (tests). |
| `src/moderation-sink.ts` | Chat words and reports, apart from the ledger: `JsonlModerationSink`, `MemoryModerationSink`. |
| `test/chat.test.ts` | Two clients chat, rate limit, swear mask, party member sent through a wall, no friendly fire, report. |
| `test/front.test.ts` | Real server + two real clients: hidden-behind-a-wall is not sent, a kill reaches the sink. |
| `../src/app/warfare/sim/protocol.ts` | Wire format shared with the browser (`InputMsg`, `SnapshotMsg`, `sanitizeInput`). |
| `../src/app/warfare/client/net.ts` | Browser adapter: own-soldier prediction + replay, 100 ms interpolation for others. |

## Run it locally

```bash
cd game-server
npm ci
npm test                      # builds, then runs the end-to-end tests
npm run build && PORT=2567 REGION=dev WARFARE_BOTS=3 LEDGER_DIR=./ledger npm start
```

Point one browser at it (dev server, `npx ng serve`): in the console on the site run
`localStorage.setItem('xw.server', 'ws://localhost:2567')`, then open `/play/warfare`.
`localStorage.removeItem('xw.server')` goes back to offline with bots.

| Env | Default | Meaning |
| --- | --- | --- |
| `PORT` | 2567 | HTTP + WebSocket port (matchmaking is HTTP, play is WebSocket on the same port). |
| `REGION` | local | Tag on every ledger row (`eu`, `us`). |
| `LEDGER_DIR` | ./ledger | Where the JSON-lines ledger goes (a volume in Docker: `/data/ledger`). |
| `WARFARE_BOTS` | 0 | Stand-in bots per front (0–20). |
| `LEDGER_FLUSH_MS` | 3000 | Ledger drain interval (min 500). |
| `MODERATION_DIR` | ./moderation | Chat words and player reports (JSON lines; moderators only). |

## Deploying (instructions only; nothing has been created)

One small VM per region, one process per VM. A front of 100 at 60 Hz is light (the sim is a few hundred
soldiers and Walkers); a 2 vCPU / 2 GB VM holds several fronts. Suggested: EU (e.g. Frankfurt) and US
(e.g. Virginia / us-east). **Ask the owner before creating anything that costs money.**

1. Build the image from the repo root: `docker build -f game-server/Dockerfile -t warfare-front .`
   (`game-server/Dockerfile.dockerignore` keeps the context to the server and the sim).
2. On each VM: install Docker, then
   `docker run -d --restart=always --name front -p 127.0.0.1:2567:2567 -e REGION=eu -v /srv/ledger:/data/ledger warfare-front`
   (`REGION=us` on the US VM).
3. TLS in front of it (browsers on https need `wss://`): Caddy is the shortest path, it gets certificates
   by itself:
   ```
   eu.front.xsantcastx.com {
     reverse_proxy 127.0.0.1:2567
   }
   ```
   DNS: an `A` record for `eu.front.xsantcastx.com` and `us.front.xsantcastx.com` to each VM.
4. Firewall: open 80 and 443 only (Caddy); 2567 stays on localhost.
5. Site CSP (`firebase.json`, `connect-src`): add `https://eu.front.xsantcastx.com wss://eu.front.xsantcastx.com`
   and the same for `us` (matchmaking is an HTTPS POST, play is a WebSocket). Then run
   `node scripts/verify-csp-hashes.js`.
6. Turn it on: set `WARFARE_SERVER_URL` in `src/app/warfare/client/net.ts` (one region for now; a region
   picker or a ping-based choice is the next step).
7. Ledger: the JSON-lines files grow on the VM volume. Until the Firestore sink exists, copy them off
   nightly (e.g. `gsutil rsync /srv/ledger gs://<bucket>/warfare-ledger/`). Never delete them.
8. Updates: rebuild, `docker stop front && docker rm front && docker run ...` (the room flushes its ledger
   on shutdown; players on that VM drop and rejoin).

**Scaling past one process per region** needs Colyseus' Redis presence and driver
(`@colyseus/redis-presence`, `@colyseus/redis-driver`) so matchmaking sees every process. Not needed until
one VM is full.

## Known limits (M0)

- A soldier who disconnects is removed at once (no reconnection grace yet).
- Your own shots, hits and ammo are not predicted: they show when the server confirms them (one round
  trip). Movement is predicted.
- No lag compensation for hit tests yet (the server tests shots against where targets are now).
  Colyseus 0.18 ships a `Rewind` helper for this.
- Bots and Walkers run on the server too; `WARFARE_BOTS` decides how many bots a front gets.

# Netcode and servers playbook

**Owns:** the game server (`game-server/`, Colyseus), the wire format (`sim/protocol.ts`), what each
player is sent (`game-server/src/visibility.ts`: only what they can see), and the monthly bill.

**Spec:** `scripts/warfare-studio/netcode/budget.json`: the owner's monthly budget ($30), the two
servers, the egress price, the per-player target, and the accepted baseline.

**Commands**
- `npm run studio -- netcode budget [--players 100] [--online 8]` fills a front with bots, builds every
  player's real snapshot with the server's own code, encodes it as msgpack like Colyseus, and prices
  the month.

**Gate:** `bandwidth`. Fails when a change makes bytes per player more than 10% worse than the
baseline. Warns when a full front is over the per-player target or the bill is over budget. When you
make it smaller, lower the baseline in `budget.json` in the same PR.

**Where it stands (2026-12-18):** about 1.1 kB a snapshot at 20 a second. Eight players online on
each server around the clock would cost about $33/month in egress on top of $26 of servers, so the
current budget pays for about two players online at all times. The first Netcode job is cutting
bytes: delta snapshots (send only what changed), fewer updates for far-away zombies, and smaller
numbers on the wire. Any paid resource still needs the owner's go-ahead.

**Done when:** `game-server` tests pass (`npm test` in `game-server/`), `netcode budget` was run and its
numbers are in the PR, and the protocol version is bumped for any breaking wire change.

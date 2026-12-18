# Netcode and servers playbook

**Owns:** the game server (`game-server/`, Colyseus), the wire format (`sim/protocol.ts`), what each
player is sent (`game-server/src/visibility.ts`: only what they can see), and the monthly bill.

**Spec:** `scripts/warfare-studio/netcode/budget.json`: the owner's monthly budget ($30), the servers
(one in Europe to start, owner's call 2026-12-18), the egress price, the per-player target, and the accepted baseline.

**Commands**
- `npm run studio -- netcode budget [--players 100] [--online 8]` fills a front with bots, builds every
  player's real snapshot with the server's own code, encodes it as msgpack like Colyseus, and prices
  the month.

**Gate:** `bandwidth`. Fails when a change makes bytes per player more than 10% worse than the
baseline. Warns when a full front is over the per-player target or the bill is over budget. When you
make it smaller, lower the baseline in `budget.json` in the same PR.

**Where it stands (2026-12-18):** the first cut is in. Your own soldier now travels as a delta (only
the fields that changed; usually x, y and aim), idle numbers are rounded so they stop changing,
standing soldiers leave out their stance, and snapshots go out 15 times a second instead of 20 (each
message also pays about 60 bytes of network headers). A player on a typical front went from 6.4 to
about 2.3 kB/s. One Europe server ($13) with 8 players online around the clock adds about $6 of
egress: about $19/month. Next levers, in order: a shorter shot event (the biggest part of a
busy front's snapshot), fewer updates for far-away zombies, and the hosting choice itself (cheaper
network tier, or one server first). Any paid resource still needs the owner's go-ahead.

**Done when:** `game-server` tests pass (`npm test` in `game-server/`), `netcode budget` was run and its
numbers are in the PR, and the protocol version is bumped for any breaking wire change.

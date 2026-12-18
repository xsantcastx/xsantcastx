---
id: supply-drops
title: Supply drops
team: Gameplay
owner-call: Yes
status: Not started
board-row: ""
date: 2026-12-18
---

# Supply drops

## Player fantasy

"A flare goes up over a hot district, everyone sees it, and whoever gets to the crate first and
lives walks out rich."

## How it plays

1. At a scheduled time (live ops event `supply-drops`) a flare marks a Heat 4-5 district on everyone's map.
2. 60 seconds later a crate lands at a free spot in that district; the noise pulls nearby zombies.
3. Holding interact for 3 seconds opens it: loot and Scrap spill out (loot x1.5 while the event runs).
4. The crate stays marked until opened or for 10 minutes, then the marker fades.

## Rules and numbers

| Number | Value | Why |
| --- | --- | --- |
| DROP_WARN_S | 60 | Time for players across the map to start moving; the fight comes to the crate. |
| DROP_OPEN_S | 3 | Long enough to be shot while opening, short enough to feel fair. |
| DROP_LIFETIME_S | 600 | Gone after 10 minutes so the map doesn't fill with stale markers. |
| DROP_NOISE | 600 px | Same as a Bloater burst: the dead come too. |

## Meaning

- **Source:** the live ops schedule (scripts/warfare-studio/liveops/events/supply-drops.json).
- **Use:** a burst of loot and Scrap that draws a fight.
- **Visible:** flare on the map and in the sky, crate marker, kill feed line when opened.
- **Lore:** the militias still fly scavenged cargo in at dusk; nobody knows who pays the pilots.

## Ledger rows

New `supplyDrop` rows: drop announced, landed, opened (who, where, what came out).

## Departments touched

- Gameplay: `studio gameplay new supply-drops "Supply drops"`, then wire it into step().
- Economy: add a `supplyDrop` faucet to economy/model.json and re-run `studio economy report`.
- Netcode: one marker in the snapshot; re-run `studio netcode budget`.
- Security: opening is a server-checked hold, no new client message.
- Live ops: event spec exists (not live).
- Assets: crate and flare models through the Forge.

## Tests

- Drops only in Heat 4-5 districts, on a free tile.
- A crate opens only after 3 s of uninterrupted hold, once.
- Everything above writes its ledger row.

## Open questions

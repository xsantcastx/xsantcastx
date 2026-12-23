---
id: supply-drops
title: Supply drops
team: Gameplay
owner-call: Yes
status: Done
board-row: ""
date: 2026-12-22
---

# Supply drops

## Player fantasy

"The old biplane comes over low, a crate swings down into the worst streets in Ashfall, and red smoke tells
everyone where. I get it open. Now everyone knows where I am."

## How it plays

1. Every ten minutes a plane is called: the notice counts it in, and a red arrow, a map marker and red flare smoke
   show the spot, always a clear street in Heat 4 or 5. A front you join mid-turn waits for the next plane, so
   reloading the page never brings one.
2. A minute later the crate lands under its canopy. It is solid low cover, and the noise pulls the dead. The three
   nearest bots go for it.
3. Hold E (phone: hold Use) beside it for three seconds. Letting go, walking off or firing starts it over.
4. What is inside goes straight into your bag; what has no room lies at your feet. A gun or a top attachment for sure.
5. For the next minute you are marked: smoke on you, an arrow and a map marker for everyone else, bots on your
   trail, and no safe zone lets you in. Die and the haul is in the bag you drop.
6. Nobody comes: the crate is gone after eight minutes.

Proven pattern (researched 2026-12-22): Rust's and PUBG's airdrops, called out early, slow to open, better than
anything on the ground. The mark is the owner's.

## Rules and numbers

| Number | Value | Why |
| --- | --- | --- |
| every | 600 s | Design doc. On the world clock, so a front shares one plane. |
| warn | 60 s | Time to finish a fight, reload and cross the map. |
| stay | 480 s | Gone a clear minute before the next plane. |
| open | 3 s | Long enough to be shot at, short enough to dare. |
| mark | 60 s | Owner. |
| noise | 600 px | As loud as a Bloater's burst: the dead come too. |
| bots | 3 | Company at the crate, not the whole front. Measured: they open it 25 to 120 s after it lands. |
| Loot | prize, rare attachment, good gear, medicine, rounds, 30 to 60 Scrap | About 125 Scrap of value (measured over 4,000 crates). |
| Soft vest at Mags | 165 Scrap, was 150 (240 since hordes pay too) | Drops are new income: first armour still takes a veteran 0.3 hours. Gun skins cost kills, so drops do not touch them. |

## Meaning

- **Source:** the plane, every ten minutes.
- **Use:** the best haul in the war for whoever dares, and a fight everyone is invited to.
- **Visible:** notice, arrow, map marker, smoke, the plane and canopy, the Locker's Today tab with the next plane's time.
- **Lore:** the militias still fly scavenged cargo in; nobody knows who pays the pilots.

## Ledger rows

- `supplyDrop`: name = inbound, landed, opened (n = things inside), gone, then kept or lost for the marked minute.

## Departments touched

- Gameplay: `sim/supply.ts`, tables in `sim/loot.ts`, a goal for bots in `sim/world.ts` think().
- Economy: `supplyDrop` faucet in the model, the soft vest price in `sim/shop.ts`.
- Client: `client/supply3d.ts`, notice, arrow, hint and marker in `client/game.ts` and `client/hud-dom.ts`.
- Assets: the Forge's `supply_crate`, and a CC0 An-2 (`scripts/warfare-forge/imports`).
- Netcode: not sent yet. When the game server goes on, the drop and the mark need a line in the snapshot and
  `supply` events a case in `game-server/src/visibility.ts`.
- Live ops: `liveops/events/supply-drops.json` (a richer evening) stays off.

## Tests

- `sim/supply.spec.ts`: where and when it lands, one plane per turn, opening, the mark, death, bots, nobody coming.
- `e2e/play-warfare-supply.spec.ts`: a drop played through in the browser.

## Open questions

None.

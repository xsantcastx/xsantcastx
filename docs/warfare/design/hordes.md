---
id: hordes
title: Hordes
team: Gameplay
owner-call: Yes
status: Done
board-row: ""
date: 2026-12-23
---

# Hordes

## Player fantasy

"I heard them before I saw them. Six at a run, half a magazine left, my back to a wall, and then the loot."

(Owner, 2026-12-23: "now make it fun!".)

## How it plays

1. After a while in the open streets a pack of the dead rises out of sight and runs at you. A line says how many, a
   scream comes from their side and a red arc points at it.
2. They run at two thirds of your pace: you can give ground, pick a doorway, or stand.
3. The last one to fall leaves Scrap and a find. About one find in six is rare.
4. Then it is quiet again. Friends beside you share one bigger horde.

Left 4 Dead's director is the model (Booth, 2009): build up, a peak, a rest, and never on somebody already in trouble.

**Bites changed with it.** A bite infects only somebody under 50 health. Before, a newcomer was infected about once a
minute and spent the game walking home; now it is what happens when you let a fight go badly.

## Rules and numbers

| Number | Value | Why |
| --- | --- | --- |
| HORDE.first / every | 45 s, then 60 to 100 s in the open | The clock stands still in safe zones, below 50 health, bitten or fighting soldiers, so in real time they are about as far apart as Left 4 Dead's 90 to 180 s. |
| HORDE.size | 4, + 1 for every four levels (5 at most), + 2 per friend near, 18 at most | Grows with your power, so it stays a fight. |
| HORDE.speed / health | 112 px/s, 45% | Always slower than you. Over ten seeds a simulated newcomer beats 46 of 84; at 60% and one more for every rank it was 29 of 84. |
| HORDE.heat | 2 | The streets round Haven stay for finding your feet. |
| HORDE_LOOT | 12 to 25 Scrap and one find | The best minute of a trip pays more than a crate. |
| INFECTION.below | 50 health | Half: the orb shows it, and there is time to back off. |
| RISEN.botBite | half | Risen bots were a newcomer's most common killer. |

Income goes up by about a quarter, so Mags' soft vest costs 240 (was 165) and the heartbeat sensor 780 (was 600): both
take as long to earn as before.

## Meaning

- **Source:** the dead of Ashfall, drawn by whoever stays out in the open.
- **Use:** the high point of a trip: points to the next level, Scrap and a find.
- **Visible:** the warning line, the arc, the scream, the banner when it is beaten.
- **Lore:** the city notices those who linger.

## Ledger rows

`horde` (coming or beaten, how many).

## Departments touched

- Client: `client/game.ts`, `client/sound.ts` (sounds already in the game).
- Economy: faucet `horde` in `scripts/warfare-studio/economy/model.json`.
- Netcode: the news goes to the one hunted and those near.

## Tests

- `sim/horde.spec.ts`, `sim/zombies.spec.ts` (bites), `e2e/play-warfare-fun.spec.ts`.

## Open questions

Only simulated newcomers have been measured. Watch how often real players beat one.

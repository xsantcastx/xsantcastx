---
id: black-anvil
title: The Black Anvil
team: Gameplay
owner-call: Yes
status: Done
board-row: ""
date: 2026-12-24
---

# The Black Anvil

> It stands in the Long Night, as Zombies vs Humans is called since 2026-12-27 ([one-world.md](one-world.md)).

## Player fantasy

"Wave six and my rifle was a pea shooter. I had the Ash, so I ran two blocks with half of them behind me, hit the
Anvil, turned round, and one burst went through three of them."

(Owner, 2026-12-24, about Zombies vs Humans: "get some zombies styles of call of duty", "like the guns get upgraded".)

## How it plays

1. Shooting Ashfall's dead pays Ash, for every point of health and for the kill. It stands over your rounds: what you
   have, out of what the next level costs.
2. When you can pay, an arrow leads to the Anvil. It stands somewhere else every night, in open street.
3. Press Use. The gun in your hands is a level better, its magazine full. Three levels; each gun has its own.
4. In the morning it is gone with the rest of the night's guns.

Wave shooters settled on this: points for hits and kills, one machine worth crossing the map for, and prices that climb
faster than the gun does. The change is that one press is the whole menu. Names, art and sounds are ours.

## Rules and numbers

All in `ANVIL` (`sim/anvil.ts`), each with its reason beside it.

| Level | Ash | Damage to the dead | To soldiers who turned | Magazine | Reload | Goes through |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | 250 | x1.5 | x1.1 | x1.25 | x0.9 | 0 |
| 2 | 700 | x2.2 | x1.2 | x1.5 | x0.8 | 1 |
| 3 | 1500 | x3.2 | x1.3 | x2 | x0.7 | 2 |

Those who turned are players, so the work is worth little against them.

The waves were made to match (`SIEGE.tougher` 0.12 to 0.45, `SIEGE.hp` of the turned 90 to 130). Bots alone, 48 seeded
nights each:

| Rules | Humans win |
| --- | --- |
| Before the Anvil | 26 |
| The Anvil, waves as they were made at first (0.2, 90) | 45 |
| The Anvil and these waves | 28 |

Bots reach the first level after about two minutes, the second after five or six, the third near nine.

## Meaning

- **Source:** Ash is what is left of the dead. **Use:** the Anvil and nothing else; it cannot be saved or sold.
- **Visible:** the count with a flame, a mark per level beside it, an arrow, one prompt with the price.
- **Lore:** the company that built the wall left its forge in the street. New line, pending the owner's review.

## Ledger rows

`gunForged` (who, gun, level, where).

## Departments touched

- Sim: `anvil.ts`, `guns.ts` (`forged`), `bag.ts`, `world.ts`, `bots.ts` (bots walk there when they can pay).
- Client: `client/siege3d.ts` (the Anvil), `client/game.ts`, `client/siege-view.ts`.
- Netcode: `SiegeView.ash`, `.anvil`; `BagStateMsg.forged`. Both optional, no new protocol number.

## Tests

- `sim/anvil.spec.ts`, `game-server/test/siege.test.ts`, `e2e/play-warfare-siege.spec.ts`.

---
id: pets
title: Pets that follow you
team: Gameplay
owner-call: Yes
status: Done
board-row: ""
date: 2026-12-23
---

# Pets that follow you

## Player fantasy

"Look, that one has a crow. How do I get a crow?"

## How it plays

1. Three pets: a Stray (a knee-high dead one with a red collar), a Crow, and a Drone. One walks with you at a time.
2. Each comes from one thing you already do: the dead, soldiers, supply crates. The first one comes out by itself.
3. Locker, Pets: three pictures, how each is found, its odds and how far you are. One click calls a pet or sends it home.
4. They keep to your footsteps, so they never cut a corner through a wall. The crow flies while you walk and lands when
   you stop. All three cheer your kills: the stray hops, the crow loops, the drone rolls over.
5. A second one of a kind is yours to sell on the Exchange. Death never takes a pet.

## Rules and numbers

| Number | Value | Why |
| --- | --- | --- |
| Stray | 1 in 40 dead, sure by 60 | Thirty minutes hold about 40 dead: the first pet comes on the first evening. |
| Crow | 1 in 8 soldiers, sure by 12 | The second or third evening. |
| Drone | 1 in 4 supply crates opened, sure by 6 | A race with others for each try: the week's prize. |
| A spare | ten times rarer, never sure | So what the Exchange sells stays rare. |
| Effect on a fight | none | Owner: never damage, speed or armour. It is drawn only while its owner is, so it gives nobody away. |

The odds are on the Pets page. The "sure by" count is the loot tables' pity rule, as in Diablo and most games since.

## Meaning

- **Source:** the dead, soldiers, supply crates; or another soldier on the Exchange.
- **Use:** company, and showing what you have done.
- **Visible:** behind you in the war, on the Pets page, on the Broker's stall.
- **Lore:** the stray remembers a hand that fed it. Crows follow whoever leaves soldiers behind. The drone is a supply
  plane's scout that lost its plane.

## Ledger rows

- `pet`: actor = who, name = which.

## Departments touched

- Gameplay: `sim/pets.ts`, read from the ledger after each step; `sim/save.ts`.
- Netcode: the pet is in the bag message (yours) and the look message (everyone's). Where it walks is drawn by each
  screen and never sent.
- Client: `client/pets3d.ts`, the Locker's Pets tab. Assets: `scripts/warfare-forge/forge/pets.py`; the stray is a Walker.

## Tests

- `sim/pets.spec.ts`, `e2e/play-warfare-exchange.spec.ts`; `security fuzz`.

## Open questions

None. The Zombie King's killing shot also wins a stray 1 time in 5 (`KING.stray`, `sim/king.ts`), told on the Pets page.

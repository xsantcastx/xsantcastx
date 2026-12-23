---
id: hall-of-fame
title: Hall of Fame
team: Gameplay
owner-call: Yes
status: Done
board-row: ""
date: 2026-12-23
---

# Hall of Fame

## Player fantasy

"My gun is in there. With the names of the three who carried it before me."

## How it plays

1. A crowned statue stands in Haven beside the wall. Press Use, or open the War tab's third page.
2. It lists the soldiers with most kills of all time, the most famous guns with everyone who carried them, everyone who
   killed a Zombie King, and the first to bring each gun to Legend.

## Rules and numbers

`FAME.hall` in `sim/fame.ts`: 20 of each are kept, five are shown.

## Meaning

- **Source:** the war ledger: `kill`, `kingSlain`, a gun's Killer Points. **Use:** fame that outlives a day.
- **Lore:** the one thing in Ashfall built after the fall.

## Ledger rows

None of its own; it reads the others.

## Departments touched

- Gameplay: `sim/fame.ts`. Server: kept beside the soldiers. Art: Poly Haven's CC0 Gothic Statue by Benny Weimer
  (`scripts/warfare-forge/imports/statue.mjs`), `client/fame3d.ts`.

## Tests

- `sim/fame.spec.ts`, `e2e/play-warfare-war.spec.ts`.

## Open questions

Season champions get a statue once seasons exist.

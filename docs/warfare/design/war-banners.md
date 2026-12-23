---
id: war-banners
title: Party war banners
team: Gameplay
owner-call: Yes
status: Done
board-row: ""
date: 2026-12-23
---

# Party war banners

## Player fantasy

"That skull on the map? That's us."

## How it plays

1. Whoever takes a territory plants their banner on its pole. Everyone sees it, in the street and on the map.
2. Six banners: the plain shield from the start, four earned by taking territories, and a crown for winning a day.
3. Choose yours in the War tab. One tap; every banner you have up changes with it.

## Rules and numbers

`BANNERS` in `sim/territory.ts`: claw 3, flame 10, swords 25, skull 60 territories taken; crown, one day won. Three is a
first evening; sixty is weeks.

## Meaning

- **Source:** taking territories, or a day on the board. Never sold.
- **Use:** says whose point it is from across the street and on everyone's map.
- **Lore:** crews sew their own; the crown is Haven's.

## Ledger rows

- `banner`: which one you chose.

## Departments touched

- Gameplay: `sim/territory.ts`, `sim/bag.ts` (op `banner`, sanitised and fuzzed), `sim/save.ts`.
- Art: drawn in code from the free Material Design Icons the HUD uses (`client/icons.ts`, `client/war-art.ts`).

## Tests

- `sim/territory.spec.ts`: what each asks for, choosing one you have not earned, a broken save.

## Open questions

Trading banners on the Exchange (`sim/exchange.ts`) is not built yet.

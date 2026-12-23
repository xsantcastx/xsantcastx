---
id: meltdown
title: "Season 1: the meltdown and the Foreman"
team: Gameplay
owner-call: Yes
status: Done
board-row: ""
date: 2026-12-23
---

# Season 1: the meltdown and the Foreman

## Player fantasy

"The crates in there are full. Cover your face, be quick, and if the big one starts to glow, run."

## How it plays

1. The Power Plant's streets glow green, with a bright line where it starts. The map shows it too.
2. Inside, your health ticks away. A shemagh over the face stops most of it. Crates in there hold more.
3. The Foreman walks the glow: a giant in a hard hat. When he swells, a ring shows how far the steam will reach. Leave it.
4. He never leaves the glow. Whoever lands the last shot gets a gun; what falls at his feet is for everybody.

Proven pattern (researched 2026-12-23): the anomalies of S.T.A.L.K.E.R., Fortnite's storm, Dark Souls' poison: an edge you can
see, a slow toll, something to wear against it, and a reason to go in.

## Rules and numbers

`MELTDOWN` and `FOREMAN` in `sim/meltdown.ts`, each with its reason.

| Number | Value | Why |
| --- | --- | --- |
| Glow | 9 tiles round the plant's point | The district's blocks, and no Outpost. |
| Toll | 1.25 health a second, through armour | A whole soldier lasts 80 s: a visit, never a camp. |
| Shemagh | stops 60% | What it is for. |
| Foreman | first after 60 s, back 20 min after he falls | Three an hour at most. |
| Steam | 40 damage, 3.2 tiles, 1.3 s of warning | Out of the ring in time at a run. |

## Meaning

- **Source:** Season 1. **Use:** richer crates, the Foreman's gun, a use for the shemagh.
- **Visible:** the glow, the clicks of a counter, the map, a trefoil on his bar, the notice when he is up.
- **Lore:** the plant went first when Ashfall fell. The Foreman is a new character: he waits for the owner's review.

## Ledger rows

- `radiation`: went in, or died of it. `foreman`: he rose or let go his steam. `foremanSlain`: who, and what they got.

## Departments touched

- Gameplay: `sim/meltdown.ts`, `sim/loot.ts`, `sim/bots.ts` (they keep out). Assets: `specs/characters/foreman.json`.
- QA: soak rule `foreman` and `qa soak --season`. Client: `client/melt3d.ts`.

## Tests

- `sim/meltdown.spec.ts`, `e2e/play-warfare-season.spec.ts`.

## Open questions

- Never measured: a person fighting him. Bots keep out of the glow, so he is there for players.

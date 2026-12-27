---
id: seasons
title: Seasons
team: Live ops
owner-call: Yes
status: Done
board-row: ""
date: 2026-12-23
---

# Seasons

## Player fantasy

"Marauder by New Year's. And my name on that statue."

## How it plays

1. Everything you already do earns season points: the War tab's Season page lists what, and shows your rank, the way to the
   next one, the board and the days left.
2. Six ranks. The third wins the season's banner, yours for good.
3. A season is two months, opening at midnight UTC on the first. Points and ranks start again; guns and their names, skins,
   Scrap and the Hall of Fame never do.
4. The champion's name is cast on the plate of the statue in Haven. The top three and the season's top killer stay on the
   Season page for good.

Proven pattern (researched 2026-12-23): Fortnite's ranked seasons, Diablo's and Path of Exile's leagues: a fixed calendar,
everybody back together, points only go up.

## Rules and numbers

`SEASON`, `SEASON_POINTS` and `SEASON_RANKS` in `sim/season.ts`, each with its reason.

| What | Points |
| --- | --- |
| A zombie / a soldier | 1 / 10 |
| A territory taken / a paid Arena win | 15 / 15 |
| A supply drop opened / a daily challenge | 20 / 20 |
| A head turned in | 25 |
| The Foreman / the Zombie King | 50 / 100 |
| Out of the Raid / a dawn in the Long Night | 15 / 40 |
| A zone at the Front (four a battle at most) / a win there | 5 / 30 |

Kills in the Raid count like the war's. In the Long Night and at the Front only those two rows count: bots kill five times
as fast there. Expected, by bots: 20 points for an 11 minute night (half see the dawn) and 25 for a 13 minute battle,
against about 30 for the same time in the war. Points made there show on the board as soon as you are back in Haven.

Ranks: Drifter 0, Scrapper 100, Raider 1,000 (the banner), Marauder 3,000, Warlord 7,000, Ashlord 14,000. An hour of regular
play is about 150 by the economy model: an estimate, not measured on people. Bots are not on the board.
A champion must have made Raider.

| Season | Opens | What changes |
| --- | --- | --- |
| 1, Meltdown | 1 December 2026 | [The Power Plant melts down](meltdown.md), the Foreman walks it |
| 2 | 1 February 2027 | **Not made yet.** Ranks start again by themselves; the map change and its Legendary zombie need building |

## Meaning

- **Source:** the war ledger, read by the Hall's own reader. **Use:** a goal longer than a day, a banner, a name in Haven.
- **Visible:** War tab, statue, notice at each rank and when a season turns.
- **Lore:** the season and rank names wait for the owner's review.

## Ledger rows

- `seasonRank`: a soldier made a rank.

## Departments touched

- Live ops: the calendar is in the sim. Gameplay: `sim/season.ts`, `sim/fame.ts`, `sim/territory.ts` (banner `atom`), `sim/save.ts`.
- Netcode: the season travels in the `fame` message. Client: `client/war-view.ts`, `client/fame3d.ts`.

## Tests

- `sim/season.spec.ts`, `sim/trip-deeds.spec.ts`, `e2e/play-warfare-season.spec.ts`.

## Open questions

- The design doc also has a new district opening each season. Season 1 does not have one; Ashfall's grid is full, so it needs a
  bigger map or a district rebuilt.

---
id: daily-board
title: Daily leaderboard
team: Gameplay
owner-call: Yes
status: Done
board-row: ""
date: 2026-12-23
---

# Daily leaderboard

## Player fantasy

"Two more and I'm on the wall tonight."

## How it plays

1. Every soldier killed counts. The wall in Haven shows the day's ten best; press Use there, or open the War tab.
2. You always see your own place and who is just above and below, not only the ten.
3. At midnight UTC the board is wiped and the best of the day win that day's skin for every gun. It is never sold and
   never comes back. Only won ones show in the War tab, one tap to put on.

Proven pattern (researched 2026-12-23): short boards that reset
([Nakama](https://heroiclabs.com/docs/nakama/concepts/leaderboards/best-practices/)) and showing the neighbours instead
of an unreachable top ([Yu-kai Chou](https://yukaichou.com/gamification-study/why-most-leaderboards-fail-and-how-to-fix-yours-in-5-steps/)).

## Rules and numbers

`FAME` in `sim/fame.ts`.

| Number | Value | Why |
| --- | --- | --- |
| Places that win | 10, but never more than one in three of those on the board | On a front of nine, ten places would be a prize for turning up. |
| Least kills | 5 | An empty morning is not a win. |
| Killing the same soldier | counts once in ten minutes, as with Kill Points | Two friends taking turns do not make a champion. |

## Meaning

- **Source:** the war ledger's `kill` rows. **Use:** a skin and the crown banner.
- **Visible:** the wall, the War tab, a line when you win.
- **Lore:** the camp's tally wall.

## Ledger rows

- `dayPrize`: n = the place.

## Departments touched

- Gameplay: `sim/fame.ts`, `sim/skins.ts` (`day-N`). Netcode: message `fame`, at most every 5 s, only when changed.
- Server: one board for every front, kept beside the soldiers. Alone it is kept on the device.

## Tests

- `sim/fame.spec.ts`, `game-server/test/online.test.ts`, `e2e/play-warfare-war.spec.ts`.

## Open questions

None.

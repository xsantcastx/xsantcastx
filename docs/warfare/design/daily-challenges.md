---
id: daily-challenges
title: Daily challenges
team: Gameplay
owner-call: Yes
status: Done
board-row: ""
date: 2026-12-22
---

# Daily challenges

## Player fantasy

"Ten minutes before dinner: one more runner and that is today's three done."

## How it plays

1. Three goals a day, the same for everyone: one easy, one medium, one hard. New at midnight UTC.
2. They count by themselves while you play. Finish one and the Scrap is yours that moment, no button to press.
3. The Locker's Today tab shows the three with their bars and when the next ones come. In Haven the notice reminds
   you of the first one left.
4. Missing a day costs nothing: no streaks.

Proven pattern (researched 2026-12-22): Hearthstone's quests and Fortnite's dailies, small goals that push you to
play another way.

## Rules and numbers

| Number | Value | Why |
| --- | --- | --- |
| Pay | 30, 45, 75 Scrap | 150 a day, the economy model's number: about one trip home. |
| Easy | 15 zombies, 6 crates, 3 sales, 60 Scrap banked | About five minutes. |
| Medium | 8 runners, 10 Warden kills, 8 kills from 20 m | About ten, and another way to play. |
| Hard | 3 soldiers, a supply drop, 40 zombies, a head turned in to the Judge | About fifteen. |

The design doc also pays XP. Warfare has no player level yet, so it is Scrap only.

## Meaning

- **Source:** the war ledger: a goal is anything the war already writes down.
- **Use:** a reason to come back tomorrow and a little Scrap toward the next trip.
- **Visible:** the Today tab, the notice in Haven, a line when one is done.
- **Lore:** Haven's board: what the camp needs done today, and what it pays.

## Ledger rows

- `challenge`: name = the goal, n = Scrap paid.

## Departments touched

- Gameplay: `sim/challenges.ts`; progress in both saves (`sim/save.ts`).
- Economy: `dailyChallenge` faucet, 150 a day.
- Client: the Today tab in `warfare.component`, notice and news line in `client/game.ts`.
- Netcode: the server counts and pays already; the client shows the tab only on the bot front until it is sent.

## Tests

- `sim/challenges.spec.ts`: no repeats two days running, what counts, paid once, midnight, saves, a broken save.
- `e2e/play-warfare-supply.spec.ts`: finishing one, and it is still done after a reload.

## Open questions

None. "Claim a bounty" joins the list when bounties land.

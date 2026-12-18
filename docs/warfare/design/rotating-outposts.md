---
id: rotating-outposts
title: Rotating Outposts
team: Gameplay
owner-call: Yes
status: Done
board-row: ""
date: 2026-12-18
---

# Rotating Outposts

## Player fantasy

"Haven is always safe, but out on the ring only one Outpost is, and it moves every hour, so the
fight never settles in one place."

## How it plays

1. Haven in the centre is always a safe zone.
2. Three Outposts sit on the outer ring (north, east, west). Exactly one is safe at a time.
3. The safe one rotates every hour; the HUD counts down and warns in the last minute.
4. The rotation runs on the world clock, so every player and the server agree without messages.

## Rules and numbers

| Number | Value | Why |
| --- | --- | --- |
| OUTPOST_ROTATE_S | 3600 | Owner: "about an hour" per Outpost keeps players moving without feeling random. |
| OUTPOST_WARN_S | 60 | One minute is enough to walk out or dig in. |
| OUTPOST_RADIUS | 4 tiles | Small enough to fight round, big enough for a party. |
| Ring distance | 36% of the map | Far from Haven (Heat 3-4), so the safe spot sits in danger. |

## Meaning

- **Source:** the world clock (`activeOutpost(t)` in sim/rules.ts).
- **Use:** a forward place to bank loot and catch your breath.
- **Visible:** HUD countdown, map marker, safe-zone border.
- **Lore:** the Ashfall militias hold one depot at a time and move when the dead close in.

## Ledger rows

`enterSafe` and `leaveSafe` rows for every crossing.

## Departments touched

- Gameplay: sim/rules.ts `OUTPOSTS`, `activeOutpost`; world.ts `inSafeZone`.
- Live ops: `studio liveops schedule` lists the rotations.
- QA: the `safe-zones` soak rule (nobody in a safe zone loses health).

## Tests

- sim/world.spec.ts: the safe Outpost changes on the hour and blocks damage.
- QA soak: `safe-zones` invariant on every step.

## Open questions

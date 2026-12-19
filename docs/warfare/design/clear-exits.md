---
id: clear-exits
title: Clear exits
team: Gameplay
owner-call: Yes
status: Done
board-row: ""
date: 2026-12-19
---

# Clear exits

## Player fantasy

"I can see the way out of camp from anywhere inside it, and when I walk to it nothing I can't see stops me."

## How it plays

Owner's playtest (2026-12-19): "too many things in the outer circle, you collide with little things you
can't see and can't exit." Owner: "that should be a standard for all exits." The standard:

1. Every safe zone (Haven, each Outpost) gets gates where a street leaves it, up to four, at least 45° apart.
2. A gate is a gap in the sandbag ring EXIT_WIDTH wide. Between gates the ring is closed, so no near-gaps.
3. Nothing solid stands in a gate's lane (from 3 tiles inside the zone to EXIT_RUN past the ring), and
   nothing solid stands within DOOR_CLEAR of a door. Placement drops a prop that would; the district
   builder (`scripts/warfare-forge/district.py`) applies the same lanes to its dressing.
4. A pair of braziers flanks each gate so it reads from across the camp.
5. Colliders match what is drawn: the sandbag wall is four slim circles (it was two fat ones, three times
   deeper than the bags you see).
6. Walking head-on into something round, you ease round it (the step turned 30°, then 60°); a flat wall
   still stops you.

## Rules and numbers

| Number | Value | Why |
| --- | --- | --- |
| EXIT_WIDTH | 3 tiles | A street is 3 tiles wide; a gate as wide as the street never pinches. |
| EXIT_RUN | 4 tiles | Clear past the ring to the open street, so you are out before anything can snag you. |
| EXIT_MAX | 4 | One per street round Haven. |
| EXIT_MIN_APART | 45° | Gates spread round the zone, not bunched on one side. |
| DOOR_CLEAR | 1.2 tiles | A body (0.7 tiles) plus room to turn in front of a door. |

## Meaning

- **Source:** the map's streets (`exitLanes` in sim/props.ts reads tiles only, so every client and the
  server agree).
- **Use:** the way in and out of every safe zone and house.
- **Visible:** the gap in the sandbags and the brazier pair at each gate.
- **Lore:** the militias keep the street gates open and lit so runners can get in fast.

## Ledger rows

None new: `enterSafe` / `leaveSafe` already record every crossing.

## Departments touched

- Gameplay: sim/rules.ts exit numbers, sim/props.ts `exitLanes`, sim/world.ts easing.
- Assets: district.py keeps dressing out of the lanes.
- Netcode: budget baseline re-measured (bots used to sit stuck in Haven through the warm-up).

## Tests

- sim/collision.spec.ts: for four seeds, Haven has at least 3 gates and every Outpost 2, each lane free
  for a body EXIT_WIDTH wide; a soldier walks straight out of every gate; no solid prop by a door.

## Open questions

None.

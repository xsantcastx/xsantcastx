---
id: raids
title: Raids you escape from
team: Gameplay
owner-call: Yes
status: Done
board-row: "82"
date: 2026-12-24
---

# Raids you escape from

> Since 2026-12-27 the Raid is a place in the one world: the east gate in Haven leads there ([one-world.md](one-world.md)).

## Player fantasy

"I had a thermal scope in the bag, forty seconds of air and somebody's footsteps behind me. I stood in the green smoke
and counted to five."

(Owner's Yes on the ideas board, 2026-12-24: go into a closed zone with better loot and reach a way out before time is
up, or lose what you carry. Since 2026-12-27 a trip out of Haven, see `one-world.md`.)

## How it plays

1. Walk to the east gate in Haven, press one button, then one of two. **Free kit**: your own gear and skills stay home. **My own
   gear**: better guns, but you lose them if you die.
2. You are in at once, on the edge of the sealed east side of Ashfall. No round, no waiting. Friends in your party who
   press within the first half of your raid come in beside you.
3. One line says it all: the time left, how many things you found and about what they are worth.
4. Two green arrows lead to your two ways out, on the far side. Stand in the smoke for five seconds and you are out.
5. In the last minute your mask whistles and the dead hear it. At zero you fall.
6. The result shows every find and where it went (stash, bag, sold or lost) and "+N experience". The glowing button leads
   back to Haven, the other one goes again.
7. In Haven one line says where the finds are: "Your finds are in the stash".

The free kit fights without your skills, but what you learn in there is added to your own skill book, whether you get out
or fall. With your own gear you learn as in the war, and death takes it all.

What the genre settled long ago (Escape from Tarkov, ARC Raiders, Marathon, Dark and Darker) is kept: a clock, ways out
across the map, a few seconds of holding your ground there, others who want your bag, and a free kit so nobody is ever
too poor to go. Left out for a ten-year-old: keys, ways out that close one by one, insurance, a raid clock shared by all.

## Rules and numbers

All in `RAID` (`sim/raid.ts`), each with its reason beside it.

| Number | Value | Why |
| --- | --- | --- |
| air | 5 min, each raider's own | Six crates and the walk out, with time to spare. |
| ways out | 2 of 4 corners, the furthest | Leaving always means crossing the district. |
| hold | 5 s | One more fight, short enough to dare it. |
| raiders | 7 with bots, 12 players at most | One fight a raid. |
| bots | Heat 1 against the free kit, Heat 2 against your own gear | Simulated beginners got out of 4 raids in 10 before, 8 in 10 now. |
| bots among themselves | leave each other be beyond 5 tiles | They used to be dead within half a minute. |
| crates | up to 16, full again after 150 s | The war has 9 there. Two finds each, never empty, one crate in five something rare. |

One raid that ends well brings about 45 Scrap and four or five things to keep or sell (another 95 Scrap). Measure any
change with `npm run studio -- gameplay raid --raids 40 --seeds 6`.

Death with your own gear is the war's death: bag, both guns, level and skills go; stash and Scrap stay.

## Meaning

- **Source:** the crates of the sealed district, its dead and the other raiders.
- **Use:** the shortest way to fill the stash, at a risk you choose.
- **Visible:** clock and worth on top, arrows and green smoke at the ways out, a page with what became of each find.
- **Lore:** the east side was walled off with the melted plant in it; the air there lasts as long as your filter. New
  line, pending the owner's review.

## Ledger rows

`raid` (in, late, home, lost, with the Scrap).

## Departments touched

- Client: `raid.component.ts`, `client/raid-view.ts`, `client/raid3d.ts`, `client/game.ts`.
- Server: `game-server/src/raid-room.ts`, a room of its own (`raid`). Nothing is saved during a raid; it is written the
  moment it ends. Gone longer than the usual grace (20 s) counts as lost; whoever presses Play again within it is led back
  into the raid (`client/travel.ts` `markInside`). A server that shuts down lets everybody out with what
  they carry. No new protocol number.
- Economy: `raidHaul` in `economy/model.json`.
- Security: `raid` among the bag actions (`sanitizeBagOp`), fuzzed.
- Studio: `gameplay raid`.

## Tests

- `sim/raid.spec.ts`, `client/raid-view.spec.ts`, `game-server/test/raid.test.ts`, `e2e/play-warfare-raid.spec.ts`.

## Open questions

- A server that crashes, rather than shuts down, puts whoever is inside back as they went in: gear they had dropped and a
  friend had already taken home would then exist twice.
- Not measured: real people, and a real phone.

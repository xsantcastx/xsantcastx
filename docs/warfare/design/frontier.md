---
id: frontier
title: The Frontier, a base of your own
team: Gameplay
owner-call: Yes
status: Done
board-row: ""
date: 2026-12-24
---

# The Frontier, a base of your own

## Player fantasy

"I tapped a spot and a monster heart landed on it. A minute later I had teeth in the ground that make salvage, a nest
of runners and a neighbour on fire. Now my runners explode, and when I press Transform I am the biggest thing here."

(Owner, 2026-12-24: "StarCraft style, but like open world… you create your own zone", "customizable, lot of crazy
builds", "like 10-year-olds just to click here, here, here, and that's it", "let's not lose what we already built".)

## How it plays

1. `/play/warfare/frontier`, a page of its own with its own save (`xw.frontier`). The war is untouched.
2. Three pictures: Humans, the Hive, Machines. Tap one, tap a glowing plot, and your heart lands.
3. One row of big buttons: Build, Army, Attack, Transform. Each opens a row of pictures. A building shows itself on a
   good spot already ("Put it here", or tap another). The next button to press always glows, with one line of words.
4. Every side has the same five jobs: a mine, a small maker, a gun, a big maker and a helper. Learn one, know all.
5. Tap a neighbour: everybody goes, you too, and fights by itself. Break the heart and you win its salvage.
6. A won raid deals three powers and you keep one. Twelve powers, three levels each, eight secret combos, and the army
   is named after them ("Exploding Burning Frozen Monsters"). Fire, ice, lightning and the rest show on the bodies.
7. Neighbours raid you back after your first win. Away, mines fill for a night and one raid meets your guns.

## Rules and numbers

All in `sim/kit.ts` (BALANCE) with a reason beside each.

| Number | Value | Why |
| --- | --- | --- |
| Start salvage, mine | 300, then 3 a second | A mine, a maker and the first fighters with no waiting. |
| Heart | 0.6 a second | A player who spent everything can always buy a mine again within two minutes. |
| Army room | 12, +4 for each heart level | One screen of bodies; never more than 34 a side with copies. |
| Lost raid | a fifth of the salvage, nothing broken | Losing stings and never sends a child back to the start. |
| Peace after a raid | 200 s for them, 300 s for you | Time to build. |
| Giant | 18 s, 75 s apart, sooner with kills | Once a raid. |
| Away | 50 an hour for each mine, 8 hours at most | A night fills it, a week does not. |

Measured 2026-12-24 in the browser by pressing only what glows: first won raid after 53 s (Hive or Machines) to 79 s.

## Meaning

Salvage, the Hive, the Machines and the ruins are Ashfall's outskirts: the same surfaces, dead and soldiers as the war.
Nothing here can be bought, and nothing here reaches the war's Scrap.

## What it reads and writes

Nothing on the server, no protocol, no ledger rows: you against bots, in the browser. `sim/frontier.ts` is pure, with
its own seeded randomness and clock, so it can move to the game server as it is.

## Ledger rows

None yet. The Frontier is played alone in one browser and never touches the war, so nothing here belongs in the war's
ledger. When real players raid each other, a raid, a fallen heart and a card picked each become a row.

## Departments touched

Gameplay (rules in `src/app/warfare/frontier/sim/`), interface (one row of picture buttons), 3D (hive monsters,
machines, buildings and the parts each power grows, all built in code), sound (synthesised in the browser).

## Tests

- `sim/frontier.spec.ts`: placing, making, winning, losing, being away, saving, every power at full.
- `e2e/play-warfare-frontier.spec.ts`: a newcomer who only presses what glows wins and keeps the base after a reload;
  every button is on the screen, at least 44 px, at 390x844, 667x375, 844x390 and 1280x720 in Spanish; drawing budget.
- Hook: `__frontier` (run, draw, world, land, hold).

## Next

- Real players as neighbours, on the big battle map (`docs/warfare/battle-map.md`). It raises the server bill: owner's yes.
- The Hive's own giant instead of the Zombie King's body, and powers as parts on the body.

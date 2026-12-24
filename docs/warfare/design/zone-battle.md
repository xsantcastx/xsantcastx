---
id: zone-battle
title: Zone Battle and the hive
team: Gameplay
owner-call: Yes
status: Done
board-row: ""
date: 2026-12-24
---

# Zone Battle and the hive

## Player fantasy

"I had two nests at the Hive Gate and nine monsters. I pressed Attack, they went over the sandbags, and the turret that had
kept us out all morning was gone."

(Owner, 2026-12-24: "a bigger map ... Battlefield style, like zombies control a zone, then humans control another zone ...
they gotta have a safe zone to spawn in ... turrets ... Zergs would be like their home ... they just create more", and "for
like 10-year-olds just to click here, here, here, and that's it".)

## How it plays

1. Press play and choose Zone Battle. Eight against eight, players first and bots in the other places.
2. Twenty seconds to pick a side: Humans (guns and turrets) or the Hive (claws and monsters).
3. Follow the arrow and stand in a circle until it is yours. Zones pay power, and so do kills.
4. Near a marked spot on ground your side holds, up to three cards say what a press puts up there. Anywhere else the one
   card makes you stronger. Keys 4, 5, 6, or a tap.
5. The hive's nests hatch monsters that belong to whoever built them. Attack, Follow me, Guard: one press (7, 8, 9).
6. Hold all seven zones, or more than they do after 12 minutes, and your side wins. Then the next battle, same people.

Conquest modes of big shooters settled the zones and safe bases; StarCraft and creep-lane games settled that a player gives
one order to all their monsters instead of selecting them. The names, art and sounds are ours.

## Rules and numbers

In `BATTLE` (`sim/battle.ts`) and `BUILDS` (`sim/buildings.ts`), each with its reason beside it. A new side or building is a
new row there.

| Humans | Hive | What it does |
| --- | --- | --- |
| Turret 80 | Spitter 80 | Shoots by itself. |
| Cannon 140 | | Slow and wide, for a crowd. |
| Med post 60 | Pod 60 | Heals its side nearby. |
| | Nest 80 | Hatches and keeps 5 monsters; at level 3 one of them is a Brute. |

Every building has three levels. Bullets do half damage to them, claws all of theirs. At most 44 monsters in the city.

**Balance, bots only:** 12 battles gave 7 to the hive, 4 to the humans and 1 draw. The humans hold about five zones in the
first minutes, and the hive catches up as its nests fill.

Humans start every life with a copy of the gun they built in the war (`sim/bring.ts`), and everybody sees the zombie you
made.

Nothing is saved or taken home: no Scrap, no loot, no levels, and the soldier of the war is not touched.

## Meaning

- **Source:** the wall round the outer district is down, and what nests there has found the city.
- **Use:** a whole war in twelve minutes, on either side, with friends.
- **Visible:** who holds what in one line and on the map, the arrow to the next zone, a price on every card.
- **Lore:** the hive is new. The line is pending the owner's review.

## Ledger rows

`battle` (start, taken, lost, over), `built`, `razed`.

## Departments touched

- Client: `battle.component.ts`, `client/battle-view.ts`, `client/battle3d.ts`, `client/buildings3d.ts`, `client/game.ts`.
- Server: `game-server/src/battle-room.ts`, a room of its own (`battle`). No new protocol number.
- Netcode: zones, buildings and your own purse each only when they changed.
- Security: `battle` among the bag actions (`sanitizeBagOp`), fuzzed.

## Tests

- `sim/battle.spec.ts`, `game-server/test/battle.test.ts`, `e2e/play-warfare-battle.spec.ts`.

## Open questions

- Balance is measured with bots only. Watch who wins when people play.
- The robots get the third base (their own thread).

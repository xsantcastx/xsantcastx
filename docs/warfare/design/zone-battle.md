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

> Since 2026-12-27 this is **the Front**, a place in the one world: the north gate in Haven leads there ([one-world.md](one-world.md)).

## Player fantasy

"I had two nests at the Hive Gate and nine monsters. I pressed Attack, they went over the sandbags, and the turret that had
kept us out all morning was gone."

(Owner, 2026-12-24: "a bigger map ... Battlefield style, like zombies control a zone, then humans control another zone ...
they gotta have a safe zone to spawn in ... turrets ... Zergs would be like their home ... they just create more", and "for
like 10-year-olds just to click here, here, here, and that's it".)

## How it plays

1. Walk through the north gate in Haven. (Until 2026-12-27: a choice after Play.) Three sides of six, players first and bots in the other places.
2. Twenty seconds to pick a side: Humans (guns and turrets), the Hive (claws and monsters) or the Robots (guns and
   machines).
3. Follow the arrow and stand in a circle until it is yours. Zones pay power, and so do kills.
4. Near a marked spot on ground your side holds, up to three cards say what a press puts up there. Anywhere else the one
   card makes you stronger. Keys 4, 5, 6, or a tap.
5. The hive's nests hatch monsters, the robots' Assemblers build machines, and they belong to whoever built the place. Attack, Follow me, Guard: one press (7, 8, 9).
6. Hold all seven zones, or more than each of the others after 12 minutes, and your side wins. Level at the end means
   extra time, up to 90 seconds: whoever gets ahead wins. Then the next battle, same people.

Conquest modes of big shooters settled the zones and safe bases; StarCraft and creep-lane games settled that a player gives
one order to all their monsters instead of selecting them. The names, art and sounds are ours.

## Rules and numbers

In `BATTLE` (`sim/battle.ts`) and `BUILDS` (`sim/buildings.ts`), each with its reason beside it. A new side or building is a
new row there.

| Humans | Hive | Robots | What it does |
| --- | --- | --- | --- |
| Turret 80 | Spitter 80 | Lance 100 | Shoots by itself; the Lance slowly and furthest. |
| Cannon 110 | | | Slow and wide, for a crowd. |
| Med post 60 | Pod 60 | Relay 60 | Heals its side nearby. |
| | Nest 80 | Assembler 120 | Keeps 5 monsters or 2 machines; at level 3 one of them is a Brute or a Colossus. |

A zone goes to the side with the most in it, by one more than the next side: three sides that fight over it leave it to
nobody. A monster counts for 0.4 of a soldier there, a machine for 0.3. Machines have 55% of their health and 40% of their
blows here (`machineHp`, `machineDmg`), and at most 7 are about: `docs/warfare/design/machines.md` has what each one does.

Every building has three levels. Bullets do half damage to them, claws all of theirs. At most 44 monsters in the city.

**Balance, bots only:** 24 battles gave 8 to the robots, 8 to the hive, 7 to the humans and 1 draw. Measure again after any
change to a number here: `npm run studio -- gameplay battles`. What tips it most is how many machines there are, and how
hard they hit.

Humans and robots start every life with a copy of the gun they built in the war (`sim/bring.ts`), and everybody sees the zombie you
made.

No loot goes home and nothing is lost. Since 2026-12-27 a battle pays Scrap and experience onto your soldier (`battlePay`,
`sim/trip.ts`); before, it paid nothing.

## Meaning

- **Source:** the wall round the outer district is down, and what nests there has found the city.
- **Use:** a whole war in twelve minutes, on either side, with friends.
- **Visible:** who holds what in one line and on the map, the arrow to the next zone, a price on every card.
- **Lore:** the hive is new. The line is pending the owner's review.

## Ledger rows

`battle` (start, taken, lost, over), `built`, `razed`.

## Departments touched

- Client: `battle.component.ts`, `client/battle-view.ts`, `client/battle3d.ts`, `client/buildings3d.ts`, `client/game.ts`.
- Server: `game-server/src/battle-room.ts`, a room of its own (`battle`). No new protocol number: a side more is a value more.
- Netcode: zones, buildings and your own purse each only when they changed.
- Security: `battle` among the bag actions (`sanitizeBagOp`), fuzzed.

## Tests

- `sim/battle.spec.ts`, `game-server/test/battle.test.ts`, `e2e/play-warfare-battle.spec.ts`.

## Open questions

- Balance is measured with bots only. Watch who wins when people play.

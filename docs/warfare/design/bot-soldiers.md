---
id: bot-soldiers
title: Bot soldiers worth fighting
team: Gameplay
owner-call: Yes
status: Done
board-row: ""
date: 2026-12-22
---

# Bot soldiers worth fighting

## Player fantasy

"He heard me, ducked behind the car, patched himself up and came round the other side. I got him anyway."

(Owner, 2026-12-22: "Bots only for now", "loop until its fully playable".)

## How it plays

1. Bots see with the same cone as you, and react like people: about a second near Haven, 0.35 s in the far corners. A
   bot's first burst at you goes past your ears, so you know where it is before it hurts.
2. Danger rises with Heat. Reaction, aim, burst length, turning, how long they hunt you and how many shoot at once all
   come from one table (`BOT_SKILL` in `sim/bots.ts`), one row per Heat.
3. From Heat 2 out they fight from cover: up to shoot, down between bursts and to reload. Badly hurt, they break off,
   hide and bandage. Dry with you close, they draw the pistol.
4. Shoot one in the back and it turns on you. Gunfire turns heads, and from Heat 2 out some come to look.
5. Nobody opens fire within five tiles of a safe zone unless you hurt them first.
6. Each bot patrols its own ring, so the far districts have soldiers in them. They hold houses for a while, search the odd
   crate far from any player, and wear what they find: beat one and it is in the bag they drop.
7. From Heat 3 out they hold still when you duck out of sight, and after a few seconds throw their frag where you were.
8. A bot in your party follows you.

What was wrong before (measured, same seeds): a bot fired 0.02 s after seeing you, killed in about 2 s at every Heat, never
crouched, healed or came back from a shot in the back, and never went past Heat 3.

## Rules and numbers

| Number | Value | Why |
| --- | --- | --- |
| BOT_SKILL react | 1.0 to 0.35 s | Counter-Strike's bot rows run from 0.6 s (easy) to 0.3 s (very hard); Heat 1 is a first fight, so slower still. |
| BOT_SKILL shooters | 1, 1, 2, 2, 3 | "Attack tokens": the rest hold behind cover, so a crowd is a fight and not an execution. |
| RISEN.botFlinch | 0.15 s | A risen bot's bite jolts a player's gun this long, not the 0.55 s of a player's bite: at 0.55 of every 0.7 s one of them held a newcomer until they died. |
| NEW_KILLS | 20 | About the first half hour (at 5 the ease ended within minutes, and deaths to bots doubled once there was more to go out for). Until you have killed twenty soldiers in your career, bots up to Heat 3 fight you one Heat gentler. |
| GATE_TRUCE | 5 tiles | Room to leave Haven and look round. |
| BOT_SKILL lob | none, none, 3, 2.2, 1.5 s | How long you may sit behind cover; one grenade per player per 20 s, never near a gate. |
| Spot scores | 40 / 20 / 20 / 10 | Killzone's: line of fire from cover, line of fire in the open, nearness, the gun's best range. |
| CRATE_EVERY_S | 120 s, never within 20 tiles of a player | The crates are there for people. |
| Outer-ring respawn | 20 tiles or more from any player | They turn up on their own ring; walking there from Haven emptied Heat 3 to 5. |

`npm run studio -- gameplay duels` prints how hard they are; the `bots-fair` gate keeps it so (first shot never under
0.3 s, Heat 1 slow, Heat 5 deadly, a beginner wins most duels in Heat 1).

## Meaning

- **Source:** the other scavengers of Ashfall, each with a stretch of the city they call theirs.
- **Use:** the opposition while there is no server, and a source of guns, armour and Scrap.
- **Visible:** they duck, heal, search and hunt in front of you, and drop what they carried.
- **Lore:** nobody shoots at Haven's gates; that is the one rule everyone keeps.

## Ledger rows

None new. Bots write the same rows as players (`stance`, `use`, `search`, `pickup`, `equip`, `opening`).

## Departments touched

- Gameplay: `sim/bots.ts`, `sim/nav.ts` (A* on the tile grid; the server runs the same code).
- QA: the soak rule `bots-move` (nobody walks on the spot for 8 s).
- Netcode: nothing new is sent.

## Tests

- `sim/bots.spec.ts`: reaction time, the warning burst, a shot in the back, the truce, taking turns, cover and bandages,
  a player's bag left alone, a way from Haven to every tile.
- `studio gameplay duels`, gate `bots-fair`, soak rule `bots-move`.

## Research

- [Killzone's AI: dynamic procedural combat tactics](https://www.guerrilla-games.com/media/News/Files/gdce05_killzone_ai.pdf) (position scoring)
- [Counter-Strike bot profiles](https://gist.github.com/trueharuu/fe02f66b80181290fcf12cd88a116bdc) (reaction and aim by difficulty)
- [Attack tokens](https://www.strayspark.studio/blog/attack-token-system-ue5-group-combat-that-feels-fair)
- [PathFinding.js](https://github.com/qiao/PathFinding.js) (MIT): same method, rewritten on typed arrays because it needs a new grid for every search.

## Open questions

None.

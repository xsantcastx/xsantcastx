---
id: one-world
title: One world, one soldier
team: Design
owner-call: Yes
status: Building
board-row: ""
date: 2026-12-27
---

# One world, one soldier

## Player fantasy

"I press Play and I am in Haven. I walk through a gate and I am on a raid. I come out, sell what I found, and go and see
to my base. It is all one place and it is all my soldier."

(Owner, 2026-12-27: "why is there 2 type of games? it should only be one".)

## How it plays

1. One Play button. It always puts you in Haven, in the war. Nobody is asked to choose a game.
2. Four gates stand in Haven's camp, each beside the street that leads that way. Walk up, press one button, you are there.
3. Every place has one way back: "Back to Haven". You arrive at the gate you left by.
4. It is one soldier: what you do anywhere pays the same Scrap and experience.

| Place | Words | Gate | Rules | What is at stake |
| --- | --- | --- | --- | --- |
| `war` | Haven, Ashfall | none, you begin here | `sim/world.ts` | all you carry |
| `raid` | The Raid | east | `sim/raid.ts` | what you find, and your gear if you bring it |
| `siege` | The Long Night | south | `sim/siege.ts` | nothing; you fight with a copy of your gun |
| `battle` | The Front | north | `sim/battle.ts` | nothing; the same |
| `base` | Your Base | west | `frontier/` | a fifth of the salvage in a lost raid |

The genre's own answer to "too many modes": Destiny's Tower and Deep Rock Galactic's space rig are one camp with doors.

## What is fixed

- Nothing a player has is removed: `xw.profile`, `xw.frontier`, `xw.build` and the server's soldiers are read as they were.
- Each place still runs on a world of its own, so no place can break another's rules, and the server bill stays as it was.
- In the Long Night and at the Front the saved soldier is never loaded. Their pay is written onto the save (`sim/trip.ts`),
  and with it what counts for challenges, the season and gun skins (`sim/trip-deeds.ts`).
- Home from a trip you stand at the gate you left by, facing the camp (`sim/road.ts`). Online that is the join option `from`,
  heard only when the server has just put the soldier into Haven: whoever still stands on the front keeps their spot.
- No gate, reload or second page is a way out of a fight: the server turns the other room away until it is over.
- Against the bots the front waits as you left it (your dropped bag, your points, the bots) while its clock runs on
  (`client/front-memory.ts`); the Raid is under the same sky. A new visit begins in the morning, as before.
- One browser, one soldier: the page you play on has them, another page starts again from the save when you go back to it.
  Storage that is full or shut keeps them in memory until the page closes (`client/keep.ts`).
- `?mode=` in the address says where you are, for reloads and old links. No address means Haven.

## Code

`sim/places.ts` (places, gates), `client/gates3d.ts` (how the gates look), `sim/trip.ts` (pay), `client/travel.ts` (address), `sim/road.ts` (arriving and leaving), `warfare.component.ts` `travel()`
(one page, one trip at a time, each with its own canvases), `warfare-places.i18n.ts` (words).

## What each place pays

Numbers in `PAY` (`sim/trip.ts`) and `BASE_PAY` (`sim/basepay.ts`), weighed in `scripts/warfare-studio/economy/model.json` (2026-12-27).

| Place | Scrap a minute | Experience a minute | At stake | From |
| --- | --- | --- | --- | --- |
| Haven, Ashfall | 8 casual, 12 regular, 16 veteran | 13 to 16 | all you carry | the model's estimate; experience from `gameplay newcomer` |
| The Raid | 10 to 12 | not measured | what you find | the model: one raid every five minutes, two in three or better survived |
| The Long Night | 6 (8 at the very most) | 11 | nothing | `gameplay nights`, 24 nights |
| The Front | 4 to 7 (8 at the very most) | 6 to 12 | nothing | `gameplay nights`, 20 battles |
| Your Base | 40, 60 or 80 once a day, by the heart's level | none | nothing | `BASE_PAY` |
| Doing nothing in either round | 0.2 | 0.4 | nothing | the same runs |

"At the very most" is for a round of full length; a Front won early can pay its most sooner.

| A whole round | Each | Winning | Most |
| --- | --- | --- | --- |
| The Long Night | kill 1, human turned 10, bite as one of the dead 1 | 20 | 90 Scrap, 158 experience |
| The Front | kill 0.35 (humans), 0.45 (robots), 3.5 (hive), zone 6, building 1.5 | 15 | 100 Scrap, 175 experience |

- Being there is worth 2 Scrap, also on the side that wins: the bonus grows with what you did and is full at 15 Scrap of it.
- The dead have no kills to count, so the board carries their bites. The hive's monsters kill for it and are not on the
  board, so its own few kills weigh more.
- Bots stood in for players. A person will do better or worse: measure again when people play.

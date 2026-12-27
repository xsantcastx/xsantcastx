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
- In the Long Night and at the Front the saved soldier is never loaded. Their pay is written onto the save (`sim/trip.ts`).
- Home from a trip you stand at the gate you left by, facing the camp (`sim/road.ts`). Online that is the join option `from`,
  heard only when the server has just put the soldier into Haven: whoever still stands on the front keeps their spot.
- No gate, reload or second page is a way out of a fight: the server turns the other room away until it is over.
- Against the bots the front waits as you left it (your dropped bag, your points, the bots) while its clock runs on
  (`client/front-memory.ts`); the Raid is under the same sky. A new visit begins in the morning, as before.
- One browser, one soldier: the page you play on has them, another page starts again from the save when you go back to it.
  Storage that is full or shut keeps them in memory until the page closes (`client/keep.ts`).
- `?mode=` in the address says where you are, for reloads and old links. No address means Haven.

## Code

`sim/places.ts` (places, gates), `sim/trip.ts` (pay), `client/travel.ts` (address), `sim/road.ts` (arriving and leaving), `warfare.component.ts` `travel()`
(one page, one trip at a time, each with its own canvases), `warfare-places.i18n.ts` (words).

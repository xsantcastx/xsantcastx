---
id: zombies-vs-humans
title: Zombies vs Humans
team: Gameplay
owner-call: Yes
status: Done
board-row: ""
date: 2026-12-24
---

# Zombies vs Humans

> Since 2026-12-27 this is **the Long Night**, a place in the one world: the south gate in Haven leads there ([one-world.md](one-world.md)).

## Player fantasy

"There were twelve of us in the street and somebody was going to turn. At four minutes there were five of us behind a
door, and the one hammering on it was Mako, who had been covering my back."

(Owner, 2026-12-24: "what if we change the game style, zombies vs humans", kept as a second mode beside the war; "get
some zombies styles of call of duty".)

## How it plays

1. Walk through the south gate in Haven. (Until 2026-12-27: a choice after Play.)
2. Twelve soldiers in a walled-off part of Ashfall, players first and bots in the other places. Half a minute to find a
   door. Anybody may ask to be the first zombie.
3. Night falls and one or two of them turn. Whoever dies joins the dead for the rest of the night; the dead who are shot
   climb out again after 8 seconds.
4. Every minute a bigger wave of Ashfall's own dead comes in, with something new in it.
5. The last human is given away to everybody. One human alive at dawn and the humans win.
6. The result, 20 seconds, and the next night with the same people.

The infection modes of shooters settled the first half (a count before the first one turns, the first ones tougher, the
last survivor pinged). Left 4 Dead's waves fill the other: without them the first minutes, one zombie against eleven
guns, are dull for both sides. The names, art and sounds are ours.

## Rules and numbers

All in `SIEGE` and `DEAD` (`sim/siege.ts`), each with its reason beside it.

| Number | Value | Why |
| --- | --- | --- |
| seats | 12 | Enough for a group of friends and a side of dead; phones draw it. |
| night | 10 min | The city's own night. |
| first zombies | 1, or 2 above 7 soldiers, 250 health | Alone against everybody. |
| others who turned | 130 health, bite 15, back after 8 s | There is no end of them, so each is worth less than the war's risen. |
| wave | every 60 s, 7 and 5 more each time, 45% of the first one's health on top, 40 at once | The pace the Anvil sets ([black-anvil.md](black-anvil.md)): bots alone win 28 of 48 simulated nights. |
| human health | 12 a second after 5 s without a scratch | No walk home to a doctor here. |

| New dead | From wave | What it does |
| --- | --- | --- |
| Crawler | 3 | Low and quick; its bite holds your legs for a moment. |
| Howler | 3 | Hangs back and screams the others into a run. Shoot it first. |
| Brute | 5 | A wall that walks: throws you back, breaks doors five times as fast. |

You start each night with a copy of the gun you built in the war: its attachments, its finish, full rounds and a
torch in the place of whatever sat on its side (`sim/bring.ts`). Friends see the zombie you made when you turn.

No loot goes home and nothing is lost; today's kills of the war do not move. Since 2026-12-27 the night pays Scrap and
experience onto your soldier (`siegePay`, `sim/trip.ts`); before, it paid nothing.

## Meaning

- **Source:** the dead of Ashfall, on the night the wall round the district held them in.
- **Use:** a whole game in ten minutes, with friends, with nothing of your own at risk.
- **Visible:** the wave, the humans left and the time to dawn in one line; a line for each new kind of the dead.
- **Lore:** the city shuts a district and waits for morning. New line, pending the owner's review.

## Ledger rows

`siege` (first, turned, wave, last, over and who won), `howl`.

## Departments touched

- Client: `siege.component.ts`, `client/siege-view.ts`, `client/game.ts`.
- Server: `game-server/src/siege-room.ts`, a room of its own (`siege`). No new protocol number: an older server has no
  such room and the page plays the bots.
- Netcode: the round itself, twice a second and only when it changed.
- Security: `siege` among the bag actions (`sanitizeBagOp`), fuzzed.

## Tests

- `sim/siege.spec.ts`, `game-server/test/siege.test.ts`, `e2e/play-warfare-siege.spec.ts`.

## Open questions

- Balance is measured with bots only. Watch who wins when people play.
- Guns made stronger during the night: [black-anvil.md](black-anvil.md). The secret: [lamplighter.md](lamplighter.md).
- The zone battle on its own map has a card of its own: `zone-battle.md`.

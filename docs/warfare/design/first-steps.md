---
id: first-steps
title: First steps, the way home and the death screen
team: Gameplay
owner-call: Yes
status: Done
board-row: ""
date: 2026-12-22
---

# First steps, the way home and the death screen

## Player fantasy

"Nobody explained anything and I still knew what to do: walk out, shoot, search, get home, sell."

(Owner, 2026-12-22: "loop until it's fully playable".)

## How it plays

1. A new soldier gets seven short lines in the notice chip, one at a time, with an arrow to the place each one means:
   walk, out to the streets, shoot one of the dead, search a crate, carry it home, trade with Mags, done. A step is
   done by doing it, in any order; nothing is ever blocked. The arrow says what it leads to ("To the streets 16 m"; a "gate" is only ever one of the four that lead to a place), and no plane or
   King pulls at you meanwhile. "Carry it home" needs something found in this life: a new visit or a death goes back to
   searching. (2026-12-24) The Locker can skip it or start it again.
2. Bitten, or under 40 health outside: an arrow home with the distance. Carrying Scrap: a small bare one.
3. After a death: an arrow to your own bag with the distance and the time it has left.
4. H (phone: Heal) takes the right medicine from the bag: the antidote when bitten, else the smallest thing that
   covers the wound. Hurt outside, the hint says what it gives and how long it takes; on a phone the button turns red and
   beats, with how many are left on it. A ring fills round you while you use it. 3 draws the spare main gun; the phone's Swap goes round.
5. Then the rest of the one world (one-world.md): in Haven, one at a time, a line and an arrow to each gate you have never
   been through: the Raid (the free kit costs nothing), Your Base, the Long Night, the Front. Each says what it pays. It rests
   after 40 s, is back on the next visit, and is over for good once you have been there on this device, however you found it.
   Whoever finished or skipped the first steps before the gates were there hears about them too. (2026-12-27)
   In each place the first line says what to press: the Raid "Search a crate: press E", then the way out; the Long Night
   "Shoot the zombies, stay together"; the Front "Follow the arrow and stand in the circle", until your side holds a zone;
   Your Base points at every button until the first raids are won.
6. Then what nobody finds alone, the same way and only where you are: Lucky's Arena and the Judge in
   Haven, the nearest territory out in the streets. Done by doing it, or gone after 75 s. (2026-12-24)
7. Another person in Haven while you are in no party: their name, an arrow and how to team up, for 40 s a visit, before
   any other step. Once in a party, a teal arrow to the nearest friend who is off your screen.
8. The death screen says who, with what and from how far, how long you lasted and your kills, and that your bag is
   still out there. Killed by the dead you rise as one: hold E (phone: Use) for a second to go home instead.

## Rules and numbers

| Number | Value | Why |
| --- | --- | --- |
| HURT_HP | 40 | One rifle burst from dead: time to go home. |
| Pointers at once | 2 | The guide and your bag; more would be clutter (owner: minimal HUD). |
| NEXT_S / TEAM_S | 75 s / 40 s | Read and walked to, or not wanted: a hint, never a chore. |
| GATE_S | 40 s | Four gates in a row stay under three minutes, and nothing is lost by not going today. |
| MATE_FAR_M | 16 m | About where a friend leaves a phone's screen. |
| RISEN.quitS | 1 s | Long enough not to happen by accident. |

## Meaning

- **Source:** the world itself; nothing here is an item.
- **Use:** teaches the loop once, then only speaks when you need the way back.
- **Visible:** the notice chip, one kind of arrow, the death screen.
- **Lore:** Haven's word of mouth.

## Ledger rows

None new. The guide and the death screen read the rows already written (`kill`, `search`, `pickup`, `death`).

## Departments touched

- Client: `client/guide.ts`, `client/guide-targets.ts`, `client/pointers.ts`, `client/game.ts`; `client/travel.ts` keeps where you have been (`xw.places`).
- Gameplay: `bestMedicine` in `sim/bag.ts`, `RISEN.quitS` in `sim/zombies.ts`.

## Tests

- `client/guide.spec.ts`: the gates in order, resting, old saves, skipping; `e2e/play-warfare-first-half-hour.spec.ts`: their lines.
- `sim/shop.spec.ts`: which medicine the key takes; giving the zombie minute up.
- `e2e/play-warfare-loop.spec.ts`: the guide moves on, H heals, the death screen, back in Haven.

## Open questions

None.

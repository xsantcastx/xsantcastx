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
   walk, leave by a gate, shoot one of the dead, search a crate, carry it home, trade with Mags, done. A step is
   done by doing it, in any order; nothing is ever blocked. The arrow says what it leads to ("Gate 16 m"), and no plane or
   King pulls at you meanwhile. "Carry it home" needs something found in this life: a new visit or a death goes back to
   searching. (2026-12-24) The Locker can skip it or start it again.
2. Bitten, or under 40 health outside: an arrow home with the distance. Carrying Scrap: a small bare one.
3. After a death: an arrow to your own bag with the distance and the time it has left.
4. H (phone: Heal) takes the right medicine from the bag: the antidote when bitten, else the smallest thing that
   covers the wound. Hurt outside, the hint says what it gives and how long it takes; on a phone the button turns red and
   beats, with how many are left on it. A ring fills round you while you use it. 3 draws the spare main gun; the phone's Swap goes round.
5. Then what nobody finds alone, one line and arrow at a time and only where you are: Lucky's Arena and the Judge in
   Haven, the nearest territory out in the streets. Done by doing it, or gone after 75 s. (2026-12-24)
6. Another person in Haven while you are in no party: their name, an arrow and how to team up, for 40 s a visit, before
   any other step. Once in a party, a teal arrow to the nearest friend who is off your screen.
7. The death screen says who, with what and from how far, how long you lasted and your kills, and that your bag is
   still out there. Killed by the dead you rise as one: hold E (phone: Use) for a second to go home instead.

## Rules and numbers

| Number | Value | Why |
| --- | --- | --- |
| HURT_HP | 40 | One rifle burst from dead: time to go home. |
| Pointers at once | 2 | The guide and your bag; more would be clutter (owner: minimal HUD). |
| NEXT_S / TEAM_S | 75 s / 40 s | Read and walked to, or not wanted: a hint, never a chore. |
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

- Client: `client/guide.ts`, `client/guide-targets.ts`, `client/pointers.ts`, `client/game.ts`.
- Gameplay: `bestMedicine` in `sim/bag.ts`, `RISEN.quitS` in `sim/zombies.ts`.

## Tests

- `sim/shop.spec.ts`: which medicine the key takes; giving the zombie minute up.
- `e2e/play-warfare-loop.spec.ts`: the guide moves on, H heals, the death screen, back in Haven.

## Open questions

None.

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
   done by doing it, in any order; nothing is ever blocked. The Locker can skip it or start it again.
2. Bitten, or under 40 health outside: an arrow home with the distance. Carrying Scrap: a small bare one.
3. After a death: an arrow to your own bag with the distance and the time it has left.
4. H (phone: Heal) takes the right medicine from the bag: the antidote when bitten, else the smallest thing that
   covers the wound. A ring fills round you while you use it. 3 draws the spare main gun; the phone's Swap goes round.
5. The death screen says who, with what and from how far, how long you lasted and your kills, and that your bag is
   still out there. Killed by the dead you rise as one: hold E (phone: Use) for a second to go home instead.

## Rules and numbers

| Number | Value | Why |
| --- | --- | --- |
| HURT_HP | 40 | One rifle burst from dead: time to go home. |
| Pointers at once | 2 | The guide and your bag; more would be clutter (owner: minimal HUD). |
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

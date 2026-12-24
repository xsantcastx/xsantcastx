---
id: stash
title: The stash in Haven
team: Gameplay
owner-call: Yes
status: Done
board-row: ""
date: 2026-12-24
---

# The stash in Haven

## Player fantasy

"I made it home with a Hornet and a plate carrier. They go in the box. Tomorrow I walk out with a cheap rifle, and if I
die, I die poor out there and rich in here."

(Owner, 2026-12-24: "we should also make it feel like torkav have a stash for loot".)

## How it plays

1. Two army boxes stand in Haven with "Stash" over them. E (phone: Use) opens your stash beside your Bag, where Mags'
   goods stand when you trade.
2. One click (or tap) moves a thing across, either way. Dragging puts it on an exact cell, on your body or on a gun.
3. "Store loot" puts everything away in one press except what the next trip needs: rounds for the guns you carry,
   medicine and grenades. "Sort" joins stacks and tidies up.
4. Pages 1 to 5 are tabs, so nothing scrolls. Two are yours from the start. "+ Page" says its price, a second press buys it.
5. What is in the stash is yours even if you die. What you carry is not.
6. "Kits" beside "Store loot" turns the page into three saved kits: see [saved-kits.md](saved-kits.md).

## Rules and numbers

| Number | Value | Why |
| --- | --- | --- |
| A page | 10 x 6 cells | As wide as the Bag. Six rows are what a phone on its side shows at thumb size. |
| Pages | 5 | 10 x 30 in all, Tarkov's standard stash. |
| Free pages | 2 | About four full bags: nobody has to throw things out on their first evening. |
| Prices | 250, 700, 1,500 Scrap | One good trip, a good evening, and the dearest thing in Haven. |
| Where | Haven only, alive, not in the pit | Loot must be carried home first. That walk is the game. |
| Not taken | the main gun and sidearm in your hands, heads, Scrap | You always hold a gun; heads belong to the Judge; Scrap is already safe in your account. |

A fresh soldier's kit can be stored by dying again and again. It is left so: Mags and the Broker do not take rounds or
medicine, each death costs about a minute, and the room is limited.

## Meaning

- **Source:** what you carry home. Pages are bought with Scrap, never money.
- **Use:** kit for later trips, and a reason to come home before you die.
- **Visible:** the boxes in Haven, and a line on the death screen when there is something in them.
- **Lore:** Haven's soldiers keep their finds in emptied ammunition boxes by the fire.

## Ledger rows

- `stash` and `unstash`: name = item, n = how many, serial = the gun. `stashPage`: n = Scrap paid.

## Departments touched

- Gameplay: `sim/stash.ts` (every rule), `sim/save.ts` (kept alive or dead). A page is an ordinary `Inventory`.
- Netcode: a message of its own, `stash`, sent on joining and after a change. No new protocol number: older browsers
  and servers ignore it, and the browser offers the stash only once the server has sent it.
- Security: six new requests in the sanitizer and the fuzz.
- Economy: `stashPages` in the Scrap model.
- Client: `client/stash-ui.ts` (the page), `client/bag-ui.ts` (dragging), `client/stash3d.ts` (the boxes).

## Tests

- `sim/haven-stash.spec.ts`: death, Haven only, a gun stays itself, "Store loot", buying pages, 4,500 random moves with
  nothing copied, lost or overlapping, saves (old, broken, overlapping), the wire.
- `game-server/test/online.test.ts`: asked twice at once, death, a closed front and a return.
- `e2e/play-warfare-stash.spec.ts`: click, store, reload, die, buy a page; phones without scrolling.

## Open questions

None. The owner said no to a pocket that survives death (2026-12-24), and yes to saved kits (built) and raids (their own work).

---
id: haven-store
title: Mags' store, and keeping what you earn
team: Gameplay
owner-call: Yes
status: Done
board-row: ""
date: 2026-12-22
---

# Mags' store, and keeping what you earn

## Player fantasy

"I got home with a Hornet I'll never use and 90 Scrap. Mags takes the Hornet, I leave with a soft vest and
sixty rounds, and when I open the game tomorrow it is all still mine."

(Owner, 2026-12-22: "continue working on the project loop and loop until it's fully playable", bots only for now.)

## How it plays

1. Mags and Doc Ivy stand in Haven with their names over them (Forge models `trader`, `doc_ivy`). They are solid,
   clear of the gates, and turn to talk when you come close.
2. E by Mags (phone: Use) opens her store, a tab of the Locker. Each thing for sale is one button with its price;
   what she takes from your bag is one button with what she pays. Outside Haven the tab says she only trades there.
3. She sells what the next trip needs: rounds, medicine, light armour, a backpack, three attachments and two guns.
   The best finds (plates, snipers, night vision, thermal) are never for sale.
4. She buys guns, attachments and gear out of the bag, never what you wear or hold. A sold gun keeps its record.
5. Offline, your soldier is saved on the device every 5 s, on every trade, on a death and when the page closes:
   Scrap, bag, worn gear, guns with their war record, lifetime totals. You come back in Haven. Dying is saved as
   dying, so closing the page never brings the gear back.

## Rules and numbers

| Number | Value | Why |
| --- | --- | --- |
| Rounds, bandages | 15 to 30 Scrap | A fifth of a ten-crate trip: nobody is ever stuck without rounds. |
| Light armour, optic | 60 to 200 | About one trip home. |
| Suppressor, Hornet, Mule 12 | 250 to 350 | Two or three trips. |
| RATION | 2 magazines per gun, at most every 120 s | Only for a soldier who is out of rounds and cannot pay for a box, so nobody is ever stuck. |
| Heartbeat sensor | 780 | An evening's saving: it is also the map. |
| Selling | 8 / 25 / 60 / 150 / 500 by rarity | At most half of what she charges, so buying to sell always loses. |
| SOLDIER_PAY | 25 Scrap | In every dead soldier's bag: players pay far more than the dead (owner). |
| KEEPER_REACH | 2.2 tiles | A little past arm's reach round a solid body. |

## Meaning

- **Source:** loot carried home (`sim/loot.ts`).
- **Use:** turns finds you don't use into what the next trip needs; the main Scrap sink today.
- **Visible:** Mags in Haven, the Store tab, prices on every button.
- **Lore:** Mags runs the Haven supply stack; Doc Ivy cures the bitten.

## Ledger rows

- `buy`: name = item, n = Scrap paid. `sell`: name = item, n = Scrap received, the serial for a gun. `ration`: n = rounds fronted.

## Departments touched

- Gameplay: `sim/shop.ts`, `sim/save.ts`, `sim/bag.ts` ops, keepers in `sim/rules.ts` and `sim/props.ts`.
- Netcode and security: `buy` / `sell` in the bag sanitizer and fuzz, protocol 5.
- Economy: `soldLoot` faucet and `magsSupplies` sink in the model.
- Client: `client/profile.ts`, the Store tab in `warfare.component`, keepers in `client/scene3d.ts`.

## Tests

- `sim/shop.spec.ts`: buying, selling, no room, only in Haven, no profit loop, save and load, a broken save, a death.
- `e2e/play-warfare-loop.spec.ts`: sell, buy, reload the page, still yours.

## Open questions

None. Accounts move the save to the server when the owner switches the game server on.

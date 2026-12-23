---
id: exchange
title: The Exchange
team: Economy
owner-call: Yes
status: Done
board-row: ""
date: 2026-12-23
---

# The Exchange

## Player fantasy

"I put the Vigil up for 700 and went back out. When I came home it was sold."

## How it plays

1. The Broker stands in Haven by the south gate. Press E (or Use) beside him.
2. **Buy:** pick a square, press Buy. Or offer less, and the order waits until somebody sells at that price.
3. **Sell:** pick something from your Bag or a spare pet. The usual price is filled in; one press puts it up.
4. **My offers:** up to six at a time, with one button to take each back.
5. Offers meet by themselves, while you fight or while you are away. What came in waits at the Broker: press Collect.

Online, soldiers trade with each other on one book for all fronts. Alone against bots, the other traders are bots, and
their offers say so.

## Rules and numbers

| Number | Value | Why |
| --- | --- | --- |
| Currency | Scrap only | Owner. Never real money, in or out. |
| Tax | 2% of a sale, paid by the seller | Design doc. RuneScape's Grand Exchange took 1%, now 2%: enough to burn Scrap, too little to stop trade. |
| Price band | half to twice the usual price | A trade can't hand a friend a fortune, and a typo can't ruin a newcomer. |
| Usual price | from rarity and Mags' prices; a gun's tier raises it up to 60 times; follows the last day's sales after 3 of them | Bots' deals never move it. |
| Offers | 6 each | The Grand Exchange gives 3 to 8. |
| Service, online | 50 dead or 3 soldiers | A throwaway soldier is no use to a cheat. Takes the place of the design doc's career level 10: there are no levels. |
| Switch | `EXCHANGE.online`, on | Ideas board: "behind a switch". Set it to false and merge: the Broker shuts online once the front has emptied, and what he holds waits. Solo is not touched. |
| Stale offers | home after 14 days | The book stays short. |
| Bot traders | 10 things on the stall; a purse of 400, 5 a minute more, 1,000 at most | They keep the stall from being empty, buy about one good find an hour, and never pay better than the war (`economy check`). |

## What can be sold

Guns with their whole record (kills, tier, name, skin), parts, armour, clothes and spare pets. Not rounds, medicine,
grenades, heads or Scrap. Gun skins are bought with kills now, so a skin is not sold by itself: it goes with the gun it is
painted on.

## Meaning

- **Source:** what soldiers bring home. **Use:** what you can't use is what somebody else is looking for.
- **Visible:** the Broker, his page, the news line when something sells, and "bought it on the Exchange" in the gun's papers.
- **Lore:** the Broker kept his good coat and his ledger when the city lost everything else.

## Nothing is ever in two places

What you offer leaves your Bag in the same step, a gun with its record, and an order is paid up front. The server writes
the book and the soldier of a deal in one file before anything else (`game-server/src/exchange-store.ts`), so a crash
at any moment leaves the gun in exactly one place. A soldier the server does not save cannot trade.

## Ledger rows

- `offer`, `deal`, `dealTax`, `offerBack`: name = the thing, n = Scrap, serial = the gun.

## Departments touched

- Gameplay and economy: `sim/exchange.ts`, `economy/model.json`. Netcode: the `market` message, only in Haven and only
  when the book changed. Security: `xsell`, `xbuy`, `xwish`, `xback`, `xcollect` cleaned and fuzzed. Client:
  `market.component.ts`, `client/market-view.ts`. Assets: the Broker (`specs/characters/broker.json`).

## Tests

- `sim/exchange.spec.ts`; `game-server/test/exchange.test.ts` (two real players, and a crash at every write);
  `e2e/play-warfare-exchange.spec.ts`.

## Open questions

- A Broker's terminal at the outposts (design doc) is not built.
- Auctions for legendary guns, if fixed prices turn out too tame.

---
id: bounties
title: Bounties and Most Wanted
team: Gameplay
owner-call: Yes
status: Done
board-row: ""
date: 2026-12-22
---

# Bounties and Most Wanted

## Player fantasy

"Vex killed me twice. I put 500 on his head and went to bed. Tonight there is a poster of a man carrying a gun with a
name, he is worth more than Vex, and if I get him his rifle is mine. Then the whole front comes for me."

(Owner, 2026-12-18: "people could pay to mark an enemy… he's gonna be constantly marked in the map"; "you gotta chop
his head off and you gotta turn it in for the bounty reward". 2026-12-22: "continue working on the project loop until
its fully playable", bots only for now.)

## How it plays

1. The Judge stands by the Wanted board in Haven. E (phone: Use) opens the Bounties tab: posters with a face, a
   reward and one button, **Hunt**. An arrow then leads to where they were last seen.
2. A price is on somebody because the Judge wants them, because they killed three or more in one life, because a
   soldier paid for it, or because of the gun they hold.
3. **Most Wanted:** whoever holds an Elite gun or better has a skull on the map, a report every 5 s and the red stamp.
   One bot at a time carries such a gun, with a name and a record. Kill them, pick it up, and you are Most Wanted.
4. Hold E for 2 s over the body to take the head: 2x2 squares in the bag, in a sack on your belt. Everybody sees you
   on the map. Die and the head drops with your bag. Your own head taken back pays nobody.
5. The Judge pays once, in Haven only. You cannot be paid for a poster you or your party put up.
6. **Put a price on someone** from the same tab: banked Scrap plus the fee. Prices add up, stay until claimed, and are
   saved. Bots hunt for posters and hunt players with a price; they do not farm each other.

## Rules and numbers

| Number | Value | Why |
| --- | --- | --- |
| JUDGE_PAY | 40 to 160 Scrap | What ten minutes of looting earns. More, and a veteran buys a gun finish in under an hour. |
| JUDGE_CONTRACTS, JUDGE_EVERY_S | 2, 4 min | Always somebody to hunt, never the whole front. |
| STREAK_PAY + STREAK_STEP | 75 at three kills, +25 each, at most 1,000 | Two kills is luck; a spree should feel hunted. |
| GUN_PAY + 1 per 50 Kill Points | 150 up to 1,500 | Owner: more points, bigger payout. |
| POSTER_MIN to POSTER_MAX | 100 to 10 million | Owner: 1,000 to 10 million. The floor is 100 while alone against bots, where a trip pays 150 to 250. |
| POSTER_FEE | 10% | Owner. It leaves the game. |
| HEAD_S | 2 s | Owner. Long enough to be shot at. |
| MARK_S, MARK_HOT_S | 10 s, 5 s | Reports, not a live dot: prey can move. |
| VETERAN_EVERY_S | 20 min | A new named gun after the last one changed hands. |

## Meaning

- **Source:** kills, guns with a record, and banked Scrap.
- **Use:** a goal for every trip out, a way to get even, and a price for being feared.
- **Visible:** Haven's board, the Bounties tab, map marks, name tags, the arrow, the sack on the carrier.
- **Lore:** the Judge pays on the table. He does not ask why.

## Ledger rows

- `bountyPost`, `bountyFee`: who paid, on whom, how much. `headTaken`: off which body.
- `bountyPaid`: to whom, for whose head. `bountyBack`: a head that was lost; what was posted is up again.

## Departments touched

- Gameplay: `sim/bounty.ts`, hooks in `sim/world.ts`, `sim/bag.ts`, `sim/save.ts`; the Judge and board in `sim/rules.ts`.
- Netcode and security: `post` and `turnin` in the sanitizer and fuzz, protocol 7; bounty events are public.
- Economy: `bountyHead` faucet; `posterFee` sink.
- QA: soak rule `heads` (every head is in exactly one place).
- Client: `client/bounty-view.ts`, `bounty-art.ts`, `board3d.ts`, the Bounties tab.

## Tests

- `sim/bounty.spec.ts`: prices, contracts, heads, pay, posters, bots, saves.
- `e2e/play-warfare-bounties.spec.ts`: hunt, take the head, be paid once, post, reload.

## Open questions

None now. With real players: raise the poster floor to 1,000 and keep marks up for targets who are offline.

---
id: saved-kits
title: Saved kits
team: Gameplay
owner-call: Yes
status: Done
board-row: "81"
date: 2026-12-24
---

# Saved kits

## Player fantasy

"I died. Two clicks at the boxes and I walk out dressed for the night again."

(Owner, 2026-12-24: Yes to "put on a whole set of gear from your stash with one click".)

## How it plays

1. At the stash, press "Kits". Three rows stand where the page was.
2. An empty row has one button: "Save what you wear". It writes down your guns with their parts, what you wear, and your
   rounds, medicine and grenades. Loot in the bag is left out.
3. "Put on" does the rest: what you have on and in your bag goes into the stash, and the kit comes out of it.
4. What you no longer own is shown in red, first in the row, before you press. The rest still goes on.
5. "Save" on a full row asks "Replace?" first.

## Rules and numbers

| Number | Value | Why |
| --- | --- | --- |
| Kits | 3 | Cheap, good, night. Three rows are what a phone on its side shows without scrolling. |
| Price | none | It saves clicks, not Scrap: a kit owns nothing. |

After Escape from Tarkov's equipment presets: a slot you own nothing for stays empty and everything else goes on. Arena
Breakout buys the missing things as well; here you buy them from Mags yourself, so no click spends Scrap unasked.

- Of two guns of a model you get the one with the kit's parts, then the one with the longer record: the one you named.
- A loose part the kit names is fitted to the gun. Parts are never taken off another gun.
- The kit's gun is gone: you keep the one in your hands, with its rounds.
- No room in the stash: what does not fit stays with you. Nothing is ever dropped or deleted.

## Meaning

- **Source and use:** your own stash, dressed in one click after a death.
- **Visible:** the "Kits" button at the stash, and red pictures for what you must find or buy again.
- **Lore:** Haven's soldiers pin a list inside the lid of their box.

## Ledger rows

- `kit`: n = which one. The things moved write their own `stash` and `unstash` rows.

## Departments touched

- Gameplay: `sim/kits.ts`. A kit is a list of names, and putting it on is a row of ordinary stash and Bag moves.
- Netcode: the kits travel in the `stash` message; no new protocol number. A server from before them sends none, and the
  button stays away. Security: `kitSave` and `kitWear` in the sanitizer and the fuzz.
- Client: `client/stash-ui.ts`.

## Tests

- `sim/haven-stash.spec.ts`: the round trip, what is missing, two kits with different packs, a full stash, saves, the
  wire, and kits among the thousands of random moves.
- `game-server/test/online.test.ts`, `e2e/play-warfare-stash.spec.ts`.

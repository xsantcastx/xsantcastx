---
id: gun-screen
title: The gun screen
team: Gameplay
owner-call: Yes
status: Done
board-row: ""
date: 2026-12-24
---

# The gun screen

## Player fantasy

"This one is mine. I know what every part on it does, and it has a name."

Owner, 2026-12-24, with a picture of Modern Warfare's gunsmith: "the guns should have the stats like this", "like very
customizable", "a nice customizer weapon to set name and view stats". Same layout, Warfare's own guns, lettering and colours.

## How it plays

1. One click on a gun you wear in the Bag, or "Inspect the gun" in the Locker, opens it. Esc goes back; the war goes on behind.
2. A label at every mount. Click it: what fits, yours first. Point at one and the bars show the change; a click fits it.
3. White is the bare gun, green what its attachments add, red what they cost. Longer is always better.
4. Attachments belong to the gun and are lost with it. Skins are bought with that gun's kills (gun-skins.md).
5. Whoever owns a gun may name it, as often as they like, up to 24 characters. The next owner may change it; the lineage on
   its war record keeps what each owner called it. (Before: only the first owner to reach Veteran, once.)

## Rules and numbers

Damage, fire rate, range, accuracy, reload speed, stealth and handling, each the number the fight uses, on a logarithmic scale
(`sim/gun-bars.ts` SCALE, with the gun at each end). The picture's Recoil control and Mobility are not there: no gun in
Warfare kicks its aim or slows its owner. Reload speed and stealth, which attachments do change, stand in their places.

| Number | Value | Why |
| --- | --- | --- |
| Name length | 24 characters | What the ledger and the Hall of Fame already kept for gun names. |

## Meaning

The gun's story was already the point (kills, owners, trophies). Its owner's name for it makes the story theirs.

## Ledger rows

- `gunNamed`: who, the gun's serial, the name (empty when taken off). The Hall of Fame reads it.

## Departments touched

`gunsmith.component.ts` (layout, three shapes: desktop, phone on its side, phone upright), `client/gun-view.ts` (what it
shows), `client/gun-portrait.ts` (the game's own renderer photographs the gun off screen, once per change).
The name travels as the `name` Bag action and `names` in the bag state; neither needed a new protocol number.

## Tests

`sim/gun-bars.spec.ts`, `sim/guns.spec.ts`, `e2e/play-warfare-guns.spec.ts` (seven screen sizes, nothing overlaps).

## Open questions

- More parts (barrels, stocks, grips), finishes, and attachments seen on the gun in the street: next.

---
id: hit-feedback
title: Hits, kills, finds and key prompts you can feel
team: Gameplay
owner-call: Yes
status: Done
board-row: ""
date: 2026-12-23
---

# Hits, kills, finds and key prompts you can feel

## Player fantasy

"I always know if I hit, what I found and what this key does."

(Owner, 2026-12-23: "Has to be like Fortnite. Has to be good, interactive, easy." The bar is Fortnite's ease; the
look stays dark Diablo 2.)

## How it plays

1. Every hit you land puts one running number on the target (bone on flesh, blue on armour, red when it kills), four
   ticks at the crosshair and a short click of its own. On a phone the ticks sit on the target.
2. Kill a soldier and the game says so: "You killed Vex", the gun and its kill count, and ×2, ×3 for kills in a row.
   One of the dead gives the small line only.
3. Uncommon loot and better stands in a beam of its rarity colour, by day and night. A pile names its best item, and
   beside you it lists what is in it. A rare find has its own chime.
4. The key and one or two words sit on the crate, pile, door or trader itself. On a phone that plate is the button.
5. A thumb aiming close to an enemy in sight is nudged onto them. A mouse never is, but it means what it points
   at: a crosshair on someone's chest shoots them, not the ground behind them,
   and one at their feet does too.

## Rules and numbers

| Number | Value | Why |
| --- | --- | --- |
| RUN_S | 0.6 s | A burst or a shotgun reads as one hit. |
| NUMBER_S, BANNER_S | 0.95 s, 2 s | Nothing stays on screen (owner: minimal HUD). |
| STREAK_S | 6 s | Time to turn and shoot the next one. |
| THUMB_AIM | 0.16 rad | About 9 degrees: forgives a thumb, never finds an enemy for you. |
| GUN_H, BODY_PX | 1 tile, 15 px | The height a gun is held, and half a body's width on screen. |
| PILE_LINES | 5 | Fits a phone on its side; the rest is "+n". |

## Meaning

- **Source:** the sim's `hit` event, which now says who fired, how much it took and whether armour took it.
- **Use:** tells you to push, swap ammo or leave, and which pile is worth the walk.
- **Visible:** only what you did yourself.
- **Lore:** none; it is the interface.

## Ledger rows

None new.

## Departments touched

- Client: `client/feedback.ts`, `client/loot-beams.ts`, `client/game.ts` (`prompt`, thumb aim), `client/sound.ts`.
- Gameplay: `dealt` in `sim/arms.ts`.
- Netcode: the game server must send `by`, `dmg` and `armour` only to the player who fired.
- Sound: nine CC0 takes, credited in `scripts/warfare-sound/README.md`.

## Tests

- `client/feedback.spec.ts`, `sim/arms.spec.ts`.
- `e2e/play-warfare-feel.spec.ts`: a shot shows its number and the kill; a shot at the chest hits; tapping the plate on a phone takes the loot.

## Open questions

None.

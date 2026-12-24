---
id: ranks-and-powers
title: Ranks and powers in one life
team: Gameplay
owner-call: Yes
status: Done
board-row: ""
date: 2026-12-23
---

# Ranks and powers in one life

**Replaced on 2026-12-24 by [the skill tree](skill-tree.md)**: all twelve powers are big skills there. Kept for its reasons.

## Player fantasy

"Every kill makes me stronger, and this life I am the one whose shots go through three of them. Do not die now."

(Owner, 2026-12-23: "now make it fun!". The approved design doc's "in-life rank, the .io snake part": every life starts
at Rank 1, kills raise it to Rank 10, death takes it all.)

## How it plays

1. Every kill gives points. A gold ring round the health orb fills; the number on it is your rank.
2. At a new rank your wounds close a little, the gun in your hands is full, and three powers are offered at the foot
   of the screen (on a phone on its side over the buttons, upright under Locker and Bag). Press 4, 5 or 6, or click or tap one. The war goes on meanwhile, and the
   choice waits as long as you like.
3. Twelve powers, nine in a full life: Quick hands, Deep magazines, Hot trigger, Steady aim, Long legs, Thick hide, Blood
   drinker, Clean blood, Hollow points, Piercing rounds, Grave burst, Deep pockets.
4. In the Arena neither counts: a duel is between equals.
5. Death takes the rank and the powers. The death screen says how far you got. Nothing of it can be bought.

The shape is Vampire Survivors' level-up: a small reward every half minute at first, one of three, and no two lives alike.
Bots do not rank up: their strength is their Heat.

## Rules and numbers

| Number | Value | Why |
| --- | --- | --- |
| RANKS | 4, 10, 18, 28, 40, 55, 73, 95, 120 points | A simulated newcomer makes about eight a minute: first power in half a minute, Rank 5 in four, Rank 10 after about a quarter of an hour alive. |
| POINTS | 1 Walker or Runner, 2 Bloater or risen, 6 soldier, 25 King or Foreman | A soldier is far harder than one of the dead; the King is most of a life's work. |
| RANK_HEAL | 40 health | Lands in the middle of the fight that earned it, so it can turn it. |
| OFFERED | 3 | One is no choice, five is reading. |
| POWER | 10 to 40% each, see `sim/ranks.ts` | Big enough to notice in the next fight. A veteran who lives long should beat a fresh soldier (owner). |

## Meaning

- **Source:** kills in this life.
- **Use:** each power changes shooting, moving, surviving or looting at once.
- **Visible:** the ring and number, the three cards, the banner, the death screen.
- **Lore:** Ashfall hardens whoever outlives it.

## Ledger rows

`rank` (who, which rank) and `perk` (which power, how many so far).

## Departments touched

- Client: `client/rank-ui.ts`, `client/hud-dom.ts`, `client/icons.ts`, `client/game.ts`.
- Netcode: your own points, powers and offer travel only when they change, only to you. No protocol number: an old
  browser ignores them.
- Security: the server draws the offer; a power that was not offered is refused.

## Tests

- `sim/ranks.spec.ts`, `game-server/test/online.test.ts` (yours alone, offered only), `e2e/play-warfare-fun.spec.ts`.

## Open questions

None.

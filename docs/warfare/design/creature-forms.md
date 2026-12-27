---
id: creature-forms
title: Creature forms
team: Gameplay
owner-call: Yes
status: Done
board-row: ""
date: 2026-12-24
---

# Creature forms

## Player fantasy

I press one key and I am a werewolf. Everybody runs, or tries to.

## How it plays

1. Pick a creature on the first screen (one tap), or its skill next to Haven on the tree. The first skill point does it: two kills into a life.
2. A round sign appears with a full ring. Press X, or tap it on a phone. Smoke, blood, and you are the creature.
3. Fire is its bite, claw or shot. The throw or hit key is its big move: scream, slam, leap, web, dive or rocket.
4. It has its own health over yours. When that is gone, or after about 25 seconds, or when you press X again, you are a soldier again, as you were.
5. The ring fills by itself and faster with kills. Then again.
6. Death wipes it with every other skill (owner's rule, 2026-12-24); one tap builds it back.

## Rules and numbers

All in `src/app/warfare/sim/forms.ts`, each with its reason beside it. The main ones:

| Number | Value | Why |
| --- | --- | --- |
| seconds | 25 | One good fight |
| rest / perPoint | 90 s / 0.03 | Ready about once in two fights; kills are the quick way |
| keep | 0.8 | Turning back early should not feel like a waste |
| man | 0.5 | A soldier with a gun and room to back away wins about half the time |
| health | 155 to 300 | One and a half to three soldiers; the slow ones have most |
| BEAST_HEAT / BEAST_SHARE | 4 / 6 | Bots turn only far out, one life in six |

Path of Exile 2's players hated animal forms that threw them back into human shape to dodge, so each has a move of its own.
Off in the Arena (a duel of guns) and in the Long Night (`zombies-vs-humans.md`, which has zombies of its own). No attacks in a safe zone, and the clock waits there.

## Meaning

- **Source:** the skill tree, `<creature>.form`.
- **Use:** win a fight you would have lost, or get away from it.
- **Visible:** its sign and ring, the second ring on the health orb, the ring at its feet, the kill feed ("Werewolf").
- **Lore:** what the meltdown did to Ashfall's dead, some of the living learned to wear. Waits for the owner's review.

## Ledger rows

`form` (turned), `formMove` (big move), `formEnd` (`how`: time, key or broke; `n` = hits made). Kills carry `form_<id>` as the tool.

## Departments touched

- Gameplay: `sim/forms.ts`, `sim/form-bots.ts`.
- Economy: none.
- Netcode: `morph` in the input, `MeView.beast`, a ninth part of `SoldierView`, the `beast` event. No protocol number raised.
- Security: `morph` is a yes or no; hostile skill and build ids are in the fuzz.
- Assets: `form_wolf`, `form_spider`, `form_bat`, `form_machine`; the Ghoul and the Brute are the dead's own.

## Tests

`sim/forms.spec.ts`, `sim/skills.spec.ts`, `client/net.spec.ts`, `game-server/test/creatures.test.ts`, `e2e/play-warfare-forms.spec.ts`.
Measured with `npm run studio -- gameplay newcomer --minutes 30 --seeds 5 --build <id>`: 1.4 to 3.0 deaths in 30 minutes for the
creatures, 2.8 for the Tank and 5.6 for the Vampire, with about as many soldiers killed (29 to 43 against 33).

## Open questions

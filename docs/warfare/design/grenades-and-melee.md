---
id: grenades-and-melee
title: Grenades and melee weapons
team: Gameplay
owner-call: Yes
status: Done
board-row: ""
date: 2026-12-23
---

# Grenades and melee weapons

## Player fantasy

"Three of the dead at the door and four rounds left. I roll a grenade in, and take the last one with the axe."

(Owner, 2026-12-22: "continue working on the project loop and loop until its fully playable". The models were made in
the loot work of 2026-12-18 and waited for rules.)

## How it plays

1. **Throw** (G, or the grenade button on a phone): it lands at your crosshair, over low cover but never through a
   wall. A phone throws at whoever stands nearest ahead of you.
2. A frag shows a red ring where it will burst. You have about two seconds to leave it, and so does everyone else.
3. A fire bottle burns the ground for seven seconds: it closes a door or a street.
4. A noise lure rings for ten seconds and every undead in earshot walks to it.
5. **Hit** (V, or the knife button): the blade in your Melee slot, or your rifle's butt without one. It is quiet, costs
   no rounds and makes the dead stagger.
6. A press while your hands are busy (a burst, a bolt, a swing) counts the moment they are free, aimed where you aimed.
7. From Heat 3 out, sit out of sight for a few seconds and a bot throws its own frag at your cover: move.
8. The next grenade in your bag goes to your hand by itself. New soldiers start with one frag.

## Rules and numbers

| Number | Value | Why |
| --- | --- | --- |
| Frag | 110 damage, 3.5 tiles, 1.6 s after landing | Whole for the first third of the circle, then down to a quarter at the edge: kills who ignores the ring, wounds who runs. |
| Fire bottle | 12 every half second, 2 tiles, 7 s | Crossing it costs about 25 health; standing in it is death in four seconds. |
| Noise lure | 14 tiles, 10 s | Farther than a rifle shot pulls the dead, long enough to pass a street. |
| Rifle butt | 25 damage, 1.5 tiles, 0.8 s | Two hits for a Walker: a way out when dry, never better than a blade. |
| Knife, crowbar, machete, bat, axe | 40, 50, 55, 65, 90 damage | Heavier is slower (0.45 s to 1 s); the machete and bat catch two, the axe three. |
| Throw | 0.8 s without shooting | A grenade is a choice, not a free extra shot. |
| Mags' prices | frag 40, fire 40, lure 20, knife 40 Scrap | A frag costs what one cash box holds; heavier blades are only found. |
| Bots | after 3, 2.2, 1.5 s out of sight in Heat 3, 4, 5; one per player per 20 s | Cover is not a home; the ring gives you two seconds to leave. Heat 1 and 2 stay gentle. |

Everyone can be hurt by a grenade, its thrower included, but not the thrower's party. Nothing works in a safe zone, and
a grenade hurts no soldier once its thrower has stepped into one. Blowing yourself up leaves no Scrap behind.

## Meaning

- **Source:** crates and houses; frags, fire bottles, lures and knives at Mags.
- **Use:** crowds, doors, cover, saving rounds, moving the dead away.
- **Visible:** in the throwing hand, in the air, on the ground, in the Melee and Throw slots of the Bag.
- **Lore:** soldiers left their frags all over Ashfall; Haven fills the bottles and rigs the lures from scrap.

## Ledger rows

- `throw`: name = what, dist = how far. `burst`: name = what, where. `swing`: name = what (`butt` without a blade).
- Kills carry the tool's name; lifetime stats count throws, swings and kills by tool.

## Departments touched

- Gameplay: `sim/arms.ts` (rules), `sim/items.ts` (numbers), `sim/bots.ts` (bots run from a live grenade or fire, and throw theirs).
- Economy: in `sim/loot.ts` and `sim/shop.ts`; blades sell, grenades don't. Tool kills give no skin kills or Kill Points.
- Netcode and security: `toss` and `strike` in the input, protocol 9, sanitizer and fuzz; a hidden thrower stays hidden.
- Client: `client/arms3d.ts`, `client/models.ts` (what the hand holds), phone buttons with signs instead of words.
- Assets: `throw` and `swing` clips from Mesh2Motion (CC0), `butt` by hand; button signs from Material Design Icons
  (Apache 2.0).

## Tests

- `sim/arms.spec.ts`: walls, crates, party, safe zones, falloff, fire, lure, sweep, kill credit, reload, hostile input.
- `e2e/play-warfare-loop.spec.ts`: V kills a Walker, G kills the next; phone buttons fit and don't cover each other.

## Open questions

Smoke and flash grenades have models and no rules.

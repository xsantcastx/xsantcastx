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
5. A smoke stands for twelve seconds. Nobody sees or aims through it: no player, no bot, none of the dead. Thermal
   goggles do.
6. A flash goes off a second after it lands. Whoever has a clear view of it is blind for up to 3.5 seconds, you
   included, so turn your back; the dead stand dazed.
7. **Change what you throw** (T, or the small grenade button on a phone, there only when you carry another kind).
8. **Hit** (V, or the knife button): the blade in your Melee slot, or your rifle's butt without one. It is quiet, costs
   no rounds and makes the dead stagger.
9. A press while your hands are busy (a burst, a bolt, a swing) counts the moment they are free, aimed where you aimed.
10. From Heat 3 out, sit out of sight for a few seconds and a bot throws its own frag at your cover: move.
11. The next grenade in your bag goes to your hand by itself. New soldiers start with one frag.

## Rules and numbers

| Number | Value | Why |
| --- | --- | --- |
| Frag | 110 damage, 3.5 tiles, 1.6 s after landing | Whole for the first third of the circle, then down to a quarter at the edge: kills who ignores the ring, wounds who runs. |
| Fire bottle | 12 every half second, 2 tiles, 7 s | Crossing it costs about 25 health; standing in it is death in four seconds. |
| Noise lure | 14 tiles, 10 s | Farther than a rifle shot pulls the dead, long enough to pass a street. |
| Smoke | 3 tiles, 12 s; you see 1.25 tiles into it | Wide enough to cross a street behind, long enough to bandage; whoever runs in meets you face to face. |
| Flash | 7 tiles, 1 s after landing; blind 3.5 s near, 1.4 s at the edge, a third of that with your back turned | A room, not a street. Long enough to storm a door, short enough to survive by running. |
| Dazed dead | 2.5 s | The time to walk past a pack or finish it. |
| Rifle butt | 25 damage, 1.5 tiles, 0.8 s | Two hits for a Walker: a way out when dry, never better than a blade. |
| Knife, crowbar, machete, bat, axe | 40, 50, 55, 65, 90 damage | Heavier is slower (0.45 s to 1 s); the machete and bat catch two, the axe three. |
| Throw | 0.8 s without shooting | A grenade is a choice, not a free extra shot. |
| Mags' prices | frag 40, fire 40, lure 20, smoke 25, flash 30, knife 40 Scrap | A frag costs what one cash box holds; heavier blades are only found. |
| Bots | after 3, 2.2, 1.5 s out of sight in Heat 3, 4, 5; one per player per 20 s | Cover is not a home; the ring gives you two seconds to leave. Heat 1 and 2 stay gentle. One in Heat 4 carries a smoke and hides behind it when it is losing. |

Everyone can be hurt by a grenade, its thrower included, but not the thrower's party. Nothing works in a safe zone, and
a grenade hurts or blinds no soldier once its thrower has stepped into one. Blowing yourself up leaves no Scrap behind.

## Meaning

- **Source:** crates and houses; frags, fire bottles, lures, smokes, flashes and knives at Mags.
- **Use:** crowds, doors, cover, saving rounds, moving the dead away, getting out of a lost fight, taking a held room.
- **Visible:** in the throwing hand, in the air, on the ground, in the Melee and Throw slots of the Bag.
- **Lore:** soldiers left their frags all over Ashfall; Haven fills the bottles and rigs the lures from scrap. The smokes and flashes are police stock.

## Ledger rows

- `throw`: name = what, dist = how far. `burst`: name = what, where. `swing`: name = what (`butt` without a blade).
- `blinded`: actor = who, target = the thrower, n = seconds.
- Kills carry the tool's name; lifetime stats count throws, swings and kills by tool.

## Departments touched

- Gameplay: `sim/arms.ts` (rules), `sim/items.ts` (numbers), `sim/bots.ts` (bots run from a live grenade or fire, and throw theirs).
- Economy: in `sim/loot.ts` and `sim/shop.ts`; blades sell, grenades don't. Tool kills give no skin kills or Kill Points.
- Netcode and security: `toss` and `strike` in the input, protocol 9, sanitizer and fuzz; a hidden thrower stays hidden.
  Protocol 11: `blinded` goes to the victim alone; a standing smoke is told to everyone within 30 tiles.
- Client: `client/arms3d.ts`, `client/models.ts` (what the hand holds), phone buttons with signs instead of words.
- Assets: `throw` and `swing` clips from Mesh2Motion (CC0), `butt` by hand; button signs from Material Design Icons
  (Apache 2.0).

## Tests

- `sim/arms.spec.ts`: walls, crates, party, safe zones, falloff, fire, lure, sweep, kill credit, reload, hostile input, smoke, flash.
- `game-server/test/grenades.test.ts`: who is told about a smoke and a flash.
- `e2e/play-warfare-loop.spec.ts`: V kills a Walker, G kills the next; T changes the grenade, a flash blinds, a smoke stands; phone buttons fit and don't cover each other.

## Open questions

None.

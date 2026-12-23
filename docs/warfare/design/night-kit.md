---
id: night-kit
title: The night kit
team: Gameplay
owner-call: Yes
status: Done
board-row: ""
date: 2026-12-22
---

# The night kit

## Player fantasy

"It got dark and I could barely see the end of the street. I clipped on a torch and saw everything, and then
something in the dark saw me."

(Owner, 2026-12-22: "continue working on the project loop and loop until it's fully playable". These items could
already be found, but did nothing. Rule: every item needs a meaning.)

## How it plays

1. At night bare eyes reach two thirds as far. Day is unchanged.
2. **Gun torch:** lights your whole cone at night. Everyone can see it: soldiers from as far as in daylight, the
   dead from 1.3 times as far. It is off by day and in the safe zones.
3. **Night-vision goggles:** the whole cone at night, in green, with nothing to give you away.
4. **Thermal goggles:** a little further than daylight, in cold grey; bodies glow, the living white, the dead dull red.
   Goggles come down on their own at night and go up by day and in the safe zones, so there is no key to learn.
5. **Laser:** a red line from the muzzle to the first thing you would hit. Others see it too.
6. **Scopes:** your cone reaches 15% (4x) or 30% (8x) further while that gun is in hand, and the camera moves out.

## Rules and numbers

| Number | Value | Why |
| --- | --- | --- |
| bareEyes | 0.65 | About ten tiles: some two seconds of warning from a Runner. |
| thermal | 1.15 | The legendary find beats daylight, but not by a whole screen. |
| torchSeenByDead | 1.3 | A real price for light, small enough that a torch is still worth it. |

## Meaning

- **Source:** torch, laser and scopes in crates; night vision and thermal are the rarest gear finds, never sold.
- **Use:** night is when loot doubles, so seeing at night is worth Scrap and risk.
- **Visible:** the item card says what each one does, in plain words.
- **Lore:** old army stock.

## Ledger rows

- None of its own: `equip`, `gunDetach` and the shots already say what was worn and fitted.

## Departments touched

- Gameplay: `sim/world.ts` (`sightRange`, `gogglesOn`, `torchLit`, `aimEnd`), `sim/rules.ts` NIGHT_KIT.
- Netcode: the server uses the same
  `canSee`, so night sight is not only a picture.
- Client: `client/game.ts` (laser, torch glare, heat, camera), `client/scene3d.ts` (goggles).

## Tests

- `sim/night-kit.spec.ts`: sight by hour and kit, torch seen by soldiers and the dead, the laser's end.

## Open questions

Gun skins started here and moved to their own card, `gun-skins.md`. When the game server is on, other players' attachments need a field in the snapshot.

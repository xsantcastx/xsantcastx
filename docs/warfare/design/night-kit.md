---
id: night-kit
title: The night kit, and gun finishes for Scrap
team: Gameplay
owner-call: Yes
status: Done
board-row: ""
date: 2026-12-22
---

# The night kit, and gun finishes for Scrap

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
7. **Finishes:** the Locker's Skins tab sells seven for Scrap, in Haven. Once bought, a finish is yours on any gun
   and survives death. The gun keeps its paint, so whoever takes it carries your colours.

## Rules and numbers

| Number | Value | Why |
| --- | --- | --- |
| bareEyes | 0.65 | About ten tiles: some two seconds of warning from a Runner. |
| thermal | 1.15 | The legendary find beats daylight, but not by a whole screen. |
| torchSeenByDead | 1.3 | A real price for light, small enough that a torch is still worth it. |
| Finishes | 600, 600, 1200, 2500, 2500, 6000, 15000 Scrap | The economy model's three price points: 1 to 4 hours for the first. |

## Meaning

- **Source:** torch, laser and scopes in crates; night vision and thermal are the rarest gear finds, never sold.
- **Use:** night is when loot doubles, so seeing at night is worth Scrap and risk.
- **Visible:** the item card says what each one does, in plain words.
- **Lore:** old army stock; the finishes are what Haven's painters can mix from ash, moss and rust.

## Ledger rows

- `buySkin`: name = finish, n = Scrap paid. `paint`: name = finish, serial = the gun.

## Departments touched

- Gameplay: `sim/world.ts` (`sightRange`, `gogglesOn`, `torchLit`, `aimEnd`), `sim/rules.ts` NIGHT_KIT, `sim/skins.ts`.
- Netcode and security: `buySkin` / `paint` in the bag sanitizer and fuzz, protocol 6. The server uses the same
  `canSee`, so night sight is not only a picture.
- Client: `client/game.ts` (laser, torch glare, heat, camera), `client/scene3d.ts` (goggles), `client/models.ts` (paint).

## Tests

- `sim/night-kit.spec.ts`: sight by hour and kit, torch seen by soldiers and the dead, the laser's end, buying,
  painting, save and death, hostile messages.
- `e2e/play-warfare-loop.spec.ts`: buy a finish, reload, still on the gun.

## Open questions

None. When the game server is on, other players' attachments and finishes need a field in the snapshot.

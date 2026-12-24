---
id: world-look
title: The look of Ashfall
team: Art
owner-call: Yes
status: Done
board-row: ""
date: 2026-12-23
---

# The look of Ashfall

Owner, 2026-12-23: "still looks bad, keep trying go hard" and "hallucinate make a marvelous game".

## Player fantasy

"I know where I am without the map. Green light in the mist is the plant. Pink on wet asphalt is the mall. When I see
the crane I turn left for home."

## How it works

1. **Nine places, nine looks.** Haven and the eight points of the War tab each have their own ground, walls, roofs, lamp
   colours, mist and colour grade (`client/world/districts.ts`). Colours cross over about six tiles.
2. **A landmark each**, up on the ruins: harbour crane, cooling tower, water tower, the great dead tree, watchtower,
   steeple, neon, red cross (`landmarks.ts`). Lesser signs of the same kind stand over the district's other crossings.
3. **Light.** Warm and coloured lamps against a blue night. Every lamp, fire and sign is baked once, at load, into a map
   of the city from above (`light-map.ts`); each material reads it for two texture samples (`lit.ts`).
4. **Ground and walls** are scans, painted by where they stand, so nothing repeats at a tile's edge (`ground3d.ts`,
   `skin.ts`). Water stands in low places; rain fills more; ash drifts over it.
5. **Tops.** Every ruin has a broken roof, half a storey or bare rafters (`roofs3d.ts`).
6. **What grew and what was dropped:** grass, ferns, brush, rubbish, tyres (`scenery.ts`).
7. **Out of sight is dim, not black.** You see the streets round you at night. Nobody out of your sight is shown, as before.

## Rules

- Looks only. Tiles, cover and sight are the sim's. What is added is low and walk-over, or stands on wall tiles above
  head height. Nothing bulky in a gate's lane or before a door.
- A roof or landmark goes see-through when you are under or behind it, or when someone you can see is.
- Budget: under 400 draws and 1.5 M triangles on a phone (`e2e/play-warfare-phone.spec.ts`). Roofs are one mesh per 12
  tiles, plants go through `instance-field.ts`, phones get half-size scans and two thirds of the plants.
- Phones, and computers that draw without a graphics card, skip the bump maps on walls and roofs (`WarScene.light`).
  Read the scan arrays with `sfAt` (surfaces.ts), never `textureGrad`: that one call was a quarter of a phone's frame.
  Test browsers have no card, so they show that lighter look: set `xw.full` in localStorage to picture the full one.

## Second pass (2026-12-24)

- `street-paint.ts`: crossings, lane lines, bays, hatching, a helipad, hopscotch: one mesh, streets only. Add a mark by
  giving it a size, a drawing and a district.
- `landmarks.ts` also lays the Rail Yard's tracks, leaves a lantern or embers in two ruins of three (baked light, so
  free), and dresses the Arena: pillars, torches, war cloths, its name in bulbs.
- Night is dark blue, not black: more sky light, a lighter picture edge, and roofs lose colour by moonlight (blue light
  on orange tiles is black otherwise). A torch held to a wall is capped (`CAP` in lit.ts), so it never burns white.

## Sources

Scans and plants are from Poly Haven, all CC0 (https://polyhaven.com/license), listed one by one in
`scripts/warfare-world/surfaces.json` and `models.json`. `surfaces.py` and `models.mjs` there fetch and pack them.
Landmarks, roofs and signs are our own, made in code.

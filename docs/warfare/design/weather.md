---
id: weather
title: Weather
team: Gameplay
owner-call: Yes
status: Done
board-row: ""
date: 2026-12-23
---

# Weather

## Player fantasy

"The fog is a minute out, so I swap the scope for the shotgun. In the rain I can creep past the dead. In a storm
nobody is safe in the dark. And when the ash comes down, those footprints lead to somebody."

## How it plays

1. Every 20 minutes the sky turns. The notice counts it in a minute ahead, and one line says what it changes.
2. **Clear:** you see far, and sound carries.
3. **Rain:** gunfire and footsteps carry less, and the dead miss whoever crouches or crawls. A step in a puddle is a
   splash: heard only close by, but clearly.
4. **Fog:** nobody, the dead included, sees past 8 tiles (16 m), scope or not. Thermal goggles look through it.
5. **Thunderstorm:** rain, and lightning about every 14 seconds. For half a second it shows everyone in the open, in
   front of you or behind. Walls still hide you. The thunder follows.
6. **Ashfall:** the streets grey over, and everyone leaves footprints that show for 30 seconds, never whose.
7. Under a roof it is dry and quieter. A very first visit always starts under a clear sky.

Proven pattern (researched 2026-12-23): Hunt: Showdown's rain and thunderstorms, where weather changes what you can
hear before it changes what you see, and Arc Raiders' map conditions. The skies and their rules are the design doc's.

## Rules and numbers

| Number | Value | Why |
| --- | --- | --- |
| every | 1200 s | Design doc. On the world clock, so everyone is under the same sky. |
| warn | 60 s | Design doc. Time to change the gun or start for home. |
| Deck | 6 turns | Two clear, one each of rain, fog, storm and ash, in a new order each deck. Never the same twice running. |
| blend | 45 s | It rolls in and clears; nothing snaps. |
| fogSight | 8 tiles | Design doc. |
| rainNoise | 0.6 | A rifle in the rain is heard about as far as an SMG in the dry. |
| rainSneak | 0.5 | The dead notice a crouched or prone soldier at half the distance. |
| rainSteps | 0.5 | Footsteps carry half as far. |
| boltEvery, boltChance | 12 s, 0.85 | Often enough to matter, never a beat you can count on. |
| flash | 0.5 s | Design doc. One swell of light and no flicker, which can hurt people. |
| trackS | 30 s | Design doc. |

## Meaning

- **Source:** the sky over Ashfall, every 20 minutes.
- **Use:** which gun, which road and whether to sneak or run changes with it.
- **Visible:** the notice, a line of text, rain, fog, lightning, wet streets, ash and footprints.
- **Lore:** Ashfall is named for the ash that still comes down on it.

## Ledger rows

- `weather`: name = the new sky.

## Departments touched

- Gameplay: `sim/weather.ts`, sight and noise in `sim/world.ts`.
- Client: `client/weather3d.ts` (one draw call for rain or ash, one for footprints), fog and notice in
  `client/game.ts`, sound in `client/sound.ts` (rain and thunder are fetched only when needed).
- Netcode: the sky comes from world time and is never sent. Footprints are the `tracks` message: each one once, only
  when it is in your sight.
- Assets: four CC0 recordings, listed in `scripts/warfare-sound/README.md`.

## Tests

- `sim/weather.spec.ts`: the deck, blending, fog, rain, lightning, footprints, the ledger.
- `sim/online.spec.ts`: footprints told once and only in sight.
- `e2e/play-warfare-weather.spec.ts`: each sky in the browser.

## Open questions

None.

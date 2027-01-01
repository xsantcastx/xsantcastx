# realms-unreal: Eclipse Realms' world and rules, as files for Unreal

The owner chose Unreal Engine 5.9 for the new look (2027-01-01). Nothing has been built in Unreal yet. This folder carries the
game over: `export-game.mjs` runs the browser game's own code and writes what it plays as JSON.

    CHROME=<path to Chromium> node scripts/realms-unreal/export-game.mjs <out folder>

The last export is in the project files, `realms-unreal/game/`.

| File | Holds |
| --- | --- |
| `lands/<id>.json` | every surface section: ground, blocked tiles, things, creatures, stations, roads and seams |
| `floors/<id>.json` | every hand-drawn floor: the same, plus where its exits lead |
| `creatures.json`, `elites.json`, `zones.json` | life, damage, speed, drops, special attacks; elite affixes; level bands |
| `skills.json` | every skill with its numbers, each class's set, names and lines in English and Spanish |
| `quests.json` | daily, weekly and epic quests, with names in both languages |

- Lengths named `x`, `y` and `tileCm` are centimetres, Unreal's unit: a tile is 80 cm. `origin` and `size` are in tiles. Numbers
  inside `def`, `creatures`, `elites` and `skills` are the game's own: **1 world pixel = 5 cm**, 16 to a tile.
- `+x` is east and `+y` is south.
- `ground` is runs of `[index into grounds, length, ...]`, row by row from `origin`. `blocked` is the same with 1 for shut.
- A thing's `key` is the name `src/app/play/realm3d/buildings.ts` and `scatter.ts` know it by: `tree:oak:3` is an oak, look 3.

Not here yet: items (the interface thread), story missions, loot tables, sounds, and the rules that live in code (how a blow,
an aura or a boss phase works), which have to be written again in Unreal.

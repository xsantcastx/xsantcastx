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

## Models

`models.mjs` writes the 69 models the 3D view uses as plain glTF with PNG pictures (the site's use meshopt and WebP, which Epic's
list of glTF extensions does not name). How to run it is at its top; the last set is in `realms-unreal/models/`.

- `characters/`: the hero's body, a townsman (his `idle` and `walk` are the at-ease ones), four kinds of dead, three beasts,
  each with its clips.
- `worn/`: clothes, armour, hair and beards, skinned to the same 24 bones as the body.
- `props/`: trees, rocks, plants, barrels, the sword and shield. `surfaces-*.png`: the building materials, in `STUFF`'s order
  (`realm3d/mason.ts`).
- Who wears what, and which body plays which creature, is in `realm3d/people.ts` (`HERO`, `FOLK`, `MOBS`).

Houses, walls and the fountain are built by code (`realm3d/buildings.ts`), so they are not here.

Items, pictures, texts and windows are in `ui/`.

Not here yet: story missions, loot tables, sounds, and the rules that live in code (how a blow,
an aura or a boss phase works), which have to be written again in Unreal.

# realms-unreal: Eclipse Realms' world and rules, as files for Unreal

The owner chose Unreal Engine 5.9 for the new look (2027-01-01). This folder carries the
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
| `scenes/<id>.json` | what the 3D view stands up in each land and floor: `sets` of a `mesh`, its `tint`, and every place it has |
| `built/B_*.glb` | the 146 houses, stalls, walls and other things the view builds by code |

- A place in `scenes/` is `[x, y, z, yaw, scale, height scale]`, in Unreal's own axes: cm, z up, degrees. A `mesh` that starts
  with `B_` is in `built/`; any other is in `models/props/`.
- Each built model has a material slot for each stuff it is made of (`slate`, `timber` ...; `plaster_lit` glows). Its vertex
  colours are the shade and dye, to multiply the picture by.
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

## Surfaces and ground

`python3 scripts/realms-unreal/surfaces.py <export folder> <out folder>` fetches the CC0 scans at 2k: `surfaces/wall_<stuff>_*.jpg`
for the material slots above, the rest for the ground. `ground/<id>_a.png` and `_b.png` say, a pixel a tile, which ground lies where.

Checked by standing the first town up again from these files alone, in Three.js.

## Standing it up in Unreal

`lay_out.py` builds Ember Isle's town square in an Unreal 5.9 project, without opening the editor's window, and takes a picture.
How to run it is at its top. `prep` runs outside Unreal (Pillow, numpy) and writes `ue/` into the data folder; `import`,
`materials`, `place` and `shoot` run inside. `import` takes again only the models whose files changed.

- The project needs the Python Editor Script and Editor Scripting Utilities plugins. It is not in this repository.
- Light, exposure and lens are at `MOON`, `WARM`, `EXPOSURE` and `LENS`; each lamp's strength is in `place`.
- Dyes go past 1, which Unreal cuts off in vertex colours, so `prep` moves them to the spare UV sets 1 and 2.
- The level is a still picture of the place: no people, no collision, nothing to play yet.

![Ember Isle in Unreal, the first picture](shots/ember-isle-01.jpg)

Items, pictures, texts and windows are in `ui/`.

Not here yet: story missions, loot tables, sounds, and the rules that live in code (how a blow,
an aura or a boss phase works), which have to be written again in Unreal.

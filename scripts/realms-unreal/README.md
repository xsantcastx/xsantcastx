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

## Finer people

`people.py` makes the dead and the townsfolk for Unreal: MakeHuman's CC0 body and skin photographs, sculpted, dressed in draped
cloth and baked to two sets of 2k pictures. `figures/<who>.glb`: `bone_walker` (the browser's `walker`), `ash_ghoul`, `bone_priest`, `keeper`, `hooded`, `woman`.
`skin(char=1)` burns a body, `crumple()` turns a hood from a helmet into cloth.
`gravewarden` is the hero: made with `--size 4096 --worn 75000`, 109,000 triangles, clothes at 4k and skin at 2k; `tuck()` and `lift()` keep mail
under plate and the cape over both. His chain mail picture is ours (drawn ring by ring); the steel is made of noise alone.
Same bones and clip names as the browser's people. About 76,000 triangles each, metres, feet at the origin.

- `people()` brings them in with four lighter versions each, half the triangles every time. Their colours stay as baked; the skin is only a little less wet
  (`SpecularFactor` .45, `RoughnessFactor` 1.2) and the eyes of the dead dimmer (`EmissiveStrength` .06).
- `town()` says who wears which body, how tall, and the `dye` on the cloth. Each body is there twice. Keepers stand before their counters, as the awning
  hides whoever is behind. Near the hero they talk with their hands.
- The dead have five ways to fall. `die_drop` ends with the legs in the air and `die_front` a hand above the ground, so the game lets them settle;
  who falls forward is knocked back; `die_blown` needs four metres of open ground behind. `-RealmsFall=die_spin` asks for one.

## Surfaces and ground

`python3 scripts/realms-unreal/surfaces.py <export folder> <out folder>` fetches the CC0 scans at 2k: `surfaces/wall_<stuff>_*.jpg`
for the material slots above, the rest for the ground. `ground/<id>_a.png` and `_b.png` say, a pixel a tile, which ground lies where.

Checked by standing the first town up again from these files alone, in Three.js.

## Standing it up in Unreal

`lay_out.py` builds Ember Isle's town square in an Unreal 5.9 project, without opening the editor's window. How to run it is at
its top. `prep` runs outside Unreal (Pillow, numpy) and writes `ue/` into the data folder; `import`, `materials` and `place`
run inside. `import` takes again only the models whose files changed.

`detail.py` runs in Blender, without its window, before `import`. `built` carves the walls, beams, roofs and cloth out of the
building scans' own height pictures, into `ue/fine/`: 40,000 to 2.1 million triangles a model, which Nanite thins out as it draws.
`scans` gets the CC0 Poly Haven props ready (barrels, crates, rocks, jugs, nettles).

- The project needs the Python Editor Script and Editor Scripting Utilities plugins. It is not in this repository.
- Take pictures with `photo`, inside the running game (`-game -RenderOffScreen`, `py lay_out.py`). `shoot`, in a commandlet,
  never streams Nanite's fine triangles in, so it shows only the crude stand-ins.
- At 3840x2160 with texture streaming off, `photo` takes 15 GB. Keep it smaller on a 16 GB machine.
- `play` turns the running game to the setting for playing: no bounced light, shadows from the moon, the hearth and three
  lamps, drawn at 58% and built up again. Its parts can be measured one at a time. On an M5 MacBook with 16 GB, plugged in, at
  1920x1080 over three minutes: 64.5 frames a second on average, 54.8 for the slowest hundredth (2027-01-01, before the people).
- Cloud and bare boughs pass between moon and ground in `M_Clouds`, a light function. Where cobbles are broken out is drawn in `prep`.
- Light, exposure and lens are at `MOON`, `WARM`, `EXPOSURE` and `LENS`; each lamp's strength is in `place`.
- Dyes go past 1, which Unreal cuts off in vertex colours, so `prep` moves them to the spare UV sets 1 and 2.
- The models have no collision. `lay_out.py town <data> <project>/Content/Realms/town.json` writes plain boxes for what is solid
  (houses, water, fences, trunks; low steps for the bridge), and who lives there with the browser game's numbers.

`bodies.py` runs in Blender and joins each person, the clothes and the clips into one skinned body in `ue/people/`; the step
`people` takes them into the project.

![Ember Isle in Unreal, fourth pass](shots/ember-isle-04.jpg)

## The far bank

Beyond the river the dead walk, so that is where a player looks longest. `BANK` in `lay_out.py` lists every group by place: a
chapel's corner with its arch down and a dying fire in it, two small graveyards, rotten fences, a wrecked cart, bones, logs,
toadstools. Tall things stand west of the path or well east of it, where they cannot hide a fight. `field` says how bare,
leaf-strewn and wet each spot of ground is; the ground's pictures, the grass and the flowers all ask it, so they agree.

| What | From |
| --- | --- |
| Ruined walls, pillars, fence, signpost, bones, cart | our own models, exported from the browser game, carved by `detail.py` |
| Gravestones and mounds, arch, crosses, rotten fence, skull, ribs, toadstools, flowers, embers, ivy; the cart's lost wheel and sacks | our own, modelled by `wild.py` |
| Logs, twigs, grass, trees | the browser game's props, as before |
| `tree_stump_01`, `root_cluster_01`, `rock_moss_set_02`, `namaqualand_stones_01`, `nettle_plant`, `weed_plant_02` | Poly Haven, CC0 |

Order: `wild.py` (all but ivy), `prep`, `detail.py built B_arch B_ruin_0 ...`, `wild.py <data> ivy` (it climbs the carved stone), then
`import`, `place`, and `town` for what is solid. Anything that lies or leans is solid by half metres, so one can walk under the arch.

Puddles are wet earth first (`field`'s third number): the ground darkens over half a metre, and water stands only where its relief is
lowest. Blood on the ground is two flat decals, a pool and a spatter, that fade in twenty seconds.

`M_Mist` is one drifting sheet over the river and the hollows. `PEOPLE` is a soft light that falls on people alone, from the
eye's side. With all of it, over three minutes at the far bank on the same MacBook (1920x1080, drawn at half size, held to 60):
60.0 frames a second on average, 57.5 for the slowest hundredth (2027-01-01).

![Further along the path](shots/play-7-further-on.jpg)

## Playing it

Double-click `play.command`, put beside the project folder (on the owner's Mac it is called `Play Eclipse Realms`). Left click walks
and attacks, the wheel zooms, M mutes, Esc closes.

The game's own code is C++ in the project's `Source/EclipseRealms/Realms/`: `RealmsGame` (who is in town, camera, clicks, health bars,
falling and waking, the play setting), `RealmsBody` (anyone who walks, fights and falls), `RealmsAnim` (one clip fading into the next),
`RealmsBlood` (drops, sparks, stains) and `RealmsVeil` (houses in front of the hero wear thin). The module also needs `Json`,
`JsonUtilities`, `SlateCore` and the folder on its include path. Start the level with `?game=/Script/EclipseRealms.RealmsGame`.

- `-RealmsProof -RealmsShots=<folder>` plays by itself. Its hand sends the window the same move, press, wheel and key events that Slate
  gets from a mouse, so the pointer, the camera and the clicks are all tried: over the bridge, one of the dead fought to the end, a fall to
  the next, waking at the hearth, and Esc. It writes `REALMS` lines to the log and takes the five `play-*` pictures. With
  `-RenderOffScreen` no window appears.
- `-RealmsX= -RealmsY=` start somewhere else, `-RealmsNear=3` brings the camera closer, `-RealmsFree` lifts the limit of 60 frames.
- The dead have the Bone Walker's life, blow, pace and sight from `creatures.json`. The hero's life (160) and blow (28 to 36) stand
  for middling gear in `keeper-combat.ts`; they are set in `town()`.
- The hero carries two lights. One hangs over him and falls on the ground and the houses only (lighting channel 2): on people it burnt their heads
  and left the side we see in their own grainy shadow. The other falls on people only (channel 1), from the camera's side, without shadows.
  Everyone has a cold edge (`M_Rim`, an overlay); a foe under the pointer a warm outline, the hero behind a house a pale one (`M_Outline*`, the same body swollen, seen from within, and pushed back behind him so that folds of cloth do not draw lines).
- Right in front of the hero, trees and houses vanish altogether: keeping even an eighth of the leaves put dark pepper on him.
- The hair pictures are undyed grey; `people()` in `lay_out.py` dyes them, and only steel counts as metal. `bodies.py` weaves the townsfolk's clothes anew,
  since their pictures have army patterns.
- `RealmsSound` is what is heard, and from where: the ears are the hero's, as the camera hangs 51 m off. Steps follow the feet's own bones, woodier on
  the bridge; one of the dead at a time groans. `Levels` in it is the balance. M mutes. Sources: [SOUNDS.md](SOUNDS.md).
- `-NonRealtimeAudio -RealmsListen` in place of `-nosound` works the sound out without a speaker, logs each one by the audio clock, and keeps it all in
  `Saved/BouncedWavFiles/realms.wav`. In the proof his hits peak at about 0.7, blows on him 0.3, swings and steps 0.1 to 0.2.
- `-RealmsFaces -RealmsX=2015 -RealmsY=1395` takes close pictures (`people-close.jpg`). `-RealmsTry="r.Something=1|r.Other=2"` tries settings after our own.
- Strollers step aside for the hero and keep two metres from where he wakes.
- A house gets its cut-out materials (`MI_*_thin`) only while it stands between the camera and the hero: cut-outs cost more to draw.

Speed on a MacBook Air M5 (no fan), 1920x1080, with everyone in town: with the limit of 60 it held 60.0 frames a second for four minutes
on the far bank (slowest 1%: 57), and again for three with the finer people. Without the limit it fell from 85 to 71 as macOS's own heat reading went from 1 to 2
(`notifyutil -g com.apple.system.thermalpressurelevel`): the graphics chip slows by a fifth when warm.

![In the square](shots/play-1-town.jpg)
![In the fight](shots/play-3-fight.jpg)

Items, pictures, texts and windows are in `ui/`.

Not here yet: story missions, loot tables, sounds, and the rules that live in code (how a blow,
an aura or a boss phase works), which have to be written again in Unreal.

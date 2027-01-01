# The town's sounds: where each comes from

`sounds.py` turns these into WAV and `lay_out.py`'s `sounds` step brings them into Unreal. The recordings are the browser
game's own cuts (`src/assets/warfare/sounds`); who made what, and that each page says CC0, was checked there
(`scripts/warfare-sound/README.md`, `recordings.mjs`).

| Sound | By | Licence |
| --- | --- | --- |
| `step` | [rpg/footstep01.ogg](https://opengameart.org/content/50-rpg-sound-effects), [rpg/footstep03.ogg](https://opengameart.org/content/50-rpg-sound-effects), [rpg/footstep07.ogg](https://opengameart.org/content/50-rpg-sound-effects), [rpg/footstep08.ogg](https://opengameart.org/content/50-rpg-sound-effects) | CC0 |
| `splash` | [splashA.mp3](https://freesound.org/people/patchytherat/sounds/531566/) | CC0 |
| `swipe` | [Jofae](https://freesound.org/s/389590/), [Joao_Janz](https://freesound.org/s/485279/), [Nightflame](https://freesound.org/s/422513/) | CC0 |
| `hit_flesh` | [MaddieCooper](https://freesound.org/s/739184/), [puppetmaster685719](https://freesound.org/s/626405/), [qubodup](https://freesound.org/s/877026/), [qubodup](https://freesound.org/s/877025/) | CC0 |
| `hit_armour` | [metal/clink1_0.wav](https://opengameart.org/content/metal-impact-sounds), [metal/clink2.wav](https://opengameart.org/content/metal-impact-sounds), [metal/clink3.wav](https://opengameart.org/content/metal-impact-sounds) | CC0 |
| `hurt` | [Christopherderp](https://freesound.org/s/342229/), [Christopherderp](https://freesound.org/s/342230/), [Christopherderp](https://freesound.org/s/342231/) | CC0 |
| `dying` | [Artmasterrich](https://freesound.org/s/345456/) | CC0 |
| `groan` | [moans.ogg](https://opengameart.org/content/zombie-moans) | CC0 |
| `zombie_die` | [moans.ogg](https://opengameart.org/content/zombie-moans), [ghoul.ogg](https://opengameart.org/content/hungry-ghoul), [zombies/zombie-17.wav](https://opengameart.org/content/zombies-sound-pack) | CC0 |
| `crow` | [qubodup](https://freesound.org/s/813115/), [Jofae](https://freesound.org/s/361470/) | CC0 |
| `fire` | [midimagician](https://freesound.org/s/249418/) | CC0 |
| `bed_night` | [mistersherlock](https://freesound.org/s/159509/) | CC0 |
| `bed_haven` | [midimagician](https://freesound.org/s/249418/), [ElevatorFan2020](https://freesound.org/s/876887/) | CC0 |
| `death` | made by code, `scripts/warfare-sound/sounds.mjs` | ours |
| `step_wood` | made by code from `step`, `sounds.py` | ours |

In `sounds/` (both pages say CC0, read 2027-01-01). `sounds.py` starts each swing just before its loudest moment, and lays pieces of
the two seconds of water over each other at many pitches, since a loop that short would tick:

| File | By | Licence |
| --- | --- | --- |
| `water_flowing` | rubberduck, [30 CC0 SFX loops](https://opengameart.org/content/30-cc0-sfx-loops) | CC0 |
| `sword_swing_1` to `10`, `sword_clash_1` to `10` | StarNinjas, [20 Sword Sound Effects](https://opengameart.org/content/20-sword-sound-effects-attacks-and-clashes) | CC0 |

`splash` is in the project but nothing plays it yet: nobody can walk into the water.

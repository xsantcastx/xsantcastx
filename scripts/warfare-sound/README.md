# Warfare sounds

Every sound in `/play/warfare` is either made from code, the way the Forge makes the models (a recipe in, files
out), or cut from a CC0 recording listed below. Nothing is bought, so everything is ours to ship.

```bash
node scripts/warfare-sound/build.mjs              # render all of them (needs ffmpeg, about 10 s)
node scripts/warfare-sound/build.mjs groan bite   # just these
node scripts/warfare-sound/build.mjs --check      # recipes, files, client table and size agree (studio gate `sounds`)
```

- `sounds.mjs`: the recipes. Struck parts, friction noise, formant voices.
- `dsp.mjs`: noise, filters, envelopes, mixing.
- `src/app/warfare/client/sound-bank.ts`: how loud each sound is, how far it carries, how many takes.
- `src/app/warfare/client/sound.ts`: when each one plays, and where it is heard from.

**New sound:** a recipe in `RECIPES`, a line in `SOUNDS` with the same name and takes, build, then play it from
`event` (something happened) or `update` (something is going on).

## Recordings

The guns, the dead, reloads, steps, doors, glass and loot are CC0 recordings, because a real one beats a made one.
Their recipe in `RECIPES` is `[takes, null]`, so `build.mjs` never renders over them. `recordings.mjs` says which part
of which file each take is, and `node scripts/warfare-sound/cut.mjs <download folder> [names]` cuts and levels them.
Only CC0, checked on the source page:

| Source | By | Used for |
| --- | --- | --- |
| [The Free Firearm Sound Library](https://opengameart.org/content/the-free-firearm-sound-library) | Still North Media | every unsuppressed shot |
| [Zombie moans](https://opengameart.org/content/zombie-moans) | darsycho | `groan`, `zombie_die` |
| [Hungry ghoul](https://opengameart.org/content/hungry-ghoul) | see page | `screech`, `gurgle`, `zombie_die` |
| [Zombies sound pack](https://opengameart.org/content/zombies-sound-pack) | see page | `hunt`, `zombie_die` |
| [Gun reload sounds](https://opengameart.org/content/gun-reload-sounds) | see page | `mag_out`, `mag_in`, `bolt` |
| [50 RPG sound effects](https://opengameart.org/content/50-rpg-sound-effects) | Kenney | `step`, `door_open`, `door_close`, loot |
| [100 CC0 SFX](https://opengameart.org/content/100-cc0-sfx), [100 CC0 SFX 2](https://opengameart.org/content/100-cc0-sfx-2) | see pages | `door_bang`, `glass` |
| [75 breaking, falling, hit sfx](https://opengameart.org/content/75-cc0-breaking-falling-hit-sfx) | see page | `hit_mark` |
| [Metal impact sounds](https://opengameart.org/content/metal-impact-sounds) | Hazmat Harry | `hit_armour`, `armour_break` |
| [4 metal dings](https://opengameart.org/content/4-metal-dingsrings) | StarNinjas | `find_rare`, `find_epic` |
| [Bi-plane flyby](https://freesound.org/people/itinerantmonk108/sounds/648720/) | itinerantmonk108 | `plane` |
| [Wooden crate impact](https://freesound.org/people/DeltaCode/sounds/667655/), break [1](https://freesound.org/people/DeltaCode/sounds/667653/) and [2](https://freesound.org/people/DeltaCode/sounds/667652/) | DeltaCode | `crate_land`, `crate_open` |
| [Road flare](https://freesound.org/people/frankelmedico/sounds/348766/) | frankelmedico | `flare` |
| [Rain in the city](https://freesound.org/people/animationIsaac/sounds/162190/) | animationIsaac | `bed_rain` |
| Thunder: [loud](https://freesound.org/people/Pingel/sounds/2689/), [clap](https://freesound.org/people/jzielke011/sounds/338088/), [distant](https://freesound.org/people/mikala_oidua/sounds/347562/) | Pingel, jzielke011, mikala_oidua | `thunder` |
| [Puddle footsteps](https://freesound.org/people/patchytherat/sounds/531566/) | patchytherat | `splash` |

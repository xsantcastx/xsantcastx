# Warfare sounds

Every sound in `/play/warfare` is either made from code, the way the Forge makes the models (a recipe in, files
out), or cut from a CC0 recording listed below. Nothing is bought, so everything is ours to ship.

```bash
node scripts/warfare-sound/build.mjs              # render all of them (needs ffmpeg, about 10 s)
node scripts/warfare-sound/build.mjs groan bite   # just these
node scripts/warfare-sound/build.mjs --check      # recipes, files, client table and size agree (studio gate `sounds`)
```

- `recordings.mjs`: which part of which recording each take is, and who made it. `cut.mjs` cuts and levels them.
- `sounds.mjs`: every sound's takes, and the recipes of the few that are still made from code.
- `dsp.mjs`: noise, filters, envelopes, mixing.
- `src/app/warfare/client/sound-bank.ts`: how loud each sound is, how far it carries, how many takes, and `later`.
- `src/app/warfare/client/sound.ts`: when each one plays, and where it is heard from (the machines: `machine-sound.ts`,
  Haven's gates: `gate-sound.ts`, your base: `frontier/client/sfx.ts`).
- `src/app/warfare/client/speakers.ts`: the one audio context, volume, mute and files every place shares, and the sound of a trip.

**New sound:** a line in `RECIPES` (`[takes, null]` for a recording, with its cut in `CUTS`), a line in `SOUNDS` with the
same name and takes, cut or build, then play it from `event` (something happened) or `update` (something is going on).
Most visits never hear it? Give it a `later` group: it is fetched the first time it is wanted and still plays if it lands
within a second and a half. `--check` fails on a sound nothing plays.

## Recordings

A real sound beats a made one, so nearly everything is a CC0 recording. `node scripts/warfare-sound/cut.mjs <download
folder> [names]` cuts them; put Freesound's previews in `<download folder>/fs/<id>.mp3`. Freesound credits are in
`recordings.mjs` (`FREESOUND`, each page is `https://freesound.org/s/<id>/`); the packs and older ones are here.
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
| Freesound: anvil [1](https://freesound.org/s/270588/), [2](https://freesound.org/s/270589/), [hot metal in water](https://freesound.org/s/436470/) | michorvath, rabban625 | `forged` |
| [Torch catching](https://freesound.org/s/386385/), [deep church bell](https://freesound.org/s/530914/) | ldezem, ZoshP | `lantern`, `laid` (the bell) |
| [Flame](https://freesound.org/s/475879/), [exhale](https://freesound.org/s/414693/), [whisper](https://freesound.org/s/837459/) | EpicSoundEffects, Mafon2, Wavewire | `laid`, `soul` |
| [Coffee can](https://freesound.org/s/178183/), [file cabinet](https://freesound.org/s/452620/), [vending machine](https://freesound.org/s/250194/), [creaking sign](https://freesound.org/s/759692/) | lmr9, kyles, Emma7073, Fenfright | `drummer`, `knock`, `gave`, `hint` |

`march`, the tin drummers' tune, is nobody's recording: it was written for this game and is played by code (`sounds.mjs`).

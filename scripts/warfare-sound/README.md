# Warfare sounds

Every sound in `/play/warfare` is made from code, the way the Forge makes the models: a recipe in, files out.
Nothing is bought or downloaded, so everything is ours to ship.

```bash
node scripts/warfare-sound/build.mjs              # render all of them (needs ffmpeg, about 10 s)
node scripts/warfare-sound/build.mjs groan bite   # just these
node scripts/warfare-sound/build.mjs --check      # recipes, files, client table and size agree (studio gate `sounds`)
```

- `sounds.mjs`: the recipes. A gun is a crack, a muzzle blast, a chest thump and an echo off the street; the
  dead are a torn voice through moving formants; doors, magazines and glass are struck parts plus friction.
- `dsp.mjs`: noise, filters, envelopes, mixing.
- `src/app/warfare/client/sound-bank.ts`: how loud each sound is, how far it carries, how many takes.
- `src/app/warfare/client/sound.ts`: when each one plays, and where it is heard from.

**New sound:** a recipe in `RECIPES`, a line in `SOUNDS` with the same name and takes, build, then play it from
`event` (something happened) or `update` (something is going on).

**Swapping in a recording:** it must be CC0 (note the source and licence here). Save it as `<name>-<take>.mp3`,
mono, over the made one; the game does not change. A full rebuild would overwrite it, so from then on build by name.

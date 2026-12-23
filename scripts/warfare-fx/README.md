# Warfare effects atlases

`build.py <downloads> [out]` packs the pictures the combat effects are made of (`src/app/warfare/client/fx/`).
All sources are CC0 1.0; nothing bought. Unpack each into its folder under `<downloads>`:

| Folder / file | Source | Used for |
|---|---|---|
| `kenney/` | Kenney, Particle Pack: opengameart.org/content/particle-pack-80-sprites | muzzle flashes, smoke, sparks, dirt, rings, flames |
| `explosions/` | "More explosions": opengameart.org/content/more-explosions (`exports_0.zip`) | the explosion film |

- `particles.webp` 2048x1024: left half an 8x8 explosion film (128 px frames, colour and alpha), right half 4x4
  sprites of 256 px (white, the shape in alpha; the game colours them). The cell order is `SPRITES` in `build.py`
  and `Cell` in `client/fx/particles.ts`: change both.
- `gore.webp` + `gore_n.webp` 1024x512: 4x2 ground decals (pools, spatter that flies along +x, drag, scorch, crater)
  and their normals, so blood is wet and catches the torch. Made by the script, from noise.

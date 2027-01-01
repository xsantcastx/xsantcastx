# Eclipse Realms window art

Python scripts that make the carved-stone UI art in `src/assets/realms/`. Sources are CC0 or the game's own paintings
(see `src/assets/realms/CREDITS.md`); the finished files are committed, so nothing here runs in a build. They need
`numpy`, `Pillow` and, for `render_model.py`, Blender's `bpy`.

| Script | Makes |
|---|---|
| `relief.py <textures> src/assets/realms/ui` | the stone frame, slate, bar, orbs, buttons and arrows |
| `item_paintings.py <work dir>` | painted items for things that only had a pixel icon |
| `emblems.py <textures> <icons.json>` | spell tiles and the gold menu glyphs |
| `render_model.py`, `figures.py <statue.png> <bull.png>` | the two statues beside the orbs |
| `portraits.py <class>=<left edge> ...` | each class's portrait, cut from the game's own painting |

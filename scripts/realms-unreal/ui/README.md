# Eclipse Realms' interface, for Unreal Engine

Takes the browser game's windows apart into files an Unreal project can import. Nothing is redrawn or retyped: the
scripts ask the game itself, so run them again after a change. The finished set lives in the project's shared files,
`realms-unreal/ui/`, and is not committed.

```bash
OUT=<out dir>
node scripts/realms-unreal/ui/export.mjs $OUT                                             # text/, items.json
RES=700 python scripts/realms-ui/render_items.py <poly haven dir> <render dir>            # slow: about 10 min on 4 cores
RES=700 python scripts/realms-ui/render_model.py <model> <turn> <render dir>/it_<model>_<turn>.png
        # Lantern_01 0 · picke_dirty_01 0 · wooden_axe_02 90 · wooden_axe_03 90
python scripts/realms-unreal/ui/pictures.py $OUT <render dir> <textures> <icons.json>     # every PNG, frames.json, fonts/
npm run build && node scripts/serve-preview.js dist/xsantcastx/browser 4188 &
BASE=http://localhost:4188 node scripts/realms-unreal/ui/layouts.cjs $OUT                 # layouts/, style.json
```

Then, with the "Python Editor Script Plugin" on in the project, load it all into Unreal (`first` tries one of each):

```bash
UnrealEditor-Cmd EclipseRealms.uproject -run=pythonscript -script="<path>/import_ui.py <the folder> first" -unattended
```

`import_ui.py` reads everything back and writes what did not match to `import-report.json` in the folder. Run in
Unreal 5.9 on 2027-01-01: every text table went in without a mismatch, and one item, one frame and one font.

| In the folder | What it is | In Unreal |
|---|---|---|
| `items/<item id>.png` | item pictures with transparency: 512 px for what Blender renders, 256 px for the older paintings (their largest file here) | Texture, group UI, with mipmaps (the frames go without); the file name is the id in `items.json` |
| `frames/`, `frames.json` | the stone frame, slate, slot, buttons, orbs; how to cut and how thick to draw each | Slate brush, Draw As Box (or Border), Margin = `margin`; `import_ui.py` makes a Slate Brush Asset of each |
| `spells/`, `glyphs/`, `portraits/` | 256 px spell tiles by skill id, 128 px gold menu glyphs, 512 px class portraits | Texture, group UI |
| `fonts/` | Cinzel (titles, buttons, names) and Alegreya (every other line), one file per weight, Western letters only | Font Face; both are under the Open Font License, text beside them |
| `text/<table>.csv` | one String Table each: `Key`, `SourceString` (English), `es` | Import from CSV; `es` arrives as a metadata column. Showing Spanish from it is still to be built |
| `items.json` | every item: name and lore keys, picture, grid size, slot, rarity, stats, found in, uses | the source for a Data Table |
| `layouts/<screen>.json` | each window measured at 1920x1080, with a picture of what was measured | `anchor`, `alignment`, `offset` and `size` are a Canvas Panel slot's own four values |
| `style.json` | the palette as sRGB hex | read with "sRGB" on |

Good to know:

- A slot in a text is `{name}`, as `FText::Format` wants (the browser game writes `{{name}}`).
- Item, place and creature names are English in both languages (the owner's rule). Item lore, `foundIn` and `uses` have
  no Spanish yet, so `es` repeats the English there.
- An item covers one cell. `rarity` is null for things the game does not rank (logs, fish, potions); they wear the
  `loot-material` colour.
- `play.map.title` is in two tables with different words (`hud`, `delve`): keep the tables apart.
- Left out: Warfare, the website's front page, the install and cookie notices.

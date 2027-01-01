"""import_ui.py: puts the interface pack (export.mjs, pictures.py) into an Unreal project. Runs inside Unreal's own Python.

    UnrealEditor-Cmd <EclipseRealms.uproject> -run=pythonscript -script="<this file> <pack folder> [first]" -unattended

Needs the "Python Editor Script Plugin" on in the project. `first` loads one text table, one frame, one item and one
font and stops: run that before the whole pack. Safe to run again: what exists is loaded anew in place.

    /Game/Realms/UI/Items|Spells|Glyphs|Portraits/<id>     textures; the asset's name is the id
    /Game/Realms/UI/Frames/<name>, Brushes/B_<name>        the picture, and a Slate Brush Asset cut and sized from frames.json
    /Game/Realms/UI/Fonts/<Family-weight>(_Font)           font face and font
    /Game/Realms/Text/ST_<table>                           String Table; the Spanish is each line's `es` metadata

Everything is read back from the saved assets. What did not match is logged as an error and written, with the counts, to
<pack folder>/import-report.json.
"""
import csv, io, json, os, sys
import unreal

UI, TEXT = '/Game/Realms/UI', '/Game/Realms/Text'
TOOLS, ASSETS = unreal.AssetToolsHelpers.get_asset_tools(), unreal.EditorAssetLibrary
TABLES = unreal.StringTableLibrary
MIPS = unreal.TextureMipGenSettings
SMOOTH, EXACT = unreal.TextureCompressionSettings.TC_BC7, unreal.TextureCompressionSettings.TC_EDITOR_ICON
# pack folder -> (Unreal folder, compression). Thin gold lines and sizes that are not a multiple of 4 stay uncompressed.
# Square power-of-two pictures (all but the frames) get smaller copies: a 512 px sword drawn 45 px wide shimmers without.
PICTURES = {'items': ('Items', SMOOTH), 'spells': ('Spells', SMOOTH), 'portraits': ('Portraits', SMOOTH), 'glyphs': ('Glyphs', EXACT), 'frames': ('Frames', EXACT)}
FIRST = {'text': ['quests'], 'frames': ['frame'], 'items': ['cinder-ore'], 'fonts': ['Cinzel-700']}
problems, counts = [], {}


def wrong(what):
    problems.append(what); unreal.log_error(f'[realms ui] {what}')


def check(ok, what):
    if not ok: wrong(what)
    return ok


def bring(files, folder, factory):
    """Import files into one folder, without dialogs. Returns {file stem: asset}."""
    tasks = []
    for f in files:
        t = unreal.AssetImportTask()
        for k, v in {'filename': f, 'destination_path': folder, 'automated': True, 'replace_existing': True, 'save': False, 'factory': factory()}.items():
            t.set_editor_property(k, v)
        tasks.append(t)
    TOOLS.import_asset_tasks(tasks)
    found = {}
    for f in files:
        stem = os.path.splitext(os.path.basename(f))[0]
        a = ASSETS.load_asset(f'{folder}/{stem}') if ASSETS.does_asset_exist(f'{folder}/{stem}') else None
        if check(a, f'{folder}/{stem} was not made'): found[stem] = a
    return found


def made(name, folder, kind, factory):
    path = f'{folder}/{name}'
    return ASSETS.load_asset(path) if ASSETS.does_asset_exist(path) else TOOLS.create_asset(name, folder, kind, factory)


def save(asset):
    check(ASSETS.save_loaded_asset(asset, only_if_is_dirty=False), f'{asset.get_path_name()} was not saved')


def png_size(path):
    with open(path, 'rb') as f: head = f.read(24)
    return int.from_bytes(head[16:20], 'big'), int.from_bytes(head[20:24], 'big')


def listed(pack, kind, ending, only):
    """The files of one pack folder to load. A folder that is missing is reported and skips only itself."""
    if only is not None and kind not in only: return []
    if not check(os.path.isdir(f'{pack}/{kind}'), f'the pack has no {kind} folder'): return []
    return [f'{pack}/{kind}/{f}' for f in sorted(os.listdir(f'{pack}/{kind}')) if f.endswith(ending) and (only is None or f[:-len(ending)] in only[kind])]


def pictures(pack, only):
    for kind, (folder, squeeze) in PICTURES.items():
        d, files = f'{pack}/{kind}', listed(pack, kind, '.png', only)
        if not files: continue
        found = bring(files, f'{UI}/{folder}', unreal.TextureFactory)
        for stem, t in found.items():
            for k, v in {'compression_settings': squeeze, 'lod_group': unreal.TextureGroup.TEXTUREGROUP_UI, 'mip_gen_settings': MIPS.TMGS_NO_MIPMAPS if kind == 'frames' else MIPS.TMGS_SIMPLE_AVERAGE, 'filter': unreal.TextureFilter.TF_TRILINEAR, 'never_stream': True, 'srgb': True}.items():
                t.set_editor_property(k, v)
            save(t)
            size, want = (t.blueprint_get_size_x(), t.blueprint_get_size_y()), png_size(f'{d}/{stem}.png')
            check(size == want, f'{kind}/{stem} is {size}, the file is {want}')
        counts[kind] = len(found)


def brushes(pack, only):
    with open(f'{pack}/frames.json', encoding='utf-8') as f: frames = json.load(f)['pictures']
    done = 0
    for name, p in frames.items():
        if only is not None and name not in only['frames']: continue
        picture = ASSETS.load_asset(f'{UI}/Frames/{name}')
        if not check(picture, f'no picture for the brush {name}'): continue
        a = made(f'B_{name}', f'{UI}/Brushes', unreal.SlateBrushAsset, unreal.SlateBrushAssetFactory())
        if not check(a, f'the brush {name} was not made'): continue
        # Slate draws an edge `margin x image size` thick, so the image size is what sets it to frames.json's `drawn`.
        w, h = p['size']; scale = p['drawn'] / p['slice'][0] if 'slice' in p else .5
        if 'tile' in p: w, h, scale = *p['tile'], 1
        size = unreal.DeprecateSlateVector2D(); size.set_editor_property('x', w * scale); size.set_editor_property('y', h * scale)
        m = unreal.Margin()
        for side, v in zip(('left', 'top', 'right', 'bottom'), p.get('margin', (0, 0, 0, 0))): m.set_editor_property(side, v)
        draw, tile = unreal.SlateBrushDrawType, unreal.SlateBrushTileType
        b = a.get_editor_property('brush')
        for k, v in {'resource_object': picture, 'image_size': size, 'margin': m, 'tiling': tile.BOTH if 'tile' in p else tile.NO_TILE,
                     'draw_as': draw.IMAGE if 'slice' not in p else draw.BOX if p['centre'] else draw.BORDER}.items():
            b.set_editor_property(k, v)
        a.set_editor_property('brush', b); save(a)
        back = a.get_editor_property('brush')
        check(back.get_editor_property('resource_object') == picture and abs(back.get_editor_property('margin').get_editor_property('left') - p.get('margin', [0])[0]) < .001, f'the brush {name} did not keep its settings')
        done += 1
    counts['brushes'] = done


def fonts(pack, only):
    def factory():
        f = unreal.FontFileImportFactory(); f.set_editor_property('batch_create_font_asset', unreal.BatchCreateFontAsset.CREATE_IF_NO_FONT_EXISTS); return f
    files = listed(pack, 'fonts', '.ttf', only)
    if not files: return
    found = bring(files, f'{UI}/Fonts', factory)
    for a in found.values(): save(a)
    for path in ASSETS.list_assets(f'{UI}/Fonts'):
        a = ASSETS.load_asset(path)
        if isinstance(a, unreal.Font): save(a); counts['fonts'] = counts.get('fonts', 0) + 1
    counts['font faces'] = len(found)
    check(counts.get('fonts', 0) >= len(found), 'some font faces have no Font beside them')


def plain(s):
    """What a cell of our CSV says once Unreal has read it."""
    return s.replace('\\\\', '\0').replace('\\n', '\n').replace('\0', '\\')


def text(pack, only):
    lines = tables = 0
    for path in listed(pack, 'text', '.csv', only):
        name = os.path.basename(path)[:-4]
        a = made(f'ST_{name}', TEXT, unreal.StringTable, unreal.StringTableFactory())
        if not check(a, f'the table {name} was not made'): continue
        tid = TABLES.get_table_id(a)
        with open(path, encoding='utf-8', newline='') as f: words = f.read()
        if not check(TABLES.import_table_from_csv_string(tid, words), f'the table {name} was not read'): continue
        save(a)
        rows = list(csv.DictReader(io.StringIO(words, newline='')))
        have = {str(k) for k in TABLES.get_keys_from_string_table(tid)}
        check(have == {r['Key'] for r in rows}, f'the table {name} has {len(have)} lines, the file {len(rows)}')
        bad = [r['Key'] for r in rows if TABLES.get_table_entry_source_string(tid, r['Key']) != plain(r['SourceString']) or TABLES.get_table_entry_meta_data(tid, r['Key'], 'es') != plain(r['es'])]
        check(not bad, f'the table {name}: {len(bad)} lines came out different, such as {bad[:3]}')
        tables += 1; lines += len(rows)
    counts['text tables'], counts['lines'] = tables, lines


def main(args):
    if not args or not os.path.isfile(f'{args[0]}/items.json'): raise SystemExit('usage: import_ui.py <pack folder> [first]')
    pack, only = os.path.abspath(os.path.expanduser(args[0])), FIRST if 'first' in args[1:] else None
    for step in (text, pictures, brushes, fonts):
        try: step(pack, only)
        except Exception as e:  # one step that Unreal refuses must not hide how the others went
            wrong(f'{step.__name__} stopped: {e!r}')
    with open(f'{pack}/import-report.json', 'w', encoding='utf-8') as f: json.dump({'first': only is not None, 'engine': unreal.SystemLibrary.get_engine_version(), 'made': counts, 'problems': problems}, f, indent=1)
    unreal.log(f'[realms ui] {counts}, {len(problems)} problems')


main(sys.argv[1:])

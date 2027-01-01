"""pictures.py: every window picture of Eclipse Realms as a PNG for Unreal, at the size its source allows.

    python pictures.py <out dir> <render dir> <texture dir> <icons.json>       (pip: numpy scipy pillow resvg_py fonttools brotli)

Run export.mjs on <out dir> first: its items.json says which pictures are needed. The other three are what
scripts/realms-ui/README.md's scripts take: render_items.py and render_model.py pictures (run those with RES=700), the
rock_wall_02 textures, and game-icons' icons.json. Those same scripts are run here, with their .webp files caught on
the way out and written as PNG under <out dir> instead, so nothing in src/ changes and both games share one recipe.
Also writes frames.json (the 9-slice margins) and fonts/ (the two lettering families as .ttf, one file per weight).
"""
import glob, json, os, runpy, sys
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(f'{HERE}/../../..')
MAKERS, ART = f'{ROOT}/scripts/realms-ui', f'{ROOT}/src/assets/realms'
OUT, RENDERS, TEX, ICONS = (os.path.abspath(p) for p in sys.argv[1:5])
FOLDER = {'items': 'items', 'ui': 'frames', 'portraits': 'portraits', 'emblems/skills': 'spells', 'emblems/ui': 'glyphs'}
# The colour of each class's portrait (portraits.py <class>=<hue>).
PORTRAITS = ['warlock=272', 'ashguard=14', 'lanternwright=42', 'thornstrider=100']
plain = Image.Image.save


def target(path):
    kind, name = os.path.relpath(path, ART).replace('\\', '/').rsplit('/', 1)
    return f'{OUT}/{FOLDER[kind]}/{name[:-5]}.png'


def png(im, to):
    os.makedirs(os.path.dirname(to), exist_ok=True); plain(im, to, optimize=True)


def make(script, *args, **env):
    """Run one of the game's own picture scripts at export size."""
    os.environ.update(env); sys.argv = [script, *args]
    Image.Image.save = lambda im, path, *a, **k: png(im, target(path))
    try: runpy.run_path(f'{MAKERS}/{script}', run_name='__main__')
    finally: Image.Image.save = plain


want = sys.argv[5:] or ['items', 'frames', 'emblems', 'portraits', 'fonts']
if 'items' in want:
    make('item_paintings.py', RENDERS, SIZE='512')
    have = {os.path.basename(f)[:-4] for f in glob.glob(f'{OUT}/items/*.png')}
    d = json.load(open(f'{OUT}/items.json'))
    for it in d['items'] + d['morePictures']:  # the rest are the game's paintings as they are, at the largest width kept
        if it['id'] in have: continue
        if it['source'].startswith('data:'): print('pixel drawing, no painting yet:', it['id']); continue
        stem = f"{ROOT}/src/{it['source'].rsplit('-', 1)[0]}"
        best = max(glob.glob(f'{glob.escape(stem)}-[0-9]*.webp'), key=lambda f: int(f.rsplit('-', 1)[1][:-5]), default=f"{ROOT}/src/{it['source']}")
        png(Image.open(best).convert('RGBA'), f"{OUT}/items/{it['id']}.png")
    png(Image.open(f'{ROOT}/src/assets/game/currencies/gold-256.webp').convert('RGBA'), f'{OUT}/items/gold.png')  # the coins beside every sum
if 'frames' in want:
    make('relief.py', TEX, f'{ART}/ui')
    for n in ('figure-life', 'figure-mana'): png(Image.open(f'{ART}/ui/{n}.webp').convert('RGBA'), f'{OUT}/frames/{n}.png')
    d = json.load(open(f'{HERE}/frames.json'))
    for n, p in d['pictures'].items():
        w, h = p['size'] = Image.open(f'{OUT}/frames/{n}.png').size
        if 'slice' in p: l, t, r, b = p['slice']; p['margin'] = [round(l / w, 4), round(t / h, 4), round(r / w, 4), round(b / h, 4)]
    json.dump(d, open(f'{OUT}/frames.json', 'w'), indent=1)
if 'fonts' in want:
    from fontTools.ttLib import TTFont
    from fontTools.varLib.instancer import instantiateVariableFont
    F = f'{ROOT}/src/assets/fonts'; os.makedirs(f'{OUT}/fonts', exist_ok=True)
    for name, weights in (('cinzel', (400, 600, 700, 900)), ('alegreya', (400, 500, 700, 800))):
        for w in weights:
            f = TTFont(f'{F}/{name}-latin-var.woff2'); f = instantiateVariableFont(f, {'wght': w}); f.flavor = None
            fam, sub = f'{name.title()} {w}', 'Regular'
            for i, v in ((1, fam), (2, sub), (4, fam), (6, f'{name.title()}-{w}'), (16, fam), (17, sub)): f['name'].setName(v, i, 3, 1, 0x409)
            f.save(f'{OUT}/fonts/{name.title()}-{w}.ttf')
        open(f'{OUT}/fonts/{name.upper()}-OFL.txt', 'w').write(open(f'{F}/{name.upper()}-OFL.txt').read())
if 'emblems' in want:
    make('emblems.py', TEX, ICONS, SCALE=str(8 / 3))  # 256 px spell tiles, 171 px glyphs
    for f in glob.glob(f'{OUT}/glyphs/*.png'):  # 128 px: a power of two, so that Unreal can make the smaller copies
        with Image.open(f) as im: im.resize((128, 128), Image.LANCZOS).save(f)
if 'portraits' in want: make('portraits.py', *PORTRAITS, SIZE='512')
for f in sorted({*FOLDER.values(), 'fonts'}): print(f, len(glob.glob(f'{OUT}/{f}/*.[pt][nt][gf]')))

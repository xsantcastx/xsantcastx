"""item_paintings.py: a painting for every item that had only a pixel icon.

    [SIZE=160] python item_paintings.py <render dir> [id ...]

Diablo II's own rule: many items share a base picture, and the rare ones are that picture recoloured. Each row
names an existing painting in src/assets/game (or a render of a CC0 Poly Haven model, `render:`), a hue, how
strongly to colour it, and a brightness. Output: src/assets/realms/items/<id>.webp (160 px) and the generated
list src/app/shared/art/item-paintings.generated.ts.
"""
import glob, os, sys
import numpy as np
from PIL import Image, ImageEnhance
from scipy import ndimage as nd

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../..'))
R, ONLY = sys.argv[1], sys.argv[2:]
SIZE = int(os.environ.get('SIZE', 160))  # the game's own files are 160; a bigger export (scripts/realms-unreal/ui) never stretches a small source
OUT = f'{ROOT}/src/assets/realms/items'
# Hues in degrees. None keeps the painting's own colours.
BONE, EMBER, TEAL, GREEN, GOLD, VIOLET, BLUE, RED, ASH = 42, 18, 178, 96, 44, 272, 212, 4, 220
RENDERS = {'Lantern_01_0', 'picke_dirty_01_0', 'wooden_axe_02_90', 'wooden_axe_03_90'}  # render_model.py's, recoloured below
ITEMS = {
    # uniques
    'unique-tinders-due': ('ember-vambraces', GOLD, .35, 1.0), 'unique-lantern-oath': ('crown-of-the-first-dawn', None, 0, 1.0),
    'unique-ashfall-wrap': ('cinderhide-coat', ASH, .55, .95), 'unique-copper-witness': ('phantom-toll', EMBER, .7, 1.1),
    'unique-cinderwake': ('basalt-edge-portrait', None, 0, 1.15), 'unique-stillglass-cowl': ('keepers-cowl', BLUE, .6, 1.25),
    'unique-thornroot-greaves': ('solstice-greaves', GREEN, .7, .8), 'unique-mourners-ledger': ('ember-primer-x', None, 0, 1),
    'unique-first-light-pendant': ('sunstone-dowser', None, 0, 1.1), 'unique-quiet-cuirass': ('starplate-cuirass', VIOLET, .6, .8),
    'unique-hollowmark': ('dawnrender', VIOLET, .75, .75), 'unique-crown-of-borrowed-noon': ('unique-nameless-crown', GOLD, .7, 1.25),
    'unique-lastwarden': ('abyssal-aegis', BLUE, .5, 1.3), 'unique-goldmouth': ('eclipse-edge', GOLD, .6, 1.2),
    'unique-crown-of-the-antlered-storm': ('unique-spore-crown', BLUE, .5, 1.1), 'unique-wall-that-kept-walking': ('rootwall-shield', EMBER, .55, .8),
    'unique-psalm-heard-through-water': ('astral-pendant', TEAL, .8, 1.2), 'unique-heartwood-of-the-verge': ('infernal-cuirass', GREEN, .8, .95),
    'unique-wardens-last-ember': ('astral-pendant', EMBER, .8, 1.2), 'unique-sextons-lost-cowl': ('voidweave-cowl', RED, .45, 1.5),
    'unique-hammer-first-watch': ('starfall-maul', EMBER, .6, 1.05), 'unique-ashbone-phylactery': ('inkwell-talisman', BONE, .6, 1.25),
    'unique-crown-banked-coal': ('unique-nameless-crown', RED, .75, 1.15), 'unique-mossbound-heart': ('starplate-cuirass', GREEN, .75, .9),
    'unique-splinterbow-rootcradle': ('meridian-longbow', 36, .85, .95), 'unique-seamstitch-grips': ('godforge-gauntlets', RED, .5, 1.0),
    'unique-tally-of-hands': ('godforge-gauntlets', BONE, .6, 1.1), 'unique-anvil-of-small-hours': ('forge', BLUE, .6, .8),
    'unique-verdant-accord': ('unique-archivists-codex', GREEN, .7, .95), 'unique-cartographers-regret': ('broken-astral-compass', None, 0, 1.05),
    'unique-long-account': ('unique-merchants-ledger', BONE, .5, 1.0), 'unique-mirror-of-small-mercies': ('unique-mirror-market', GOLD, .6, 1.2),
    'unique-the-unstruck-hour': ('unique-eclipse-hourglass', GOLD, .6, 1.15), 'unique-keepers-second-name': ('keeper-signet', BLUE, .6, 1.1),
    'unique-tyrants-crucible': ('ember-stoker', None, 0, 1.0), 'unique-abbess-censer': ('unique-first-light-pendant-x', TEAL, .6, 1.0),
    # sets
    'set-ossuary-helm': ('cometfall-helm', BONE, .55, 1.0), 'set-ossuary-hauberk': ('duskmail-hauberk', BONE, .45, 1.9),
    'set-ossuary-bulwark': ('abyssal-aegis', BONE, .5, 1.9), 'set-ossuary-boots': ('astral-striders', BONE, .6, .95),
    'set-abbey-hood': ('keepers-cowl', TEAL, .65, 1.3), 'set-abbey-robe': ('cinderhide-coat', TEAL, .75, .9),
    'set-abbey-censer-chain': ('aurumleaf-pendant', TEAL, .6, .85), 'set-abbey-sandals': ('astral-striders', TEAL, .6, .7),
    'set-rootcradle-circlet': ('unique-nameless-crown', GREEN, .7, 1.2), 'set-rootcradle-wrap': ('keepers-mantle', GREEN, .6, 1.35),
    'set-rootcradle-bracers': ('verdant-bracers', 60, .5, 1.1), 'set-rootcradle-greaves': ('luminous-greaves', GREEN, .6, .75),
    # leg pieces whose painting ends in a boot: cut at the ankle (LEGS below), so they never read as the boots
    'solstice-greaves': ('solstice-greaves', None, 0, 1.0), 'luminous-greaves': ('luminous-greaves', None, 0, 1.0),
    'set-lamplighter-lantern': ('render:Lantern_01_0', GOLD, .45, 2.3), 'set-lamplighter-coat': ('cinderhide-coat', GOLD, .55, 1.0),
    'set-lamplighter-gloves': ('godforge-gauntlets', GOLD, .6, 1.1), 'set-lamplighter-signet': ('keeper-signet', GOLD, .7, 1.2),
    # ranged and tools
    'warden-crossbow': ('spinerift-crossbow', None, 0, 1.1), 'cinderlatch-crossbow': ('spinerift-crossbow', RED, .6, 1.05),
    'starter-pickaxe': ('render:picke_dirty_01_0', None, 0, 1.5), 'pickaxe-1': ('render:picke_dirty_01_0', ASH, .25, 1.45),
    'pickaxe-2': ('render:picke_dirty_01_0', VIOLET, .5, 1.3), 'pickaxe-3': ('render:picke_dirty_01_0', RED, .6, 1.35),
    'pickaxe-4': ('render:picke_dirty_01_0', GOLD, .75, 1.6), 'pickaxe-5': ('render:picke_dirty_01_0', TEAL, .7, 1.6),
    'starter-axe': ('render:wooden_axe_02_90', None, 0, 1.5), 'axe-1': ('render:wooden_axe_03_90', None, 0, 1.6),
    'axe-2': ('render:wooden_axe_03_90', VIOLET, .5, 1.6), 'axe-3': ('render:wooden_axe_03_90', RED, .6, 1.6),
    'axe-4': ('render:wooden_axe_03_90', GOLD, .75, 1.8), 'axe-5': ('render:wooden_axe_03_90', TEAL, .7, 1.8),
    # charms
    'charm-fortune': ('pyrite-dust', None, 0, 1.0), 'charm-seeker': ('cinder-compass', None, 0, 1.05),
    'charm-eclipse-eye': ('eclipse', None, 0, 1.0), 'charm-rabbits-foot': ('seedpod-of-knowing', BONE, .4, 1.1),
    'charm-void-fragment': ('void-crystal', None, 0, 1.25), 'charm-copper-knot': ('blazebraid-belt', None, 0, 1.1),
    'charm-tollkeepers-mark': ('phantom-toll', None, 0, 1.1), 'charm-counting-stone': ('drift', None, 0, 1.05),
    'charm-first-coin': ('rune-of-radiance', None, 0, 1.0), 'charm-unspent-hoard': ('tithe-of-ash', GOLD, .6, 1.1),
    'charm-students-thread': ('starweavers-thread', None, 0, 1.05), 'charm-margin-note': ('sealed-codex-page', None, 0, 1.05),
    'charm-copyists-lens': ('lens-of-the-archivist', None, 0, 1.05), 'charm-verge-compass': ('broken-astral-compass', GREEN, .5, 1.05),
    'charm-whole-account': ('unique-merchants-ledger', BLUE, .4, 1.05),
    # potions and scrolls
    'minor-health-potion': ('astral-ink', RED, 1.0, 1.05), 'lesser-health-potion': ('solar-resin', RED, 1.0, .9),
    'greater-health-potion': ('embervial', RED, .9, 1.15), 'minor-mana-potion': ('astral-ink', BLUE, .9, 1.05),
    'lesser-mana-potion': ('solar-resin', 222, 1.0, .9), 'greater-mana-potion': ('embervial', 222, 1.0, 1.15),
    'rejuvenation-potion': ('phial-null', 288, .9, 1.35), 'waygate-scroll': ('scroll-shattering-memory', BLUE, .3, 1.1),
    # the library has these under a longer name
    'mirrorblade-kael': ('mirrorblade-of-kael', None, 0, 1.0), 'fragment-first-sun': ('fragment-of-the-first-sun', None, 0, 1.0),
    'relic-third-dawn': ('relic-of-the-third-dawn', None, 0, 1.0), 'godstone': ('godstone', None, 0, 1.0),
}
# Everything render_items.py made, as it_<id>.png in the render dir: already lit and coloured, only cropped here.
ITEMS |= {os.path.basename(f)[3:-4]: ('picture:', None, 0, 1.0) for f in glob.glob(f'{R}/it_*.png') if os.path.basename(f)[3:-4] not in RENDERS}


def library():
    lib = {}
    for f in glob.glob(f'{ROOT}/src/assets/game/**/*.webp', recursive=True):
        stem, _, w = os.path.basename(f)[:-5].rpartition('-')
        if not w.isdigit():
            continue
        name = stem.lstrip('0123456789').lstrip('-').removesuffix('-idle')
        if name not in lib or abs(int(w) - 256) < abs(lib[name][0] - 256):
            lib[name] = (int(w), f)
    return {k: v[1] for k, v in lib.items()}


def colour(im, hue, amount, bright, head=False):
    a = np.asarray(im, float) / 255
    if head:  # a tool: colour the iron head at the top of the picture, leave the wooden handle
        amount = amount * np.clip((.52 - np.linspace(0, 1, a.shape[0])) / .1, 0, 1)[:, None]
    amount = np.broadcast_to(amount, a.shape[:2])
    rgb, al = a[..., :3], a[..., 3:]
    v = rgb.max(-1); m = rgb.min(-1)
    lum = rgb @ np.array([.3, .59, .11])
    if hue is not None:
        sat = np.where(v > 0, (v - m) / np.maximum(v, 1e-4), 0)
        s = np.clip(.25 + sat * .75, 0, 1) * amount
        h = hue / 60.0
        k = (np.array([5, 3, 1]) + h) % 6
        pure = 1 - np.clip(np.minimum(k, 4 - k), 0, 1)
        val = np.clip(.5 * v + .5 * lum, 0, 1)[..., None]
        tinted = val * (1 - s[..., None] * (1 - pure))
        rgb = rgb * (1 - amount[..., None]) + tinted * amount[..., None]
    rgb = np.clip(rgb * bright, 0, 1)
    return Image.fromarray((np.concatenate([rgb, al], -1) * 255).astype('uint8'), 'RGBA')


# Leg armour: how far down the picture the shin plate ends (the painted boot under it goes).
LEGS = {'solstice-greaves': .70, 'unique-thornroot-greaves': .70, 'luminous-greaves': .71, 'set-rootcradle-greaves': .71}


def ankle(im, at):
    a = np.asarray(im).copy(); h, w = a.shape[:2]
    lab, n = nd.label(a[..., 3] > 40)
    edge = np.full((h, w), at * h)
    x = np.arange(w)[None, :]
    for i in range(1, n + 1):  # each leg gets its own gently bowed hem
        xs = np.where((lab[int(at * h)] == i))[0]
        if len(xs) > 4:
            c, r = (xs[0] + xs[-1]) / 2, (xs[-1] - xs[0]) / 2 + 1
            near = np.abs(x - c) < r * 1.6
            edge = np.where(near, at * h - .05 * h * ((x - c) / r) ** 2 + .02 * h, edge)
    y = np.arange(h)[:, None]
    a[..., 3] = (a[..., 3] * np.clip(edge - y + .5, 0, 1)).astype('uint8')
    rim = (edge - y > 0) & (edge - y < h * .018)
    a[..., :3] = np.where(rim[..., None], np.clip(a[..., :3] * 1.5 + 25, 0, 255), a[..., :3]).astype('uint8')
    return Image.fromarray(a, 'RGBA')


lib, done, missing = library(), [], []
# Names that were guessed by eye: settle them against the library.
FIX = {'unique-mourners-ledger': 'unique-ashen-covenant', 'unique-abbess-censer': 'aurumleaf-pendant', 'charm-rabbits-foot': None, 'unique-mirror-of-small-mercies': None}
for iid, (src, hue, amt, br) in ITEMS.items():
    if ONLY and iid not in ONLY:
        continue
    if src == 'picture:':
        im = Image.open(f'{R}/it_{iid}.png').convert('RGBA')
    elif src.startswith('render:'):
        im = Image.open(f'{R}/it_{src[7:]}.png').convert('RGBA')
        if 'antern' not in src:
            im = im.crop(im.getchannel('A').point(lambda p: 255 if p > 20 else 0).getbbox())
            im, hue = colour(im, hue, amt, 1, head=True), None
            im = im.rotate(-40, Image.BICUBIC, expand=True)
    else:
        key = src if src in lib else next((k for k in lib if k.startswith(src.rsplit('-', 1)[0])), None) or FIX.get(iid)
        if src.endswith('-x'):
            key = FIX[iid]
        if not key:
            missing.append((iid, src)); continue
        if key != src:
            print('  ', iid, src, '->', key)
        im = Image.open(lib[key]).convert('RGBA')
    im = im.crop(im.getchannel('A').point(lambda p: 255 if p > 20 else 0).getbbox())
    if iid in LEGS:
        im = ankle(im, LEGS[iid]); im = im.crop(im.getbbox())
    s = max(im.size); sq = Image.new('RGBA', (int(s * 1.06),) * 2); sq.paste(im, ((sq.width - im.width) // 2, (sq.height - im.height) // 2))
    side = SIZE if sq.width > SIZE * .8 or SIZE <= 256 else 256
    im = colour(sq.resize((side, side), Image.LANCZOS), hue, amt, br)
    im.save(f'{OUT}/{iid}.webp', quality=84, method=6); done.append(iid)
print(len(done), 'missing', missing)
with open(f'{ROOT}/src/app/shared/art/item-paintings.generated.ts' if SIZE == 160 else os.devnull, 'w') as f:
    f.write("/** Written by scripts/realms-ui/item_paintings.py: item ids with a painting in assets/realms/items. Do not edit by hand. */\nexport const ITEM_PAINTINGS: readonly string[] = [\n")
    f.write(''.join(f"  '{i}',\n" for i in sorted(os.path.basename(p)[:-5] for p in glob.glob(f'{OUT}/*.webp'))) + '];\n')

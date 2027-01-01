"""emblems.py: the carved pictures for spells, menu buttons and empty slots.

    npm pack @iconify-json/game-icons   (unpack it somewhere)
    python emblems.py <texture dir> <icons.json>      (pip: numpy scipy pillow resvg_py)

Silhouettes are from game-icons.net (CC BY 3.0, credited in src/assets/realms/CREDITS.md). Each is inflated into relief
and lit by relief.py's own light, so a spell's tile belongs to the same stone as the frame round it. Writes
src/assets/realms/emblems/skills/<skill id>.webp (96 px tiles) and emblems/ui/<name>.webp (64 px, cut out).
"""
import io, json, os, sys
import numpy as np
from PIL import Image
from scipy import ndimage as nd
import resvg_py

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../..'))
TEX, ICONS = sys.argv[1], json.load(open(sys.argv[2]))['icons']
OUT = f'{ROOT}/src/assets/realms/emblems'
sys.argv = ['relief.py', TEX, OUT]
Z = float(os.environ.get('SCALE', 1))  # 1 = the game's own sizes; bigger for an export (scripts/realms-unreal/ui)
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import relief as R

SKILLS = dict(l.split() for l in '''
ember-bolt fireball
drain-life life-tap
ember-curse cursed-star
hellfire-nova fire-ring
dark-ward shadow-grasp
bone-spear bone-knife
raise-skeleton raise-skeleton
aura-embers fire-zone
aura-siphon bleeding-heart
soul-harvest spectre
cinder-rain burning-meteor
flame-wall wildfires
ember-mastery burning-eye
meteor meteor-impact
corpse-burst skull-bolt
skeleton-mastery crowned-skull
bone-armor ribcage
bone-storm bone-gnawer
weaken broken-heart
life-tap vampire-dracula
doom death-skull
kiln-breath fire-breath
raise-grave-mage skull-staff
ossuary-golem rock-golem
rime-lance ice-spear
light lantern-flame
waygate magic-portal
seek compass
kindle candle-flame
blinding-flash sunbeams
lantern-aura sun-radiations
shutter-lantern lantern
banish hand-of-god
dawn-at-noon sunrise
hearthlight heart-beats
hearth-circle campfire
lantern-ward shield-reflect
last-light candle-skull
lamp-wisp fairy
moth-kin butterfly
beacon lighthouse
cleanse water-drop
rekindle heart-plus
hearthsong lyre
chain-of-lamps crossed-chains
moth-dust sparkles
moth-swarm wasp-sting
glims-margin open-book
thorn-shot thorned-arrow
barbed-shot barbed-arrow
volley arrow-cluster
heartwood oak
command wolf-head
pack-bond wolf-howl
call-of-the-wilds wolf-howl
wild-heart lion
stampede bull-horns
thornroot-snare root-tip
bramble-trap wolf-trap
rootwalk tree-roots
hunters-mark targeted
pinning-shot pin
heartseeker heart-wings
thornrain arrows-shield
feral-leap paw-print
elder-beast bear-head
call-the-rain raining
fogwalk fog
lightning-call lightning-storm
watch-blade broadsword
ember-brand flaming-trident
cinder-cleave sword-slice
whirl-of-cinders spinning-sword
shield-bash shield-bash
shield-oath rosa-shield
watch-cry shouting
hold-the-line vibrating-shield
ash-stride wingfoot
aura-watchfire torch
ember-blood drop
last-watch tombstone
brand-throw flaming-arrow
cinder-skin lava
banner-of-the-watch flying-flag
second-wind healing
intercept running-ninja
hold-the-gate stone-wall
pyre-strike fire-punch
watchquake earth-spit
'''.strip().splitlines())
GLYPHS = dict(l.split() for l in '''
menu hamburger-menu
bag knapsack
sheet visored-helm
spellbook spell-book
bestiary daemon-skull
friends two-shadows
party flying-flag
map treasure-map
attack sword-brandish
chat conversation
enter wooden-door
talk talk
loot chest
take grab
read scroll-unfurled
labels price-tag
places compass
slot-weapon broadsword
slot-off-hand shield
slot-head visored-helm
slot-chest breastplate
slot-hands gauntlet
slot-legs leg-armor
slot-feet leather-boot
slot-trinket necklace
slot-charm gem-pendant
slot-pet paw-print
phial square-bottle
settings cog
names magnifying-glass
lore quill-ink
account key
feedback quill
slate mirror-mirror
strike crossed-swords
use hand
swap vertical-flip
release skull-crossed-bones
'''.strip().splitlines())

# The school a spell belongs to: its tile's light.
TINT = {'ember': (.95, .36, .10), 'bone': (.80, .74, .60), 'shadow': (.56, .34, .92), 'frost': (.40, .66, .98), 'light': (.96, .76, .34),
        'moth': (.72, .62, .90), 'thorn': (.52, .72, .30), 'beast': (.78, .52, .30), 'steel': (.72, .74, .78), 'blood': (.86, .16, .14), 'storm': (.50, .60, .95)}
SCHOOL = {}
for school, ids in {
    'ember': 'ember-bolt hellfire-nova aura-embers cinder-rain flame-wall ember-mastery meteor kiln-breath ember-brand cinder-cleave whirl-of-cinders aura-watchfire brand-throw cinder-skin pyre-strike ash-stride rekindle hearth-circle kindle',
    'bone': 'bone-spear raise-skeleton skeleton-mastery bone-armor bone-storm ossuary-golem last-watch corpse-burst',
    'shadow': 'ember-curse dark-ward soul-harvest weaken doom raise-grave-mage waygate',
    'blood': 'drain-life aura-siphon life-tap ember-blood heartseeker hearthlight second-wind',
    'frost': 'rime-lance cleanse fogwalk call-the-rain', 'storm': 'lightning-call',
    'light': 'light seek blinding-flash lantern-aura shutter-lantern banish dawn-at-noon lantern-ward last-light beacon hearthsong chain-of-lamps lamp-wisp glims-margin',
    'moth': 'moth-kin moth-dust moth-swarm', 'thorn': 'thorn-shot barbed-shot volley heartwood thornroot-snare bramble-trap rootwalk thornrain hunters-mark pinning-shot',
    'beast': 'command pack-bond call-of-the-wilds wild-heart stampede feral-leap elder-beast',
}.items():
    SCHOOL.update({i: school for i in ids.split()})


def silhouette(name, px):
    ic = ICONS[name]
    png = resvg_py.svg_to_bytes(svg_string=f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="{px}" height="{px}" color="#fff">{ic["body"]}</svg>')
    return np.asarray(Image.open(io.BytesIO(bytes(png))).convert('RGBA'), float)[..., 3] / 255


def tile(sid, name):
    N, P = round(96 * Z), round(11 * Z)
    k = R.SS
    s = silhouette(name, (N - 2 * P) * k)
    m = np.zeros((N * k, N * k)); m[P * k:P * k + s.shape[0], P * k:P * k + s.shape[1]] = s
    on = m > .5
    full = np.ones_like(on)
    col = np.array(TINT[SCHOOL.get(sid, 'steel')])
    h = np.where(on, 4 * Z + R.bevel(on, 4.5 * Z, 6 * Z), 0)
    a = R.shade(h, full, (.30, .295, .29), grit=.55)
    soft = nd.zoom(m, 1 / k, order=1)
    lum = a[..., :3].mean(-1, keepdims=True)
    glow = nd.gaussian_filter(soft, 9 * Z)[..., None]
    yy, xx = np.mgrid[0:N, 0:N] / (N - 1) - .5
    vig = np.clip(1.12 - 1.5 * (xx ** 2 + yy ** 2), .2, 1)[..., None]
    ground = lum * (.30 + col * .42) * vig * .95 + col * glow * .16
    carved = np.clip(lum * 2.35, 0, 1.25) * (.16 + .84 * col) + np.clip(lum - .42, 0, 1) * .55
    rgb = ground * (1 - soft[..., None]) + carved * soft[..., None]
    a = np.dstack([np.clip(rgb, 0, 1), np.ones((N, N))])
    return Image.fromarray((a * 255).astype('uint8'), 'RGBA').convert('RGB')


def glyph(name):
    """An engraved gold glyph, cut out."""
    N, k, e = round(64 * Z), R.SS, round(2 * Z)
    s = silhouette(name, (N - 2 * e) * k)
    m = np.zeros((N * k, N * k)); m[e * k:e * k + s.shape[0], e * k:e * k + s.shape[1]] = s
    on = m > .5
    a = R.shade(R.bevel(on, 3 * Z, 4.5 * Z), on, (.66, .52, .29), grit=.35, metal=.35, amb=.42)
    return Image.fromarray((np.clip(a, 0, 1) * 255).astype('uint8'), 'RGBA')


if __name__ == '__main__':
    os.makedirs(f'{OUT}/skills', exist_ok=True); os.makedirs(f'{OUT}/ui', exist_ok=True)
    for sid, n in SKILLS.items():
        tile(sid, n).save(f'{OUT}/skills/{sid}.webp', quality=86, method=6)
    for g, n in GLYPHS.items():
        glyph(n).save(f'{OUT}/ui/{g}.webp', quality=88, method=6)
    print(len(SKILLS), 'spells', len(GLYPHS), 'glyphs')

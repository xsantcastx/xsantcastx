#!/usr/bin/env python3
"""
surfaces.py: what the ground and the houses are made of, for Unreal.
  python3 scripts/realms-unreal/surfaces.py <export folder> <out folder>     needs Pillow
Writes <out>/surfaces/: Poly Haven's CC0 scans at 2k (the same ones the browser uses at 512 px), each as _color, _normal
(DirectX, as Unreal reads it) and _arm (occlusion, roughness, metal). Writes <out>/ground/<land>_a.png and _b.png: a pixel
a tile, how much of each of eight grounds lies there; see LAYERS.
"""
import json, pathlib, sys, urllib.request
from concurrent.futures import ThreadPoolExecutor
from PIL import Image

ROOT = pathlib.Path(__file__).resolve().parents[1]
src, out = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2])
# a.R, a.G, a.B, a.A, b.R, b.G, b.B, b.A
LAYERS = [('grass', 'grass flowers moss canopy'), ('mud', 'dirt mire'), ('gravel', 'sand'), ('cobble', 'cobble vinewall'),
          ('flags', 'flagstone wetstone wall drownwall'), ('rubble', 'cave rock'), ('burnt', 'ember'), ('water', 'water blackwater')]
PLANKS = {'plank', 'boardwalk', 'rug', 'bark'}  # laid on mud; the boards are a mesh of their own, not made yet


def get(url):
    return urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'asset-fetch/1.0'}), timeout=120).read()


def scan(row):
    name, sid = row
    files = None
    for kind, key in (('color', 'Diffuse'), ('normal', 'nor_dx'), ('arm', 'arm')):
        p = out / 'surfaces' / f'{name}_{kind}.jpg'
        if p.exists():
            continue
        files = files or json.loads(get(f'https://api.polyhaven.com/files/{sid}'))
        if key not in files:
            print('no', key, 'for', sid)
            continue
        p.write_bytes(get(files[key]['2k']['jpg']['url']))
    return name


rows = {}
for f, names in (('warfare-world', 'cobble flags mud grass leaves burnt rubble planks gravel'.split()), ('realms3d', None)):
    for s in json.loads((ROOT / f / 'surfaces.json').read_text())['surfaces']:
        if names is None or s['name'] in names:
            rows[('' if names else 'wall_') + s['name']] = s['id']
rows['rubble'] = rows.get('rubble') or 'rocks_ground_02'
(out / 'surfaces').mkdir(parents=True, exist_ok=True)
(out / 'ground').mkdir(parents=True, exist_ok=True)
with ThreadPoolExecutor(6) as pool:
    print(*pool.map(scan, rows.items()))

which = {g: i for i, (_, gs) in enumerate(LAYERS) for g in gs.split()}
for f in sorted((src / 'lands').glob('*.json')) + sorted((src / 'floors').glob('*.json')):
    d = json.loads(f.read_text())
    (w, h), px = d['size'], []
    for i, n in zip(d['ground'][::2], d['ground'][1::2]):
        g = d['grounds'][i]
        px += [1 if g in PLANKS else which[g]] * n
    for part, first in (('a', 0), ('b', 4)):
        im = Image.new('RGBA', (w, h))
        im.putdata([tuple(255 if p == first + k else 0 for k in range(4)) for p in px])
        im.save(out / 'ground' / f'{f.stem}_{part}.png')
print('ground maps written')

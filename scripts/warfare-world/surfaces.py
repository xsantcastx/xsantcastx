#!/usr/bin/env python3
"""
surfaces.py: Ashfall's ground and wall surfaces, from Poly Haven's CC0 scans (https://polyhaven.com/license).

Packs every surface in surfaces.json into two tall pictures, one square per surface, in the order of the file:
  <out>/surfaces-<size>-color.webp   colour, with the scan's own shade (AO) in it, brought to one brightness
  <out>/surfaces-<size>-form.webp    red and green: the normal map; blue: height
client/world/surfaces.ts loads each as one texture array, so the ground, walls and roofs share two textures.

  python3 scripts/warfare-world/surfaces.py            (needs Pillow and numpy; downloads to a cache once)
  python3 scripts/warfare-world/surfaces.py <surfaces.json> <out folder> [size]   another game's sheet (scripts/realms3d)
"""
import concurrent.futures as cf, json, os, pathlib, sys, tempfile, urllib.request
import numpy as np
from PIL import Image

HERE = pathlib.Path(__file__).parent
CACHE = pathlib.Path(os.environ.get('POLYHAVEN_CACHE', tempfile.gettempdir())) / 'polyhaven'
MAPS = {'color': ('Diffuse',), 'normal': ('nor_gl',), 'height': ('Displacement',), 'ao': ('AO',)}


def get(url: str) -> bytes:
    return urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'asset-fetch/1.0'}), timeout=90).read()


def fetch(sid: str) -> dict:
    CACHE.mkdir(parents=True, exist_ok=True)
    out, files = {}, None
    for kind, names in MAPS.items():
        p = CACHE / f'{sid}_{kind}_1k.jpg'
        if not p.exists():
            files = files or json.loads(get(f'https://api.polyhaven.com/files/{sid}'))
            entry = next((files[n] for n in names if n in files), None)
            if entry is None:
                continue
            p.write_bytes(get(entry['1k']['jpg']['url']))
        out[kind] = Image.open(p)
    return out


def pack(spec: dict, size: int):
    m = fetch(spec['id'])
    small = lambda im: np.asarray(im.convert('RGB').resize((size, size), Image.LANCZOS), np.float32) / 255
    c = small(m['color'])
    if 'ao' in m:
        c = c * (0.35 + 0.65 * small(m['ao'])[..., :1])
    grey = c @ np.array([0.3, 0.59, 0.11], np.float32)
    c = grey[..., None] + (c - grey[..., None]) * spec.get('sat', 0.7)
    # Contrast round the mean, then the mean to what the scene's light expects.
    mean = float(grey.mean())
    c = (mean + (c - mean) * spec.get('contrast', 1.15)) * (spec['level'] / mean)
    c = c * np.array(spec.get('tint', [1, 1, 1]), np.float32)
    f = small(m['normal'])
    if 'height' in m:
        h = small(m['height'])[..., 0]
        lo, hi = np.percentile(h, [1, 99])
        f[..., 2] = np.clip((h - lo) / max(hi - lo, 1e-3), 0, 1)
    else:
        f[..., 2] = 0.5
    as8 = lambda a: Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8))
    return as8(c), as8(f)


def main():
    spec = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else HERE / 'surfaces.json'
    OUT = pathlib.Path(sys.argv[2]) if len(sys.argv) > 2 else HERE.parent.parent / 'src/assets/warfare/world'
    SIZES = {int(sys.argv[3]): (80, 84)} if len(sys.argv) > 3 else {512: (80, 84), 256: (80, 84)}
    specs = json.loads(spec.read_text())['surfaces']
    OUT.mkdir(parents=True, exist_ok=True)
    with cf.ThreadPoolExecutor(8) as ex:
        list(ex.map(lambda s: fetch(s['id']), specs))
    for size, (qc, qf) in SIZES.items():
        color, form = (Image.new('RGB', (size, size * len(specs))) for _ in range(2))
        for i, s in enumerate(specs):
            c, f = pack(s, size)
            color.paste(c, (0, i * size)); form.paste(f, (0, i * size))
        for name, im, q in (('color', color, qc), ('form', form, qf)):
            p = OUT / f'surfaces-{size}-{name}.webp'
            im.save(p, quality=q, method=6)
            print(p.name, p.stat().st_size // 1024, 'KB')


if __name__ == '__main__':
    main()

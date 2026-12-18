"""Real CC0 surface detail under the Forge's procedural materials.

    from forge import texlib
    texlib.fetch_all()                         # download every set in texlib.json into the cache
    t = texlib.layer(g, 'leather', obj, scale)  # inside mats.make: detail sockets, or None

Each material kind can name one scanned PBR set (Poly Haven or ambientCG, both CC0) in
scripts/warfare-forge/texlib.json. The set is fetched once at 1K/2K into a cache that stays out of git
(FORGE_TEXCACHE, default scripts/warfare-forge/.texcache/). mats.make() then layers it UNDER its own
look: the photo's luminance, divided by its mean, multiplies the procedural colour (so the kind keeps
its tint, wear, dirt and blood, and only gains real grain, pores and pitting), the photo's roughness
modulates the procedural roughness the same way, and its height map adds to the bump. Everything still
ends in the one Principled BSDF, so bake.py bakes it like any other material.

Projection is box (tri-planar) in object space at the set's real-world size (Poly Haven reports it in
mm), so it needs no UVs and looks the same before and after bake.unwrap.

Offline-safe: if a set is not cached and cannot be fetched, layer() returns None and the material is
the plain procedural one, with one warning. FORGE_TEXLIB=0 turns the layer off (before/after renders).

Licences: every set in texlib.json must be CC0. fetch() writes the source URL, author and licence
next to the files (meta.json) and the manifest names them per kind.
Network: api.polyhaven.com + dl.polyhaven.org work from the cloud sandbox; ambientCG's API answers
but its downloads redirect to acg-download.struffelproductions.com, which the sandbox blocks (works
on a normal machine)."""
import io
import json
import os
import sys
import urllib.request
import zipfile

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MANIFEST = os.path.join(HERE, 'texlib.json')
CACHE = os.environ.get('FORGE_TEXCACHE', os.path.join(HERE, '.texcache'))
ON = os.environ.get('FORGE_TEXLIB', '1') != '0'
UA = {'User-Agent': 'warfare-forge-texlib/1.0'}
MAPS = ('albedo', 'rough', 'height')
_warned = set()
_meta_cache = {}


def manifest():
    with open(MANIFEST) as f:
        return json.load(f)


def _get(url):
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.read()


def _dir(s):
    return os.path.join(CACHE, f"{s['source']}_{s['id']}_{s.get('res', '1k')}")


def _fetch_polyhaven(s, d):
    files = json.loads(_get(f"https://api.polyhaven.com/files/{s['id']}"))
    info = json.loads(_get(f"https://api.polyhaven.com/info/{s['id']}"))
    res = s.get('res', '1k')
    want = {'albedo': 'Diffuse', 'rough': 'Rough', 'height': 'Displacement'}
    out = {}
    for k, ph in want.items():
        if ph not in files:
            continue
        url = files[ph][res]['jpg']['url']
        p = os.path.join(d, f'{k}.jpg')
        with open(p, 'wb') as f:
            f.write(_get(url))
        out[k] = url
    dims = info.get('dimensions') or [1000, 1000]
    return {'source': 'polyhaven', 'id': s['id'], 'name': info.get('name'), 'authors': list((info.get('authors') or {}).keys()),
            'licence': 'CC0-1.0', 'page': f"https://polyhaven.com/a/{s['id']}", 'files': out,
            'size_m': [dims[0] / 1000.0, dims[1] / 1000.0]}


def _fetch_ambientcg(s, d):
    res = s.get('res', '1k').upper()
    url = f"https://ambientcg.com/get?file={s['id']}_{res}-JPG.zip"
    z = zipfile.ZipFile(io.BytesIO(_get(url)))
    pick = {'albedo': '_Color.jpg', 'rough': '_Roughness.jpg', 'height': '_Displacement.jpg'}
    out = {}
    for name in z.namelist():
        for k, suf in pick.items():
            if name.endswith(suf):
                with open(os.path.join(d, f'{k}.jpg'), 'wb') as f:
                    f.write(z.read(name))
                out[k] = url + '#' + name
    return {'source': 'ambientcg', 'id': s['id'], 'name': s['id'], 'authors': ['ambientCG'], 'licence': 'CC0-1.0',
            'page': f"https://ambientcg.com/view?id={s['id']}", 'files': out, 'size_m': s.get('size_m', [1.0, 1.0])}


def _means(d, meta):
    """Mean luminance of albedo and mean roughness, so layer() can normalise them to ratios around 1."""
    import bpy
    import numpy as np
    for k in ('albedo', 'rough'):
        p = os.path.join(d, f'{k}.jpg')
        if not os.path.exists(p):
            continue
        im = bpy.data.images.load(p, check_existing=True)
        im.colorspace_settings.name = 'sRGB' if k == 'albedo' else 'Non-Color'
        px = np.empty(len(im.pixels), dtype=np.float32); im.pixels.foreach_get(px)
        px = px.reshape(-1, 4)
        lum = px[:, 0] * 0.2126 + px[:, 1] * 0.7152 + px[:, 2] * 0.0722 if k == 'albedo' else px[:, 0]
        meta[f'mean_{k}'] = float(max(lum.mean(), 1e-3))


def fetch(s, force=False):
    """Download one set into the cache (no-op if cached). Returns its meta dict, or None if it can't."""
    d = _dir(s)
    mp = os.path.join(d, 'meta.json')
    if os.path.exists(mp) and not force:
        with open(mp) as f:
            return json.load(f)
    os.makedirs(d, exist_ok=True)
    try:
        meta = (_fetch_polyhaven if s['source'] == 'polyhaven' else _fetch_ambientcg)(s, d)
    except Exception as e:                      # offline, blocked host, renamed set: fall back to procedural
        key = s['source'] + s['id']
        if key not in _warned:
            _warned.add(key)
            print(f"texlib: {s['source']} {s['id']} unavailable ({e.__class__.__name__}: {e}); procedural only", file=sys.stderr)
        return None
    try:
        _means(d, meta)
    except ImportError:                         # outside Blender: means are filled on first use
        pass
    with open(mp, 'w') as f:
        json.dump(meta, f, indent=1)
    return meta


def fetch_all(force=False):
    m = manifest()
    return {k: fetch(s, force) for k, s in m['kinds'].items() if s}


def _meta(kind):
    if kind in _meta_cache:
        return _meta_cache[kind]
    s = manifest()['kinds'].get(kind) if ON else None
    meta = fetch(s) if s else None
    if meta and 'mean_albedo' not in meta:
        _means(_dir(s), meta)
        with open(os.path.join(_dir(s), 'meta.json'), 'w') as f:
            json.dump(meta, f, indent=1)
    _meta_cache[kind] = (s, meta) if meta else None
    return _meta_cache[kind]


def layer(g, kind, obj, scale=1.0):
    """Image nodes for kind's set in material graph g (a mats.G), box-projected in object space.
    Returns {'albedo': ratio, 'rough': ratio, 'height': value, 'w': weights} as float sockets, or None."""
    hit = _meta(kind)
    if not hit:
        return None
    import bpy
    s, meta = hit
    d = _dir(s)
    sx, sy = meta.get('size_m', [1.0, 1.0])
    tile = s.get('tile', 1.0) / scale            # >1 = smaller grain than the photo's real size
    vec = g.n('ShaderNodeVectorMath', _operation='MULTIPLY', Vector=obj)
    vec.inputs[1].default_value = (tile / sx, tile / sy, tile / sx)
    out = {'w': {'albedo': s.get('albedo', 0.6), 'rough': s.get('rough', 0.5), 'height': s.get('height', 0.4)}}
    for k in MAPS:
        p = os.path.join(d, f'{k}.jpg')
        if not os.path.exists(p):
            continue
        im = bpy.data.images.load(p, check_existing=True)
        im.colorspace_settings.name = 'sRGB' if k == 'albedo' else 'Non-Color'
        t = g.n('ShaderNodeTexImage')
        t.image = im; t.projection = 'BOX'; t.projection_blend = 0.3; t.interpolation = 'Linear'
        g.link(vec.outputs[0], t.inputs['Vector'])
        if k == 'albedo':
            bw = g.n('ShaderNodeRGBToBW'); g.link(t.outputs['Color'], bw.inputs[0])
            v = bw.outputs[0]
        else:
            v = t.outputs['Color']
        if k in ('albedo', 'rough'):
            div = g.n('ShaderNodeMath', _operation='DIVIDE'); div.use_clamp = False
            g.link(v, div.inputs[0]); div.inputs[1].default_value = meta[f'mean_{k}']
            v = div.outputs[0]
        out[k] = v
    return out


if __name__ == '__main__':
    # python forge/texlib.py            fetch every set in texlib.json (run inside the bpy venv)
    for k, meta in fetch_all('--force' in sys.argv).items():
        print(f"{k:12s}", (meta or {}).get('source'), (meta or {}).get('id'), (meta or {}).get('licence'))

"""The asset library: one registry of every Warfare asset (environment, items, characters, guns),
and variant recipes so any asset can be copied, edited and saved back as a new one.

A variant is a spec with "from": "<parent id>" and "ops": a list of edits applied to the parent,
in order. Ops:
    {"remove": ["lid", ...]}        drop named parts (env pieces name their parts; see env.py)
    {"keep": ["body", ...]}         drop every part not listed
    {"params": {...}}               override piece params (window, broken, height, ...)
    {"materials": {key: {...}}}     override or add materials, merged per key
    {"scale": [x, y, z]}            stretch the result
    {"seed": n}                     re-roll the random bits (rubble, jagged tops, dents)
    {"texture": 1024}               bake size
Anything else at the top level of the variant (tags, about, category, solid, light, tris) is
merged on top of the parent: tags add up, the rest replaces.

Pure Python (no bpy), so the CLI and the MCP server run anywhere."""
import copy
import glob
import json
import os

try:
    from .gun_inv import ATTACHMENT_INV
except ImportError:          # run as a plain script from forge/
    from gun_inv import ATTACHMENT_INV

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))     # scripts/warfare-forge
ROOT = os.path.normpath(os.path.join(HERE, '..', '..'))
SPECS = os.path.join(HERE, 'specs')
MODELS = os.path.join(ROOT, 'src', 'assets', 'warfare', 'models')
REGISTRY = os.path.join(HERE, 'library', 'registry.json')
THUMBS = os.path.join(HERE, 'catalogue')

FOLDER_KIND = {'env': 'env', 'items': 'item', 'characters': 'character', 'guns': 'gun', 'players': 'base',
               'loadouts': 'loadout', 'districts': 'district', 'loot': 'loot', 'prefabs': 'prefab', 'machines': 'machine'}
OPS = ('remove', 'keep', 'params', 'materials', 'scale', 'seed', 'texture')


def spec_paths():
    out = {}
    for folder in FOLDER_KIND:
        for p in sorted(glob.glob(os.path.join(SPECS, folder, '*.json'))):
            out[os.path.splitext(os.path.basename(p))[0]] = p
    return out


def raw(asset_id):
    paths = spec_paths()
    if asset_id not in paths:
        raise KeyError(f"no asset '{asset_id}'")
    return json.load(open(paths[asset_id]))


def apply_ops(spec, ops):
    s = copy.deepcopy(spec)
    for op in ops:
        for k, v in op.items():
            if k == 'remove':
                s['remove'] = sorted(set(s.get('remove', [])) | set(v))
            elif k == 'keep':
                s['keep'] = list(v)
            elif k == 'params':
                s.setdefault('params', {}).update(v)
            elif k == 'materials':
                for mk, mv in v.items():
                    base = s.setdefault('materials', {}).get(mk, {})
                    # a new kind starts clean; same kind merges knobs
                    s['materials'][mk] = dict(mv) if mv.get('kind', base.get('kind')) != base.get('kind') else {**base, **mv}
            elif k in ('scale', 'seed', 'texture'):
                s[k] = v
            else:
                raise ValueError(f"unknown op '{k}' (ops: {', '.join(OPS)})")
    return s


def resolve(asset_id_or_spec):
    """The full buildable spec: parent chain resolved and every op applied."""
    spec = raw(asset_id_or_spec) if isinstance(asset_id_or_spec, str) else asset_id_or_spec
    if 'from' not in spec:
        return copy.deepcopy(spec)
    parent = resolve(spec['from'])
    out = apply_ops(parent, spec.get('ops', []))
    for k, v in spec.items():
        if k in ('ops',):
            continue
        if k == 'tags':
            out['tags'] = list(dict.fromkeys(parent.get('tags', []) + v))
        else:
            out[k] = v
    out['lineage'] = parent.get('lineage', [parent['id']]) + [spec['id']]
    return out


def kind_of(spec, path):
    folder = os.path.basename(os.path.dirname(path))
    return spec.get('kind') or FOLDER_KIND.get(folder, 'gun' if 'receiver' in spec else 'character')


def glb_of(spec, kind):
    i = spec['id']
    return {'env': f'env/{i}.glb', 'loot': f'loot/{i}.glb', 'item': f'items/{i}.glb', 'character': f'characters/{i}.glb', 'machine': f'characters/{i}.glb',
            'gun': f'guns/{i}.glb', 'base': 'characters/player.glb'}.get(kind)


PARTS = os.path.join(HERE, 'library', 'parts.json')


def glb_tris(path):
    """Triangle count read from a built GLB's JSON chunk (works on meshopt-compressed files)."""
    import struct
    try:
        with open(path, 'rb') as f:
            f.read(12)
            n, _ = struct.unpack('<II', f.read(8))
            g = json.loads(f.read(n))
        acc = g.get('accessors', [])
        return sum(acc[p['indices']]['count'] // 3 for m in g.get('meshes', []) for p in m['primitives'] if 'indices' in p) or None
    except (OSError, ValueError, KeyError, IndexError):
        return None


def record_parts(asset_id, names):
    """Remember which named parts a built env asset has (parallel builds share the file: locked)."""
    import fcntl
    os.makedirs(os.path.dirname(PARTS), exist_ok=True)
    with open(PARTS + '.lock', 'w') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        data = json.load(open(PARTS)) if os.path.exists(PARTS) else {}
        data[asset_id] = sorted(names)
        with open(PARTS, 'w') as f:
            json.dump(dict(sorted(data.items())), f, indent=1); f.write('\n')


def _entry(spec, kind, spec_path, parent=None, ops=None):
    glb = glb_of(spec, kind)
    full = os.path.join(MODELS, glb) if glb else None
    thumb = os.path.join(THUMBS, spec['id'] + '.jpg')
    e = {
        'id': spec['id'], 'kind': kind,
        'category': spec.get('category') or {'item': 'wearables/' + spec.get('slot', ''), 'character': 'characters', 'machine': 'characters/machines',
                                             'gun': 'guns', 'base': 'characters', 'loadout': 'presets', 'district': 'districts'}.get(kind, kind),
        'tags': spec.get('tags', []),
        'about': spec.get('about', ''),
        'spec': os.path.relpath(spec_path, ROOT),
        'glb': ('src/assets/warfare/models/' + glb) if glb else None,
        'built': bool(full and os.path.exists(full)),
        'kb': (os.path.getsize(full) // 1024) if full and os.path.exists(full) else None,
        'tris': glb_tris(full) if full and os.path.exists(full) else None,
        'thumb': os.path.relpath(thumb, ROOT) if os.path.exists(thumb) else None,
        'from': parent, 'ops': ops or [],
    }
    for k in ('piece', 'solid', 'footprint', 'light', 'slot'):
        if spec.get(k) is not None:
            e[k] = spec[k]
    if kind == 'loadout':
        e['children'] = list(spec.get('items', []))       # item ids, re-bound by bone name onto the base
        e['base'] = spec.get('base', 'base')
    if kind == 'prefab':   # an ASCII house plan; house.py writes its layout of library assets
        lay = os.path.join(HERE, 'library', 'prefabs', spec['id'] + '.json')
        e['layout'] = os.path.relpath(lay, ROOT)
        e['built'] = os.path.exists(lay)
        if e['built']:
            e['children'] = json.load(open(lay)).get('assets', [])
    if kind in ('env', 'loot'):
        r = resolve(spec)
        parts = json.load(open(PARTS)) if os.path.exists(PARTS) else {}
        e['parts'] = parts.get(spec['id'])   # names a variant can remove/keep (recorded at build time)
        e['tags'] = r.get('tags', [])
        e['category'] = r.get('category', e['category'])
        e['about'] = r.get('about', '')
        for k in ('piece', 'solid', 'footprint', 'light', 'inv', 'world'):
            if k in r:
                e[k] = r[k]
            elif k in e:
                del e[k]
        if r.get('lineage'):
            e['lineage'] = r['lineage']
    return e


def index():
    """Every asset, one entry each; item skins and gun attachments are entries too."""
    out = []
    for asset_id, path in spec_paths().items():
        spec = json.load(open(path))
        kind = kind_of(spec, path)
        out.append(_entry(spec, kind, path, spec.get('from'), spec.get('ops')))
        if kind == 'item':
            for skin in spec.get('variants', {}):
                sk = {**spec, 'id': f"{spec['id']}_{skin}", 'about': f"{spec['id']} in the {skin} skin"}
                out.append(_entry(sk, 'item', path, spec['id'], [{'skin': skin}]))
    att_dir = os.path.join(MODELS, 'guns', 'attachments')
    for p in sorted(glob.glob(os.path.join(att_dir, '*.glb'))):
        a = os.path.splitext(os.path.basename(p))[0]
        iv = ATTACHMENT_INV.get(a, {})
        out.append({'id': a, 'kind': 'attachment', 'category': 'guns/attachments', 'tags': ['attachment', iv.get('mount', '')],
                    'about': f"{iv.get('name', 'gun attachment')}: {iv.get('w')}x{iv.get('h')} cells, mount {iv.get('mount')}, "
                             f"fits {', '.join(iv.get('fits', ()))} (forge/gun_inv.py)", 'inv': iv,
                    'spec': 'scripts/warfare-forge/forge/guns.py',
                    'glb': f'src/assets/warfare/models/guns/attachments/{a}.glb', 'built': True,
                    'kb': os.path.getsize(p) // 1024, 'thumb': None, 'from': None, 'ops': []})
    return sorted(out, key=lambda e: (e['kind'], e['category'], e['id']))


def write_registry():
    reg = index()
    os.makedirs(os.path.dirname(REGISTRY), exist_ok=True)
    with open(REGISTRY, 'w') as f:
        json.dump({'about': 'Every XsantcastX Warfare asset. Generated by `python scripts/warfare-forge/library.py index`; '
                            'do not edit by hand. Specs are the source; GLBs are built from them.',
                   'count': len(reg), 'assets': reg}, f, indent=1)
        f.write('\n')
    return reg


def load_registry():
    if not os.path.exists(REGISTRY):
        return write_registry()
    return json.load(open(REGISTRY))['assets']


def search(query='', kind=None, category=None, tag=None, built=None, limit=50):
    words = [w for w in query.lower().split() if w]
    hits = []
    for e in load_registry():
        if kind and e['kind'] != kind:
            continue
        if category and not e['category'].startswith(category):
            continue
        if tag and tag not in e['tags']:
            continue
        if built is not None and e['built'] != built:
            continue
        hay = ' '.join([e['id'], e['kind'], e['category'], e.get('about', ''), ' '.join(e['tags'])]).lower()
        score = sum(hay.count(w) + (3 if w in e['id'] else 0) for w in words) if words else 1
        if words and not all(w in hay for w in words):
            continue
        hits.append((score, e))
    hits.sort(key=lambda h: (-h[0], h[1]['id']))
    return [e for _, e in hits[:limit]]


def get(asset_id):
    for e in load_registry():
        if e['id'] == asset_id:
            out = dict(e)
            try:
                out['resolved_spec'] = resolve(asset_id)
            except KeyError:
                pass  # skins and attachments have no spec of their own
            return out
    raise KeyError(f"no asset '{asset_id}'")


def derive(parent_id, new_id, ops, tags=None, about=None, extra=None):
    """Save a new variant spec next to its parent: the 'copy, edit, put back' step."""
    paths = spec_paths()
    if parent_id not in paths:
        raise KeyError(f"no asset '{parent_id}'")
    if new_id in paths:
        raise ValueError(f"'{new_id}' already exists ({os.path.relpath(paths[new_id], ROOT)})")
    if not new_id.replace('_', '').isalnum() or new_id.lower() != new_id:
        raise ValueError('ids are lower_snake_case')
    parent = json.load(open(paths[parent_id]))
    spec = {'kind': parent.get('kind', kind_of(parent, paths[parent_id])), 'id': new_id, 'from': parent_id, 'ops': ops}
    if tags:
        spec['tags'] = tags
    if about:
        spec['about'] = about
    spec.update(extra or {})
    resolve(spec)  # validates the ops
    path = os.path.join(os.path.dirname(paths[parent_id]), new_id + '.json')
    with open(path, 'w') as f:
        json.dump(spec, f, indent=2); f.write('\n')
    write_registry()
    return path


def pieces():
    """Env piece types and their docstrings, read from env.py's source (no bpy needed)."""
    import ast
    src = open(os.path.join(HERE, 'forge', 'env.py')).read()
    out = {}
    for node in ast.parse(src).body:
        if isinstance(node, ast.FunctionDef) and node.name.startswith('p_'):
            out[node.name[2:]] = (ast.get_docstring(node) or '').strip()
    return out


def categories():
    cats = {}
    for e in load_registry():
        cats[e['category']] = cats.get(e['category'], 0) + 1
    return dict(sorted(cats.items()))

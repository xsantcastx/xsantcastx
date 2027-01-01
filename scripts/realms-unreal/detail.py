"""
detail.py: cuts real relief into the built models, and readies scanned things, for Unreal's Nanite. Runs inside Blender 5:

  blender -b --factory-startup -P detail.py -- <data folder> built [name ...]   ue/glb/B_*.glb -> ue/fine/
  blender -b --factory-startup -P detail.py -- <data folder> scans              scans/<id>/<id>.gltf -> ue/fine/S_*.glb

Built: every edge is rounded and chipped, every face cut to a few centimetres and pushed out by the height map of its own scan
(heights/<id>.png, Poly Haven, CC0). Awnings become cloth that sags and folds. Glass stays as it is.
"""
import json, math, os, sys
import bpy, bmesh
import numpy as np

ROOT, WHAT, *ONLY = sys.argv[sys.argv.index('--') + 1:]
HERE = os.path.dirname(os.path.abspath(__file__))
IDS = {s['name']: s['id'] for s in json.load(open(f'{HERE}/../realms3d/surfaces.json'))['surfaces']}
# How deep a stuff is cut, the finest piece it is cut into, how round its edges are, how far they are chipped (metres).
CUT = {'fieldstone': (.05, .028, .018, .032), 'blocks': (.035, .026, .022, .045), 'plaster': (.012, .05, .006, .006), 'timber': (.014, .028, .012, .012), 'planks': (.012, .03, .008, .008),
       'slate': (.035, .03, .008, .012), 'thatch': (.07, .03, .03, .03), 'clay': (.05, .028, .01, .012), 'iron': (.003, .05, .004, 0), 'cloth': (.004, .05, .004, 0)}
os.makedirs(f'{ROOT}/ue/fine', exist_ok=True)
_h = {}


def height(stuff):
    if stuff not in _h:
        im = bpy.data.images.load(f'{ROOT}/heights/{IDS[stuff]}.png')
        im.colorspace_settings.name = 'Non-Color'
        w, h = im.size
        a = np.empty(w * h * im.channels, np.float32)
        im.pixels.foreach_get(a)
        a = a.reshape(h, w, im.channels)[..., 0]
        lo, mid, hi = np.percentile(a, [2, 50, 98])
        _h[stuff] = np.clip((a - lo) / (hi - lo), -.05, 1.05) - (mid - lo) / (hi - lo)
        bpy.data.images.remove(im)
    return _h[stuff]


def sample(a, u, v):
    """Blender's v runs up, and so do its picture rows."""
    h, w = a.shape
    x, y = (u % 1) * w - .5, (v % 1) * h - .5
    i, j = np.floor(x).astype(int), np.floor(y).astype(int)
    fx, fy = x - i, y - j
    g = lambda jj, ii: a[jj % h, ii % w]
    return (g(j, i) * (1 - fx) + g(j, i + 1) * fx) * (1 - fy) + (g(j + 1, i) * (1 - fx) + g(j + 1, i + 1) * fx) * fy


def noise(p, size, seed=0):
    """Smooth value noise in three dimensions, -1 to 1."""
    q = p / size + seed * 17.3 + 1000
    i = np.floor(q).astype(np.int64)
    f = q - i
    f = f * f * (3 - 2 * f)

    def at(a, b, c):
        n = (i[:, 0] + a) * 374761393 + (i[:, 1] + b) * 668265263 + (i[:, 2] + c) * 2147483647
        n = ((n ^ (n >> 13)) * 1274126177) & 0xffffffff
        return ((n ^ (n >> 16)) & 0xffff) / 32767.5 - 1
    x, y, z = f.T
    L = lambda a, b, t: a + (b - a) * t
    return L(L(L(at(0, 0, 0), at(1, 0, 0), x), L(at(0, 1, 0), at(1, 1, 0), x), y), L(L(at(0, 0, 1), at(1, 0, 1), x), L(at(0, 1, 1), at(1, 1, 1), x), y), z)


def fresh(path):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    _h.clear()
    bpy.ops.import_scene.gltf(filepath=path)
    return [o for o in bpy.context.scene.objects if o.type == 'MESH']


def export(obs, to, materials='EXPORT'):
    bpy.ops.object.select_all(action='DESELECT')
    for o in obs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = obs[0]
    bpy.ops.export_scene.gltf(filepath=to, export_format='GLB', use_selection=True, export_apply=False, export_materials=materials, export_tangents=False, export_animations=False, export_image_format='NONE', export_vertex_color='NONE')


def cut_fine(co, worn, tri, uvs, mat, size):
    """Halve every edge longer than its stuff's size until none is left; neighbours split alike, so no cracks open.
    co, worn: a vertex each; tri (n, 3), uvs (n, 3, k) and mat (n) a triangle each; size a triangle each."""
    for _ in range(40):
        a, b = tri, np.roll(tri, -1, 1)
        far = np.linalg.norm(co[a] - co[b], axis=2)
        long = (far > size[:, None]) & (far >= far.max(1, keepdims=True) * .9999)  # its longest only, or slivers multiply
        if not long.any() or len(tri) > 2600000:
            break
        lo, hi = np.minimum(a, b).astype(np.int64), np.maximum(a, b).astype(np.int64)
        key = lo * len(co) + hi
        cut = np.unique(key[long])
        at = np.searchsorted(cut, key)
        split = (at < len(cut)) & (cut[np.minimum(at, len(cut) - 1)] == key)
        mid = len(co) + at
        u, v = cut // len(co), cut % len(co)
        co, worn = np.concatenate([co, (co[u] + co[v]) / 2]), np.concatenate([worn, (worn[u] + worn[v]) / 2])
        um = (uvs + np.roll(uvs, -1, 1)) / 2
        T, U, M, S = [], [], [], []

        def put(who, *corners):  # a corner is (0, k) for the old corner k, or (1, k) for the middle of edge k
            T.append(np.stack([(mid if m else tri)[who, k] for m, k in corners], 1))
            U.append(np.stack([(um if m else uvs)[who, k] for m, k in corners], 1))
            M.append(mat[who]), S.append(size[who])
        n = split.sum(1)
        put(n == 0, (0, 0), (0, 1), (0, 2))
        for k in range(3):
            k1, k2 = (k + 1) % 3, (k + 2) % 3
            one = (n == 1) & split[:, k]
            put(one, (0, k), (1, k), (0, k2)), put(one, (1, k), (0, k1), (0, k2))
            two = (n == 2) & ~split[:, k]      # edge k stays whole
            put(two, (1, k1), (0, k2), (1, k2)), put(two, (0, k), (0, k1), (1, k1)), put(two, (0, k), (1, k1), (1, k2))
        put(n == 3, (0, 0), (1, 0), (1, 2)), put(n == 3, (1, 0), (0, 1), (1, 1)), put(n == 3, (1, 2), (1, 1), (0, 2)), put(n == 3, (1, 0), (1, 1), (1, 2))
        tri, uvs, mat, size = np.concatenate(T), np.concatenate(U), np.concatenate(M), np.concatenate(S)
    return co, worn, tri, uvs, mat


def built(name):
    o = fresh(f'{ROOT}/ue/glb/{name}.glb')[0]
    me, slots = o.data, [m.name.split('.')[0] for m in o.data.materials]
    bm = bmesh.new()
    bm.from_mesh(me)
    if '_pots_' in name:   # scanned jugs and bowls stand here instead
        bmesh.ops.delete(bm, geom=[f for f in bm.faces if slots[f.material_index] == 'clay'], context='FACES')
    worn, kept = bm.verts.layers.float.new('worn'), bm.faces.layers.int.new('kept')  # first: a new layer makes old references void
    # Cloth overhead is kept apart: it hangs, it is not carved.  Blender: z is up, and south is -y.
    cloth = [f for f in bm.faces if slots[f.material_index] == 'cloth' and name.startswith('B_stall') and f.calc_center_median().z > 2.3]
    lit = [f for f in bm.faces if slots[f.material_index].endswith('_lit')]
    for f in cloth + lit:
        f[kept] = 1
    for k, (stuff, (deep, fine, soft, chip)) in enumerate(CUT.items()):
        mine = lambda: [f for f in bm.faces if not f[kept] and slots[f.material_index] == stuff]
        fs = mine()
        if not fs:
            continue
        # A stuff's own faces are parted from the rest, then closed at their corners.
        bmesh.ops.split(bm, geom=fs)
        bmesh.ops.remove_doubles(bm, verts=list({v for f in mine() for v in f.verts}), dist=.0008)
        bmesh.ops.join_triangles(bm, faces=mine(), angle_face_threshold=.03, angle_shape_threshold=3.2)
        es = {e for f in mine() for e in f.edges}
        sharp = [e for e in es if len(e.link_faces) == 2 and e.calc_face_angle(0) > .6 and min(x.calc_length() for f in e.link_faces for x in f.edges) > soft * 2.4]
        for e in sharp:
            for v in e.verts:
                v[worn] = 1
        if sharp:
            r = bmesh.ops.bevel(bm, geom=sharp, offset=soft, offset_type='OFFSET', segments=2, profile=.6, affect='EDGES', clamp_overlap=False, loop_slide=True, material=-1)
            for v in r['verts']:
                v[worn] = 1
    if cloth:
        mine = lambda: [f for f in bm.faces if f[kept] and slots[f.material_index] == 'cloth']
        bmesh.ops.split(bm, geom=mine())
        bmesh.ops.join_triangles(bm, faces=mine(), angle_face_threshold=.03, angle_shape_threshold=3.2)
    bmesh.ops.triangulate(bm, faces=bm.faces[:])
    bmesh.ops.dissolve_degenerate(bm, edges=bm.edges[:], dist=.0002)
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])
    bm.to_mesh(me)
    bm.free()

    get = lambda c, k, s, t=np.float32: (lambda a: (c.foreach_get(k, a), a.reshape(-1, s) if s > 1 else a)[1])(np.empty(len(c) * s, t))
    layers = [l.name for l in me.uv_layers]
    size = np.array([.035 if k == 'cloth' and name.startswith('B_stall') else CUT[k][1] * 1.5 if k in CUT else 99. for k in slots])
    if '_bread_' in name:
        size[slots.index('plaster')] = .025
    mat = get(me.polygons, 'material_index', 1, np.int32)
    co, wornv, tri, uvs, mat = cut_fine(get(me.vertices, 'co', 3).astype(float), get(me.attributes['worn'].data, 'value', 1).astype(float), get(me.loops, 'vertex_index', 1, np.int32).reshape(-1, 3),
                                        np.concatenate([get(l.data, 'uv', 2) for l in me.uv_layers], 1).reshape(-1, 3, 2 * len(layers)), mat, size[mat])
    if name == 'B_fountain':   # twelve flat sides are drawn out into a true circle
        side = (np.degrees(np.arctan2(co[:, 1], co[:, 0])) + 15) % 30 - 15
        co[:, :2] *= (np.cos(np.radians(side)) / math.cos(math.radians(15)))[:, None]
    if '_bread_' in name:   # each flat-sided loaf makes way for a round one of its size, with a split crust
        crust = mat == slots.index('plaster')
        t, old = tri[crust], uvs[crust]
        loaves = []
        for c in co[t].mean(1):   # a loaf's sides are loose pieces: what lies within a hand's width is one loaf
            near = [l for l in loaves if np.hypot(*(l[0] / l[1] - c)[:2]) < .2]
            if near:
                near[0][0], near[0][1] = near[0][0] + c, near[0][1] + 1
            else:
                loaves.append([c.copy(), 1])
        mids = np.array([l[0] / l[1] for l in loaves])
        whose = np.hypot(co[t].mean(1)[:, 0][:, None] - mids[:, 0], co[t].mean(1)[:, 1][:, None] - mids[:, 1]).argmin(1)
        rng, A, B = np.random.default_rng(3), 40, 16
        quads = np.array([(a + b * A, (a + 1) % A + b * A, (a + 1) % A + (b + 1) * A, a + (b + 1) * A) for b in range(B - 1) for a in range(A)])
        tri, uvs, mat = tri[~crust], uvs[~crust], mat[~crust]
        for k in range(len(mids)):
            v = co[t[whose == k]].reshape(-1, 3)
            lo, hi = v.min(0), v.max(0)
            a, b = np.meshgrid(np.arange(A) / A * 2 * np.pi, np.linspace(-.35, 1, B) ** 1 * np.pi / 2)
            q = np.stack([np.cos(a) * np.cos(b), np.sin(a) * np.cos(b), np.sin(b)], -1).reshape(-1, 3)
            turn, f = rng.random() * 6.28, rng.random(3) * 6.28
            q *= (1 + .035 * np.sin(3 * a + f[0]) * np.cos(b) + .03 * np.sin(5 * b + 2 * a + f[1])).reshape(-1, 1)
            across = q[:, 0] * math.cos(turn) + q[:, 1] * math.sin(turn)
            q[:, 2] -= (.16 * np.exp(-((np.abs(across) - .3) / .07) ** 2) * (q[:, 2] > .4))   # two cuts of the knife
            new = np.array([(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, lo[2] + .02]) + q * np.maximum((hi - lo) * [.5, .5, .8], .05)
            faces = np.concatenate([quads[:, [0, 1, 2]], quads[:, [0, 2, 3]]])
            dye = np.repeat(old[whose == k].reshape(-1, old.shape[2]).mean(0)[None], len(new), 0)
            dye[:, :2] = new[:, :2] * 1.3 + rng.random(2)
            uvs = np.concatenate([uvs, dye[faces]])
            tri = np.concatenate([tri, faces + len(co)])
            mat = np.concatenate([mat, np.full(len(faces), slots.index('plaster'))])
            co, wornv = np.concatenate([co, new]), np.concatenate([wornv, np.zeros(len(new))])
    mats = list(me.materials)
    me = bpy.data.meshes.new(name)
    me.from_pydata(co, [], tri)
    for m in mats:
        me.materials.append(m)
    me.polygons.foreach_set('material_index', mat.astype(np.int32))
    for k, l in enumerate(layers):
        me.uv_layers.new(name=l).data.foreach_set('uv', uvs[..., 2 * k:2 * k + 2].astype(np.float32).ravel())
    me.update()
    o.data = me
    n, vi, uv, slot = len(co), tri.ravel(), uvs[..., :2].reshape(-1, 2), np.repeat(mat, 3)
    no = get(me.vertices, 'normal', 3)
    push = np.zeros(n)
    if name in ('B_waystone', 'B_beacon'):   # runes sit proud of the rough stone, or it would bury them
        push[np.unique(vi[slot == slots.index('plaster_lit')])] = .04
    for k, stuff in enumerate(slots):
        if stuff not in CUT:
            continue
        own = slot == k
        if not own.any():
            continue
        v = np.unique(vi[own])
        hang = (co[v, 2] > 2.3) & name.startswith('B_stall') & (stuff == 'cloth')
        total, many = np.zeros(n), np.zeros(n)
        np.add.at(total, vi[own], sample(height(stuff), uv[own, 0], uv[own, 1]))
        np.add.at(many, vi[own], 1)
        deep, _, _, chip = CUT[stuff]
        p = co[v]
        d = deep * total[v] / np.maximum(many[v], 1)
        # Edges wear back unevenly; nothing stands dead straight.
        d -= chip * np.clip(wornv[v], 0, 1) * np.clip(noise(p, .11, k) * .7 + noise(p, .045, k + 5) * .5 + .15, 0, 1.2)
        push[v] = np.where(hang, 0, d)
        if stuff in ('timber', 'planks', 'fieldstone', 'blocks', 'slate', 'clay', 'thatch'):
            lean = .018 if stuff in ('slate', 'clay', 'thatch') else .01
            co[v] += np.stack([noise(p, .9, 21), noise(p, .9, 22), noise(p, .9, 23)], 1) * lean * (p[:, 2:3] > .25)
        if hang.any():
            w = v[hang]
            q = co[w]
            x0, x1, back, front = q[:, 0].min(), q[:, 0].max(), q[:, 1].max(), q[:, 1].min()
            top = q[:, 2].max()
            t = np.clip((back - q[:, 1]) / (back - front - .02), 0, 1)
            a = (q[:, 0] - x0) / (x1 - x0)
            fall = no[w, 2] < .5   # the valance hangs down in front
            bays = max(1, round((x1 - x0) / 1.3))
            sag = .13 * np.sin(math.pi * t) * (.55 + .45 * np.abs(np.sin(math.pi * a * bays)))
            folds = .022 * np.sin(q[:, 0] * 21 + 2.2 * noise(q, .5, 3)) * (.25 + .75 * t) + .03 * noise(q * [1, .35, 1], .16, 4) + .012 * noise(q, .06, 6)
            edge = np.abs(np.sin(math.pi * a * bays)) * .05 * t
            q[:, 2] -= sag + edge + folds * np.minimum(1, t * 6) * .8
            if fall.any():
                low = q[fall, 2].min()
                down = np.clip((top - q[:, 2]) / max(top - low, .01), 0, 1)
                q[:, 1] -= np.where(fall, .05 * np.sin(q[:, 0] * 17 + noise(q, .3, 8) * 2) * .6, 0)
                rag = np.clip(noise(np.stack([q[:, 0], q[:, 0] * 0, q[:, 0] * 0], 1), .07, 9) * .5 + noise(np.stack([q[:, 0], q[:, 0] * 0, q[:, 0] * 0], 1), .31, 10) * .6, -.4, 1)
                lowest = lambda z: np.clip((low + .22 - z) / .22, 0, 1)
                q[:, 2] += np.where(fall, rag * .07 * lowest(q[:, 2]), 0)
            co[w] = q
    co += no * push[:, None]
    me.vertices.foreach_set('co', co.ravel())
    me.polygons.foreach_set('use_smooth', np.ones(len(me.polygons), bool))
    me.update()
    export([o], f'{ROOT}/ue/fine/{name}.glb', 'EXPORT')
    print('REALMS fine', name, len(me.polygons), 'faces', dict(zip(slots, np.bincount(mat, minlength=len(slots)).tolist())), flush=True)


def scans():
    """Each scanned thing on its own foot; its pictures are brought in once, by their material's name."""
    parts = {'wine_barrel_01': None, 'wooden_crate_01': None, 'wooden_crate_02': None, 'stone_fire_pit': None, 'tree_stump_01': None, 'root_cluster_01': None, 'wicker_basket_01': None, 'wicker_basket_02': None,
             'wooden_bucket_01': None, 'wooden_bucket_02': None, 'jug_01': None, 'ceramic_pot': None, 'wooden_bowl_01': None, 'wooden_table_02': None, 'wooden_stool_01': None, 'wooden_ladder': None, 'wooden_broom': None, 'wooden_lantern_01': None,
             'rock_moss_set_01': 1, 'rock_moss_set_02': 1, 'namaqualand_stones_01': 1, 'nettle_plant': 1, 'weed_plant_02': 1, 'dandelion_01': 1, 'moss_01': 1, 'grass_medium_01': 1, 'grass_medium_02': 1, 'fern_02': 1, 'wooden_barrels_01': ('barrel01', 'barrel02')}
    book = {}
    for i, split in parts.items():
        if ONLY and i not in ONLY:
            continue
        obs = fresh(f'{ROOT}/scans/{i}/{i}.gltf')
        j = json.load(open(f'{ROOT}/scans/{i}/{i}.gltf'))
        for m in j['materials']:
            pic = lambda t: t and j['images'][j['textures'][t['index']]['source']]['uri']
            b = m['pbrMetallicRoughness']
            book[m['name']] = {'scan': i, 'C': pic(b.get('baseColorTexture')), 'N': pic(m.get('normalTexture')), 'M': pic(b.get('metallicRoughnessTexture')), 'leaf': m.get('alphaMode') in ('MASK', 'BLEND')}
        for o in obs:  # glass and lamps go: our own lights stand for them
            bm = bmesh.new()
            bm.from_mesh(o.data)
            gone = [f for f in bm.faces if 'glass' in o.data.materials[f.material_index].name]
            bmesh.ops.delete(bm, geom=gone, context='FACES')
            bm.to_mesh(o.data)
            bm.free()
        groups = [(i, obs)] if not split else [(o.name.replace('_LOD0', ''), [o]) for o in obs if split == 1 or o.name.endswith(split)]
        for name, g in groups:
            lo, hi = np.full(3, 1e9), np.full(3, -1e9)
            for o in g:
                w = o.matrix_world.copy()
                o.parent = None
                o.data.transform(w)
                o.matrix_world.identity()
                c = np.array([v.co for v in o.data.vertices])
                lo, hi = np.minimum(lo, c.min(0)), np.maximum(hi, c.max(0))
            mid = (lo + hi) / 2
            for o in g:
                for v in o.data.vertices:
                    v.co = (v.co[0] - mid[0], v.co[1] - mid[1], v.co[2] - lo[2])
            bpy.ops.object.select_all(action='DESELECT')
            for o in g:
                o.select_set(True)
            bpy.context.view_layer.objects.active = g[0]
            if len(g) > 1:
                bpy.ops.object.join()
            o = bpy.context.view_layer.objects.active
            o.name = o.data.name = 'S_' + name
            export([o], f'{ROOT}/ue/fine/S_{name}.glb', 'EXPORT')
            book['S_' + name] = {'size': [round(float(v), 3) for v in hi - lo], 'slots': [m.name for m in o.data.materials]}
        print('REALMS scan', i, [n for n, _ in groups], flush=True)
    json.dump(book, open(f'{ROOT}/ue/scans.json', 'w'), indent=1)


if WHAT == 'scans':
    scans()
else:
    names = ONLY or sorted(f[:-4] for f in os.listdir(f'{ROOT}/ue/glb') if f.startswith('B_'))
    for n in names:
        built(n)

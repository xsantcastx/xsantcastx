"""
wild.py: what lies about beyond the river, where no model of ours or scan at hand would do. Runs inside Blender 5:

  blender -b --factory-startup -P wild.py -- <data folder>

Stone and wood (a fallen arch, two crosses, a rotten fence, the cart with its wheel off) go to ue/glb/, for detail.py to carve;
bones, toadstools, ivy, flowers and embers are finished here, in ue/fine/. Every piece is modelled by this file or is our own
model taken apart; dyes lie in the spare UV sets 1 and 2, as `lay_out.py prep` puts them.
"""
import math
import os
import sys

import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

ROOT = os.path.abspath(sys.argv[sys.argv.index('--') + 1])
GLB, FINE = f'{ROOT}/ue/glb', f'{ROOT}/ue/fine'
os.makedirs(FINE, exist_ok=True)
V = lambda *a: np.array(a, float)


class Thing:
    """Faces gathered by stuff; each corner brings its own place on the picture and its dye."""
    def __init__(self, seed=1):
        self.rng, self.co, self.faces, self.uv, self.dye, self.mat, self.slots = np.random.default_rng(seed), [], [], [], [], [], []

    def add(self, stuff, co, faces, dye, span=1.4, uv=None):
        if stuff not in self.slots:
            self.slots.append(stuff)
        co = np.asarray(co, float)
        off = self.rng.random(2) * 3
        n0 = len(self.co)
        self.co += list(co)
        for f in faces:
            p = co[list(f)]
            n = np.abs(np.cross(p[1] - p[0], p[2] - p[0]))
            a, b = [(1, 2), (0, 2), (0, 1)][int(n.argmax())]
            self.faces.append([i + n0 for i in f])
            self.uv.append([(q[a] / span + off[0], q[b] / span + off[1]) for q in p] if uv is None else [uv[i] for i in f])
            self.dye.append([dye] * len(f) if np.ndim(dye) == 1 else [dye[i] for i in f])
            self.mat.append(self.slots.index(stuff))

    def box(self, stuff, mid, size, turn=(0, 0, 0), dye=(.7, .7, .7), rough=.0, span=1.4, taper=1.):
        """A block about its middle; turn in degrees about x, y and z; `rough` moves its corners."""
        r = np.array(Matrix.Rotation(math.radians(turn[2]), 3, 'Z') @ Matrix.Rotation(math.radians(turn[1]), 3, 'Y') @ Matrix.Rotation(math.radians(turn[0]), 3, 'X'))
        c = np.array([(x, y, z) for z in (-.5, .5) for y in (-.5, .5) for x in (-.5, .5)]) * size
        c[4:, :2] *= taper
        c += self.rng.uniform(-rough, rough, (8, 3))
        self.add(stuff, c @ r.T + np.asarray(mid), [(0, 2, 3, 1), (4, 5, 7, 6), (0, 1, 5, 4), (2, 6, 7, 3), (0, 4, 6, 2), (1, 3, 7, 5)], dye, span)

    def tube(self, stuff, path, radii, dye, sides=8, span=.6, flat=1.):
        """A rod along a path, closed at both ends."""
        path, radii = np.asarray(path, float), np.broadcast_to(np.asarray(radii, float), (len(path),))
        t = np.gradient(path, axis=0)
        t /= np.linalg.norm(t, axis=1)[:, None]
        ref = V(0, 0, 1) if abs(t[:, 2]).mean() < .8 else V(1, 0, 0)
        a = np.arange(sides) / sides * 2 * math.pi
        co = []
        for p, d, r in zip(path, t, radii):
            s = np.cross(d, ref)
            s /= np.linalg.norm(s)
            u = np.cross(s, d)
            co += [p + r * (math.cos(q) * s + flat * math.sin(q) * u) for q in a]
        n = len(path)
        co += [path[0], path[-1]]
        f = [(i * sides + k, i * sides + (k + 1) % sides, (i + 1) * sides + (k + 1) % sides, (i + 1) * sides + k) for i in range(n - 1) for k in range(sides)]
        f += [(n * sides, (k + 1) % sides, k) for k in range(sides)] + [(n * sides + 1, (n - 1) * sides + k, (n - 1) * sides + (k + 1) % sides) for k in range(sides)]
        self.add(stuff, co, f, dye, span)

    def lathe(self, stuff, profile, at, tip, dyes, sides=20, squash=1.):
        """A turned shape: (radius, height) pairs, its axis leaning by `tip`; a dye for each ring."""
        a = np.arange(sides) / sides * 2 * math.pi
        co, dye = [], []
        for (r, z), d in zip(profile, dyes):
            co += [V(at[0] + tip[0] * z + r * math.cos(q), at[1] + tip[1] * z + r * math.sin(q) * squash, at[2] + z) for q in a]
            dye += [d] * sides
        f = [(i * sides + k, i * sides + (k + 1) % sides, (i + 1) * sides + (k + 1) % sides, (i + 1) * sides + k) for i in range(len(profile) - 1) for k in range(sides)]
        self.add(stuff, co, f, dye, .5)

    def save(self, name, folder, smooth=False):
        bpy.ops.object.select_all(action='DESELECT')
        me = bpy.data.meshes.new(name)
        me.from_pydata([tuple(c) for c in self.co], [], self.faces)
        for s in self.slots:
            m = bpy.data.materials.new(s)
            m.name = s
            me.materials.append(m)
        me.polygons.foreach_set('material_index', self.mat)
        uv, dye = np.concatenate([np.array(u, float) for u in self.uv]), np.concatenate([np.array(d, float) for d in self.dye])
        # The writer turns v over, so each second number is turned over here first.
        for k, a in (('a', uv), ('b', np.stack([dye[:, 0], 1 - dye[:, 1]], 1)), ('c', np.stack([dye[:, 2], np.ones(len(dye))], 1))):
            me.uv_layers.new(name=k).data.foreach_set('uv', a.astype(np.float32).ravel())
        me.polygons.foreach_set('use_smooth', [smooth] * len(me.polygons))
        me.validate()
        o = bpy.data.objects.new(name, me)
        bpy.context.scene.collection.objects.link(o)
        o.select_set(True)
        bpy.context.view_layer.objects.active = o
        bpy.ops.export_scene.gltf(filepath=f'{folder}/{name}.glb', export_format='GLB', use_selection=True, export_materials='EXPORT', export_tangents=False, export_animations=False, export_image_format='NONE', export_vertex_color='NONE')
        print('REALMS wild', name, len(me.polygons), 'faces', flush=True)
        return o


bpy.ops.wm.read_factory_settings(use_empty=True)
STONE = lambda r: tuple(V(1.35, 1.31, 1.24) * r.uniform(.72, 1.08))
OLD = lambda r: tuple(V(.72, .67, .59) * r.uniform(.75, 1.1))
BONE = (1.25, 1.12, .88)


# ---------------------------------------------------------------- the arch of a small chapel: one pier whole, the other down
def arch():
    t, r = Thing(4), np.random.default_rng(4)
    half, deep, spring, ring = 1.15, .62, 1.95, .46   # half the opening, the wall's thickness, where the curve begins, how deep the ring is

    def pier(x, high):
        z = 0
        while z < high:
            h = r.uniform(.26, .34)
            if int(z * 10) % 2:
                t.box('blocks', (x, 0, z + h / 2), (.74, deep, h - .012), (0, 0, r.uniform(-1.5, 1.5)), STONE(r), .012, 1.6)
            else:
                for s in (-1, 1):
                    t.box('blocks', (x + s * .187, 0, z + h / 2), (.365, deep, h - .012), (0, 0, r.uniform(-1.5, 1.5)), STONE(r), .012, 1.6)
            z += h
        return z
    left = pier(-half - .37, spring)
    pier(half + .37, .95)
    t.box('blocks', (-half - .37, 0, left + .07), (.92, deep + .16, .15), (0, 0, 0), STONE(r), .01, 1.6)   # the ledge the curve springs from
    n = 11
    for i in range(7):   # the stones that still hold, past the crown by one
        a = math.pi - (i + .5) / n * math.pi
        m = half + ring / 2
        t.box('blocks', (m * math.cos(a), 0, left + .14 + m * math.sin(a)), (ring, deep * r.uniform(.96, 1.03), m * math.pi / n * .985), (0, -math.degrees(a), 0), STONE(r), .012, 1.6)
    for x, z, w in ((-1.95, 2.25, .5), (-1.72, 2.57, .6), (-2.15, 2.56, .36), (-1.5, 2.88, .5), (-1.98, 2.86, .42), (-1.25, 3.17, .46), (-1.68, 3.16, .36)):   # what is left of the wall above
        t.box('blocks', (x, 0, z + .02), (w, deep * .9, .3), (0, 0, r.uniform(-3, 3)), STONE(r), .015, 1.6)
    for i, x in enumerate((-2.15, -2.62, -3.02)):   # and beside it, stepping down
        z = 0
        while z < (1.95, 1.3, .6)[i]:
            t.box('blocks', (x, 0, z + .15), (.46, deep * .92, .29), (0, 0, r.uniform(-2, 2)), STONE(r), .014, 1.6)
            z += .3
    for x, y, z, a, b, c in ((.35, -.75, .17, 12, 8, 24), (.95, -1.05, .2, 70, 5, 60), (-.1, -1.3, .16, 4, -14, 105), (1.35, -.62, .2, 20, 66, 10), (.6, .78, .17, -9, 6, 150), (1.95, -.9, .18, 8, 30, 40), (1.0, -.5, .5, 25, 20, 80), (2.3, .3, .15, 5, 5, 12)):
        t.box('blocks', (x, y, z), (ring, .5, .42), (a, b, c), STONE(r), .03, 1.6)
    for _ in range(26):   # rubble
        s = r.uniform(.07, .19)
        t.box('blocks', (r.normal(.8, .8), r.normal(-.5, .7), s * .3), (s, s * r.uniform(.6, 1), s * .8), tuple(r.uniform(-40, 40, 3)), STONE(r), .02, 1.6)
    return t.save('B_arch', GLB)


def crosses():
    for k, (high, arm, tilt, snapped) in enumerate(((1.45, .92, 3, False), (1.2, .8, -9, True))):
        t, r = Thing(20 + k), np.random.default_rng(20 + k)
        t.box('timber', (0, 0, high / 2 - .15), (.13, .10, high + .3), (0, 0, 2), OLD(r), .012, 1.1)
        if snapped:
            t.box('timber', (-.17, -.07, high * .72), (.5, .06, .12), (0, tilt, 0), OLD(r), .01, 1.1)
            t.box('timber', (.42, -.35, .05), (.42, .06, .12), (80, 4, 38), OLD(r), .01, 1.1)
        else:
            t.box('timber', (0, -.075, high * .7), (arm, .06, .13), (0, tilt, 0), OLD(r), .012, 1.1)
        for i in range(4):   # cord about the joint
            t.box('cloth', (0, -.03, high * (.72 if snapped else .7) - .045 + i * .03), (.19, .2, .018), (0, 38 if i % 2 else -38, 0), (.5, .42, .3), .003, .5)
        for _ in range(9):
            a, d, s = r.random() * 6.28, r.uniform(.1, .3), r.uniform(.08, .17)
            t.box('fieldstone', (math.cos(a) * d, math.sin(a) * d, s * .3), (s, s * .8, s * .7), tuple(r.uniform(-30, 30, 3)), STONE(r), .02, 1.2)
        t.save(f'B_cross_{k}', GLB)


def fence():
    """Three posts' width of fence that nobody has mended."""
    t, r = Thing(31), np.random.default_rng(31)
    lean = [(4, 3), (-9, 12), (3, -6), (14, -3)]
    for i, (a, b) in enumerate(lean):
        h = (1.15, .95, 1.2, .6)[i]
        t.box('timber', (-1.2 + i * .8, 0, h / 2 - .12), (.11, .11, h + .24), (a, b, r.uniform(-9, 9)), OLD(r), .014, 1.1)
    for mid, size, turn in (((-.78, -.08, .84), (.95, .045, .11), (2, 5, 1)), ((-.45, -.09, .44), (1.75, .045, .11), (-2, 11, -2)), ((.75, -.3, .07), (1.5, .11, .045), (3, 2, 17)), ((.62, -.07, .75), (.8, .045, .1), (0, 34, 3)), ((-.5, .55, .04), (.9, .1, .04), (0, 2, -35))):
        t.box('timber', mid, size, turn, OLD(r), .012, 1.1)
    t.save('B_fence_rot', GLB)


def cart():
    """Our own cart, its near wheel off and its corner in the mud."""
    bpy.ops.import_scene.gltf(filepath=f'{GLB}/B_cart.glb')
    o = next(o for o in bpy.context.selected_objects if o.type == 'MESH')
    me = o.data
    me.transform(o.matrix_world)
    co = np.array([v.co for v in me.vertices])
    root = list(range(len(co)))   # which pieces hang together, by corners that lie on one another

    def top(i):
        while root[i] != i:
            root[i] = root[root[i]]
            i = root[i]
        return i
    seen = {}
    for i, c in enumerate(np.round(co, 3)):
        root[top(i)] = top(seen.setdefault(tuple(c), i))
    for p in me.polygons:
        for a in p.vertices[1:]:
            root[top(a)] = top(p.vertices[0])
    owner = np.array([top(i) for i in range(len(co))])
    side = co[:, 1].min()
    wheel, sacks = np.zeros(len(co), bool), np.zeros(len(co), bool)
    slots = [m.name.split('.')[0] for m in me.materials]
    for p in me.polygons:
        if slots[p.material_index] == 'cloth':
            sacks[list(p.vertices)] = True
    for k in np.unique(owner):
        own = owner == k
        q = co[own]
        if q[:, 1].max() < side + .2 and np.ptp(q[:, 0]) < 1.25 and q[:, 2].max() < 1.25 and abs(q[:, 0].mean()) < .7 and not sacks[own].any():
            wheel |= own
    hub = (co[wheel].min(0) + co[wheel].max(0)) / 2
    print('REALMS wheel', int(wheel.sum()), 'of', len(co), hub.round(2), 'reach', np.ptp(co[wheel], 0).round(2))
    new = co.copy()
    flat = np.array(Matrix.Rotation(math.radians(84), 3, 'X'))
    new[wheel] = (co[wheel] - hub) @ flat.T + V(-1.0, side - .62, .11)
    rest = ~wheel
    tip = np.array(Matrix.Rotation(math.radians(19), 3, 'X') @ Matrix.Rotation(math.radians(5), 3, 'Y'))
    foot = V(0, co[:, 1].max(), 0)
    new[rest] = (co[rest] - foot) @ tip.T + foot
    new[rest, 2] -= np.percentile(new[rest & ~sacks, 2], .5) + .06
    gone = set(np.unique(owner[sacks]))   # the load was taken, all but three sacks that slid to the low side
    t = Thing(41)
    uv, d1, d2 = (me.uv_layers[i].data for i in range(3))
    for p in me.polygons:
        vs = list(p.vertices)
        if owner[vs[0]] in gone:
            continue
        s = slots[p.material_index]
        if s not in t.slots:
            t.slots.append(s)
        n0 = len(t.co)
        t.co += [new[v] for v in vs]
        t.faces.append(list(range(n0, n0 + len(vs))))
        t.uv.append([tuple(uv[i].uv) for i in p.loop_indices])
        t.dye.append([(d1[i].uv[0] * .72, (1 - d1[i].uv[1]) * .7, d2[i].uv[0] * .68) for i in p.loop_indices])
        t.mat.append(t.slots.index(s))
    r = np.random.default_rng(41)
    deck = new[rest & ~sacks]
    floor = np.percentile(deck[(np.abs(deck[:, 0]) < 1.2) & (np.abs(deck[:, 1]) < .5)][:, 2], 30)
    t.save('B_cart_broken', GLB)
    t = Thing(42)
    for x, y, turn, lift in ((-.52, .50, 100, 0), (.02, .46, 72, 0), (.50, .52, 118, 0), (-.24, .40, 15, .2)):
        sack(t, r, (x, side * y, floor + .02 + lift), turn)
    t.save('B_sacks', FINE, True)


def sack(t, r, at, turn):
    """A grain sack on its side: two ears at the sewn end, folds that run to the tied neck, a frill beyond the cord."""
    A, B = 48, 34
    a, b = np.meshgrid(np.arange(A) / A * 2 * math.pi, np.linspace(0, 1, B))
    wide = np.interp(b, [0, .05, .25, .5, .72, .84, .89, .94, 1], [.20, .215, .205, .20, .165, .07, .04, .075, .10])
    high = np.interp(b, [0, .05, .25, .5, .72, .84, .89, .94, 1], [.012, .05, .125, .135, .11, .055, .035, .045, .05])
    c, n = np.cos(a), np.sin(a)
    fold = np.clip((b - .45) / .4, 0, 1) * (b < .93) + .6 * (b >= .93)
    k = 1 + .10 * fold * np.sin(9 * a + 2 * np.sin(b * 9 + x_(at))) + .05 * np.sin(4 * a + b * 11 + at[0] * 7) + .03 * np.sin(11 * b + 3 * a)
    X, Y, Z = -.32 + .62 * b + .05 * np.abs(c) ** 6 * (b < .06) * -1, wide * np.sign(c) * np.abs(c) ** .8 * k, high * np.sign(n) * np.abs(n) ** .85 * k
    Z = np.where(Z < 0, Z * .55, Z) + .07 - .02 * np.sin(b * math.pi * 1.1)   # it has settled flat below
    q = np.stack([X, Y, Z], -1).reshape(-1, 3)
    ca, sa = math.cos(math.radians(turn)), math.sin(math.radians(turn))
    q = np.stack([q[:, 0] * ca - q[:, 1] * sa, q[:, 0] * sa + q[:, 1] * ca, q[:, 2]], 1) * 1.12 + np.asarray(at)
    f = [(i * A + j, i * A + (j + 1) % A, (i + 1) * A + (j + 1) % A, (i + 1) * A + j)[::-1] for i in range(B - 1) for j in range(A)] + [tuple(range(A)), tuple(range((B - 1) * A, B * A))[::-1]]
    if sum(float(np.dot(q[g[0]] - at, np.cross(q[g[j]] - at, q[g[j + 1]] - at))) for g in f for j in range(1, len(g) - 1)) < 0:
        f = [g[::-1] for g in f]   # its outside outward
    hue = V(.62, .47, .29) * r.uniform(.8, 1.1)
    shade = np.where(np.abs(b - .89) < .03, .45, 1).reshape(-1, 1)   # the cord
    t.add('cloth', q, f, hue[None] * shade, .5)


def x_(at):
    return at[0] * 5


# ---------------------------------------------------------------- graves
def tombs():
    """Gravestones somebody once took trouble over: sawn and cut, then a hundred winters."""
    def noise(p, size, seed):
        q = p / size + seed * 9.7 + 100
        i = np.floor(q)
        f = q - i
        f = f * f * (3 - 2 * f)
        h = lambda a, b, c: np.mod(np.sin((i[:, 0] + a) * 127.1 + (i[:, 1] + b) * 311.7 + (i[:, 2] + c) * 74.7) * 43758.5453, 1)
        L = lambda a, b, t: a + (b - a) * t
        return L(L(L(h(0, 0, 0), h(1, 0, 0), f[:, 0]), L(h(0, 1, 0), h(1, 1, 0), f[:, 0]), f[:, 1]), L(L(h(0, 0, 1), h(1, 0, 1), f[:, 0]), L(h(0, 1, 1), h(1, 1, 1), f[:, 0]), f[:, 1]), f[:, 2])

    def slab(t, r, outline, thick, cut=None, place=None, hue=(1.05, 1.03, .96), seed=1):
        n = len(outline)
        me = bpy.data.meshes.new('slab')
        me.from_pydata([(x, y, z) for y in (-thick / 2, thick / 2) for x, z in outline], [], [tuple(range(n)), tuple(range(2 * n - 1, n - 1, -1))] + [(i, i + n, (i + 1) % n + n, (i + 1) % n) for i in range(n)])
        o = bpy.data.objects.new('slab', me)
        bpy.context.scene.collection.objects.link(o)
        bpy.context.view_layer.objects.active = o
        m = o.modifiers.new('r', 'REMESH')
        m.mode, m.voxel_size = 'VOXEL', .012
        e = o.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
        p, f = np.array([v.co for v in e.vertices]), [tuple(q.vertices) for q in e.polygons]
        nor = np.array([v.normal for v in e.vertices])
        bpy.data.objects.remove(o)
        front = nor[:, 1] < -.75
        depth = cut(p[:, 0], p[:, 2]) * front if cut else np.zeros(len(p))
        edge = 1 - np.abs(nor).max(1)
        worn = .012 * np.clip(noise(p, .09, seed) * 1.5 - .5, 0, 1) * (edge > .05) + .006 * (noise(p, .16, seed + 1) - .5) + .004 * (noise(p, .04, seed + 2) - .5)
        bitten = .035 * np.clip((noise(p, .22, seed + 3) - .72) * 4, 0, 1) * (edge > .02)
        p = p - nor * (worn + bitten)[:, None]
        p[:, 1] += depth
        big, small = noise(p, .3, seed + 4), noise(p, .07, seed + 5)
        moss = np.clip((big * .6 + small * .4 + .22 * np.clip(nor[:, 2], 0, 1) + .25 * np.clip(.25 - p[:, 2], 0, .25) * 4 - .53) * 5, 0, 1)
        col = np.array(hue)[None] * (.66 + .5 * big + .22 * small)[:, None] * (1 - .55 * np.clip(depth / .014, 0, 1))[:, None]
        pale = np.clip((noise(p, .055, seed + 6) - .72) * 7, 0, 1)[:, None] * .5   # lichen
        col = col * (1 - pale) + V(1.5, 1.5, 1.25) * pale
        col = col * (1 - .8 * moss[:, None]) + V(.30, .36, .15) * .8 * moss[:, None]
        if place is not None:
            p = place(p)
        t.add('cut', p, f, col * .125, .9)
    arc = lambda cx, cz, r, a, b, n=14: [(cx + r * math.cos(q), cz + r * math.sin(q)) for q in np.linspace(math.radians(a), math.radians(b), n)]
    bar = lambda x, z, x0, x1, z0, z1, soft=.008: np.clip(np.minimum(np.minimum(x - x0, x1 - x), np.minimum(z - z0, z1 - z)) / soft, 0, 1)
    cross = lambda x, z, c, s=1.: np.maximum(bar(x, z, -.032 * s, .032 * s, c - .24 * s, c + .17 * s), bar(x, z, -.13 * s, .13 * s, c + .02 * s, c + .08 * s)) * .016
    lines = lambda x, z, top, n, w: sum(bar(x, z, -w * (1 - .25 * (i % 2)), w, top - i * .075, top - i * .075 + .018, .005) * (np.sin(x * 130 + i * 9) > -.35) for i in range(n)) * .009   # words nobody reads any more
    rim = lambda d: .010 * np.clip(1 - np.abs(d - .045) / .012, 0, 1)
    for k in range(5):
        t, r = Thing(100 + k), np.random.default_rng(100 + k)
        if k == 0:     # rounded, a cross cut in
            w, h = .33, .72
            slab(t, r, [(-w, -.3), (w, -.3)] + arc(0, h, w, 0, 180, 24), .11, lambda x, z: np.maximum(np.maximum(cross(x, z, .76), lines(x, z, .42, 4, .2)), rim(np.where(z > h, w - np.hypot(x, z - h), w - np.abs(x)))), seed=3)
        elif k == 1:   # a plain slab
            slab(t, r, [(-.29, -.3), (.29, -.3), (.285, .86), (.25, .9), (-.24, .92), (-.285, .87)], .10, lambda x, z: lines(x, z, .66, 5, .19), hue=(.9, .92, .92), seed=11)
        elif k == 2:   # shouldered, its head a small arch
            slab(t, r, [(-.34, -.3), (.34, -.3), (.34, .74)] + arc(.27, .74, .07, 0, 90, 6)[1:] + [(.22, .81)] + arc(0, .81, .22, 0, 180, 18) + [(-.27, .81), (-.34, .74)], .12, lambda x, z: np.maximum(cross(x, z, .80, .8), lines(x, z, .50, 4, .22)), hue=(1.0, .95, .84), seed=21)
        elif k == 3:   # broken in two: the foot stands, the head lies before it
            jag = [(.31, .46), (.2, .40), (.12, .47), (.02, .42), (-.1, .51), (-.2, .47), (-.31, .56)]
            slab(t, r, [(-.31, -.3), (.31, -.3)] + jag, .11, lambda x, z: lines(x, z, .34, 3, .19), seed=31)
            tip = np.array(Matrix.Rotation(math.radians(17), 3, 'Z') @ Matrix.Rotation(math.radians(-83), 3, 'X'))
            slab(t, r, jag[::-1] + arc(0, .74, .31, 0, 180, 24), .11, lambda x, z: cross(x, z, .78), lambda p: (p - V(0, 0, .7)) @ tip.T + V(.16, -.62, .09), seed=33)
        else:          # a standing cross with a ring
            o = [(-.085, -.3), (.085, -.3), (.075, .62), (.27, .62), (.27, .78), (.075, .78), (.07, 1.02), (-.07, 1.02), (-.075, .78), (-.27, .78), (-.27, .62), (-.075, .62)]
            slab(t, r, o, .12, lambda x, z: np.maximum(bar(x, z, -.022, .022, .1, .94), bar(x, z, -.2, .2, .682, .718)) * .011, seed=41)
            ring = np.linspace(0, 2 * math.pi, 41)
            t.tube('cut', np.stack([.185 * np.cos(ring), ring * 0, .70 + .185 * np.sin(ring)], 1), .034, (.145, .145, .13), 8)
            t.box('cut', (0, 0, .03), (.52, .36, .2), (0, 0, 4), (.10, .105, .085), .02, .9, .8)
        t.save(f'B_tomb_{k}', FINE, True)
    t, r = Thing(120), np.random.default_rng(120)   # the earth over somebody, sunk in the middle
    n, m = 60, 34
    u, v = np.meshgrid(np.linspace(-1, 1, n), np.linspace(-1, 1, m))
    d = (np.abs(u) ** 3 + np.abs(v) ** 2.4) ** .45
    p = np.stack([v * .46, -.84 + u * .88, 0 * u], -1).reshape(-1, 3)
    z = np.clip(1 - d, 0, 1).ravel() ** .6 * .17 * (1 - .25 * np.exp(-(u.ravel() ** 2 + v.ravel() ** 2) * 5)) + (noise(p, .13, 50) - .5) * .05 + (noise(p, .055, 51) - .5) * .06
    p[:, 2] = z - .035
    dark = .25 + .9 * noise(p, .09, 52) * noise(p, .045, 53) + .5 * noise(p, .2, 54)
    t.add('cut', p, [(i * n + j, (i + 1) * n + j, (i + 1) * n + j + 1, i * n + j + 1) for i in range(m - 1) for j in range(n - 1)], V(.088, .054, .030)[None] * dark[:, None], .7)
    t.save('B_mound', FINE, True)


# ---------------------------------------------------------------- bones
def skull(t, at, turn, size=1.):
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=5, radius=1)
    b = bpy.context.active_object
    p = np.array([v.co for v in b.data.vertices])
    f = [tuple(q.vertices) for q in b.data.polygons]
    bpy.data.objects.remove(b)
    x, y, z = p.T   # the face looks to -y
    g = lambda cx, cz, wx, wz: np.exp(-((x - cx) / wx) ** 2 - ((z - cz) / wz) ** 2) * (y < .15)
    S = lambda a, b, v: (lambda q: q * q * (3 - 2 * q))(np.clip((v - a) / (b - a), 0, 1))
    face = S(.15, -.5, y)
    low = S(-.15, -.75, z)
    q = p * [.074, .094, .074]
    q[:, 0] *= 1 - .20 * low - .06 * face * S(.2, -.3, z)
    q[:, 2] -= .034 * low * face
    q[:, 1] -= .010 * low * face
    q[:, 1] += .030 * S(.1, .8, -z) * (1 - face)            # the jaw's end, well before the back of the head
    dent = .046 * (g(-.44, -.05, .27, .25) + g(.44, -.05, .27, .25)) + .026 * g(0, -.44, .13, .15)
    dent -= .008 * (g(-.42, .18, .30, .09) + g(.42, .18, .30, .09)) + .007 * (g(-.72, -.38, .17, .10) + g(.72, -.38, .17, .10))
    dent += .005 * (np.sin(x * 40) > .5) * (np.abs(z + .78) < .13) * face
    dent += .010 * np.exp(-((z + .80) / .035) ** 2) * face   # between the rows of teeth
    q[:, 1] += dent
    dark = np.clip(1 - 26 * np.clip(dent, 0, 1), .10, 1)
    r = np.array(Matrix.Rotation(math.radians(turn[2]), 3, 'Z') @ Matrix.Rotation(math.radians(turn[1]), 3, 'Y') @ Matrix.Rotation(math.radians(turn[0]), 3, 'X'))
    t.add('plaster', q * size @ r.T + np.asarray(at), f, np.array(BONE)[None] * dark[:, None], .5)


def bone(t, a, b, r=.014):
    a, b = np.asarray(a, float), np.asarray(b, float)
    s = np.linspace(0, 1, 11)[:, None]
    t.tube('plaster', a + (b - a) * s + V(0, 0, 1) * np.sin(s * math.pi) * .012, r * np.array([1.2, 2, 1.7, 1.1, 1, .95, 1, 1.1, 1.7, 2, 1.2]), tuple(np.array(BONE) * t.rng.uniform(.75, 1)), 10)


def bones():
    t = Thing(51)
    skull(t, (0, 0, .085), (-44, 9, 8), 1.15)   # fallen back, its face to the sky
    t.save('B_skull', FINE, True)
    t, r = Thing(52), np.random.default_rng(52)   # one who was never buried: spine along x, half sunk
    n = 15
    spine = np.stack([np.linspace(0, .62, n), .04 * np.sin(np.linspace(0, 3, n)), np.full(n, .05)], 1)
    for p in spine:
        t.tube('plaster', [p - V(.014, 0, 0), p + V(.014, 0, 0)], .026, tuple(np.array(BONE) * r.uniform(.7, .95)), 8)
        t.tube('plaster', [p, p + V(-.012, 0, .05)], .008, tuple(np.array(BONE) * .85), 6)
    for i in range(9):
        c = spine[2 + i]
        w = .155 - .006 * abs(i - 5) ** 1.5
        for s in (-1, 1):
            if (i, s) in ((2, 1), (6, -1), (7, 1)):
                continue
            a = np.linspace(.05, 1 if i % 3 else .74, 12) * 2.65
            rib = np.stack([c[0] + .045 * a / 2.65 * (i - 4) / 4 + .02 * a, c[1] + s * w * np.sin(a), c[2] + .006 + .10 * (1 - np.cos(a))], 1)
            t.tube('plaster', rib, .0085, tuple(np.array(BONE) * r.uniform(.75, 1.02)), 6, flat=1.5)
    for s in (-1, 1):   # hips
        a = np.linspace(0, 2.6, 9)
        t.tube('plaster', np.stack([.66 + .07 * np.cos(a), s * (.03 + .1 * np.sin(a)), .05 + .035 * a], 1), .02, tuple(np.array(BONE) * .85), 8, flat=.6)
    bone(t, (.74, .12, .04), (1.13, .24, .03), .016), bone(t, (.72, -.13, .04), (1.02, -.36, .03), .016)
    bone(t, (1.16, .25, .03), (1.5, .12, .025), .012), bone(t, (.05, .24, .03), (.3, .42, .03), .012), bone(t, (-.02, -.2, .03), (-.1, -.5, .03), .012), bone(t, (.5, -.5, .02), (.72, -.62, .02), .010)
    skull(t, (-.24, .05, .08), (-44, 12, 250), 1.1)
    t.save('B_ribs', FINE, True)


# ---------------------------------------------------------------- what grows
def toadstools():
    for k, (many, hue) in enumerate(((19, V(.62, .24, .13)), (15, V(.62, .50, .34)))):
        t, r = Thing(60 + k), np.random.default_rng(60 + k)
        for i in range(many):
            a, d = r.random() * 6.28, .05 + .24 * math.sqrt(r.random())
            s, tip = r.uniform(.45, 1.15) * (1.15 if i < 3 else .8), r.uniform(-.22, .22, 2)
            c, pale = hue * r.uniform(.6, 1.15), V(.8, .72, .58)
            h, w = .125 * s * r.uniform(.8, 1.3), .078 * s
            prof = [(.017 * s, -.02), (.012 * s, h * .4), (.011 * s, h * .92), (w * .55, h * .90), (w * .97, h * .86), (w, h * .90), (w * .95, h * .97), (w * .74, h + .012 * s), (w * .36, h + .020 * s), (.001, h + .030 * s)]
            t.lathe('plaster', prof, (d * math.cos(a), d * math.sin(a), 0), tip, [pale, pale, pale * .8, pale * .35, pale * .3, c * .8, c * .9, c, c * 1.1, c * 1.15], 22)
        t.save(f'B_toadstools_{k}', FINE, True)


def flowers():
    """A handful of pale stars on thin stalks, gone by morning."""
    for k in range(2):
        t, r = Thing(70 + k), np.random.default_rng(70 + k)
        for i in range(13):
            a, d, h = r.random() * 6.28, .30 * math.sqrt(r.random()), r.uniform(.16, .34)
            x, y = d * math.cos(a), d * math.sin(a)
            lean = r.uniform(-.07, .07, 2)
            path = np.stack([x + lean[0] * np.linspace(0, 1, 4) ** 2, y + lean[1] * np.linspace(0, 1, 4) ** 2, np.linspace(0, h, 4)], 1)
            t.tube('plaster', path, .0035, (.25, .36, .14), 5)
            top, s, turn = path[-1], r.uniform(.026, .042), r.random() * 6.28
            out = V(lean[0] * 3, lean[1] * 3, 1)
            out /= np.linalg.norm(out)
            e1 = np.cross(out, V(0, 1, 0))
            e1 /= np.linalg.norm(e1)
            e2 = np.cross(out, e1)
            dye = V(1.75, 1.8, 2.0) * r.uniform(.8, 1.05) if k == 0 else V(1.5, 1.35, 1.9) * r.uniform(.8, 1.05)
            for q in range(5):
                b = turn + q * 1.2566
                ax, sd = math.cos(b) * e1 + math.sin(b) * e2, -math.sin(b) * e1 + math.cos(b) * e2
                co = [top, top + s * (.55 * ax + .30 * sd) + out * .004, top + s * (1.05 * ax + .2 * sd) + out * .010, top + s * 1.15 * ax + out * .007, top + s * (1.05 * ax - .2 * sd) + out * .010, top + s * (.55 * ax - .30 * sd) + out * .004]
                t.add('plaster', co, [(0, 5, 4, 3, 2, 1)[::-1]], tuple(dye), .5), t.add('plaster', co, [(0, 5, 4, 3, 2, 1)], tuple(dye * .7), .5)
            t.lathe('plaster', [(.007, 0), (.006, .006), (.001, .008)], top, (0, 0), [V(1.6, 1.1, .3)] * 3, 7)
            for q in range(2):   # leaves at its foot
                b, L = r.random() * 6.28, r.uniform(.07, .13)
                u, w = V(math.cos(b), math.sin(b), 0), V(-math.sin(b), math.cos(b), 0)
                co = [V(x, y, .005), V(x, y, 0) + u * L * .5 + w * L * .16 + V(0, 0, L * .35), V(x, y, 0) + u * L + V(0, 0, L * .2), V(x, y, 0) + u * L * .5 - w * L * .16 + V(0, 0, L * .35)]
                t.add('plaster', co, [(0, 3, 2, 1)], (.22, .32, .13), .5), t.add('plaster', co, [(0, 1, 2, 3)], (.22, .32, .13), .5)
        t.save(f'B_flowers_{k}', FINE)


LEAF = np.array([(0, 0), (-.28, -.10), (-.52, .12), (-.30, .34), (-.38, .66), (-.13, .62), (0, 1), (.13, .62), (.38, .66), (.30, .34), (.52, .12), (.28, -.10)])


def ivy(of, name, feet, steps, seed):
    """Ivy that climbs a model: stems feel their way up its faces, leaves sit on them like slates."""
    bpy.ops.import_scene.gltf(filepath=f'{FINE}/{of}.glb')
    o = next(o for o in bpy.context.selected_objects if o.type == 'MESH')
    tree = BVHTree.FromPolygons([tuple(o.matrix_world @ v.co) for v in o.data.vertices], [tuple(p.vertices) for p in o.data.polygons])
    bpy.data.objects.remove(o)
    t, r = Thing(seed), np.random.default_rng(seed)

    def grow(p, d, steps, thick):
        line = []
        for i in range(steps):
            hit, n, _, _ = tree.find_nearest(Vector(p))
            if hit is None:
                break
            n = np.array(n)
            p = np.array(hit) + n * .012
            line.append((p, n))
            d = d + r.normal(0, .36, 3) + V(0, 0, .30)
            d = d - n * (d @ n)
            d /= np.linalg.norm(d) + 1e-9
            p = p + d * .055 + n * .02
            if thick > .005 and r.random() < .10 and i > 3:
                grow(p.copy(), d + r.normal(0, .9, 3), int((steps - i) * .6), thick * .6)
        if len(line) < 4:
            return
        t.tube('timber', [q for q, _ in line], np.linspace(thick, .003, len(line)), (.34, .28, .22), 5)
        for q, n in line:
            for _ in range(r.integers(4, 8)):
                s, side = r.uniform(.065, .135), r.normal(0, .10, 3)
                up = V(0, 0, -1) + r.normal(0, .55, 3)   # leaves hang point down
                m = n + r.normal(0, .28, 3) + V(0, 0, .25)
                m /= np.linalg.norm(m)
                up -= m * (up @ m)
                up /= np.linalg.norm(up)
                w = np.cross(up, m)
                side -= n * (side @ n)
                c = q + side + n * r.uniform(.015, .05)
                co = [c + s * (x * w + y * up) - m * s * .22 * abs(x) * 1.6 - m * s * .18 * y * y for x, y in LEAF]
                hue = V(.34, .52, .20) * r.uniform(.5, 1.35) if r.random() < .86 else V(.55, .33, .14) * r.uniform(.6, 1.1)
                mid = len(co)
                co.append(c + s * .3 * up + m * s * .05)
                ring = [(mid, k, (k + 1) % 12) for k in range(12)]
                a = np.cross(co[1] - co[mid], co[0] - co[mid]) @ m
                t.add('plaster', co, [(x, z, y) for x, y, z in ring] if a > 0 else ring, tuple(hue), .5)
    for f in feet:
        grow(np.array(f, float), V(r.normal(0, .3), 0, 1), steps, .013)
    t.save(name, FINE)


def embers(cold=False):
    """A fire nobody feeds: a ring of stones, charred ends of logs, and coals that still glow between them."""
    t, r = Thing(81), np.random.default_rng(81)
    for i in range(15):
        a = i / 15 * 6.283 + r.uniform(-.08, .08)
        s = r.uniform(.14, .23)
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=3, radius=.5)
        b = bpy.context.active_object
        p = np.array([v.co for v in b.data.vertices])
        f = [tuple(q.vertices) for q in b.data.polygons]
        bpy.data.objects.remove(b)
        k = r.normal(0, 1, (4, 3))
        p *= (1 + .10 * np.sin(p @ k[0] * 3 + 1) + .07 * np.sin(p @ k[1] * 5))[:, None] * [1, .8, .7]
        c, n = math.cos(a + 1.57), math.sin(a + 1.57)
        p = np.stack([p[:, 0] * c - p[:, 1] * n, p[:, 0] * n + p[:, 1] * c, p[:, 2]], 1) * s
        t.add('fieldstone', p + V(.47 * math.cos(a), .47 * math.sin(a), s * .2), f, tuple(V(.3, .29, .28) * r.uniform(.55, 1)), .8)
    for a, L, z in ((.3, .62, .06), (1.5, .55, .09), (2.7, .7, .07), (4.0, .5, .08), (5.2, .58, .05)):
        d = V(math.cos(a), math.sin(a), 0)
        n = 9
        s = np.linspace(0, 1, n)[:, None]
        path = d * (.05 + L * s) + V(0, 0, 1) * (z + .03 * (1 - s)) + r.normal(0, .006, (n, 3))
        t.tube('timber', path, .045 * (1 - .45 * (1 - s[:, 0]) ** 2) * r.uniform(.85, 1.15), tuple(V(.13, .11, .10) if L < .6 else V(.2, .16, .13)), 9)
    for i in range(70):
        a, d, s = r.random() * 6.28, .27 * math.sqrt(r.random()), r.uniform(.016, .036)
        hot = d < .2 and r.random() < .62 and not cold
        t.box('plaster_lit' if hot else 'timber', (d * math.cos(a), d * math.sin(a), .018 + .03 * (1 - d / .27)), (s * 1.5, s, s), tuple(r.uniform(-50, 50, 3)), (1, .4, .1) if hot else (.10, .09, .085), .006, .4)
    bpy.ops.mesh.primitive_circle_add(vertices=32, radius=.44, fill_type='TRIFAN')
    b = bpy.context.active_object
    p = np.array([v.co for v in b.data.vertices])
    f = [tuple(q.vertices) for q in b.data.polygons]
    bpy.data.objects.remove(b)
    p[:, 2] = .03 * np.clip(1 - (np.hypot(p[:, 0], p[:, 1]) / .44) ** 2, 0, 1) + .004
    t.add('plaster', p, f, (.30, .28, .27), .7)   # ash
    t.save('B_embers_cold' if cold else 'B_embers', FINE, True)
    cold or embers(True)


WHAT = sys.argv[sys.argv.index('--') + 2:] or ['arch', 'crosses', 'fence', 'cart', 'tombs', 'bones', 'toadstools', 'flowers', 'embers', 'ivy']
for w in WHAT:
    if w != 'ivy':
        globals()[w]()
if 'ivy' in WHAT and os.path.exists(f'{FINE}/B_arch.glb') and os.path.exists(f'{FINE}/B_ruin_2.glb'):   # climbs what detail.py has carved
    ivy('B_arch', 'B_ivy_arch', [(-1.9, -.4, .05), (-1.7, -.4, .05), (-1.5, -.4, .05), (-1.3, -.4, .05), (-2.6, -.4, .05), (-2.2, -.4, .05), (1.5, -.4, .05)], 64, 90)
    ivy('B_ruin_2', 'B_ivy_ruin', [(-.95, -.4, .05), (-.75, -.4, .05), (-.5, -.4, .05), (-.3, -.4, .05), (.9, -.4, .05), (.7, -.4, .05)], 44, 91)
elif 'ivy' in WHAT:
    print('REALMS ivy waits for detail.py: run this again with `ivy`')

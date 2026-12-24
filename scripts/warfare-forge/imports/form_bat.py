"""The Bat Demon a soldier can turn into (docs/warfare/design/creature-forms.md), from a free CC0 vampire bat (imports.json).

    python form_bat.py <bat_v5.blend with its textures beside it> <out.glb>        writes out.glb and out_lod1.glb

What changes on the way: a man-sized demon with a deep chest, a heavier head, horns and hind claws, on wings 3 m across (the
bat's own are 5 m at that size); its pale leather goes to oxblood with ember veins; and every clip is new, because the
file's own are 8-frame loops of a bat lying flat in the air. This one hangs upright, so it reads from the game's camera.
"""
import os
import sys

import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from form_spider_kit import Clips, ease, fbm, material, mix, rgb, rig, ship, smooth, spread, turn  # noqa: E402

SRC, OUT = (os.path.abspath(a) for a in sys.argv[-2:])
SIZE, S = 1024, .40           # map size; metres to a unit of the bat's file
UP = 1.2                      # how high the middle of its body hangs (m)
bpy.ops.wm.open_mainfile(filepath=SRC, load_ui=False, use_scripts=False)
bat, old = bpy.data.objects['Bat_LP_Anim'], bpy.data.objects['Armature_Bat']


# ── A demon's build ────────────────────────────────────────────────────────

def build(p):
    """The bat's own space (faces +Y, wings along X) to the game's: a new build, metres, facing -Y."""
    p = np.array(p, float).reshape(-1, 3)
    x, y, z = np.abs(p[:, 0]), p[:, 1].copy(), p[:, 2].copy()
    side = np.sign(p[:, 0])
    body = np.exp(-((y - .45) / .62) ** 2) * smooth(1.25, .45, x)      # chest and shoulders
    x, z = x * (1 + .26 * body), -.2 + (z + .2) * (1 + .45 * body)
    x = np.where(x > .9, .9 + (x - .9) * .72, x)                       # wings 5.2 units a side down to 4: 3.2 m across
    leg = smooth(-1.05, -1.45, y) * smooth(.9, .7, x)                  # longer, thicker hind legs, big claws
    x, z = x + (x - .49) * 1.1 * leg, z + (z + .05) * 1.1 * leg
    y = np.where(y < -1.2, -1.2 + (y + 1.2) * 1.55, y)
    head = smooth(.95, 1.25, y) * smooth(1.3, .9, x)                   # a head a third heavier
    x, y, z = x * (1 + .32 * head), y + (y - 1.0) * .22 * head, z + (z + .2) * .32 * head
    return np.stack([-side * x * S, -y * S, z * S + UP], -1)


bones, NEW = [], {'Body_Main': 'hips', 'Body_Main.001': 'chest', 'A_1': 'neck', 'A_2': 'head', 'Jaw_Lower': 'jaw', 'Jaw_Upper': 'snout'}
named = lambda n: NEW.get(n, n.replace('W_', 'wing_').replace('Leg_', 'leg_').replace('Ear', 'ear'))
bones.append(('root', None, (0, 0, 0), (0, 0, .2), None))
for b in old.data.bones:
    h, t = build([b.head_local, b.tail_local])
    bones.append((named(b.name), named(b.parent.name) if b.parent else 'root', tuple(h), tuple(t), None))

me = bat.data
for m in list(bat.modifiers):
    bat.modifiers.remove(m)                                            # its Decimate tears holes in the wings here
for g in bat.vertex_groups:
    g.name = named(g.name)
was = np.array([v.co for v in me.vertices])                            # where each point sat: the paint is laid out in that space
me.vertices.foreach_set('co', build(was).astype(np.float32).ravel())
parts = [i for i, m in enumerate(me.materials) if m.name == 'bat_parts'][0]

# Loose pieces: teeth, claws, eyes. The eyes are the two that sit beside the head.
near = {}
for p in me.polygons:
    if p.material_index == parts:
        for a in p.vertices:
            near.setdefault(a, set()).update(p.vertices)
eyes, seen = set(), set()
for a in near:
    if a in seen:
        continue
    todo, isle = [a], {a}
    while todo:
        for b in near[todo.pop()]:
            if b not in isle:
                isle.add(b); todo.append(b)
    seen |= isle
    mid, wide = was[list(isle)].mean(0), np.ptp(was[list(isle)], axis=0).max()
    if len(isle) == 16 and abs(mid[0]) > .15 and mid[1] > .8:
        eyes |= isle
        grow = 1.5
    else:
        grow = 1.35 if mid[1] > 0 else 1.7                             # fangs, and hind claws
    ids = list(isle)
    now = np.array([me.vertices[i].co for i in ids])
    now = now.mean(0) + (now - now.mean(0)) * grow
    for i, c in zip(ids, now):
        me.vertices[i].co = c

# A bat is its ears: these stand up half as big again.
for k in 'LR':
    g, root = bat.vertex_groups['ear.' + k].index, Vector(next(b[2] for b in bones if b[0] == 'ear.' + k))
    for v in me.vertices:
        w = next((e.weight for e in v.groups if e.group == g), 0)
        if w > 0:
            far = turn('Y', -32 if k == 'L' else 32, root) @ v.co
            v.co = v.co.lerp(root + (far - root) * 1.75, w)

# ── One map ────────────────────────────────────────────────────────────────
uv = np.empty(len(me.loops) * 2, np.float32)
me.uv_layers[0].data.foreach_get('uv', uv)
uv = uv.reshape(-1, 2)


def pixels(name, size):
    im = bpy.data.images[name]
    if im.size[0] != size:
        im.scale(size, size)
    a = np.empty(size * size * 4, np.float32)
    im.pixels.foreach_get(a)
    return a.reshape(size, size, 4)[..., :3].astype(float)


tris = []
me.calc_loop_triangles()
for t in me.loop_triangles:
    if t.material_index != parts:
        tris.append((uv[list(t.loops)] * SIZE - .5, was[list(t.vertices)]))
spot, known = np.zeros((SIZE, SIZE, 3)), np.zeros((SIZE, SIZE), bool)
for c, p in tris:
    lo, hi = np.maximum(np.floor(c.min(0)).astype(int) - 1, 0), np.minimum(np.ceil(c.max(0)).astype(int) + 2, SIZE)
    gx, gy = np.meshgrid(np.arange(lo[0], hi[0]), np.arange(lo[1], hi[1]))
    a, b, d = c[1] - c[0], c[2] - c[0], np.stack([gx - c[0, 0], gy - c[0, 1]], -1)
    det = a[0] * b[1] - a[1] * b[0]
    if abs(det) < 1e-9 or not gx.size:
        continue
    v, w = (d[..., 0] * b[1] - d[..., 1] * b[0]) / det, (a[0] * d[..., 1] - a[1] * d[..., 0]) / det
    ok = (v > -.02) & (w > -.02) & (v + w < 1.02)
    spot[gy[ok], gx[ok]] = p[0] + v[ok, None] * (p[1] - p[0]) + w[ok, None] * (p[2] - p[0])
    known[gy[ok], gx[ok]] = True

# A free corner of the map for the bone (teeth, claws, horns) and the eyes.
CELL = 48
busy = known.astype(int).cumsum(0).cumsum(1)
free = [(x, y) for y in range(8, SIZE - CELL - 8, 8) for x in range(8, SIZE - 2 * CELL - 8, 8)
        if busy[y + CELL, x + 2 * CELL] - busy[y - 1, x + 2 * CELL] - busy[y + CELL, x - 1] + busy[y - 1, x - 1] == 0]
BX, BY = free[0]

mine = uv * SIZE
for p in me.polygons:
    if p.material_index != parts:
        continue
    eye = all(v in eyes for v in p.vertices)
    ids = list(p.vertices)
    for l, v in zip(p.loop_indices, ids):
        if eye:
            mine[l] = (BX + CELL * 1.5, BY + CELL / 2)
        else:                                                          # root to point runs up the patch
            isle = was[v]
            mine[l] = (BX + CELL * (.2 + .6 * (abs(isle[0]) * 9 % 1)), BY + CELL * (.15 + .7 * (abs(isle[2] * 11) % 1)))
    p.material_index = 0
me.uv_layers[0].data.foreach_set('uv', (mine / SIZE).ravel())

# ── Paint ──────────────────────────────────────────────────────────────────
tex = pixels('bat_tex.jpg', SIZE)
lum = tex @ [.3, .6, .1]
ax, y, z = np.abs(spot[..., 0]), spot[..., 1], spot[..., 2]
flat = np.stack([ax, y], -1)
at = {b.name: (np.array(b.head_local), np.array(b.tail_local)) for b in old.data.bones}
joint = lambda n, e=0: at[n + '.R'][e][:2] * [np.sign(at[n + '.R'][e][0]), 1]
ARM = [joint('W_01'), joint('W_02'), joint('W_03'), joint('W_04'), joint('W_05'), joint('W_06'), joint('W_06', 1)]
FINGERS = [[joint('W_03'), joint('W_08', 1)], [joint('W_03'), joint('W_09', 1)], [joint('W_02'), joint('W_07', 1)]]


def off(lines, far=.5):
    """How far each texel is from these lines [(from, to, strength)], and the strength there."""
    best, power = np.full(flat.shape[:2], far), np.zeros(flat.shape[:2])
    for a, b, s0, s1 in lines:
        lo, hi = np.minimum(a, b) - .12, np.maximum(a, b) + .12
        near = known & (flat[..., 0] > lo[0]) & (flat[..., 0] < hi[0]) & (flat[..., 1] > lo[1]) & (flat[..., 1] < hi[1])
        q, ab = flat[near] - a, b - a
        t = np.clip(q @ ab / (ab @ ab + 1e-9), 0, 1)
        d = np.linalg.norm(q - t[:, None] * ab, axis=1)
        new = d < best[near]
        ids = np.argwhere(near)[new]
        best[ids[:, 0], ids[:, 1]] = d[new]
        power[ids[:, 0], ids[:, 1]] = (s0 + (s1 - s0) * t)[new]
    return best, power


chain = lambda pts, s0=1., s1=1.: [(a, b, s0 + (s1 - s0) * i / (len(pts) - 1), s0 + (s1 - s0) * (i + 1) / (len(pts) - 1)) for i, (a, b) in enumerate(zip(pts, pts[1:]))]
ribs = chain(ARM) + [q for f in FINGERS for q in chain(f)]
rib = off(ribs)[0]

# Veins: they leave the arm and the fingers and fork toward the wing's edge, dying out as they go.
rng = np.random.default_rng(5)
veins = []


def vein(a, way, long, power):
    pts, step = [a], .09
    while long > 0 and power > .12:
        way += rng.normal(0, .28) + .06 * np.sin(-way - 1.6)
        b = a + step * np.array([np.cos(way), np.sin(way)])
        veins.append((a, b, power, power * .9))
        if rng.random() < .17:
            vein(b, way + rng.choice([-1, 1]) * rng.uniform(.4, .8), long * .6, power * .75)
        a, power, long = b, power * .93, long - step


for line, n, s in ([ARM[0], ARM[1], ARM[2]], 7, 1.), ([ARM[2], ARM[3], ARM[4], ARM[5]], 8, .85), *[(f, 5, .8) for f in FINGERS[:2]]:
    d = np.r_[0, np.cumsum([np.linalg.norm(b - a) for a, b in zip(line, line[1:])])]
    for t in np.linspace(.08, .92, n) * d[-1]:
        a = np.array([np.interp(t, d, [p[i] for p in line]) for i in (0, 1)])
        vein(a, -np.pi / 2 + rng.uniform(-.6, .6), rng.uniform(.6, 1.5), s)
veins += chain(ARM[:6], .8, .3) + chain(FINGERS[0], .8, .2) + chain(FINGERS[1], .7, .2)
far, power = off(veins)
wide = .010 + .016 * power
hot = np.exp(-(far / wide) ** 2) * power
halo = np.exp(-(far / .10)) * power

wing = smooth(.62, .95, ax) * known
wing = np.maximum(wing, smooth(.45, .6, ax) * smooth(-.2, -.5, y) * smooth(-1.7, -1.4, y) * (y < .3))
grain = np.clip((lum - .10) / .22, 0, 1)
leather = mix(rgb('3a1c18'), rgb('8e4a36'), grain ** 1.1 * .9)
leather *= (.70 + .6 * fbm(spot, 2.2, 2))[..., None]
leather = mix(leather, rgb('957055') * (.6 + .7 * grain)[..., None], np.exp(-(rib / .055) ** 2) * .75)    # finger bones under the skin
fur = mix(rgb('2a1c1a'), rgb('8a695c'), grain ** 1.1) * (.8 + .5 * fbm(spot, 3, 4))[..., None]
colour = mix(fur, leather, wing)
bare = np.exp(-((y - .25) / .7) ** 2) * smooth(-.30, -.42, z) * smooth(.75, .4, ax)          # a bare, scarred chest
colour = mix(colour, rgb('7c5244') * (.6 + .7 * grain)[..., None], bare * .7)
mouth = smooth(1.8, 2.6, tex[..., 0] / (tex[..., 1] + .02)) * (tex[..., 0] > .3)
colour = mix(colour, rgb('7a120c'), mouth)
crack = lambda s, seed: 1 - np.abs(fbm(spot, s, seed, 3) - .5) * 2
heart = smooth(.955, .99, crack(2.6, 31)) * np.exp(-((y - .30) / .75) ** 2) * (1 - wing) * smooth(.95, .5, ax)
heart = np.maximum(heart, smooth(.96, .99, crack(3.4, 41)) * (1 - wing) * smooth(.9, 1.1, y) * .35)
EMBER, HOT = rgb('ff3a0c'), rgb('ffb03c')
fire = np.clip(hot * wing + heart * .9, 0, 1)
glow = EMBER * (fire * .72)[..., None] + HOT * (fire ** 3 * .25)[..., None] + EMBER * (halo * wing * .06)[..., None] + rgb('ff2a08') * (mouth * .28)[..., None]
colour = mix(colour, rgb('0c0505'), np.clip(halo * wing * .55, 0, .5) * (1 - fire))         # charred round each vein, so it burns brighter
rough = .74 - .22 * wing + .1 * (1 - grain)

u = np.linspace(0, 1, CELL)[:, None]                                    # bone patch: dark root, pale point; and the ember
colour[BY:BY + CELL, BX:BX + CELL] = mix(rgb('4a3a2c'), rgb('cdbd9a'), u)[:, :, :] * np.ones((1, CELL, 1))
colour[BY:BY + CELL, BX + CELL:BX + 2 * CELL] = rgb('ff5a18')
glow[BY:BY + CELL, BX:BX + CELL] = 0
glow[BY:BY + CELL, BX + CELL:BX + 2 * CELL] = rgb('ff4a10')
rough[BY:BY + CELL, BX:BX + CELL] = .4
known[BY:BY + CELL, BX:BX + 2 * CELL] = True
normal = pixels('bat_tex_n.jpg', SIZE)
normal[BY:BY + CELL, BX:BX + 2 * CELL] = (.5, .5, 1)

# ── Horns ──────────────────────────────────────────────────────────────────
now = np.array([v.co for v in me.vertices])
skin = BVHTree.FromPolygons([tuple(p) for p in now], [tuple(p.vertices) for p in me.polygons])
hv, hf, huv = [], [], []
for k in (1, -1):
    root = Vector(build([(-.17 * k, 1.34, 0)])[0])
    hit = skin.ray_cast(Vector((root.x, root.y, 3)), Vector((0, 0, -1)))[0]
    base = np.array(hit) - [0, 0, .03]
    # Out, up and back over the skull, the points turned in: a ram that means it.
    path = np.array([base + np.array(o) * [k, 1, 1] for o in ((0, 0, 0), (.055, .03, .09), (.115, .11, .15), (.14, .22, .165), (.11, .32, .14), (.07, .38, .16))])
    n0, R, N = len(hv), len(path) * 2 - 1, 7
    t = np.linspace(0, 1, R)
    for r, q in enumerate(t):
        c = np.array([np.interp(q, np.linspace(0, 1, len(path)), path[:, i]) for i in range(3)])
        e = np.array([np.interp(min(q + .1, 1), np.linspace(0, 1, len(path)), path[:, i]) - np.interp(max(q - .1, 0), np.linspace(0, 1, len(path)), path[:, i]) for i in range(3)])
        e /= np.linalg.norm(e)
        a = np.cross(e, [k, 0, .3]); a /= np.linalg.norm(a)
        b = np.cross(e, a)
        thick = .045 * (1 - q) ** .7 * (1 + .10 * (r % 2)) + .002        # ringed like a ram's
        for i in range(N):
            w = i * 2 * np.pi / N
            hv.append(c + (a * np.cos(w) + b * np.sin(w)) * thick)
    for r in range(R - 1):
        for i in range(N):
            j = (i + 1) % N
            hf.append([n0 + r * N + i, n0 + r * N + j, n0 + (r + 1) * N + j, n0 + (r + 1) * N + i])
            lift = lambda q: (BX + CELL * .5, BY + CELL * (.08 + .8 * q))
            huv += [lift(t[r]), lift(t[r]), lift(t[r + 1]), lift(t[r + 1])]
hm = bpy.data.meshes.new('horns')
hm.from_pydata([tuple(p) for p in hv], [], hf)
hm.uv_layers.new(name=me.uv_layers[0].name).data.foreach_set('uv', (np.array(huv, np.float32) / SIZE).ravel())
horns = bpy.data.objects.new('horns', hm)
bpy.context.scene.collection.objects.link(horns)
horns.vertex_groups.new(name='head').add(range(len(hv)), 1, 'REPLACE')

# ── Together ───────────────────────────────────────────────────────────────
mat = material('form_bat', spread(colour, known), spread(normal, known), spread(glow, known), rough, .3)
for m in (me, hm):
    m.materials.clear(); m.materials.append(mat)
    while len(m.color_attributes):
        m.color_attributes.remove(m.color_attributes[0])
arm = rig('form_bat_rig', bones)
for o in list(bpy.data.objects):
    if o not in (bat, horns, arm):
        bpy.data.objects.remove(o)
for a in list(bpy.data.actions):
    bpy.data.actions.remove(a)
bpy.ops.object.select_all(action='DESELECT')
bat.parent = None
bat.matrix_world = Matrix()
for c in list(bat.users_collection):                                  # out of the file's hidden collections
    c.objects.unlink(bat)
bpy.context.scene.collection.objects.link(bat)
for o in (horns, bat):
    o.hide_set(False); o.select_set(True)
bpy.context.view_layer.objects.active = bat
bpy.ops.object.join()
bat.name = me.name = 'form_bat'
me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.mesh.normals_make_consistent(inside=False)
bpy.ops.object.mode_set(mode='OBJECT')
bpy.ops.object.vertex_group_limit_total(group_select_mode='ALL', limit=4)
bpy.ops.object.vertex_group_normalize_all(group_select_mode='ALL', lock_active=False)
bat.parent = arm
bat.modifiers.new('rig', 'ARMATURE').object = arm

# ── Clips ──────────────────────────────────────────────────────────────────
clips = Clips(arm)
HEAD = {b.name: Vector(b.head_local) for b in arm.data.bones}
MID = (HEAD['hips'] + HEAD['chest']) / 2                               # it turns about the middle of its body
order = [b.name for b in arm.data.bones]
wave = lambda t, n=1, lag=0.0: float(np.sin((t * n - lag) * 2 * np.pi))


def pose(move=(0, 0, 0), pitch=60, roll=0, yaw=0, bend=0, neck=0, look=0, jaw=0, wings=None, legs=(20, 25), sway=0):
    """`pitch` 0 lies flat in the air, 90 stands. `neck` bows the head toward level. `wings(k)` -> degrees for one side:
    (up, back, twist) at the shoulder, (up, back) at the elbow, (up, back) at the wrist, how far the fingers close."""
    T = {'hips': Matrix.Translation(Vector(move)) @ turn('Z', yaw, MID) @ turn('Y', roll, MID) @ turn('X', -pitch, MID)}
    T['chest'] = turn('X', bend, HEAD['chest'])
    T['neck'] = turn('X', neck * .5, HEAD['neck']) @ turn('Z', look * .5, HEAD['neck'])
    T['head'] = turn('X', neck * .5, HEAD['head']) @ turn('Z', look * .5, HEAD['head'])
    T['jaw'] = turn('X', jaw, HEAD['jaw'])
    for s, k in (('L', 1), ('R', -1)):
        (u0, b0, tw), (u1, b1), (u2, b2), shut = wings(k)
        j = lambda n, up, back, twist=0: turn('Y', -k * up, HEAD[f'wing_{n}.{s}']) @ turn('Z', k * back, HEAD[f'wing_{n}.{s}']) @ turn('X', twist, HEAD[f'wing_{n}.{s}'])
        T[f'wing_01.{s}'], T[f'wing_02.{s}'], T[f'wing_03.{s}'] = j('01', u0, b0, tw), j('02', u1, b1), j('03', u2, b2)
        for n in ('04', '05', '06'):
            T[f'wing_{n}.{s}'] = j(n, u2 * .45, shut * .22)
        T[f'wing_09.{s}'], T[f'wing_08.{s}'] = j('09', u2 * .5, -shut * .35), j('08', u2 * .4, -shut * .9)
        T[f'leg_1.{s}'] = turn('X', legs[0] + k * sway, HEAD[f'leg_1.{s}'])
        T[f'leg_2.{s}'] = turn('X', legs[1], HEAD[f'leg_2.{s}'])
        T[f'ear.{s}'] = turn('Z', k * min(jaw, 20) * .6, HEAD[f'ear.{s}'])
    whole = {'root': Matrix()}
    for b in order[1:]:
        whole[b] = whole[clips.parent[b]] @ T.get(b, Matrix())
    return {b: whole[b] @ clips.rest[b] for b in order[1:]}


def beat(t, n, wide, mid=6, tuck=26, swept=0):
    """One wing's beat: the arm leads, the wrist and tip follow, and it half folds on the way up so it bites on the way down."""
    a, b, c = wave(t, n), wave(t, n, .10), wave(t, n, .20)
    rising = max(0, float(np.cos((t * n - .02) * 2 * np.pi)))
    return lambda k: ((mid + wide * a, swept + tuck * .35 * rising, 6 * wave(t, n, .25)), (wide * .30 * b, -tuck * .55 * rising), (wide * .55 * c, tuck * rising), tuck * .8 * rising)


blend = lambda a, b, q: tuple(blend(x, y, q) if isinstance(x, tuple) else x + (y - x) * q for x, y in zip(a, b))
HOME = beat(0, 1, 34)(1)
FOLD = ((-6, 62, 0), (4, -58), (0, 84), 62)              # wings laid back along the body: a dive
OPEN = ((30, -14, 0), (12, -6), (14, -10), -6)           # thrown wide
CLAP = ((-62, -16, 14), (-26, 6), (-24, 22), 10)         # both round in front, claws first
LIMP = ((-3, 12, 0), (2, 16), (3, -20), 8)


def idle(t):
    return pose((0, 0, -.055 * wave(t, 2, .08)), pitch=62 + 3 * wave(t, 2, .2), neck=52 + 3 * wave(t, 2, .3), look=16 * wave(t), jaw=6 + 5 * wave(t, 2), wings=beat(t, 2, 34), legs=(18 + 6 * wave(t, 2, .3), 22), sway=5 * wave(t))


def walk(t):
    return pose((0, 0, -.06 * wave(t, 1, .08)), pitch=50 + 3 * wave(t, 1, .2), neck=42, jaw=6, wings=beat(t, 1, 40), legs=(8 + 7 * wave(t, 1, .3), 16))


def run(t):
    return pose((0, 0, -.07 * wave(t, 1, .08)), pitch=27 + 3 * wave(t, 1, .2), neck=24, jaw=12, wings=beat(t, 1, 46, mid=10, tuck=34, swept=6), legs=(-6 + 5 * wave(t, 1, .3), 6))


def attack(t):
    wind, bite = float(ease(t, (0, 0), (.25, 1), (.5, 0))), float(ease(t, (.2, 0), (.5, 1), (.62, 1), (1, 0)))
    w = blend(blend(HOME, OPEN, wind), CLAP, bite)
    return pose((0, .12 * wind - .55 * bite, .10 * wind - .10 * bite), pitch=62 + 12 * wind - 24 * bite, neck=52 - 22 * wind - 14 * bite, bend=10 * bite,
                jaw=float(ease(t, (0, 6), (.3, 46), (.46, 46), (.56, 2), (1, 6))), wings=lambda k: w, legs=(18 - 46 * bite, 22 - 20 * bite))


def special(t):
    q = float(ease(t, (0, 0), (.28, 1), (.74, 1), (1, .15)))
    w = blend(HOME, FOLD, q)
    return pose((0, -.18 * q, -.28 * q), pitch=62 - 72 * q, neck=52 - 46 * q, jaw=6 + 32 * q, wings=lambda k: w, legs=(18 - 24 * q, 22 - 16 * q))


def hit(t):
    a = float(ease(t, (0, 0), (.26, 1), (1, 0)))
    w = blend(HOME, CLAP, .55 * a)
    return pose((.05 * a, .26 * a, .02 * a), pitch=62 + 20 * a, roll=12 * a, yaw=-14 * a, neck=52 - 40 * a, look=20 * a, jaw=6 + 34 * a, wings=lambda k: w, legs=(18 - 30 * a, 30))


rest = np.array([[*v.co, 1] for v in me.vertices])
hold = np.zeros((len(me.vertices), len(order)))
for v in me.vertices:
    for g in v.groups:
        hold[v.index, order.index(bat.vertex_groups[g.group].name)] = g.weight


def lowest(some):
    full = clips.whole(some)
    rows = np.array([np.array(full[b] @ clips.rest[b].inverted())[2] for b in order])
    return float((rest @ rows.T * hold).sum(1).min())


def die(t):
    # The wings give out, it turns over in the air, hits the ground on its chest and settles, wings flung out.
    fall = min(t / .52, 1) ** 2
    q = float(ease(t, (0, 0), (.22, 1)))
    down = float(ease(t, (.40, 0), (.58, 1)))
    limp = blend(blend(HOME, CLAP, .5 * q), LIMP, down)
    flop = .10 * max(0, np.sin((t - .52) / .2 * np.pi)) if .52 < t < .72 else 0
    ruin = lambda k: blend(limp, ((-8 if k > 0 else 6, 26 if k > 0 else 4, 0), (0, -10), (0, 30 if k > 0 else 0), 20), down)
    how = dict(pitch=62 + 22 * q * (1 - down) - 62 * down, roll=float(ease(t, (0, 0), (.38, 42), (.6, 7))), yaw=float(ease(t, (0, 0), (.6, 38))), neck=float(ease(t, (0, 52), (.2, 10), (.6, -14))),
               look=float(ease(t, (.4, 0), (.75, 30))), jaw=float(ease(t, (0, 6), (.2, 42), (.7, 9))), wings=ruin, legs=(float(ease(t, (0, 18), (.6, 2))), 8))
    low = lowest(pose((0, 0, 0), **how))
    start = lowest(pose((0, 0, 0), wings=lambda k: HOME, neck=52, jaw=6, pitch=62, legs=(18, 22)))
    return pose((0, .15 * fall, start * (1 - fall) - low * fall + flop), **how)


clips.add('idle', 1.6, idle)
clips.add('walk', .8, walk)
clips.add('run', .5, run)
clips.add('attack', .3, attack)
clips.add('special', .3, special)
clips.add('hit', .3, hit)
clips.add('die', 1.1, die)
ship(OUT, arm, bat, .34)

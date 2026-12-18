"""Ashfall environment kit: modular city pieces built from code, sized to the game's 2 m tile.

Every piece is a function `p_<name>(ctx, prm)` returning named parts, {part: [mesh objects]}. Parts
are what variant recipes edit: {"from": "crate_wood", "ops": [{"remove": ["lid"]}]} is the same crate
with its lid off. The spec picks the piece, its params and its materials; build() joins the parts,
bakes one texture set and writes src/assets/warfare/models/env/<id>.glb.

Conventions (the district builder and the game depend on these):
- Metres, Z up. One map tile = 2 m (TILE). A piece's origin is the centre of its tile, on the ground.
- Wall pieces run along X (west to east) and are centred on Y; the district builder turns them.
- Floor slabs are 2 x 2 m, top at z = 0 (they sit just under the ground line).
- Props stand on z = 0 and fit inside their tile unless their spec says footprint > 1.
"""
import math
import random
import bmesh
import bpy
from mathutils import Vector, noise
from .shapes import box, cyl, sphere, torus
from .util import link, apply_mod, join, tri_count, decimate_to

TILE = 2.0
WALL_H = 2.7     # the game draws walls 1.35 tiles high
WALL_T = 0.36
CRATE_H = 1.2    # 0.6 tiles: the sim's crouch cover height


class Ctx:
    def __init__(self, mats, seed=0):
        self.mats = mats
        self.rand = random.Random(seed)
        self.seed = seed

    def mat(self, key, fallback=None):
        if key in self.mats:
            return self.mats[key]
        if fallback and fallback in self.mats:
            return self.mats[fallback]
        return next(iter(self.mats.values()))


# ---------------------------------------------------------------------------------------------
# geometry helpers
# ---------------------------------------------------------------------------------------------

def prism(outline_xz, y0, y1, mat=None, name='prism'):
    """Extrude a polygon drawn in the XZ plane from y0 to y1 (a wall face with any top line)."""
    bm = bmesh.new()
    front = [bm.verts.new((x, y0, z)) for x, z in outline_xz]
    back = [bm.verts.new((x, y1, z)) for x, z in outline_xz]
    n = len(front)
    bm.faces.new(front[::-1])
    bm.faces.new(back)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((front[i], front[j], back[j], back[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me); bm.free()
    o = link(bpy.data.objects.new(name, me))
    if mat is not None:
        me.materials.append(mat)
    return o


def cut(o, cutter):
    """Boolean difference, cutter deleted. The cutter wears o's material so no empty slot sneaks in."""
    cutter.data.materials.clear()
    for m_ in o.data.materials:
        cutter.data.materials.append(m_)
    m = o.modifiers.new('cut', 'BOOLEAN')
    m.operation = 'DIFFERENCE'; m.object = cutter; m.solver = 'EXACT'
    from .util import bake_mesh
    out = bake_mesh(o, o.name)
    bpy.data.objects.remove(cutter)
    return out


def jitter(o, amount, scale=1.6, seed=0, keep_bottom=True):
    """Noise-push every vertex: breaks the CG-perfect look of rubble, rocks and broken edges."""
    off = Vector((seed * 3.1, seed * 1.7, seed * 2.3))
    for v in o.data.vertices:
        if keep_bottom and v.co.z < 0.02:
            continue
        w = o.matrix_world @ v.co
        d = noise.noise_vector(w * scale + off)
        v.co += Vector(d) * amount
    return o


def subdiv(o, cuts):
    bm = bmesh.new(); bm.from_mesh(o.data)
    bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=cuts, use_grid_fill=True)
    bm.to_mesh(o.data); bm.free()
    return o


def chunk(ctx, at, size, mat, rot=None, j=0.03):
    """A broken brick / concrete lump."""
    r = rot or (ctx.rand.uniform(-25, 25), ctx.rand.uniform(-25, 25), ctx.rand.uniform(0, 360))
    o = box(at, size, mat, bevel=0.01, rot=r, segs=1)
    return jitter(o, j, 7, ctx.rand.randint(0, 999), keep_bottom=False)


def top_line(ctx, x0, x1, h, broken, course=0.15, brick=0.25):
    """The wall's top edge, left to right: flat, or a shell-hit line that steps down brick by
    brick (flat runs and vertical drops, like knocked-out courses)."""
    if not broken:
        return [(x0, h), (x1, h)]
    lo = h * (1 - broken)
    n = max(2, round((x1 - x0) / brick))
    centre = ctx.rand.uniform(0.3, 0.7)
    pts = []
    for i in range(n):
        t = (i + 0.5) / n
        bite = max(0.0, 1 - abs(t - centre) / 0.62) ** 0.8
        z = h - (h - lo) * bite + ctx.rand.uniform(-1.6, 1.6) * course
        z = max(0.3, min(h, round(z / course) * course))
        xa, xb = x0 + (x1 - x0) * i / n, x0 + (x1 - x0) * (i + 1) / n
        if pts and abs(pts[-1][1] - z) < 1e-6:
            pts[-1] = (xb, z)
        else:
            pts += [(xa, z), (xb, z)]
    return pts


# ---------------------------------------------------------------------------------------------
# structure
# ---------------------------------------------------------------------------------------------

def p_wall(ctx, p):
    """A wall run along X. params: x0, x1 (default -1..1, one tile), height, thick, broken (0..1: how
    deep the top is bitten), window (true / width), door (true / width), plinth, cornice, rubble."""
    x0, x1 = p.get('x0', -TILE / 2), p.get('x1', TILE / 2)
    h, t = p.get('height', WALL_H), p.get('thick', WALL_T)
    broken = p.get('broken', 0)
    wall, trim = ctx.mat('wall'), ctx.mat('trim', 'wall')
    parts = {}
    # walk the outline anticlockwise: bottom left, bottom right, then the top from right to left
    outline = [(x0, 0), (x1, 0)] + list(reversed(top_line(ctx, x0, x1, h, broken)))
    body = prism(outline, -t / 2, t / 2, wall, 'body')
    if broken:
        body = subdiv(body, 2)
        jitter(body, 0.025, 3, ctx.seed)
    cx = (x0 + x1) / 2
    win = p.get('window')
    if win:
        w = win if isinstance(win, (int, float)) and win is not True else 0.9
        sill_z, top_z = 0.95, min(h - 0.35, 2.15)
        body = cut(body, box((cx, 0, (sill_z + top_z) / 2), (w, t * 3, top_z - sill_z), bevel=0))
        parts['sill'] = [box((cx, -t / 2 - 0.03, sill_z - 0.05), (w + 0.2, 0.16, 0.1), trim, bevel=0.01)]
        if top_z + 0.2 < h * (1 - broken * 0.9):
            parts['lintel'] = [box((cx, -t / 2 - 0.02, top_z + 0.09), (w + 0.16, 0.08, 0.18), trim, bevel=0.01)]
        if p.get('shutter', True):
            sh = ctx.mat('wood', 'trim')
            parts['shutter'] = [box((cx - w / 2 - 0.02, -t / 2 - 0.2, (sill_z + top_z) / 2 - 0.1), (0.03, w * 0.45, top_z - sill_z - 0.25), sh, bevel=0.006, rot=(0, 6, 62))]
    door = p.get('door')
    if door:
        w = door if isinstance(door, (int, float)) and door is not True else 1.1
        body = cut(body, box((cx, 0, 1.05), (w, t * 3, 2.1), bevel=0))
        parts['frame'] = [box((cx, -t / 2 - 0.02, 2.17), (w + 0.2, 0.08, 0.14), trim, bevel=0.01),
                          box((cx - w / 2 - 0.05, -t / 2 - 0.02, 1.05), (0.1, 0.08, 2.1), trim, bevel=0.01),
                          box((cx + w / 2 + 0.05, -t / 2 - 0.02, 1.05), (0.1, 0.08, 2.1), trim, bevel=0.01)]
    parts['body'] = [body]
    if p.get('plinth', True):
        parts['plinth'] = [box((cx, 0, 0.16), (x1 - x0, t + 0.08, 0.32), trim, bevel=0.012)]
        if door:
            w = door if isinstance(door, (int, float)) and door is not True else 1.1
            parts['plinth'] = [cut(parts['plinth'][0], box((cx, 0, 0.16), (w, t * 3, 1.0), bevel=0))]
    if p.get('cornice', True) and not broken:
        parts['cornice'] = [box((cx, 0, h - 0.04), (x1 - x0, t + 0.12, 0.16), trim, bevel=0.015)]
    if broken and p.get('rebar', True):
        steel = ctx.mat('steel', 'trim')
        bars = []
        for i in range(3):
            x = cx + ctx.rand.uniform(-0.5, 0.5) * (x1 - x0) * 0.5
            z = h * (1 - broken) + ctx.rand.uniform(0.1, 0.5)
            bars.append(cyl((x, 0, z), 0.012, ctx.rand.uniform(0.4, 0.8), steel, rot=(ctx.rand.uniform(-35, 35), ctx.rand.uniform(-35, 35), 0), segs=5, bevel=0))
        parts['rebar'] = bars
    if p.get('rubble', broken > 0):
        parts['rubble'] = rubble_line(ctx, x0, x1, t, int(6 + 12 * max(broken, 0.3)))
    return parts


def rubble_line(ctx, x0, x1, t, n):
    lumps = []
    rm = ctx.mat('rubble', 'wall')
    for _ in range(n):
        side = ctx.rand.choice((-1, 1))
        x = ctx.rand.uniform(x0 + 0.1, x1 - 0.1)
        y = side * (t / 2 + ctx.rand.uniform(0.05, 0.5))
        s = ctx.rand.uniform(0.1, 0.24)
        lumps.append(chunk(ctx, (x, y, s * 0.3), (s * 1.6, s, s * 0.7), rm))
    return lumps


def p_wall_post(ctx, p):
    """The pillar a wall turns on: corners, T-junctions and wall ends stand a post on the tile
    centre and run wall arms (wall with x0 = 0, x1 = 1) out to the neighbours."""
    h, s = p.get('height', WALL_H), p.get('size', 0.52)
    broken = p.get('broken', 0)
    parts = {'body': [box((0, 0, h * (1 - broken * 0.5) / 2), (s, s, h * (1 - broken * 0.5)), ctx.mat('wall'), bevel=0.02)]}
    if broken:
        jitter(subdiv(parts['body'][0], 2), 0.03, 3, ctx.seed)
    if p.get('cap', True) and not broken:
        parts['cap'] = [box((0, 0, h + 0.04), (s + 0.12, s + 0.12, 0.16), ctx.mat('trim', 'wall'), bevel=0.02)]
    parts['plinth'] = [box((0, 0, 0.16), (s + 0.08, s + 0.08, 0.32), ctx.mat('trim', 'wall'), bevel=0.012)]
    return parts


def p_slab(ctx, p):
    """A 2 x 2 m ground slab (road, pavement, plaza, dirt). params: kerb (side: 'n'/'s' = a kerb
    stone along that edge), lane (dashed paint down the middle), manhole, drain, cracks."""
    s = p.get('size', TILE)
    body = box((0, 0, -0.05), (s, s, 0.1), ctx.mat('ground'), bevel=0)
    for f in body.data.polygons:      # flat: a smooth-shaded slab darkens toward its corners (checkerboard)
        f.use_smooth = False
    parts = {'body': [body]}
    if p.get('kerb'):
        parts['kerb'] = [box((0, s / 2 - 0.15, 0.02), (s, 0.3, 0.2), ctx.mat('trim', 'ground'), bevel=0.02)]
    if p.get('lane'):
        paint = ctx.mat('paint', 'trim')
        parts['paint'] = [box((0, 0, 0.002), (0.9, 0.12, 0.01), paint, bevel=0)]
    if p.get('manhole'):
        iron = ctx.mat('steel', 'trim')
        parts['manhole'] = [cyl((0.35, -0.3, 0.0), 0.34, 0.03, iron, segs=20)]
    if p.get('debris'):
        rm = ctx.mat('rubble', 'ground')
        parts['debris'] = [chunk(ctx, (ctx.rand.uniform(-0.8, 0.8), ctx.rand.uniform(-0.8, 0.8), 0.03), (ctx.rand.uniform(0.08, 0.2),) * 2 + (0.06,), rm) for _ in range(p['debris'])]
    return parts


# ---------------------------------------------------------------------------------------------
# props
# ---------------------------------------------------------------------------------------------

def p_crate(ctx, p):
    """Wooden supply crate, crouch-cover height. Parts: body, lid, bands, slats, stencil."""
    w, h = p.get('width', 1.05), p.get('height', CRATE_H)
    wood, iron = ctx.mat('wood'), ctx.mat('steel', 'wood')
    lid_h = 0.1
    parts = {'body': [box((0, 0, (h - lid_h) / 2), (w, w, h - lid_h), wood, bevel=0.02)]}
    # inside of an open crate: a dark well when the lid is gone
    parts['inside'] = [box((0, 0, h - lid_h - 0.02), (w - 0.1, w - 0.1, 0.02), ctx.mat('dark', 'wood'), bevel=0)]
    parts['lid'] = [box((0, 0, h - lid_h / 2), (w + 0.03, w + 0.03, lid_h), wood, bevel=0.015)]
    slats = []
    for sx in (-1, 1):
        for along in ('x', 'y'):
            for k in (-1, 1):
                if along == 'x':
                    slats.append(box((k * (w / 2 - 0.06), sx * (w / 2 + 0.015), (h - lid_h) / 2), (0.1, 0.035, h - lid_h), wood, bevel=0.008))
                else:
                    slats.append(box((sx * (w / 2 + 0.015), k * (w / 2 - 0.06), (h - lid_h) / 2), (0.035, 0.1, h - lid_h), wood, bevel=0.008))
        slats.append(box((0, sx * (w / 2 + 0.02), (h - lid_h) / 2), (w * 1.25, 0.03, 0.1), wood, bevel=0.006, rot=(0, math.degrees(math.atan2(h - lid_h, w)) * sx, 0)))
    parts['slats'] = slats
    parts['bands'] = [box((0, 0, z), (w + 0.05, w + 0.05, 0.05), iron, bevel=0.005) for z in (0.16, h - lid_h - 0.16)]
    if p.get('stencil', True):
        parts['stencil'] = [box((0, -w / 2 - 0.035, (h - lid_h) * 0.55), (0.42, 0.005, 0.22), ctx.mat('paint', 'trim'), bevel=0)]
    return parts


def p_ammo_box(ctx, p):
    """Steel ammo / supply box, olive with stencilled band and handles. Parts: body, lid, handles, latches."""
    w, d, h = p.get('width', 0.9), p.get('depth', 0.5), p.get('height', 0.45)
    m, m2 = ctx.mat('metal'), ctx.mat('steel', 'metal')
    parts = {'body': [box((0, 0, h * 0.42), (w, d, h * 0.84), m, bevel=0.02)],
             'lid': [box((0, 0, h * 0.92), (w + 0.02, d + 0.02, h * 0.16), m, bevel=0.015)],
             'handles': [torus((sx * (w / 2 + 0.02), 0, h * 0.6), 0.06, 0.012, m2, rot=(0, 90, 90), segs=10, ring=5) for sx in (-1, 1)],
             'latches': [box((x, -d / 2 - 0.01, h * 0.8), (0.06, 0.02, 0.1), m2, bevel=0.004) for x in (-w / 4, w / 4)],
             'stencil': [box((0, -d / 2 - 0.004, h * 0.45), (w * 0.6, 0.004, 0.09), ctx.mat('paint', 'metal'), bevel=0)]}
    return parts


def p_barrel(ctx, p):
    """Oil drum. Parts: body, ribs, lid (remove it for an open burn barrel), fire (glow, opt-in)."""
    r, h = p.get('radius', 0.3), p.get('height', 0.9)
    m = ctx.mat('metal')
    parts = {'body': [cyl((0, 0, h / 2), r, h, m, segs=18)]}
    if p.get('dent', 0.4):
        jitter(subdiv(parts['body'][0], 1), 0.02 * p.get('dent', 0.4) * 2, 4, ctx.seed)
    parts['ribs'] = [torus((0, 0, z), r + 0.005, 0.014, m, segs=18, ring=5) for z in (h * 0.33, h * 0.66)]
    parts['lid'] = [cyl((0, 0, h + 0.01), r - 0.01, 0.02, m, segs=18)]
    if p.get('fire'):
        parts['fire'] = [sphere((0, 0, h - 0.02), r * 0.85, ctx.mat('glow'), scale=(1, 1, 0.25), segs=12, rings=6)]
    return parts


def p_sandbags(ctx, p):
    """A sandbag wall: rows of stuffed bags, staggered. params: length, rows, curve (arc, metres)."""
    L, rows, curve = p.get('length', 1.9), p.get('rows', 3), p.get('curve', 0.0)
    m = ctx.mat('bag')
    bags = []
    bw, bd, bh = 0.5, 0.34, 0.16
    for r in range(rows):
        n = int(L / bw) - (r % 2)
        off = (r % 2) * bw / 2
        for i in range(n):
            x = -L / 2 + bw / 2 + off + i * bw
            y = curve * (1 - (2 * x / L) ** 2)
            # a stuffed pillow: a rounded box, squashed by the bags above, tied-off ends pinched
            o = box((0, 0, 0), (bw * 0.98, bd, bh), m, bevel=0.06, segs=3)
            o = subdiv(o, 1)
            for v in o.data.vertices:
                pinch = 1 - 0.25 * (abs(v.co.x) / (bw / 2)) ** 4
                v.co.y *= pinch; v.co.z *= pinch
                v.co.z += 0.012 * (1 - (2 * v.co.x / bw) ** 2) * (1 if v.co.z > 0 else -1)
            o.data.transform(__import__('mathutils').Matrix.Translation((x, y, bh / 2 + r * bh * 0.92)) @
                             __import__('mathutils').Matrix.Rotation(math.atan(-4 * curve * x / (L * L)) + ctx.rand.uniform(-0.06, 0.06), 4, 'Z'))
            jitter(o, 0.01, 9, ctx.rand.randint(0, 999), keep_bottom=False)
            bags.append(o)
    return {'bags': bags}


def p_car(ctx, p):
    """Burnt-out car, the long kind of street cover (2 tiles long). Parts: body, cabin, glass, wheels, bumpers."""
    L, W = p.get('length', 3.9), p.get('width', 1.7)
    paint, burnt, glass, rub = ctx.mat('paint_car', 'metal'), ctx.mat('burnt', 'metal'), ctx.mat('glass', 'metal'), ctx.mat('rubber', 'metal')
    parts = {}
    body = box((0, 0, 0.62), (L, W, 0.52), paint, bevel=0.08, segs=2)
    parts['body'] = [jitter(subdiv(body, 2), 0.025, 2, ctx.seed)]
    parts['hood'] = [box((L * 0.33, 0, 0.9), (L * 0.3, W * 0.96, 0.06), paint, bevel=0.03, rot=(0, -4, 0))]
    cabin = box((-L * 0.06, 0, 1.12), (L * 0.46, W * 0.9, 0.46), burnt, bevel=0.05, taper=(0.78, 0.86))
    parts['cabin'] = [cabin]
    parts['glass'] = [box((-L * 0.06, 0, 1.12), (L * 0.42, W * 0.92, 0.32), glass, bevel=0.02, taper=(0.76, 0.86))]
    wheels = []
    for sx in (-1, 1):
        for sy in (-1, 1):
            wheels.append(cyl((sx * L * 0.32, sy * (W / 2 - 0.06), 0.3), 0.3, 0.22, rub, rot=(90, 0, 0), segs=14))
    parts['wheels'] = wheels
    parts['bumpers'] = [box((sx * (L / 2 + 0.03), 0, 0.5), (0.08, W * 0.94, 0.14), burnt, bevel=0.02) for sx in (-1, 1)]
    return parts


def p_lamp(ctx, p):
    """Street lamp: cast-iron post, arm and lantern. Parts: base, pole, arm, head, glow (remove glow
    for a dead lamp). params: height, arm (reach), style 'lantern' | 'cobra'."""
    h, reach = p.get('height', 4.2), p.get('arm', 0.7)
    iron, glow = ctx.mat('metal'), ctx.mat('glow')
    parts = {'base': [cyl((0, 0, 0.25), 0.16, 0.5, iron, segs=10, r2=0.1), box((0, 0, 0.04), (0.42, 0.42, 0.08), iron, bevel=0.01)],
             'pole': [cyl((0, 0, h / 2 + 0.25), 0.07, h - 0.5, iron, segs=10, r2=0.05)]}
    if p.get('style', 'lantern') == 'lantern':
        parts['arm'] = [box((reach / 2, 0, h - 0.1), (reach, 0.05, 0.05), iron, bevel=0.006),
                        box((reach * 0.4, 0, h - 0.35), (reach * 0.8, 0.03, 0.03), iron, bevel=0.004, rot=(0, -32, 0))]
        parts['head'] = [cyl((reach, 0, h - 0.45), 0.17, 0.08, iron, segs=4, r2=0.05, rot=(0, 0, 45)),
                         cyl((reach, 0, h - 0.72), 0.09, 0.1, iron, segs=4, r2=0.13, rot=(0, 0, 45))]
        parts['glow'] = [cyl((reach, 0, h - 0.6), 0.12, 0.22, glow, segs=4, r2=0.13, rot=(0, 0, 45))]
    else:
        parts['arm'] = [cyl((reach / 2, 0, h + 0.05), 0.045, reach, iron, rot=(0, 80, 0), segs=8)]
        parts['head'] = [box((reach, 0, h), (0.5, 0.22, 0.1), iron, bevel=0.03, taper=(0.8, 0.8))]
        parts['glow'] = [box((reach, 0, h - 0.06), (0.4, 0.16, 0.02), glow, bevel=0)]
    return parts


def p_brazier(ctx, p):
    """Iron fire bowl on legs: Haven and the outposts light their edges with these. Parts: bowl, legs, coals."""
    iron = ctx.mat('metal')
    parts = {'bowl': [cyl((0, 0, 0.78), 0.34, 0.26, iron, r2=0.42, segs=14)],
             'legs': [cyl((0.24 * math.cos(a), 0.24 * math.sin(a), 0.33), 0.03, 0.7, iron, segs=6, rot=(math.degrees(0.25 * math.sin(a)), -math.degrees(0.25 * math.cos(a)), 0)) for a in (0, 2.09, 4.19)],
             'coals': [jitter(sphere((0, 0, 0.9), 0.36, ctx.mat('glow'), scale=(1, 1, 0.3), segs=12, rings=6), 0.03, 6, ctx.seed, keep_bottom=False)]}
    return parts


def p_debris(ctx, p):
    """A scatter of broken brick, planks and twisted rebar, flat on the ground. params: count, radius."""
    n, R = p.get('count', 14), p.get('radius', 0.85)
    rm, wood, steel = ctx.mat('rubble'), ctx.mat('wood', 'rubble'), ctx.mat('steel', 'rubble')
    lumps, planks, bars = [], [], []
    for _ in range(n):
        a, d = ctx.rand.uniform(0, 6.28), R * math.sqrt(ctx.rand.random())
        s = ctx.rand.uniform(0.07, 0.2)
        lumps.append(chunk(ctx, (d * math.cos(a), d * math.sin(a), s * 0.25), (s * 1.8, s, s * 0.6), rm))
    for _ in range(max(1, n // 5)):
        a, d = ctx.rand.uniform(0, 6.28), R * 0.7 * ctx.rand.random()
        planks.append(box((d * math.cos(a), d * math.sin(a), 0.04), (ctx.rand.uniform(0.6, 1.1), 0.12, 0.03), wood, bevel=0.004,
                          rot=(ctx.rand.uniform(-6, 6), ctx.rand.uniform(-8, 8), ctx.rand.uniform(0, 180))))
    for _ in range(max(1, n // 7)):
        bars.append(cyl((ctx.rand.uniform(-R, R) * 0.6, ctx.rand.uniform(-R, R) * 0.6, 0.03), 0.012, ctx.rand.uniform(0.5, 1.0), steel,
                        rot=(90 + ctx.rand.uniform(-10, 10), 0, ctx.rand.uniform(0, 180)), segs=5, bevel=0))
    return {'lumps': lumps, 'planks': planks, 'rebar': bars}


def p_rubble_heap(ctx, p):
    """A collapsed-wall mound with lumps on it. params: radius, height."""
    R, H = p.get('radius', 0.95), p.get('height', 0.7)
    rm = ctx.mat('rubble')
    mound = sphere((0, 0, 0), 1.0, rm, scale=(R, R * 0.85, H), segs=18, rings=10, cut=0.0)
    jitter(mound, 0.12, 2.2, ctx.seed)
    lumps = []
    for _ in range(p.get('lumps', 12)):
        a, d = ctx.rand.uniform(0, 6.28), ctx.rand.uniform(0, R * 0.9)
        z = H * math.sqrt(max(0, 1 - (d / R) ** 2)) * 0.9
        s = ctx.rand.uniform(0.12, 0.3)
        lumps.append(chunk(ctx, (d * math.cos(a), d * math.sin(a) * 0.85, z), (s * 1.7, s, s * 0.7), ctx.mat('brick', 'rubble')))
    return {'mound': [mound], 'lumps': lumps}


def p_barricade(ctx, p):
    """Planks nailed across two posts, the cheap kind of road block. Parts: posts, planks, wire."""
    L = p.get('length', 1.9)
    wood = ctx.mat('wood')
    parts = {'posts': [box((sx * (L / 2 - 0.1), 0, 0.6), (0.12, 0.12, 1.2), wood, bevel=0.01, rot=(ctx.rand.uniform(-4, 4), 0, 0)) for sx in (-1, 1)],
             'planks': [box((0, 0.08, z), (L + 0.1, 0.035, 0.18), wood, bevel=0.006, rot=(0, ctx.rand.uniform(-5, 5), 0)) for z in (0.35, 0.75)]
             + [box((0, 0.11, 0.6), (L * 1.05, 0.03, 0.16), wood, bevel=0.006, rot=(0, a, 0)) for a in (24, -24)]}
    if p.get('wire', True):
        steel = ctx.mat('steel', 'wood')
        parts['wire'] = [torus((x, 0.02, 1.22), 0.14, 0.006, steel, rot=(0, 90, 0), segs=12, ring=3) for x in (-0.6, -0.3, 0, 0.3, 0.6)]
    return parts


def p_jersey(ctx, p):
    """Concrete jersey barrier (the road-block slab). params: length."""
    L = p.get('length', 1.9)
    prof = [(-0.3, 0), (0.3, 0), (0.3, 0.08), (0.12, 0.3), (0.09, 0.82), (-0.09, 0.82), (-0.12, 0.3), (-0.3, 0.08)]
    # profile is in the YZ plane: build as a prism along X by swapping axes
    bm = bmesh.new()
    a = [bm.verts.new((-L / 2, y, z)) for y, z in prof]
    b = [bm.verts.new((L / 2, y, z)) for y, z in prof]
    bm.faces.new(a); bm.faces.new(b[::-1])
    for i in range(len(prof)):
        j = (i + 1) % len(prof)
        bm.faces.new((a[i], b[i], b[j], a[j]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new('jersey'); bm.to_mesh(me); bm.free()
    o = link(bpy.data.objects.new('jersey', me)); me.materials.append(ctx.mat('concrete'))
    o = apply_mod(o, 'BEVEL', width=0.02, segments=1, limit_method='ANGLE')
    parts = {'body': [jitter(subdiv(o, 1), 0.012, 3, ctx.seed)]}
    if p.get('stripes', True):
        parts['stripes'] = [box((x, -0.105, 0.6), (0.25, 0.01, 0.16), ctx.mat('paint', 'concrete'), bevel=0, rot=(-8, 0, 0)) for x in (-0.55, 0.0, 0.55)]
    return parts


def p_dumpster(ctx, p):
    """Steel skip bin with a sprung lid. Parts: body, lid, wheels."""
    m = ctx.mat('metal')
    parts = {'body': [box((0, 0, 0.62), (1.7, 1.0, 1.0), m, bevel=0.03, taper=(1.06, 1.08))],
             'lid': [box((0, 0.12, 1.2), (1.8, 1.1, 0.05), m, bevel=0.01, rot=(-18 * p.get('open', 1), 0, 0))],
             'wheels': [cyl((sx * 0.7, sy * 0.38, 0.08), 0.08, 0.06, ctx.mat('rubber', 'metal'), rot=(90, 0, 0), segs=8) for sx in (-1, 1) for sy in (-1, 1)]}
    return parts


def p_tyres(ctx, p):
    """A stack of old tyres. params: count."""
    rub = ctx.mat('rubber')
    out = []
    for i in range(p.get('count', 4)):
        out.append(torus((ctx.rand.uniform(-0.04, 0.04), ctx.rand.uniform(-0.04, 0.04), 0.11 + i * 0.2), 0.3, 0.11, rub, scale=(1, 1, 0.9), segs=16, ring=8))
    return {'tyres': out}


def p_tree_burnt(ctx, p):
    """A dead, burnt tree: forked trunk and bare branches. params: height."""
    H = p.get('height', 4.0)
    bark = ctx.mat('bark')
    parts = {'trunk': [cyl((0, 0, H * 0.3), 0.2, H * 0.6, bark, r2=0.13, segs=9)]}
    br = []

    def branch(at, length, r, yaw, pitch, depth):
        d = Vector((math.cos(yaw) * math.sin(pitch), math.sin(yaw) * math.sin(pitch), math.cos(pitch)))
        mid = Vector(at) + d * length / 2
        rot = Vector((0, 0, 1)).rotation_difference(d).to_euler()
        br.append(cyl(tuple(mid), r, length, bark, r2=r * 0.6, segs=6, bevel=0, rot=tuple(math.degrees(a) for a in rot)))
        if depth:
            end = Vector(at) + d * length
            for _ in range(2):
                branch(end, length * 0.62, r * 0.6, yaw + ctx.rand.uniform(-1.0, 1.0), min(1.3, pitch + ctx.rand.uniform(0.1, 0.5)), depth - 1)

    for k in range(3):
        branch((0, 0, H * 0.55), H * 0.38, 0.11, k * 2.1 + ctx.rand.uniform(-0.4, 0.4), ctx.rand.uniform(0.3, 0.6), 2)
    parts['branches'] = br
    parts['roots'] = [cyl((0.25 * math.cos(a), 0.25 * math.sin(a), 0.05), 0.07, 0.5, bark, r2=0.02, segs=5, rot=(80, 0, math.degrees(a) + 90)) for a in (0.3, 2.4, 4.4)]
    return parts


def p_bollard(ctx, p):
    """Short iron or concrete post. Cheap street dressing that blocks cars, not people."""
    return {'body': [cyl((0, 0, 0.45), 0.11, 0.9, ctx.mat('metal'), segs=10, r2=0.1)],
            'cap': [sphere((0, 0, 0.9), 0.11, ctx.mat('metal'), segs=10, rings=6, cut=0.0)]}


PIECES = {name[2:]: fn for name, fn in globals().items() if name.startswith('p_') and callable(fn)}


# ---------------------------------------------------------------------------------------------
# build
# ---------------------------------------------------------------------------------------------

def make_parts(spec):
    """Build the spec's parts in the current scene (after util.reset()). Returns {part: [objs]}."""
    from . import env_mats
    mats = {k: env_mats.make(v.get('kind', 'concrete'), f"{spec['id']}_{k}", **{a: b for a, b in v.items() if a != 'kind'})
            for k, v in spec.get('materials', {}).items()}
    if spec.get('weather'):            # the grit pass (forge/loot.py weather): rust, chips, grime, stains
        from .loot import weather
        for k, w in spec['weather'].items():
            if k in mats:
                weather(mats[k], seed=spec.get('seed', 0), **w)
    ctx = Ctx(mats, spec.get('seed', 0))
    piece = spec['piece']
    from . import loot                 # loot pickups and drops (forge/loot.py) use the same contract
    pieces = {**PIECES, **{n[2:]: f for n, f in vars(loot).items() if n.startswith('p_') and callable(f)}}
    if piece not in pieces:
        raise SystemExit(f"unknown env piece '{piece}' (have: {', '.join(sorted(pieces))})")
    parts = pieces[piece](ctx, dict(spec.get('params', {})))
    drop = set(spec.get('remove', []))
    if spec.get('keep'):
        drop |= set(parts) - set(spec['keep'])
    for name in drop:
        for o in parts.pop(name, []):
            bpy.data.objects.remove(o)
    return parts


def build(spec, out_path=None, do_bake=True):
    from . import util, bake, export
    util.reset()
    parts = make_parts(spec)
    from . import library
    library.record_parts(spec['id'], list(parts))
    bpy.context.view_layer.update()
    objs = [o for os_ in parts.values() for o in os_]
    obj = join(objs, spec['id'])
    sc = spec.get('scale')
    if sc:
        obj.data.transform(__import__('mathutils').Matrix.Diagonal((*sc, 1.0)))
    budget = spec.get('tris')
    if budget:
        obj = decimate_to(obj, budget)
    if do_bake:
        bake.bake(obj, size=spec.get('texture', 512), name=spec['id'])
    if out_path:
        export.glb(out_path, [obj], animations=False)
    return obj

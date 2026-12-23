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
    deep the top is bitten), window (true / width), door (true / width), plinth, cornice, rubble,
    plinth_h (default 0.32), lining (+1 / -1: a wallpaper skin, material 'lining', on that Y face,
    with a wooden skirting board; house walls use it for their inside face)."""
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
    holes = []
    win = p.get('window')
    if win:
        w = win if isinstance(win, (int, float)) and win is not True else 0.9
        sill_z, top_z = 0.95, min(h - 0.35, 2.15)
        holes.append(((cx, 0, (sill_z + top_z) / 2), (w, t * 3, top_z - sill_z)))
        body = cut(body, box(*holes[-1], bevel=0))
        parts['sill'] = [box((cx, -t / 2 - 0.03, sill_z - 0.05), (w + 0.2, 0.16, 0.1), trim, bevel=0.01)]
        if top_z + 0.2 < h * (1 - broken * 0.9):
            parts['lintel'] = [box((cx, -t / 2 - 0.02, top_z + 0.09), (w + 0.16, 0.08, 0.18), trim, bevel=0.01)]
        if p.get('shutter', True):
            sh = ctx.mat('wood', 'trim')
            parts['shutter'] = [box((cx - w / 2 - 0.02, -t / 2 - 0.2, (sill_z + top_z) / 2 - 0.1), (0.03, w * 0.45, top_z - sill_z - 0.25), sh, bevel=0.006, rot=(0, 6, 62))]
    door = p.get('door')
    if door:
        w = door if isinstance(door, (int, float)) and door is not True else 1.1
        holes.append(((cx, 0, 1.05), (w, t * 3, 2.1)))
        body = cut(body, box(*holes[-1], bevel=0))
        parts['frame'] = [box((cx, -t / 2 - 0.02, 2.17), (w + 0.2, 0.08, 0.14), trim, bevel=0.01),
                          box((cx - w / 2 - 0.05, -t / 2 - 0.02, 1.05), (0.1, 0.08, 2.1), trim, bevel=0.01),
                          box((cx + w / 2 + 0.05, -t / 2 - 0.02, 1.05), (0.1, 0.08, 2.1), trim, bevel=0.01)]
    parts['body'] = [body]
    side = p.get('lining')
    if side:
        # inside skin: wallpaper over the brick, cut with the same openings, plus a skirting board
        s_ = 1 if side > 0 else -1
        ya, yb = sorted((s_ * t / 2, s_ * (t / 2 + 0.025)))
        sk = prism(outline, ya, yb, ctx.mat('lining', 'wall'), 'lining')
        for at, size in holes:
            sk = cut(sk, box(at, size, bevel=0))
        parts['lining'] = [sk]
        skirt = box((cx, s_ * (t / 2 + 0.035), 0.07), (x1 - x0, 0.03, 0.14), ctx.mat('skirting', 'trim'), bevel=0.006)
        if door:
            w = door if isinstance(door, (int, float)) and door is not True else 1.1
            skirt = cut(skirt, box((cx, 0, 0.1), (w, t * 3, 1.0), bevel=0))
        parts['skirting'] = [skirt]
    ph = p.get('plinth_h', 0.32)
    if p.get('plinth', True):
        parts['plinth'] = [box((cx, 0, ph / 2), (x1 - x0, t + 0.08, ph), trim, bevel=0.012)]
        if door:
            w = door if isinstance(door, (int, float)) and door is not True else 1.1
            parts['plinth'] = [cut(parts['plinth'][0], box((cx, 0, ph / 2), (w, t * 3, 1.0), bevel=0))]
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


# ---------------------------------------------------------------------------------------------
# house interiors (Project-Zomboid-style enterable houses): floors, doors and windows with their
# damage states, stairs, furniture, clutter and the pitched roof. Furniture stands with its back on
# the tile's +Y edge (y = +0.95) and its front facing -Y; house.py turns it away from the wall it
# stands against and slides it up to that wall.
# ---------------------------------------------------------------------------------------------

def xform(objs, loc=(0, 0, 0), rot=(0, 0, 0)):
    """Move already-built meshes (world-space data) as one group: rotate about the origin, then shift."""
    from mathutils import Matrix, Euler
    M = Matrix.Translation(loc) @ Euler([math.radians(a) for a in rot]).to_matrix().to_4x4()
    for o in objs:
        o.data.transform(M)
    return objs


def flat(o):
    for f in o.data.polygons:
        f.use_smooth = False
    return o


def splinter(ctx, at, length, mat, yaw=None, pitch=None):
    """A sharp wooden splinter: a thin tapered stick."""
    r = (ctx.rand.uniform(-30, 30) if pitch is None else pitch, 0, ctx.rand.uniform(0, 360) if yaw is None else yaw)
    return box(at, (0.035, 0.02, length), mat, bevel=0, rot=(90 + r[0], 0, r[2]), taper=(0.15, 0.3))


def p_floor(ctx, p):
    """Interior floor slab, one 2 x 2 m tile, top at z = 0.01 (just over the street ground). The
    material says what it is (planks, tiles, carpet). params: debris (loose bits), gap (a missing
    floorboard, planks only), part 'full' | 'half' (centre to the +Y edge: under a straight wall,
    on its inside) | 'quarter' (the +X+Y quarter: under a corner post)."""
    part = p.get('part', 'full')
    sx, sy = (TILE, TILE) if part == 'full' else (TILE, TILE / 2) if part == 'half' else (TILE / 2, TILE / 2)
    ox, oy = (0 if part != 'quarter' else TILE / 4), (0 if part == 'full' else TILE / 4)
    body = flat(box((ox, oy, -0.04), (sx, sy, 0.1), ctx.mat('floor'), bevel=0))
    parts = {'body': [body]}
    if p.get('gap'):
        parts['body'] = [flat(cut(body, box((0.3, -0.45, 0.0), (1.4, 0.15, 0.06), bevel=0)))]
    if p.get('debris'):
        rm = ctx.mat('rubble', 'floor')
        parts['debris'] = [chunk(ctx, (ctx.rand.uniform(-0.8, 0.8), ctx.rand.uniform(-0.8, 0.8), 0.03),
                                 (ctx.rand.uniform(0.06, 0.16),) * 2 + (0.04,), rm) for _ in range(p['debris'])]
    return parts


def _leaf(ctx, w, h, th):
    """A panelled door leaf standing on z = 0, centred on x, thickness along Y."""
    m = ctx.mat('door', 'wood')
    objs = [box((0, 0, h / 2), (w, th, h), m, bevel=0.008)]
    for sy in (-1, 1):
        for pz, ph in ((h * 0.72, h * 0.34), (h * 0.28, h * 0.4)):
            objs.append(box((0, sy * (th / 2 + 0.005), pz), (w * 0.62, 0.012, ph * 0.82), m, bevel=0.005))
    knob = [cyl((w / 2 - 0.1, sy * (th / 2 + 0.03), 1.0), 0.028, 0.05, ctx.mat('steel', 'door'), rot=(90, 0, 0), segs=8) for sy in (-1, 1)]
    return objs, knob


def _boards(ctx, w, z_list, y, mat, tilt=7):
    """Planks nailed across an opening (the barricade players build), with nail heads."""
    out, nails = [], []
    nail = ctx.mat('steel', 'trim')
    for z in z_list:
        a = ctx.rand.uniform(-tilt, tilt)
        L = w + 0.42
        out.append(box((ctx.rand.uniform(-0.04, 0.04), y, z), (L, 0.04, 0.17), mat, bevel=0.006, rot=(0, a, 0)))
        for sx in (-1, 1):
            nz = z + math.sin(math.radians(-a)) * sx * (L / 2 - 0.12)
            nails.append(cyl((sx * (L / 2 - 0.12), y - 0.025 * (1 if y < 0 else -1), nz), 0.014, 0.012, nail, rot=(90, 0, 0), segs=6, bevel=0))
    return out, nails


def p_door(ctx, p):
    """A doorway in a wall run (one tile) with its door. All wall params apply (thick, lining, ...).
    params: width (1.0), state 'closed' | 'open' (leaf swung 90 deg inward, to +Y) | 'damaged'
    (axe-split hole, splinters, ajar) | 'broken' (leaf torn off and fallen inside, frame splintered),
    boards (0..3 planks nailed across the outside face). Parts: body, frame, plinth, lining,
    skirting, leaf, hardware, splinters, boards, nails."""
    w = p.get('width', 1.0)
    t = p.get('thick', WALL_T)
    q = dict(p); q['door'] = w
    parts = p_wall(ctx, q)
    parts.pop('cornice', None)
    state = p.get('state', 'closed')
    lh, lt = 2.06, 0.05
    wood = ctx.mat('door', 'wood')
    if state in ('closed', 'damaged', 'open'):
        leaf, knob = _leaf(ctx, w - 0.04, lh, lt)
        if state == 'damaged':
            body = join(leaf, 'leaf')
            hole = jitter(subdiv(box((0.12, 0, 1.25), (0.42, 0.4, 0.62), bevel=0), 2), 0.08, 6, ctx.seed, keep_bottom=False)
            leaf = [cut(body, hole)]
            spl = [splinter(ctx, (0.12 + ctx.rand.uniform(-0.2, 0.2), -0.04, 1.25 + ctx.rand.uniform(-0.3, 0.3)), ctx.rand.uniform(0.12, 0.3), wood) for _ in range(7)]
            parts['splinters'] = spl
        group = leaf + knob + parts.get('splinters', [])
        # the hinge is on the west jamb: swing about it toward +Y (inside)
        ang = {'closed': 0, 'damaged': 9, 'open': 90}[state]
        xform(group, (w / 2 - 0.02, 0, 0))
        xform(group, (0, 0, 0), (0, 0, ang))
        xform(group, (-w / 2, (t / 2 - lt / 2) if ang else 0, 0.01))
        parts['leaf'] = leaf
        parts['hardware'] = knob
        hin = ctx.mat('steel', 'trim')
        parts['hardware'] = knob + [box((-w / 2 + 0.01, t / 2 - 0.03, z), (0.03, 0.05, 0.12), hin, bevel=0) for z in (0.35, 1.7)]
    else:  # broken: leaf on the floor inside, split; jambs splintered
        leaf, knob = _leaf(ctx, w - 0.04, lh, lt)
        xform(leaf + knob, (0, 0, 0), (-84, 0, 0))   # falls inward: tip over toward +Y
        xform(leaf + knob, (ctx.rand.uniform(-0.1, 0.1), t / 2 + 0.06, 0.08), (0, 0, ctx.rand.uniform(-14, 14)))
        parts['leaf'] = leaf
        parts['hardware'] = knob
        spl = []
        for sx in (-1, 1):
            for _ in range(5):
                spl.append(splinter(ctx, (sx * (w / 2 + 0.02), ctx.rand.uniform(-0.1, 0.1), ctx.rand.uniform(0.6, 1.9)),
                                    ctx.rand.uniform(0.12, 0.28), wood, yaw=90 + sx * 90 + ctx.rand.uniform(-40, 40)))
        for _ in range(6):
            spl.append(box((ctx.rand.uniform(-0.5, 0.5), ctx.rand.uniform(0.3, 1.2) * (1 if ctx.rand.random() < 0.7 else -1), 0.02),
                           (ctx.rand.uniform(0.15, 0.4), 0.05, 0.02), wood, bevel=0, rot=(0, 0, ctx.rand.uniform(0, 180))))
        parts['splinters'] = spl
        # jambs cracked: the trim pieces lean and lose their tops
        fr = parts.get('frame', [])
        if fr:
            xform([fr[0]], (0, 0, 0), (0, 4, 0))
    n = p.get('boards', 0)
    if n:
        zs = [1.05, 0.55, 1.6][:n] if n < 3 else [0.5, 1.05, 1.6]
        b, nails = _boards(ctx, w, sorted(zs), -t / 2 - 0.08, ctx.mat('boards', 'wood'))
        parts['boards'], parts['nails'] = b, nails
    return parts


def p_window(ctx, p):
    """A window in a wall run (one tile): frame, cross mullion and glass. All wall params apply.
    params: width (0.95), state 'intact' | 'broken' (glass gone, jagged shards left in the frame and
    on both sills), boards (0..3 planks across the outside), shutter (default off). Cracked glass is
    a material op: {"materials": {"glass": {"cracks": 0.8}}}. Parts: body, sill, lintel, lining,
    skirting, plinth, frame, glass, shards, boards, nails."""
    w = p.get('width', 0.95)
    t = p.get('thick', WALL_T)
    q = dict(p); q['window'] = w; q.setdefault('shutter', False)
    parts = p_wall(ctx, q)
    sill_z, top_z = 0.95, min(p.get('height', WALL_H) - 0.35, 2.15)
    hh = top_z - sill_z
    zc = (sill_z + top_z) / 2
    fm = ctx.mat('frame', 'trim')
    fy = 0.0
    parts['frame'] = [box((0, fy, sill_z + 0.03), (w, 0.08, 0.06), fm, bevel=0.005),
                      box((0, fy, top_z - 0.03), (w, 0.08, 0.06), fm, bevel=0.005),
                      box((-w / 2 + 0.03, fy, zc), (0.06, 0.08, hh), fm, bevel=0.005),
                      box((w / 2 - 0.03, fy, zc), (0.06, 0.08, hh), fm, bevel=0.005),
                      box((0, fy, zc + 0.12), (w - 0.06, 0.06, 0.045), fm, bevel=0.004),
                      box((0, fy, zc), (0.045, 0.06, hh - 0.06), fm, bevel=0.004)]
    gl = ctx.mat('glass')
    state = p.get('state', 'intact')
    if state == 'intact':
        parts['glass'] = [box((0, fy, zc), (w - 0.06, 0.012, hh - 0.06), gl, bevel=0)]
    else:
        shards = []
        # jagged teeth left in each pane's corners
        for qx in (-1, 1):
            for qz in (-1, 1):
                cxp, czp = qx * w / 4, zc + 0.06 + qz * hh / 4
                for _ in range(2):
                    L = ctx.rand.uniform(0.12, 0.26)
                    ang = math.degrees(math.atan2(-qz, -qx)) + ctx.rand.uniform(-25, 25)
                    ex = cxp + qx * (w / 4 - 0.03)
                    ez = czp + qz * (hh / 4 - 0.05)
                    sh = box((0, 0, L / 2), (0.1, 0.01, L), gl, bevel=0, taper=(0.05, 1))
                    xform([sh], (0, 0, 0), (0, 90 - ang, 0))
                    xform([sh], (ex, fy, ez))
                    shards.append(sh)
        for side in (-1, 1):
            for _ in range(6):
                s_ = ctx.rand.uniform(0.05, 0.14)
                y = side * (t / 2 + ctx.rand.uniform(0.05, 0.6))
                zz = 0.02 if abs(y) > t / 2 + 0.15 else sill_z + 0.01
                shards.append(box((ctx.rand.uniform(-w / 2, w / 2), y, zz), (s_, s_ * 0.7, 0.008), gl, bevel=0, rot=(0, 0, ctx.rand.uniform(0, 180)), taper=(0.2, 0.2)))
        parts['shards'] = shards
    n = p.get('boards', 0)
    if n:
        zs = {1: [zc], 2: [zc - 0.28, zc + 0.3], 3: [sill_z + 0.18, zc, top_z - 0.15]}[min(n, 3)]
        b, nails = _boards(ctx, w, zs, -t / 2 - 0.1, ctx.mat('boards', 'wood'), tilt=12)
        parts['boards'], parts['nails'] = b, nails
    return parts


def p_stairs(ctx, p):
    """A steep timber stair climbing toward +Y to a hatch in the ceiling (walkable decoration).
    params: steps (11), width (1.0), height (2.7). Parts: treads, stringers, rail, hatch."""
    n, W, H = p.get('steps', 11), p.get('width', 1.0), p.get('height', WALL_H)
    wood, dark = ctx.mat('wood'), ctx.mat('dark', 'wood')
    run = 1.85 / n
    treads, risers = [], []
    for i in range(n):
        z = (i + 1) * H / n
        y = -0.92 + (i + 0.5) * run
        treads.append(box((0, y, z - 0.03), (W, run + 0.04, 0.05), wood, bevel=0.006))
        risers.append(box((0, y - run / 2 + 0.01, z - H / n / 2 - 0.03), (W - 0.04, 0.02, H / n - 0.04), dark, bevel=0))
    ang = math.degrees(math.atan2(H, 1.85))
    L = math.hypot(H, 1.85) + 0.1
    st = [box((sx * (W / 2 + 0.03), 0.0, H / 2 - 0.08), (0.06, 0.26, L), wood, bevel=0.006, rot=(-(90 - ang), 0, 0)) for sx in (-1, 1)]
    rail = [box((W / 2 + 0.06, 0.0, H / 2 + 0.85), (0.05, 0.05, L), wood, bevel=0.005, rot=(-(90 - ang), 0, 0)),
            box((W / 2 + 0.06, -0.85, 0.5), (0.06, 0.06, 1.0), wood, bevel=0.005)]
    hz = H + 0.02
    hatch = [box((0, 0.55, hz), (W + 0.2, 0.08, 0.1), wood, bevel=0.006), box((0, 0.95, hz), (W + 0.2, 0.08, 0.1), wood, bevel=0.006),
             box((-(W / 2 + 0.06), 0.75, hz), (0.08, 0.48, 0.1), wood, bevel=0.006), box((W / 2 + 0.06, 0.75, hz), (0.08, 0.48, 0.1), wood, bevel=0.006),
             box((W / 2 + 0.1, 0.75, hz - 0.35), (0.04, 0.46, 0.7), wood, bevel=0.005, rot=(0, 8, 0))]
    return {'treads': treads, 'risers': risers, 'stringers': st, 'rail': rail, 'hatch': hatch}


def p_bed(ctx, p):
    """Single bed, head on +Y: iron frame, stained mattress, pillow and a dragged-off blanket.
    Parts: frame, mattress, pillow, blanket."""
    W, L = p.get('width', 0.98), p.get('length', 1.95)
    iron, mat, sheet = ctx.mat('frame'), ctx.mat('mattress'), ctx.mat('blanket', 'mattress')
    cy = 0.95 - L / 2
    frame = [box((0, cy, 0.3), (W, L, 0.08), iron, bevel=0.01)]
    for sx in (-1, 1):
        for sy in (-1, 1):
            frame.append(box((sx * (W / 2 - 0.03), cy + sy * (L / 2 - 0.03), 0.3), (0.05, 0.05, 0.6), iron, bevel=0.005))
    frame += [box((0, 0.92, 0.82), (W, 0.05, 0.06), iron, bevel=0.01), box((0, 0.92, 0.62), (W, 0.03, 0.04), iron, bevel=0.005)]
    frame += [box((x, 0.92, 0.62), (0.03, 0.03, 0.36), iron, bevel=0) for x in (-0.25, 0, 0.25)]
    frame += [box((0, cy - L / 2 + 0.03, 0.55), (W, 0.05, 0.05), iron, bevel=0.01)]
    mt = jitter(subdiv(box((0, cy, 0.44), (W - 0.06, L - 0.06, 0.2), mat, bevel=0.05, segs=2), 1), 0.012, 4, ctx.seed, keep_bottom=False)
    pil = jitter(box((0, 0.68, 0.59), (W * 0.62, 0.34, 0.12), sheet, bevel=0.05, segs=2, rot=(0, 0, 6)), 0.01, 6, ctx.seed)
    bl = subdiv(box((0, cy - 0.35, 0.56), (W + 0.12, L * 0.6, 0.04), sheet, bevel=0.01), 3)
    for v in bl.data.vertices:
        if abs(v.co.x) > W / 2 - 0.02:
            v.co.z -= (abs(v.co.x) - W / 2 + 0.06) * 4.0
            v.co.z = max(v.co.z, 0.03)
        v.co.z += 0.03 * math.sin(v.co.y * 9 + v.co.x * 5)
    jitter(bl, 0.02, 3, ctx.seed + 3, keep_bottom=False)
    xform([bl], (0, 0, 0), (0, 0, ctx.rand.uniform(-10, 10)))
    return {'frame': frame, 'mattress': [mt], 'pillow': [pil], 'blanket': [bl]}


def p_table(ctx, p):
    """Kitchen table: plank top on four legs. params: width, depth. Parts: top, legs."""
    W, D, H = p.get('width', 1.3), p.get('depth', 0.85), 0.76
    wood = ctx.mat('wood')
    top = [box((0, 0, H - 0.025), (W, D, 0.05), wood, bevel=0.01), box((0, 0, H - 0.09), (W - 0.12, D - 0.12, 0.08), wood, bevel=0.005)]
    legs = [box((sx * (W / 2 - 0.08), sy * (D / 2 - 0.08), (H - 0.05) / 2), (0.07, 0.07, H - 0.05), wood, bevel=0.006) for sx in (-1, 1) for sy in (-1, 1)]
    return {'top': top, 'legs': legs}


def p_chair(ctx, p):
    """Wooden kitchen chair, back on +Y. params: toppled (lying on its back). Parts: seat, legs, back."""
    wood = ctx.mat('wood')
    S = 0.44
    seat = [box((0, 0, 0.46), (S, S, 0.04), wood, bevel=0.006)]
    legs = [box((sx * (S / 2 - 0.03), sy * (S / 2 - 0.03), 0.22), (0.04, 0.04, 0.44), wood, bevel=0.004) for sx in (-1, 1) for sy in (-1, 1)]
    back = [box((sx * (S / 2 - 0.03), S / 2 - 0.03, 0.72), (0.04, 0.04, 0.52), wood, bevel=0.004) for sx in (-1, 1)]
    back += [box((0, S / 2 - 0.03, z), (S, 0.03, 0.07), wood, bevel=0.004) for z in (0.7, 0.93)]
    parts = {'seat': seat, 'legs': legs, 'back': back}
    if p.get('toppled'):
        xform([o for v in parts.values() for o in v], (0, 0, 0), (-90, 0, 0))
        xform([o for v in parts.values() for o in v], (0, 0.2, S / 2))
    return parts


def p_counter(ctx, p):
    """Kitchen counter, a full tile wide so a row joins up: cupboards, worktop, a sink (param sink).
    Back on +Y. Parts: cabinet, doors, top, sink, handles."""
    W, D, H = p.get('width', 2.0), 0.62, 0.9
    cy = 0.95 - D / 2
    cab, top, steel = ctx.mat('cabinet'), ctx.mat('top', 'cabinet'), ctx.mat('steel', 'cabinet')
    parts = {'cabinet': [box((0, cy + 0.03, H / 2 - 0.02), (W, D - 0.06, H - 0.04), cab, bevel=0.008),
                         box((0, cy - D / 2 + 0.08, 0.05), (W, 0.04, 0.1), ctx.mat('dark', 'cabinet'), bevel=0)]}
    doors, handles = [], []
    nd = max(1, round(W / 0.5))
    dw = W / nd
    for i in range(nd):
        x = -W / 2 + dw * (i + 0.5)
        ajar = (i == 1)
        d = box((0, 0, 0), (dw - 0.04, 0.025, H - 0.22), cab, bevel=0.006)
        hd = box((dw / 2 - 0.08, -0.02, 0.22), (0.02, 0.02, 0.12), steel, bevel=0)
        if ajar:
            xform([d, hd], (dw / 2 - 0.02, 0, 0))
            xform([d, hd], (0, 0, 0), (0, 0, 35))
            xform([d, hd], (x - dw / 2 + 0.02, cy - D / 2 + 0.01, (H - 0.22) / 2 + 0.13))
        else:
            xform([d, hd], (x, cy - D / 2 + 0.01, (H - 0.22) / 2 + 0.13))
        doors.append(d); handles.append(hd)
    parts['doors'], parts['handles'] = doors, handles
    tp = box((0, cy, H + 0.02), (W, D + 0.04, 0.05), top, bevel=0.008)
    if p.get('sink'):
        tp = cut(tp, box((0.3, cy, H + 0.02), (0.55, 0.4, 0.2), bevel=0))
        parts['sink'] = [box((0.3, cy, H - 0.08), (0.55, 0.4, 0.04), steel, bevel=0.01),
                         cyl((0.3, cy + 0.24, H + 0.15), 0.015, 0.25, steel, segs=6), box((0.3, cy + 0.14, H + 0.27), (0.02, 0.2, 0.02), steel, bevel=0)]
    parts['top'] = [tp]
    return parts


def p_stove(ctx, p):
    """Old enamel cooker, back on +Y: four rings, oven door hanging open a crack, knobs.
    Parts: body, hob, door, knobs, backguard."""
    W, D, H = 0.76, 0.64, 0.9
    cy = 0.95 - D / 2
    en, iron = ctx.mat('enamel'), ctx.mat('steel', 'enamel')
    parts = {'body': [box((0, cy, H / 2), (W, D, H), en, bevel=0.02)],
             'hob': [box((0, cy, H + 0.01), (W - 0.04, D - 0.04, 0.02), iron, bevel=0)]
             + [torus((sx * 0.17, cy + sy * 0.15, H + 0.03), 0.08, 0.012, iron, segs=12, ring=4) for sx in (-1, 1) for sy in (-1, 1)],
             'backguard': [box((0, 0.93, H + 0.14), (W, 0.05, 0.26), en, bevel=0.01)],
             'knobs': [cyl((x, cy - D / 2 - 0.02, H - 0.08), 0.025, 0.04, iron, rot=(90, 0, 0), segs=8) for x in (-0.24, -0.08, 0.08, 0.24)]}
    door = box((0, 0, 0.25), (W - 0.1, 0.03, 0.5), en, bevel=0.01)
    win = box((0, -0.017, 0.3), (W * 0.5, 0.005, 0.22), ctx.mat('glass', 'steel'), bevel=0)
    hdl = box((0, -0.05, 0.47), (W * 0.6, 0.02, 0.02), iron, bevel=0)
    xform([door, win, hdl], (0, 0, 0), (-18, 0, 0))
    xform([door, win, hdl], (0, cy - D / 2 - 0.01, 0.1))
    parts['door'] = [door, win, hdl]
    return parts


def p_fridge(ctx, p):
    """Tall rounded fridge, back on +Y, freezer door on top, rust at the hinges. Parts: body, doors, handles."""
    W, D, H = 0.78, 0.7, 1.8
    cy = 0.95 - D / 2
    en, steel = ctx.mat('enamel'), ctx.mat('steel', 'enamel')
    parts = {'body': [box((0, cy, H / 2), (W, D, H), en, bevel=0.06, segs=3)],
             'doors': [box((0, cy - D / 2 - 0.015, 1.45), (W - 0.04, 0.04, 0.6), en, bevel=0.03),
                       box((0, cy - D / 2 - 0.015, 0.6), (W - 0.04, 0.04, 1.06), en, bevel=0.03)],
             'handles': [box((W / 2 - 0.08, cy - D / 2 - 0.06, z), (0.03, 0.05, 0.2), steel, bevel=0.005) for z in (1.3, 0.95)]}
    return parts


def p_sofa(ctx, p):
    """Two-seat sofa, back on +Y, sagging torn cushions. Parts: base, cushions, back, arms."""
    W, D = p.get('width', 1.8), 0.88
    cy = 0.95 - D / 2
    f, f2 = ctx.mat('fabric'), ctx.mat('cushion', 'fabric')
    base = [box((0, cy, 0.24), (W, D, 0.3), f, bevel=0.03)]
    base += [box((sx * (W / 2 - 0.06), cy + sy * (D / 2 - 0.06), 0.05), (0.06, 0.06, 0.1), ctx.mat('wood', 'fabric'), bevel=0) for sx in (-1, 1) for sy in (-1, 1)]
    cush = []
    for i, sx in enumerate((-1, 1)):
        c = subdiv(box((sx * (W / 4 - 0.07), cy - 0.08, 0.46), (W / 2 - 0.16, D - 0.3, 0.16), f2, bevel=0.05, segs=2), 1)
        jitter(c, 0.015, 5, ctx.seed + i, keep_bottom=False)
        for v in c.data.vertices:
            v.co.z -= 0.04 * max(0, 1 - ((v.co.x - sx * (W / 4 - 0.07)) / (W / 4)) ** 2)
        cush.append(c)
    back = [jitter(subdiv(box((0, 0.95 - 0.12, 0.66), (W - 0.1, 0.24, 0.5), f, bevel=0.06, segs=2, rot=(-8, 0, 0)), 1), 0.012, 5, ctx.seed + 7, keep_bottom=False)]
    arms = [box((sx * (W / 2 - 0.08), cy, 0.5), (0.16, D, 0.28), f, bevel=0.05, segs=2) for sx in (-1, 1)]
    return {'base': base, 'cushions': cush, 'back': back, 'arms': arms}


def p_shelf(ctx, p):
    """Bookcase, back on +Y: four shelves of leaning and fallen books. Parts: case, books."""
    W, D, H = p.get('width', 1.2), 0.34, 1.9
    cy = 0.95 - D / 2
    wood = ctx.mat('wood')
    case = [box((sx * (W / 2 - 0.02), cy, H / 2), (0.04, D, H), wood, bevel=0.005) for sx in (-1, 1)]
    case += [box((0, 0.94, H / 2), (W, 0.02, H), ctx.mat('dark', 'wood'), bevel=0)]
    levels = [0.08, 0.5, 0.92, 1.34, H - 0.02]
    case += [box((0, cy, z), (W - 0.04, D, 0.035), wood, bevel=0.004) for z in levels]
    books = []
    cols = [ctx.mat(k, 'wood') for k in ('book1', 'book2', 'book3')]
    for li, z in enumerate(levels[:-1]):
        x = -W / 2 + 0.06
        while x < W / 2 - 0.1:
            bw = ctx.rand.uniform(0.03, 0.06)
            bh = ctx.rand.uniform(0.2, 0.32)
            if ctx.rand.random() < 0.18:   # a gap, or a book fallen flat
                if ctx.rand.random() < 0.5:
                    books.append(box((x + 0.1, cy, z + 0.035), (0.2, 0.15, 0.03), ctx.rand.choice(cols), bevel=0.003, rot=(0, 0, ctx.rand.uniform(-20, 20))))
                x += 0.2
                continue
            lean = ctx.rand.uniform(-4, 4) if ctx.rand.random() < 0.7 else ctx.rand.uniform(-22, -14)
            books.append(box((x + bw / 2, cy - 0.02, z + 0.02 + bh / 2), (bw, ctx.rand.uniform(0.15, 0.22), bh), ctx.rand.choice(cols), bevel=0.003, rot=(0, lean, 0)))
            x += bw + 0.004
    for _ in range(3):   # a few on the floor
        books.append(box((ctx.rand.uniform(-0.5, 0.5), cy - D / 2 - ctx.rand.uniform(0.15, 0.5), 0.02), (0.2, 0.15, 0.035), ctx.rand.choice(cols), bevel=0.003, rot=(0, 0, ctx.rand.uniform(0, 180))))
    return {'case': case, 'books': books}


def p_wardrobe(ctx, p):
    """Tall wardrobe, back on +Y: two doors, one hanging open on a dark, empty inside. Parts: body, doors, feet, cornice."""
    W, D, H = 1.1, 0.6, 2.0
    cy = 0.95 - D / 2
    wood = ctx.mat('wood')
    body = [box((0, cy, H / 2 + 0.06), (W, D, H - 0.12), wood, bevel=0.01)]
    inner = [box((0, cy - 0.02, H / 2 + 0.06), (W - 0.06, D - 0.02, H - 0.2), ctx.mat('dark', 'wood'), bevel=0)]
    dl = box((-W / 4, cy - D / 2 - 0.012, H / 2 + 0.06), (W / 2 - 0.02, 0.025, H - 0.2), wood, bevel=0.006)
    dr = box((0, 0, 0), (W / 2 - 0.02, 0.025, H - 0.2), wood, bevel=0.006)
    xform([dr], (-(W / 2 - 0.02) / 2, 0, 0))
    xform([dr], (0, 0, 0), (0, 0, 70))
    xform([dr], (W / 2, cy - D / 2 - 0.012, H / 2 + 0.06))
    panels = [box((-W / 4, cy - D / 2 - 0.03, H / 2 + 0.06), (W / 2 - 0.16, 0.01, H - 0.5), wood, bevel=0.004)]
    feet = [box((sx * (W / 2 - 0.06), cy + sy * (D / 2 - 0.06), 0.03), (0.08, 0.08, 0.06), wood, bevel=0) for sx in (-1, 1) for sy in (-1, 1)]
    cornice = [box((0, cy - 0.01, H + 0.02), (W + 0.06, D + 0.04, 0.08), wood, bevel=0.01)]
    return {'body': body + inner, 'doors': [dl, dr] + panels, 'feet': feet, 'cornice': cornice}


def p_rug(ctx, p):
    """A worn rug flat on the floor with a frayed, curled corner. params: width, depth. Parts: rug."""
    W, D = p.get('width', 1.7), p.get('depth', 1.15)
    r = subdiv(box((0, 0, 0.012), (W, D, 0.012), ctx.mat('rug'), bevel=0), 3)
    for v in r.data.vertices:
        d = (v.co.x - W / 2) ** 2 + (v.co.y + D / 2) ** 2
        if d < 0.16 and v.co.z > 0.01:
            v.co.z += 0.12 * (1 - d / 0.16)
    flat(r)
    return {'rug': [r]}


def p_clutter(ctx, p):
    """Small floor clutter, one tile. params: kind 'bottles' | 'tins' | 'papers' | 'lamp' (a toppled
    standard lamp), count. Parts: items."""
    kind, n = p.get('kind', 'bottles'), p.get('count', 7)
    items = []
    R = lambda: (ctx.rand.uniform(-0.6, 0.6), ctx.rand.uniform(-0.6, 0.6))
    if kind == 'bottles':
        gl = [ctx.mat('glass'), ctx.mat('glass2', 'glass')]
        for i in range(n):
            x, y = R()
            m = ctx.rand.choice(gl)
            body = [cyl((0, 0, 0.11), 0.04, 0.22, m, segs=8), cyl((0, 0, 0.26), 0.015, 0.09, m, segs=6, r2=0.014)]
            if ctx.rand.random() < 0.55:
                xform(body, (0, 0, 0), (90, 0, 0)); xform(body, (0, 0, 0.04), (0, 0, ctx.rand.uniform(0, 360)))
            xform(body, (x, y, 0))
            items += body
    elif kind == 'tins':
        tin = ctx.mat('tin')
        for i in range(n):
            x, y = R()
            c = cyl((0, 0, 0.055), 0.042, 0.11, tin, segs=10)
            if ctx.rand.random() < 0.5:
                xform([c], (0, 0, 0), (90, 0, 0)); xform([c], (0, 0, 0.042), (0, 0, ctx.rand.uniform(0, 360)))
            xform([c], (x, y, 0))
            items.append(c)
    elif kind == 'papers':
        pm = ctx.mat('paper')
        for i in range(n * 2):
            x, y = R()
            s_ = subdiv(box((x, y, 0.004 + i * 0.0015), (0.21, 0.29, 0.002), pm, bevel=0, rot=(0, 0, ctx.rand.uniform(0, 180))), 1)
            jitter(s_, 0.01, 5, ctx.seed + i, keep_bottom=False)
            flat(s_)
            items.append(s_)
    elif kind == 'lamp':
        metal, shade = ctx.mat('metal'), ctx.mat('shade', 'metal')
        lamp = [cyl((0, 0, 0.02), 0.16, 0.04, metal, segs=12), cyl((0, 0, 0.8), 0.015, 1.5, metal, segs=6),
                cyl((0, 0, 1.6), 0.12, 0.25, shade, r2=0.22, segs=12, cap=False)]
        xform(lamp, (0, 0, 0), (0, 82, 0))
        xform(lamp, (-0.7, 0.1, 0.16), (0, 0, 30))
        items += lamp
        items.append(sphere((0.35, 0.55, 0.02), 0.05, ctx.mat('glass', 'metal'), segs=8, rings=5))
    return {'items': items}


def p_roof(ctx, p):
    """A pitched (gable) roof over a rectangular house, its own object so the game can fade it when
    the player is inside. The ridge runs along X. params: length (along the ridge, m), depth (m),
    eave (height of the eaves, the wall top), pitch (deg), overhang, chimney (x offset or null).
    Parts: slopes, ridge, eaves (fascia + gutters), gables (brick end triangles), chimney."""
    L, D = p.get('length', 8.0), p.get('depth', 6.0)
    h0, pitch, ov = p.get('eave', WALL_H), math.radians(p.get('pitch', 30)), p.get('overhang', 0.35)
    rise = (D / 2) * math.tan(pitch)
    sh, wood, gab = ctx.mat('roof'), ctx.mat('fascia', 'roof'), ctx.mat('gable', 'roof')
    th = 0.12
    slopes = []
    for side in (-1, 1):
        # a thick slab from the eave (past the wall by the overhang) up to the ridge
        y_e, z_e = side * (D / 2 + ov), h0 - ov * math.tan(pitch)
        y_r, z_r = 0.0, h0 + rise
        o = prism([(side * 0 + y_e, z_e), (y_r, z_r), (y_r, z_r + th), (y_e, z_e + th)], -L / 2 - ov, L / 2 + ov, sh, 'slope')
        # prism builds in XZ; we drew (y, z): swap X and Y
        from mathutils import Matrix
        o.data.transform(Matrix(((0, 1, 0, 0), (1, 0, 0, 0), (0, 0, 1, 0), (0, 0, 0, 1))))
        o.data.flip_normals()
        slopes.append(flat(o))
    ridge = [box((0, 0, h0 + rise + th + 0.03), (L + 2 * ov + 0.05, 0.26, 0.12), ctx.mat('ridge', 'roof'), bevel=0.02)]
    eaves = []
    for side in (-1, 1):
        y_e, z_e = side * (D / 2 + ov), h0 - ov * math.tan(pitch)
        eaves.append(box((0, y_e, z_e - 0.02), (L + 2 * ov, 0.04, 0.22), wood, bevel=0.005))
        g = cyl((0, y_e + side * 0.08, z_e - 0.05), 0.06, L + 2 * ov, ctx.mat('steel', 'fascia'), rot=(0, 90, 0), segs=8)
        eaves.append(g)
    for sx in (-1, 1):
        eaves.append(box((sx * (L / 2 + ov), 0, h0 + rise / 2), (0.05, 0.05, 0.05), wood, bevel=0))
    gables = []
    for sx in (-1, 1):
        x = sx * L / 2
        o = prism([(-D / 2, h0 - 0.02), (D / 2, h0 - 0.02), (0, h0 + rise - 0.02)], -0.18, 0.18, gab, 'gable')
        from mathutils import Matrix
        o.data.transform(Matrix(((0, 1, 0, x), (1, 0, 0, 0), (0, 0, 1, 0), (0, 0, 0, 1))))
        o.data.flip_normals()
        gables.append(o)
        # barge boards along the verges
        for side in (-1, 1):
            ln = math.hypot(D / 2 + ov, rise + ov * math.tan(pitch))
            gables.append(box((x + sx * (ov + 0.02), side * (D / 4 + ov / 2), h0 + rise / 2 - ov * math.tan(pitch) / 2 + th),
                              (0.05, ln, 0.2), wood, bevel=0.004, rot=(-side * math.degrees(pitch), 0, 0)))
    parts = {'slopes': slopes, 'ridge': ridge, 'eaves': eaves, 'gables': gables}
    if p.get('chimney') is not None:
        cxm = p['chimney']
        ch_h = rise + 0.9
        parts['chimney'] = [box((cxm, D * 0.12, h0 + ch_h / 2), (0.62, 0.62, ch_h), gab, bevel=0.01),
                            box((cxm, D * 0.12, h0 + ch_h + 0.05), (0.74, 0.74, 0.1), ctx.mat('trim', 'gable'), bevel=0.01),
                            cyl((cxm + 0.1, D * 0.12, h0 + ch_h + 0.18), 0.08, 0.2, ctx.mat('steel', 'gable'), segs=8)]
    return parts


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
    from . import loot, pets           # loot pickups and drops (forge/loot.py) and pets (forge/pets.py) use the same contract
    pieces = {**PIECES, **{n[2:]: f for m in (loot, pets) for n, f in vars(m).items() if n.startswith('p_') and callable(f)}}
    if piece not in pieces:
        raise SystemExit(f"unknown env piece '{piece}' (have: {', '.join(sorted(pieces))})")
    parts = pieces[piece](ctx, dict(spec.get('params', {})))
    for k, os_ in parts.items():          # swap faces carry their placeholder image (see build)
        if k.startswith('swap_'):
            for o in os_:
                o.data.materials.clear()
                o.data.materials.append(bpy.data.materials.get(k) or _swap_material(k, spec.get('swap_image')))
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
    # swap faces: parts named 'swap_<name>' stay their own mesh and material with their own 0..1 UVs,
    # outside the bake, so the game can put any texture on them (a wanted poster's portrait). They
    # export as mesh + material 'swap_<name>' carrying the spec's placeholder image ("swap_image").
    swaps = {k: v for k, v in parts.items() if k.startswith('swap_')}
    objs = [o for k, os_ in parts.items() if k not in swaps for o in os_]
    obj = join(objs, spec['id'])
    sc = spec.get('scale')
    S = __import__('mathutils').Matrix.Diagonal((*(sc or (1, 1, 1)), 1.0))
    if sc:
        obj.data.transform(S)
    budget = spec.get('tris')
    if budget:
        obj = decimate_to(obj, budget)
    if do_bake:
        bake.bake(obj, size=spec.get('texture', 512), name=spec['id'])
    extra = []
    for k, os_ in sorted(swaps.items()):
        for n, o in enumerate(os_):
            o.data.transform(o.matrix_world); o.matrix_world = __import__('mathutils').Matrix.Identity(4)
            o.data.transform(S)
            o.name = o.data.name = k if len(os_) == 1 else f'{k}_{n}'
            extra.append(o)
    if out_path:
        export.glb(out_path, [obj] + extra, animations=False)
    return obj


def _swap_material(name, image=None):
    """A plain textured material for a swap face (base colour = the image, matte paper)."""
    import os
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    bs = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    bs.inputs['Roughness'].default_value = 0.85
    bs.inputs['Specular IOR Level'].default_value = 0.2
    if image:
        p = image if os.path.isabs(image) else os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), image)
        tex = nt.nodes.new('ShaderNodeTexImage')
        tex.image = bpy.data.images.load(p, check_existing=True)
        nt.links.new(tex.outputs['Color'], bs.inputs['Base Color'])
    return m

"""Gear and clothing that sit on a body: every piece is placed from the body's joints and measured
girth, rides one bone rigidly, and takes a material key from the spec's `materials` table.

Add a new piece: write `def g_<name>(ctx, p)` returning [(obj, bone), ...] and it is usable in any
spec as {"type": "<name>", ...params}. ctx gives J (joints), M (materials by key), girth(z), k (scale).
"""
import math
from mathutils import Vector
from .shapes import box, cyl, sphere, torus

# ── body measurement ──────────────────────────────────────────────────────────


class Ctx:
    def __init__(self, J, mats, body_obj, b):
        self.J, self.M, self.b = J, mats, b
        self.k = b['height'] / 1.8
        self.hs = b['head'] * self.k
        self._v = [v.co.copy() for v in body_obj.data.vertices]

    def girth(self, z, band=0.03, x_max=0.35, x_min=None):
        """Body cross-section at height z (torso only: |x| < x_max): (front y, back y, half width, centre y)."""
        pts = [v for v in self._v if abs(v.z - z) < band and abs(v.x) < x_max and (x_min is None or abs(v.x) > x_min)]
        if not pts:
            return (-0.1, 0.1, 0.15, 0.0)
        fy = min(p.y for p in pts); by = max(p.y for p in pts); hw = max(abs(p.x) for p in pts)
        return (fy, by, hw, (fy + by) / 2)

    def limb(self, a, b, t):
        """Radius of the body around a point on a limb segment (for pads, cuffs, bands)."""
        A, B = self.J[a], self.J[b]
        c = A.lerp(B, t)
        d = (B - A).normalized()
        rs = []
        for v in self._v:
            w = v - c
            along = w.dot(d)
            if abs(along) < 0.015:
                r = (w - d * along).length
                if r < 0.13:
                    rs.append(r)
        rs.sort()
        return (rs[int(len(rs) * 0.5)] if rs else 0.05), c, d

    def mat(self, key, fallback='gear'):
        return self.M.get(key) or self.M.get(fallback) or next(iter(self.M.values()))

    @property
    def head_c(self):
        return self.J['head'] + Vector((0, 0, 0.1 * self.hs))


def _rot_to(d):
    """Euler degrees turning +Z onto direction d (for rings around limbs)."""
    q = Vector((0, 0, 1)).rotation_difference(d)
    e = q.to_euler()
    return tuple(math.degrees(a) for a in e)


def _ring_on(ctx, a, b, t, mat, pad=0.012, thick=0.012, name='ring'):
    r, c, d = ctx.limb(a, b, t)
    return torus(c, r + pad, thick, mat, rot=_rot_to(d), name=name)

# ── head ─────────────────────────────────────────────────────────────────────


def g_helmet(ctx, p):
    hc, hs = ctx.head_c, ctx.hs
    m = ctx.mat(p.get('mat', 'helmet'))
    style = p.get('style', 'combat')
    out = []
    if style == 'combat':
        shell = sphere(hc + Vector((0, 0.008, 0.028 * hs)), 0.128 * hs, m, scale=(1.0, 1.1, 0.92), cut=-0.22, segs=20, rings=12, name='helmet')
        from .shapes import solidify
        out.append((solidify(shell, 0.012), 'head'))
        out.append((torus(hc + Vector((0, 0.008, 0.0)), 0.124 * hs, 0.009, m, scale=(1.0, 1.1, 1.0), name='helmet_rim'), 'head'))
        if p.get('nvg_mount', True):
            out.append((box(hc + Vector((0, -0.135 * hs, 0.075 * hs)), (0.05, 0.03, 0.04), ctx.mat('metal'), rot=(-25, 0, 0)), 'head'))
        for s in (1, -1):
            out.append((box(hc + Vector((s * 0.125 * hs, 0.0, 0.03 * hs)), (0.012, 0.09, 0.025), ctx.mat('metal'), rot=(0, s * 12, 0)), 'head'))
        if p.get('band'):
            out.append((torus(hc + Vector((0, 0.008, 0.07 * hs)), 0.122 * hs, 0.012, ctx.mat(p['band']), scale=(1.0, 1.1, 1.0), name='band'), 'head'))
    elif style == 'cap':
        out.append((sphere(hc + Vector((0, 0.005, 0.03 * hs)), 0.118 * hs, m, scale=(1.0, 1.08, 0.8), cut=0.0, name='cap'), 'head'))
        out.append((box(hc + Vector((0, -0.14 * hs, 0.035 * hs)), (0.15, 0.09, 0.012), m, rot=(-8, 0, 0)), 'head'))
    elif style == 'beanie':
        out.append((sphere(hc + Vector((0, 0.01, 0.035 * hs)), 0.12 * hs, m, scale=(1.0, 1.08, 1.0), cut=-0.15, name='beanie'), 'head'))
    elif style == 'hood':
        from .shapes import solidify
        h = sphere(hc + Vector((0, 0.02, 0.0)), 0.135 * hs, m, scale=(1.05, 1.15, 1.15), cut=-0.55, name='hood')
        # open the face: delete verts in front
        import bmesh
        bm = bmesh.new(); bm.from_mesh(h.data)
        cut = [v for v in bm.verts if v.co.y < hc.y - 0.06 * hs and v.co.z < hc.z + 0.07 * hs]
        bmesh.ops.delete(bm, geom=cut, context='VERTS'); bm.to_mesh(h.data); bm.free()
        out.append((solidify(h, 0.01), 'head'))
    return out


def g_hair(ctx, p):
    """Short cropped hair: a thin cap over the skull (style: crop | buzz | none)."""
    hc, hs = ctx.head_c, ctx.hs
    m = ctx.mat(p.get('mat', 'hair'))
    style = p.get('style', 'crop')
    lift = 0.006 if style == 'buzz' else 0.012
    cap = sphere(hc + Vector((0, 0.012 * hs, 0.012 * hs)), 0.098 * hs + lift, m, scale=(0.9, 1.06, 1.06), cut=-0.05, segs=18, rings=10, name='hair')
    import bmesh
    bm = bmesh.new(); bm.from_mesh(cap.data)        # clear the forehead
    cut = [v for v in bm.verts if v.co.y < hc.y - 0.06 * hs and v.co.z < hc.z + 0.075 * hs]
    bmesh.ops.delete(bm, geom=cut, context='VERTS'); bm.to_mesh(cap.data); bm.free()
    return [(cap, 'head')]


def g_goggles(ctx, p):
    hc, hs = ctx.head_c, ctx.hs
    up = p.get('up', True)
    z = 0.085 if up else 0.035
    y = -0.115 if up else -0.1
    out = [(torus(hc + Vector((0, 0.0, z * hs)), 0.12 * hs, 0.007, ctx.mat('strap'), scale=(1, 1.08, 1), name='goggle_band'), 'head')]
    for s in (1, -1):
        out.append((cyl(hc + Vector((s * 0.035 * hs, y * hs, z * hs)), 0.026, 0.025, ctx.mat(p.get('mat', 'lens')), rot=(90 - (20 if up else 0), 0, 0), segs=10), 'head'))
    return out


def g_mask(ctx, p):
    """Lower-face wrap (shemagh / balaclava front)."""
    hc, hs = ctx.head_c, ctx.hs
    m = ctx.mat(p.get('mat', 'scarf'))
    return [(sphere(hc + Vector((0, -0.03 * hs, -0.05 * hs)), 0.1 * hs, m, scale=(0.95, 1.0, 0.65), name='mask'), 'head')]


def g_scarf(ctx, p):
    J = ctx.J
    m = ctx.mat(p.get('mat', 'scarf'))
    c = J['neck'] + Vector((0, 0, 0.0))
    return [(torus(c, 0.07 * ctx.k, 0.03, m, scale=(1.15, 1.1, 1), rot=(-12, 0, 0), name='scarf'), 'neck'),
            (box(c + Vector((0.04, -0.08, -0.08)), (0.07, 0.025, 0.14), m, rot=(10, 0, 8), name='scarf_tail'), 'chest')]

# ── torso ────────────────────────────────────────────────────────────────────


def g_plate_carrier(ctx, p):
    J = ctx.J
    m = ctx.mat(p.get('mat', 'vest'))
    zc = J['chest'].z + 0.02 * ctx.k
    fy, by, hw, cy = ctx.girth(zc, x_max=0.2 * ctx.k * ctx.b['shoulders'] + 0.05)
    fy2, by2, hw2, _ = ctx.girth(J['spine'].z, x_max=0.25)
    w = min(hw, 0.2) * 1.55
    h = (J['neck'].z - J['spine'].z) * 0.95
    zm = J['spine'].z + h * 0.5
    out = [
        (box(Vector((0, fy - 0.022, zm)), (w, 0.045, h), m, bevel=0.012, rot=(-6, 0, 0), taper=(0.9, 1), name='plate_front'), 'chest'),
        (box(Vector((0, by + 0.02, zm + 0.01)), (w, 0.04, h), m, bevel=0.012, rot=(6, 0, 0), name='plate_back'), 'chest'),
    ]
    # cummerbund wraps the sides between the plates
    for s in (1, -1):
        out.append((box(Vector((s * (hw2 + 0.012), cy, J['spine'].z + 0.04)), (0.03, (by2 - fy2) * 0.8, 0.15), m, bevel=0.008), 'spine'))
        # shoulder straps
        sh = J['upper_arm.' + ('L' if s > 0 else 'R')]
        top = Vector((s * 0.09 * ctx.k, cy + 0.0, J['neck'].z - 0.005))
        out.append((box(top, (0.06, (by - fy) + 0.05, 0.025), m, bevel=0.006, rot=(0, 0, 0), name='strap'), 'chest'))
    # pouches across the front
    n = p.get('pouches', 3)
    pm = ctx.mat(p.get('pouch_mat', 'pouch'))
    pw = 0.062
    for i in range(n):
        x = (i - (n - 1) / 2) * (pw + 0.008)
        out.append((box(Vector((x, fy - 0.068, J['spine'].z + 0.07)), (pw, 0.04, 0.11), pm, bevel=0.008, name='mag_pouch'), 'chest'))
        out.append((box(Vector((x, fy - 0.07, J['spine'].z + 0.13)), (pw + 0.004, 0.044, 0.015), pm, bevel=0.004, name='flap'), 'chest'))
    if p.get('admin', True):
        out.append((box(Vector((0, fy - 0.06, zm + h * 0.28)), (0.15, 0.03, 0.08), pm, bevel=0.007, name='admin'), 'chest'))
    if p.get('radio', True):
        out.append((box(Vector((hw * 0.85, by - 0.01, zm + 0.05)), (0.06, 0.05, 0.12), ctx.mat('metal'), bevel=0.006, name='radio'), 'chest'))
        out.append((cyl(Vector((hw * 0.85, by + 0.005, zm + 0.22)), 0.004, 0.22, ctx.mat('metal'), segs=5, name='antenna'), 'chest'))
    if p.get('patch'):
        out.append((box(Vector((0, fy - 0.048, zm + h * 0.43)), (0.07, 0.01, 0.035), ctx.mat(p['patch']), bevel=0.003, name='patch'), 'chest'))
    return out


def g_backpack(ctx, p):
    J = ctx.J
    m = ctx.mat(p.get('mat', 'pack'))
    size = p.get('size', 1.0)
    zc = J['chest'].z - 0.04
    fy, by, hw, cy = ctx.girth(zc, x_max=0.22)
    out = [(box(Vector((0, by + 0.075 * size + 0.04, zc)), (0.3 * size, 0.15 * size, 0.38 * size), m, bevel=0.03, segs=3, name='pack'), 'chest'),
           (box(Vector((0, by + 0.075 * size + 0.04, zc + 0.2 * size)), (0.31 * size, 0.16 * size, 0.06), m, bevel=0.02, segs=2, name='pack_lid'), 'chest')]
    if p.get('roll', True):
        out.append((cyl(Vector((0, by + 0.09 * size, zc - 0.22 * size)), 0.05, 0.32 * size, ctx.mat('bedroll'), rot=(0, 90, 0), segs=10), 'chest'))
    return out


def g_belt(ctx, p):
    J = ctx.J
    m = ctx.mat(p.get('mat', 'strap'))
    z = J['hips'].z + 0.05 * ctx.k
    fy, by, hw, cy = ctx.girth(z, x_max=0.25)
    out = [(torus(Vector((0, cy, z)), 1.0, 0.018, m, scale=(hw + 0.012, (by - fy) / 2 + 0.012, 1), segs=20, name='belt'), 'hips'),
           (box(Vector((0, fy - 0.012, z)), (0.06, 0.015, 0.045), ctx.mat('metal'), bevel=0.004, name='buckle'), 'hips')]
    pm = ctx.mat(p.get('pouch_mat', 'pouch'))
    for i, a in enumerate(p.get('pouches', [40, 140])):
        r = math.radians(a)
        pos = Vector((math.cos(r) * (hw + 0.03), cy - math.sin(r) * ((by - fy) / 2 + 0.03), z - 0.03))
        out.append((box(pos, (0.07, 0.05, 0.09), pm, bevel=0.008, rot=(0, 0, 90 - a), name='belt_pouch'), 'hips'))
    if p.get('holster', True):
        r, c, d = ctx.limb('thigh.R', 'shin.R', 0.25)
        out.append((box(c + Vector((-r - 0.02, -0.01, 0)), (0.04, 0.1, 0.16), ctx.mat('holster'), bevel=0.01, rot=(0, 0, 0), name='holster'), 'thigh.R'))
    return out

# ── limbs ────────────────────────────────────────────────────────────────────


def g_knee_pads(ctx, p):
    out = []
    for s in 'LR':
        r, c, d = ctx.limb('thigh.' + s, 'shin.' + s, 0.98)
        out.append((sphere(c + Vector((0, -r - 0.002, 0.0)), 0.05, ctx.mat(p.get('mat', 'pad')), scale=(1, 0.5, 1.2), name='kneepad'), 'shin.' + s))
    return out


def g_elbow_pads(ctx, p):
    out = []
    for s in 'LR':
        r, c, d = ctx.limb('upper_arm.' + s, 'forearm.' + s, 0.97)
        out.append((sphere(c + Vector((0, r + 0.002, 0)), 0.035, ctx.mat(p.get('mat', 'pad')), scale=(1, 0.55, 1.1), name='elbowpad'), 'forearm.' + s))
    return out


def g_cuffs(ctx, p):
    """Rings on limbs: bloused trousers ("trouser"), boot tops ("boot"), sleeve cuffs ("sleeve").
    Give a material key to draw that ring, null/absent to skip it."""
    out = []
    for s in 'LR':
        if p.get('trouser', 'trousers'):
            out.append((_ring_on(ctx, 'shin.' + s, 'foot.' + s, 0.78, ctx.mat(p.get('trouser', 'trousers')), pad=0.02, thick=0.016), 'shin.' + s))
        if p.get('boot', 'boots'):
            out.append((_ring_on(ctx, 'shin.' + s, 'foot.' + s, 0.88, ctx.mat(p.get('boot', 'boots')), pad=0.016, thick=0.012), 'shin.' + s))
        if p.get('sleeve', 'jacket'):
            out.append((_ring_on(ctx, 'forearm.' + s, 'hand.' + s, 0.9, ctx.mat(p.get('sleeve', 'jacket')), pad=0.016, thick=0.011), 'forearm.' + s))
    return out


def g_collar(ctx, p):
    """Stand-up jacket collar around the neck base."""
    J = ctx.J
    c = J['neck'] + Vector((0, 0.005, -0.015))
    r, _, _ = ctx.limb('neck', 'head', 0.15)
    return [(torus(c, r + 0.018, 0.016, ctx.mat(p.get('mat', 'jacket')), scale=(1.1, 1.05, 1.6), rot=(-10, 0, 0), name='collar'), 'neck')]


def g_thigh_pockets(ctx, p):
    """Cargo pockets on the outside of both thighs."""
    out = []
    for s, sg in (('L', 1), ('R', -1)):
        r, c, d = ctx.limb('thigh.' + s, 'shin.' + s, 0.5)
        out.append((box(c + Vector((sg * (r + 0.018), -0.005, 0)), (0.025, 0.1, 0.13), ctx.mat(p.get('mat', 'trousers')), bevel=0.008, name='cargo'), 'thigh.' + s))
        out.append((box(c + Vector((sg * (r + 0.022), -0.005, 0.07)), (0.028, 0.104, 0.02), ctx.mat(p.get('mat', 'trousers')), bevel=0.005, name='flap'), 'thigh.' + s))
    return out


def g_armband(ctx, p):
    s = p.get('side', 'L')
    return [(_ring_on(ctx, 'upper_arm.' + s, 'forearm.' + s, 0.35, ctx.mat(p.get('mat', 'team')), pad=0.008, thick=0.016), 'upper_arm.' + s)]


def g_boots(ctx, p):
    """Chunky boot shells over the feet (soles stick out a little: reads well from above)."""
    out = []
    for s in 'LR':
        an, te = ctx.J['foot.' + s], ctx.J['toe_end.' + s]
        mid = an.lerp(te, 0.45)
        out.append((box(Vector((mid.x, mid.y, 0.02)), (0.1 * ctx.k, (te.y - an.y) * -1.25, 0.03), ctx.mat(p.get('sole', 'sole')), bevel=0.012, segs=2, name='sole'), 'foot.' + s))
    return out

# ── the dead ─────────────────────────────────────────────────────────────────


def g_eyes(ctx, p):
    hc, hs = ctx.head_c, ctx.hs
    m = ctx.mat(p.get('mat', 'eyes'))
    return [(sphere(hc + Vector((s * 0.035 * hs, -0.083 * hs, 0.012 * hs)), 0.014 * hs, m, segs=8, rings=6, name='eye'), 'head') for s in (1, -1)]


def g_teeth(ctx, p):
    """A grin of broken teeth (the dead): small uneven blocks along the mouth line."""
    import random
    r = random.Random(p.get('seed', 2))
    hc, hs = ctx.head_c, ctx.hs
    m = ctx.mat(p.get('mat', 'teeth'))
    out = []
    n = p.get('count', 8)
    for row, dz in (('up', -0.048), ('down', -0.066 - 0.01 * p.get('open', 0.5))):
        for i in range(n):
            a = (i / (n - 1) - 0.5) * 1.6
            pos = hc + Vector((math.sin(a) * 0.033 * hs, -0.088 * hs + (1 - math.cos(a)) * 0.03 * hs, dz * hs))
            h = r.uniform(0.008, 0.016) * hs * p.get('size', 1.0)
            out.append((box(pos, (0.007 * hs, 0.006 * hs, h), m, bevel=0.0015, segs=1, rot=(r.uniform(-15, 15), 0, math.degrees(-a)), name='tooth'), 'head'))
    return out


def g_ribs(ctx, p):
    """Torn chest: a few rib arcs showing through (use with an exposed 'flesh' torso)."""
    J = ctx.J
    out = []
    m = ctx.mat(p.get('mat', 'bone'))
    for i in range(p.get('count', 4)):
        z = J['chest'].z + 0.02 - i * 0.04
        fy, by, hw, cy = ctx.girth(z, x_max=0.2)
        side = p.get('side', 1)
        out.append((torus(Vector((side * 0.06, fy + 0.04, z)), 0.06, 0.009, m, rot=(0, 0, 0), scale=(1, 0.6, 0.6), segs=10, ring=4, name='rib'), 'chest'))
    return out


def g_spikes(ctx, p):
    """Bone spikes/rebar out of the back and shoulders (Brutes)."""
    import random
    r = random.Random(p.get('seed', 3))
    J = ctx.J
    out = []
    m = ctx.mat(p.get('mat', 'bone'))
    zc = J['chest'].z + 0.05
    fy, by, hw, cy = ctx.girth(zc, x_max=0.45)
    for i in range(p.get('count', 7)):
        x = r.uniform(-hw * 0.6, hw * 0.6)
        z = zc + r.uniform(-0.12, 0.18)
        L = r.uniform(0.14, 0.28) * ctx.k
        back = r.uniform(30, 70)                      # tipped back from vertical
        side = r.uniform(-25, 25)
        a = math.radians(back)
        base = Vector((x, by - 0.04, z))
        c = base + Vector((0, math.sin(a), math.cos(a))) * (L / 2)
        out.append((cyl(c, 0.028 * ctx.k, L, m, r2=0.003, rot=(-back, side, 0), segs=7, name='spike'), 'chest'))
    for s in 'LR':
        sp = J['upper_arm.' + s]
        out.append((cyl(sp + Vector((0, 0.02, 0.09)), 0.03 * ctx.k, 0.2 * ctx.k, m, r2=0.004, rot=(-20, (25 if s == 'L' else -25), 0), segs=7, name='spike'), 'upper_arm.' + s))
    return out


def g_rags(ctx, p):
    """Hanging torn strips from the waist and arms."""
    import random
    r = random.Random(p.get('seed', 5))
    J = ctx.J
    m = ctx.mat(p.get('mat', 'rags'))
    out = []
    z = J['hips'].z - 0.02
    fy, by, hw, cy = ctx.girth(z, x_max=0.3)
    for i in range(p.get('count', 6)):
        a = r.uniform(0, 2 * math.pi)
        pos = Vector((math.cos(a) * (hw + 0.005), cy + math.sin(a) * ((by - fy) / 2 + 0.005), z - 0.08))
        out.append((box(pos, (0.05, 0.008, r.uniform(0.12, 0.22)), m, bevel=0.002, rot=(r.uniform(-10, 10), 0, math.degrees(a) + 90), name='rag', taper=(0.5, 1)), 'hips'))
    return out


GEAR = {k[2:]: v for k, v in dict(globals()).items() if k.startswith('g_') and callable(v)}

from .armour import PIECES as _ARMOUR  # noqa: E402  (plate, bone-craft: forge/armour.py)
GEAR.update(_ARMOUR)
from .cloth import PIECES as _CLOTH  # noqa: E402  (hoods, robes, capes: forge/cloth.py)
GEAR.update(_CLOTH)

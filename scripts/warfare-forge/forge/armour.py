"""Armour and bone-craft: the hard-surface kit for plate, pauldrons, skulls and vertebrae.

Everything here is built from a few primitives that read well at any size:

    shell(...)      a curved plate cut from an ellipsoid (pauldron lames, cuirass plates, bracers,
                    greaves, tassets, hood) with real thickness, bevelled so edges catch the light
    skull(...)      a sculpted skull from metaballs (cranium, brow, cheekbones, teeth row, jaw) with
                    carved-out eye sockets and nose; any size, facing -Y
    vertebra(...)   one vertebra (body, two wings, a spine); chain them along any curve

Gear pieces built from them (registered into gear.GEAR as usual, so any item spec can use them):
pauldron, cuirass, fauld, bracer, greave, tasset, hood, skull_boss, spine_ridge, tabard, staff.
Use them for the bone-and-iron sets (Gravewarden necro armour) and any other plate armour.
"""
import math
import random
import bmesh
import bpy
from mathutils import Vector, Matrix, Euler
from .util import link, apply_mod, bake_mesh
from .shapes import cyl, sphere, box, torus
from .body import Meta

# ── primitives ───────────────────────────────────────────────────────────────


def _frame(at, rot):
    return Matrix.Translation(Vector(at)) @ Euler([math.radians(a) for a in rot]).to_matrix().to_4x4()


def shell_point(R, th, ph, flare=0.0, t=0.0):
    """Point on the ellipsoid patch in local space (th round Z from +X, ph up from the equator)."""
    k = 1 + flare * t
    return Vector((R[0] * math.cos(ph) * math.cos(th) * k, R[1] * math.cos(ph) * math.sin(th) * k, R[2] * math.sin(ph)))


def shell(at, R, th, ph, mat, rot=(0, 0, 0), thick=0.006, nu=18, nv=6, flare=0.0, bevel=0.0025,
          name='plate', ridge=0.0, scallop=0.0):
    """A curved plate: the ellipsoid (radii R) between angles th=(a, b) round Z and ph=(lo, hi) up
    from the equator, in degrees. flare pushes the lower edge out (lames that bell over the one
    below). ridge raises a centre crease along th's middle; scallop cuts the lower edge into tabs."""
    th0, th1 = (math.radians(a) for a in th)
    ph0, ph1 = (math.radians(a) for a in ph)
    bm = bmesh.new()
    rows = []
    for i in range(nv + 1):
        v = i / nv
        p = ph0 + (ph1 - ph0) * v
        row = []
        for j in range(nu + 1):
            u = j / nu
            a = th0 + (th1 - th0) * u
            pp = p
            if scallop and i == 0:
                pp = p + math.radians(scallop) * (0.5 - 0.5 * math.cos(u * math.pi * 2 * 3))
            co = shell_point(R, a, pp, flare, 1 - v)
            if ridge:
                co += co.normalized() * ridge * max(0, 1 - abs(u - 0.5) * 6)
            row.append(bm.verts.new(co))
        rows.append(row)
    for i in range(nv):
        for j in range(nu):
            bm.faces.new((rows[i][j], rows[i][j + 1], rows[i + 1][j + 1], rows[i + 1][j]))
    bm.normal_update()
    bmesh.ops.transform(bm, matrix=_frame(at, rot), verts=bm.verts)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    o = link(bpy.data.objects.new(name, me))
    me.materials.append(mat)
    o = apply_mod(o, 'SOLIDIFY', thickness=thick, offset=-1)
    if bevel:
        o = apply_mod(o, 'BEVEL', width=bevel, segments=2, limit_method='ANGLE', angle_limit=math.radians(40))
    for p in o.data.polygons:
        p.use_smooth = True
    return o


def rivets(at, R, th, ph, mat, rot=(0, 0, 0), n=6, r=0.006, flare=0.0, t=1.0, out=0.004):
    """A row of round rivet heads along a shell's edge (ph is the row's angle)."""
    M = _frame(at, rot)
    res = []
    for i in range(n):
        a = math.radians(th[0] + (th[1] - th[0]) * (i + 0.5) / n)
        p = shell_point(R, a, math.radians(ph), flare, t)
        res.append(sphere(M @ (p + p.normalized() * out), r, mat, segs=8, rings=5, name='rivet'))
    return res


def skull(at, size, mat, rot=(0, 0, 0), jaw_open=0.0, name='skull', res=None):
    """A sculpted skull, `size` = crown-to-chin height (m), facing -Y."""
    s = size / 0.22
    mb = Meta(name, resolution=res or max(0.0025, 0.006 * s))
    P = lambda x, y, z: Vector((x * s, y * s, z * s))
    # cranium and brow
    mb.ellipsoid(P(0, 0.01, 0.06), 0.075 * s, 0.095 * s, 0.08 * s)
    mb.ellipsoid(P(0, -0.055, 0.035), 0.07 * s, 0.03 * s, 0.025 * s)
    # cheekbones and upper jaw
    for x in (-1, 1):
        mb.ellipsoid(P(0.05 * x, -0.05, -0.005), 0.025 * s, 0.03 * s, 0.02 * s)
        mb.capsule(P(0.05 * x, -0.045, -0.005), P(0.072 * x, 0.0, 0.0), 0.009 * s)
    mb.ellipsoid(P(0, -0.07, -0.03), 0.042 * s, 0.025 * s, 0.03 * s)
    # orbits and nose, carved
    for x in (-1, 1):
        mb.ellipsoid(P(0.03 * x, -0.085, 0.018), 0.022 * s, 0.02 * s, 0.02 * s, neg=True)
    mb.ellipsoid(P(0, -0.095, -0.012), 0.009 * s, 0.015 * s, 0.014 * s, neg=True)
    # temples sunk a little
    for x in (-1, 1):
        mb.ellipsoid(P(0.08 * x, -0.02, 0.02), 0.012 * s, 0.025 * s, 0.022 * s, neg=True)
    o = bake_mesh(mb.obj, name)
    parts = [o]
    # teeth (upper row) and the jaw, as hard pieces
    jo = math.radians(jaw_open)
    for i in range(8):
        a = math.radians(-50 + i * 100 / 7)
        x, y = math.sin(a) * 0.033 * s, -0.07 * s - math.cos(a) * 0.022 * s
        parts.append(cyl(Vector((x, y, -0.06 * s)), 0.0055 * s, 0.022 * s, mat, segs=6, r2=0.0045 * s, bevel=0, name='tooth'))
    jaw = Meta(name + '_jaw', resolution=res or max(0.0025, 0.006 * s))
    pivot = P(0, 0.0, -0.02)
    def J(x, y, z):
        v = P(x, y, z) - pivot
        v = Matrix.Rotation(jo, 3, 'X') @ v
        return v + pivot
    jaw.capsule(J(-0.055, -0.0, -0.04), J(-0.04, -0.07, -0.095), 0.011 * s)
    jaw.capsule(J(0.055, -0.0, -0.04), J(0.04, -0.07, -0.095), 0.011 * s)
    jaw.capsule(J(-0.04, -0.07, -0.095), J(0.04, -0.07, -0.095), 0.013 * s)
    jo_ = bake_mesh(jaw.obj, name + '_jaw')
    parts.append(jo_)
    for i in range(8):
        a = math.radians(-50 + i * 100 / 7)
        x, y = math.sin(a) * 0.03 * s, -0.068 * s - math.cos(a) * 0.02 * s
        parts.append(cyl(J(x / s, y / s, -0.078), 0.005 * s, 0.018 * s, mat, segs=6, r2=0.004 * s, bevel=0, name='tooth'))
    for p in parts:
        if not p.data.materials:
            p.data.materials.append(mat)
        p.data.transform(_frame(at, rot))
        for f in p.data.polygons:
            f.use_smooth = True
    return parts


def vertebra(at, size, mat, rot=(0, 0, 0), name='vertebra'):
    """One vertebra: a round body, two swept wings and a spine pointing up (local +Z), front -Y."""
    s = size
    out = [cyl(Vector((0, 0, 0)), 0.45 * s, 0.5 * s, mat, rot=(90, 0, 0), segs=10, bevel=0.06 * s, name=name)]
    for x in (-1, 1):
        out.append(cyl(Vector((0.55 * s * x, 0.2 * s, 0.1 * s)), 0.13 * s, 0.75 * s, mat, rot=(0, 90 * x - 20 * x, 0), r2=0.05 * s, segs=6, bevel=0, name=name))
    out.append(cyl(Vector((0, 0.35 * s, 0.55 * s)), 0.16 * s, 0.9 * s, mat, rot=(-35, 0, 0), r2=0.03 * s, segs=6, bevel=0, name=name))
    M = _frame(at, rot)
    for o in out:
        o.data.transform(M)
    return out


def _rod(a, b, r, mat, r2=None, segs=7, name='rod'):
    """A tapered rod from a to b (radius r at a, r2 at b)."""
    a, b = Vector(a), Vector(b)
    o = cyl(Vector((0, 0, 0)), r, (b - a).length, mat, r2=r2, segs=segs, bevel=0, name=name)
    q = Vector((0, 0, 1)).rotation_difference(b - a)
    o.data.transform(Matrix.Translation((a + b) / 2) @ q.to_matrix().to_4x4())
    return o


def sculpt(o, scale=0.05, strength=0.006, levels=2, kind='CLOUDS'):
    """A sculpt pass: subdivide, then push the surface along its normals with noise (cloth folds,
    hammered dents, worn edges). Cheap stand-in for hand sculpting; strength in metres."""
    o = apply_mod(o, 'SUBSURF', levels=levels, render_levels=levels)
    tex = bpy.data.textures.new('sculpt', kind); tex.noise_scale = scale
    if kind == 'CLOUDS':
        tex.noise_depth = 4
    o = apply_mod(o, 'DISPLACE', texture=tex, strength=strength, mid_level=0.5, texture_coords='GLOBAL')
    for f in o.data.polygons:
        f.use_smooth = True
    return o


def _band(at, R, ph, mat, rot, r, segs=40):
    """A rolled rim (tube) round an ellipsoid at elevation ph: trims plate edges."""
    M = _frame(at, rot)
    bm = bmesh.new()
    ring = 6
    pts = [M @ shell_point(R, 2 * math.pi * i / segs, ph) for i in range(segs)]
    rows = []
    for i, p in enumerate(pts):
        t = (pts[(i + 1) % segs] - pts[i - 1]).normalized()
        n = (p - M @ Vector((0, 0, 0))).normalized()
        b = t.cross(n).normalized(); n = b.cross(t).normalized()
        rows.append([bm.verts.new(p + (n * math.cos(2 * math.pi * j / ring) + b * math.sin(2 * math.pi * j / ring)) * r) for j in range(ring)])
    for i in range(segs):
        for j in range(ring):
            a, b2 = rows[i], rows[(i + 1) % segs]
            bm.faces.new((a[j], a[(j + 1) % ring], b2[(j + 1) % ring], b2[j]))
    me = bpy.data.meshes.new('band'); bm.to_mesh(me); bm.free()
    o = link(bpy.data.objects.new('band', me)); me.materials.append(mat)
    for f in o.data.polygons:
        f.use_smooth = True
    return o


# ── gear pieces ──────────────────────────────────────────────────────────────


def g_pauldron(ctx, p):
    """Layered shoulder plates (lames) belling down over the arm, bone fringe and a vertebra crest.
    p: side L/R, lames (3), size (1.0), fringe (bones under the last lame), crest (vertebrae),
    skull (a small skull riveted to the cap), mat, trim (bone material key)."""
    J = ctx.J
    out = []
    for side in p.get('sides', [p.get('side', 'L')]):
        sgn = 1 if side == 'L' else -1
        sz = p.get('size', 1.0) * (p.get('size_' + side, 1.0)) * ctx.k
        m, bone_m = ctx.mat(p.get('mat', 'iron')), ctx.mat(p.get('trim', 'bone'))
        sh = J['upper_arm.' + side]
        el = J['forearm.' + side]
        c = sh + Vector((sgn * 0.015, 0.0, 0.035)) * ctx.k
        tilt = (0, sgn * 38, 0)
        bone = p.get('bone', 'shoulder') + '.' + side   # rides the collarbone: the arm swings under it
        r0 = 0.085 * sz
        # cap
        out.append((shell(c, (r0, r0 * 1.12, r0 * 0.62), (-200, 200), (8, 88), m, rot=tilt, nu=28, nv=8,
                          thick=0.007, ridge=0.006 * sz, name='pauldron_cap'), bone))
        prev = r0
        lames = p.get('lames', 3)
        for i in range(lames):
            rr = prev * 1.06 + 0.004
            lo = -12 - i * 13
            hi = lo + 22
            zc = c - Vector((0, 0, 0.0))
            out.append((shell(zc, (rr, rr * 1.12, rr * 0.9), (-150, 150), (lo, hi), m, rot=tilt, nu=26, nv=4, flare=0.12,
                              thick=0.006, ridge=0.004 * sz, name='pauldron_lame', scallop=(4 if i == lames - 1 else 0)), bone))
            out.append((_band(zc, (rr * (1 + 0.12), rr * 1.12 * 1.12, rr * 0.9), math.radians(lo), bone_m, tilt, 0.004 * sz, segs=48), bone))
            out += [(o, bone) for o in rivets(zc, (rr, rr * 1.12, rr * 0.9), (-120, 120), hi - 5, ctx.mat(p.get('rivet', 'rivet')), rot=tilt, n=5, r=0.0045 * sz)]
            prev = rr
        # bone trim on the cap's rim: a row of teeth-like bone studs
        if p.get('trim_band', True):
            out.append((_band(c, (r0 * 1.0, r0 * 1.12, r0 * 0.62), math.radians(9), bone_m, tilt, 0.0075 * sz), bone))
        if p.get('studs', False):
            for i in range(9):
                a = math.radians(-110 + i * 220 / 8)
                q = shell_point((r0 * 1.02, r0 * 1.14, r0 * 0.87), a, math.radians(12))
                w = _frame(c, tilt) @ q
                nrm = (_frame((0, 0, 0), tilt).to_3x3() @ q).normalized()
                tip = w + nrm * 0.03 * sz + Vector((0, 0, 0.012 * sz))
                out.append((_rod(w, tip, 0.008 * sz, bone_m, r2=0.0015, name='stud'), bone))
        # finger-bone fringe under the last lame
        n = p.get('fringe', 7)
        rr = prev
        rg = random.Random(p.get('seed', 4) + sgn)
        for i in range(n):
            a = math.radians(-65 + i * 130 / max(1, n - 1))
            q = shell_point((rr, rr * 1.12, rr * 0.9), a, math.radians(lo), 0.12, 1.0)
            w = _frame(c, tilt) @ q
            L = rg.uniform(0.035, 0.06) * sz
            for k in range(2):
                seg = cyl(w + Vector((0, 0, -L * (k + 0.5) * 0.95)), 0.0055 * sz * (1 - 0.2 * k), L * 0.9, bone_m, segs=7, bevel=0.002, name='fringe')
                out.append((seg, bone))
                out.append((sphere(w + Vector((0, 0, -L * (k + 1) * 0.95)), 0.0068 * sz, bone_m, segs=8, rings=5, name='knuckle'), bone))
        # vertebra crest over the cap, front to back
        if p.get('crest', False):
            nv = p.get('crest_n', 6)
            for i in range(nv):
                a = math.radians(-60 + i * 120 / (nv - 1))
                q = Vector((0, r0 * 1.12 * math.sin(a) * 0.95, r0 * 0.85 * math.cos(a) * 0.98))
                w = _frame(c, tilt) @ q
                sz_v = 0.024 * sz * (1.15 - 0.3 * abs(a))
                rot_v = (math.degrees(a) * -1, tilt[1] * 0.4, 0)
                out += [(o, bone) for o in vertebra(w, sz_v, bone_m, rot=rot_v)]
        if p.get('skull') == side:
            q = shell_point((r0, r0 * 1.12, r0 * 0.85), math.radians(0 if sgn > 0 else 180), math.radians(30))
            w = _frame(c, tilt) @ (q * 1.05)
            out += [(o, bone) for o in skull(w, 0.08 * sz, bone_m, rot=(0, -sgn * 20, sgn * 75), jaw_open=8)]
    return out


def g_cuirass(ctx, p):
    """Breastplate in overlapping horizontal plates from the collarbone to the belly, with a gorget."""
    J = ctx.J
    m = ctx.mat(p.get('mat', 'iron'))
    out = []
    z_top, z_bot = J['chest'].z + 0.14 * ctx.k, J['spine'].z - 0.06 * ctx.k
    rv = ctx.mat(p.get('rivet', 'rivet'))
    # breastplate: one domed plate with a centre ridge, chest to sternum
    zb = J['chest'].z + 0.02 * ctx.k
    fy, by, hw, cy = ctx.girth(zb, x_max=0.24)
    Rb = (hw + 0.018, (by - fy) / 2 + 0.017, 0.16 * ctx.k)
    out.append((shell(Vector((0, cy, zb)), Rb, (198, 342), (-48, 62), m, nu=26, nv=12, thick=0.007, ridge=0.012, name='breastplate'), 'chest'))
    out += [(r, 'chest') for r in rivets(Vector((0, cy, zb)), Rb, (205, 335), -40, rv, n=9, r=0.0045)]
    # belly lames under it, each belling over the next
    n = p.get('plates', 3)
    for i in range(n):
        z = zb - 0.13 * ctx.k - i * 0.048 * ctx.k
        fy, by, hw, cy = ctx.girth(z, x_max=0.24)
        R = (hw + 0.016 + 0.003 * i, (by - fy) / 2 + 0.016 + 0.003 * i, 0.036 * ctx.k)
        bone = 'spine' if z < J['spine'].z + 0.06 else 'chest'
        out.append((shell(Vector((0, cy, z)), R, (205, 335), (-35, 40), m, nu=24, nv=4, flare=0.05, thick=0.004, name='lame'), bone))
        out += [(r, bone) for r in rivets(Vector((0, cy, z)), R, (210, 330), 25, rv, n=5, r=0.004)]
    # back plate, one piece
    z = (z_top + z_bot) / 2 + 0.03
    fy, by, hw, cy = ctx.girth(z, x_max=0.24)
    out.append((shell(Vector((0, cy, z)), (hw + 0.02, (by - fy) / 2 + 0.022, (z_top - z_bot) * 0.62), (20, 160), (-60, 70), m, nu=20, nv=10, thick=0.006, name='backplate'), 'chest'))
    # gorget
    nz = J['neck'].z - 0.015
    out.append((shell(Vector((0, J['neck'].y + 0.005, nz)), (0.085 * ctx.k, 0.075 * ctx.k, 0.05 * ctx.k), (0, 360), (-45, 25), m, nu=28, nv=5, flare=0.25, thick=0.006, name='gorget'), 'chest'))
    return out


def g_fauld(ctx, p):
    """Plate skirt hanging from the belt over the hips: overlapping vertical lames all round."""
    J = ctx.J
    m = ctx.mat(p.get('mat', 'iron'))
    out = []
    z = J['hips'].z - 0.02 * ctx.k
    fy, by, hw, cy = ctx.girth(z, x_max=0.3)
    for row in range(p.get('rows', 2)):
        zz = z - row * 0.065 * ctx.k
        R = (hw + 0.03 + row * 0.012, (by - fy) / 2 + 0.03 + row * 0.012, 0.06 * ctx.k)
        out.append((shell(Vector((0, cy, zz)), R, (200, 340), (-40, 20), m, nu=24, nv=4, flare=0.2, thick=0.005, scallop=6, name='fauld'), 'hips'))
    return out


def g_tasset(ctx, p):
    """A plate hanging over each thigh, in lames, riding the thigh."""
    J = ctx.J
    m = ctx.mat(p.get('mat', 'iron'))
    out = []
    for side in 'LR':
        sgn = 1 if side == 'L' else -1
        a, b = J['thigh.' + side], J['shin.' + side]
        for i in range(p.get('lames', 3)):
            t = 0.12 + i * 0.16
            r, c, d = ctx.limb('thigh.' + side, 'shin.' + side, t)
            R = (r + 0.022 + i * 0.002, r + 0.022 + i * 0.002, 0.05 * ctx.k)
            out.append((shell(c, R, (200, 340), (-30, 25), m,
                              rot=(0, 0, -sgn * 25), nu=16, nv=4, flare=0.15, thick=0.005, name='tasset'), 'thigh.' + side))
    return out


def g_bracer(ctx, p):
    """Forearm plate with bone splints along it."""
    J = ctx.J
    m, bm_ = ctx.mat(p.get('mat', 'iron')), ctx.mat(p.get('trim', 'bone'))
    out = []
    for side in 'LR':
        a, b = J['forearm.' + side], J['hand.' + side]
        r, c, d = ctx.limb('forearm.' + side, 'hand.' + side, 0.55)
        L = (b - a).length
        q = Vector((0, 0, 1)).rotation_difference(d)
        rot = tuple(math.degrees(x) for x in q.to_euler())
        o = shell(c, (r + 0.012, r + 0.012, L * 0.42), (0, 360), (-60, 60), m, rot=rot, nu=20, nv=6, flare=-0.15, thick=0.005, name='bracer')
        out.append((o, 'forearm.' + side))
        for k in range(4):
            ang = math.radians(200 + k * 30)
            off = q @ Vector((math.cos(ang) * (r + 0.02), math.sin(ang) * (r + 0.02), 0))
            out.append((cyl(c + off, 0.006, L * 0.6, bm_, rot=rot, r2=0.004, segs=7, bevel=0.002, name='splint'), 'forearm.' + side))
    return out


def g_greave(ctx, p):
    """Shin plates with a knee cop."""
    J = ctx.J
    m = ctx.mat(p.get('mat', 'iron'))
    out = []
    for side in 'LR':
        a, b = J['shin.' + side], J['foot.' + side]
        r, c, d = ctx.limb('shin.' + side, 'foot.' + side, 0.5)
        L = (b - a).length
        q = Vector((0, 0, 1)).rotation_difference(-d)
        rot = tuple(math.degrees(x) for x in q.to_euler())
        out.append((shell(c, (r + 0.014, r + 0.016, L * 0.45), (190, 350), (-55, 60), m, rot=rot, nu=16, nv=7, thick=0.005, ridge=0.004, name='greave'), 'shin.' + side))
        out.append((shell(a + Vector((0, -0.01, 0.0)), (0.055 * ctx.k, 0.05 * ctx.k, 0.05 * ctx.k), (190, 350), (-40, 70), m, nu=16, nv=6, thick=0.006, ridge=0.006, name='knee'), 'shin.' + side))
    return out


def g_sabaton(ctx, p):
    """Armoured boots: overlapping plates from the ankle to the toe cap."""
    J = ctx.J
    m = ctx.mat(p.get('mat', 'iron'))
    out = []
    for side in 'LR':
        an, to, te = J['foot.' + side], J['toe.' + side], J['toe_end.' + side]
        n = 4
        for i in range(n):
            t = i / (n - 1)
            c = an.lerp(te, t * 0.85) + Vector((0, 0, 0.02 - 0.03 * t))
            w = 0.055 - 0.008 * t
            bone = 'foot.' + side if t < 0.6 else 'toe.' + side
            out.append((shell(c, (w, 0.05, 0.05 - 0.015 * t), (180, 360), (0, 70), m, nu=16, nv=5, flare=0.1, thick=0.005, ridge=0.003, name='sabaton'), bone))
        out.append((shell(an + Vector((0, 0.01, 0.02)), (0.058, 0.06, 0.06), (0, 360), (-10, 60), m, nu=20, nv=5, thick=0.005, name='ankle'), 'foot.' + side))
    return out


def g_hood(ctx, p):
    """A deep cowl over the head falling onto the shoulders (cloth shell, slightly peaked)."""
    hc, hs = ctx.head_c, ctx.hs
    m = ctx.mat(p.get('mat', 'cloak'))
    out = []
    o = shell(hc + Vector((0, 0.0, 0.0)), (0.16 * hs, 0.19 * hs, 0.18 * hs), (-62, 242), (-55, 90), m, nu=34, nv=12, thick=0.008, bevel=0.003, name='hood')
    # peak: pull the top back and up a little
    for v in o.data.vertices:
        t = max(0.0, (v.co.z - hc.z) / (0.16 * hs))
        v.co.y += 0.03 * t * t
        v.co.z += 0.015 * t * t
    out.append((sculpt(o, 0.035, 0.012), 'head'))
    # mantle on the shoulders
    nz = ctx.J['neck'].z - 0.02
    out.append((shell(Vector((0, ctx.J['neck'].y + 0.01, nz)), (0.2 * ctx.k, 0.15 * ctx.k, 0.11 * ctx.k), (0, 360), (-35, 40), m, nu=36, nv=6, flare=0.35, thick=0.007, scallop=-8, name='mantle'), 'chest'))
    out[-1] = (sculpt(out[-1][0], 0.04, 0.012), 'chest')
    return out


def g_skull_mask(ctx, p):
    """A full skull worn as a mask over the face (sculpted sockets, cheekbones, teeth)."""
    hc, hs = ctx.head_c, ctx.hs
    m = ctx.mat(p.get('mat', 'bone'))
    at = hc + Vector((0, -0.035 * hs + p.get('forward', 0.0), -0.02 * hs))
    return [(o, 'head') for o in skull(at, p.get('size', 0.215) * hs, m, jaw_open=p.get('jaw', 4))]


def g_jaw_mask(ctx, p):
    """A bone half-mask over the mouth and chin with a row of teeth along its upper edge."""
    hc, hs = ctx.head_c, ctx.hs
    m = ctx.mat(p.get('mat', 'bone'))
    c = hc + Vector((0, -0.005, -0.07 * hs))
    R = (0.085 * hs, 0.1 * hs, 0.07 * hs)
    out = [(shell(c, R, (205, 335), (-75, 12), m, nu=22, nv=8, thick=0.005, ridge=0.006, name='jawmask'), 'head')]
    for i in range(10):
        a = math.radians(212 + i * 116 / 9)
        q = c + shell_point((R[0] * 1.03, R[1] * 1.03, R[2]), a, math.radians(10))
        out.append((cyl(q + Vector((0, 0, 0.008)), 0.0048, 0.02, m, r2=0.003, segs=6, bevel=0, name='tooth'), 'head'))
    return out


def g_skull_boss(ctx, p):
    """A skull boss riveted on: at 'chest' (sternum), 'belt' (buckle) or 'back'."""
    J = ctx.J
    m = ctx.mat(p.get('mat', 'bone'))
    where = p.get('at', 'belt')
    if where == 'chest':
        z = J['chest'].z + 0.02
        fy, by, hw, cy = ctx.girth(z, x_max=0.2)
        return [(o, 'chest') for o in skull(Vector((0, fy - 0.045, z)), p.get('size', 0.09) * ctx.k, m, jaw_open=p.get('jaw', 6))]
    z = J['hips'].z + 0.03
    fy, by, hw, cy = ctx.girth(z, x_max=0.2)
    return [(o, 'hips') for o in skull(Vector((0, fy - 0.04, z)), p.get('size', 0.08) * ctx.k, m, jaw_open=p.get('jaw', 10))]


def g_spine_ridge(ctx, p):
    """Vertebrae down the back, from the neck to the belt."""
    J = ctx.J
    m = ctx.mat(p.get('mat', 'bone'))
    out = []
    z0, z1 = J['neck'].z - 0.02, J['hips'].z + 0.05
    n = p.get('count', 10)
    for i in range(n):
        z = z0 + (z1 - z0) * i / (n - 1)
        fy, by, hw, cy = ctx.girth(z, x_max=0.1)
        bone = 'chest' if z > J['spine'].z + 0.06 else ('spine' if z > J['hips'].z + 0.08 else 'hips')
        out += [(o, bone) for o in vertebra(Vector((0, by + 0.02, z)), 0.03 * ctx.k * (1.1 - 0.3 * i / n), m, rot=(-90, 0, 0))]
    return out


def g_tabard(ctx, p):
    """Torn cloth panels hanging front and back from the belt, with folds and a ragged hem."""
    J = ctx.J
    m = ctx.mat(p.get('mat', 'cloak'))
    rg = random.Random(p.get('seed', 9))
    out = []
    z = J['hips'].z + 0.02
    fy, by, hw, cy = ctx.girth(z, x_max=0.25)
    L = p.get('length', 0.62) * ctx.k
    for y, sgn in ((fy - 0.03, -1), (by + 0.03, 1)):
        bm = bmesh.new()
        nx, nz = 10, 22
        W = p.get('width', 0.28) * ctx.k
        grid = []
        for i in range(nz + 1):
            row = []
            for j in range(nx + 1):
                x = (j / nx - 0.5) * W * (1 + 0.25 * i / nz)
                zz = z - L * i / nz
                fold = math.sin(j / nx * math.pi * 3 + rg.random() * 0.3) * 0.012 * (i / nz)
                row.append(bm.verts.new((x, y + sgn * (0.02 * (i / nz) ** 1.5) + fold, zz)))
            grid.append(row)
        for i in range(nz):
            for j in range(nx):
                hem = (nz - i) < rg.randint(1, 5) and rg.random() < 0.6
                if hem:
                    continue
                bm.faces.new((grid[i][j], grid[i][j + 1], grid[i + 1][j + 1], grid[i + 1][j]))
        loose = [v for v in bm.verts if not v.link_faces]
        bmesh.ops.delete(bm, geom=loose, context='VERTS')
        me = bpy.data.meshes.new('tabard'); bm.to_mesh(me); bm.free()
        o = link(bpy.data.objects.new('tabard', me)); me.materials.append(m)
        o = apply_mod(o, 'SOLIDIFY', thickness=0.004, offset=0)
        for f in o.data.polygons:
            f.use_smooth = True
        out.append((o, 'hips'))
    return out


def g_robe(ctx, p):
    """A long split robe from the belt to the ankles: folds that deepen toward a torn hem, open at
    the front (gap in degrees), riding the hips. The biggest silhouette piece a caster has."""
    J = ctx.J
    m = ctx.mat(p.get('mat', 'cloak'))
    rg = random.Random(p.get('seed', 7))
    cape = p.get('top') == 'shoulders'
    z0 = (J['neck'].z - 0.06 * ctx.k) if cape else (J['hips'].z + 0.05 * ctx.k)
    fy, by, hw, cy = ctx.girth(z0, x_max=0.3 if not cape else 0.45)
    rx0, ry0 = hw + (0.05 if cape else 0.03), (by - fy) / 2 + (0.06 if cape else 0.035)
    L = p.get('length', 0.9) * ctx.k
    hem = p.get('hem', 1.9)                # hem width over waist width
    gap = math.radians(p.get('gap', 50))
    nu, nv = 64, 28
    folds = p.get('folds', 13)
    bm = bmesh.new()
    rows = []
    for i in range(nv + 1):
        v = i / nv
        z = z0 - L * v
        k = 1 + (hem - 1) * v ** 1.3
        row = []
        for j in range(nu + 1):
            a = (-math.pi / 2 if not cape else -math.pi / 2) + gap / 2 + (2 * math.pi - gap) * j / nu
            fold = 1 + (0.03 + 0.1 * v) * math.sin(a * folds + rg.random() * 0.2) + 0.04 * v * math.sin(a * folds * 2.3 + 1.3)
            x = math.cos(a) * rx0 * k * fold
            y = cy + math.sin(a) * ry0 * k * fold
            if v > 0.85:
                z -= 0
            row.append(bm.verts.new((x, y, z)))
        rows.append(row)
    cut = [rg.random() for _ in range(nu)]
    for i in range(nv):
        for j in range(nu):
            if i >= nv - 4 and cut[j] * 4 < (i - (nv - 4)) + 0.6 * math.sin(j * 1.7):
                continue
            bm.faces.new((rows[i][j], rows[i][j + 1], rows[i + 1][j + 1], rows[i + 1][j]))
    loose = [v for v in bm.verts if not v.link_faces]
    bmesh.ops.delete(bm, geom=loose, context='VERTS')
    me = bpy.data.meshes.new('robe'); bm.to_mesh(me); bm.free()
    o = link(bpy.data.objects.new('robe', me)); me.materials.append(m)
    o = apply_mod(o, 'SOLIDIFY', thickness=0.004, offset=0)
    return [(sculpt(o, 0.05, 0.028, levels=1), 'chest' if cape else 'hips')]


def g_staff(ctx, p):
    """A tall staff in the right hand: iron-shod black wood, a bone cage and a skull at the head."""
    J = ctx.J
    m_w, m_i, m_b = ctx.mat(p.get('wood', 'wood')), ctx.mat(p.get('mat', 'iron')), ctx.mat(p.get('trim', 'bone'))
    bone = p.get('bone', 'hand.R')
    h = J['hand.R'] + (J['hand_end.R'] - J['hand.R']) * 0.45
    L = p.get('length', 1.95) * ctx.k
    # planted (bone 'root'): built at the origin; place it at the posed hand (hero.py does)
    base = Vector((0, 0, 0)) if bone == 'root' else Vector((h.x - 0.05, h.y - 0.02, 0.0))
    top = base + Vector((0, 0, L))
    out = [(cyl((base + top) / 2, 0.016, L, m_w, r2=0.019, segs=10, bevel=0.0, name='staff'), bone)]
    for z in (0.1, 0.55, 0.98):
        out.append((torus(base + Vector((0, 0, L * z)), 0.02, 0.006, m_i, segs=14, ring=6, name='band'), bone))
    head = top + Vector((0, 0, 0.07))
    for i in range(5):
        a = i * math.tau / 5
        tip = head + Vector((math.cos(a) * 0.05, math.sin(a) * 0.05, 0.16))
        mid = top + Vector((math.cos(a) * 0.065, math.sin(a) * 0.065, 0.08))
        for a_, b_ in ((top, mid), (mid, tip)):
            out.append((_rod(a_, b_, 0.006, m_b, r2=0.004, name='cage'), bone))
    out += [(o, bone) for o in skull(head + Vector((0, 0, 0.02)), 0.085, m_b, jaw_open=12)]
    if p.get('ember', True):
        out.append((sphere(head + Vector((0, 0.01, 0.0)), 0.022, ctx.mat(p.get('glow', 'glow')), segs=12, rings=8, name='ember'), bone))
    return out


PIECES = {k[2:]: v for k, v in dict(globals()).items() if k.startswith('g_') and callable(v)}

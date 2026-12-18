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
          name='plate', ridge=0.0, scallop=0.0, dag=0.0, teeth=4):
    """A curved plate: the ellipsoid (radii R) between angles th=(a, b) round Z and ph=(lo, hi) up
    from the equator, in degrees. flare pushes the lower edge out (lames that bell over the one
    below). ridge raises a centre crease along th's middle; scallop cuts the lower edge into tabs;
    dag (degrees) pulls the lower edge down into `teeth` sharp points (blade-like lames)."""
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
            if dag:
                pp = pp - math.radians(dag) * (1 - v) * (1 - abs(math.sin(u * math.pi * teeth))) ** 2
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
    closed = abs(th1 - th0) >= math.radians(359)
    pts = [[v.co.copy() for v in r] for r in rows]
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    _plate_attr(me, pts, closed_u=closed)
    o = link(bpy.data.objects.new(name, me))
    me.materials.append(mat)
    o = apply_mod(o, 'SOLIDIFY', thickness=thick, offset=-1)
    if bevel:
        o = apply_mod(o, 'BEVEL', width=bevel, segments=2, limit_method='ANGLE', angle_limit=math.radians(40))
    for p in o.data.polygons:
        p.use_smooth = True
    return o


def _plate_attr(me, grid, closed_u=False):
    """Write the 'plate' point attribute the iron shader engraves by: (s, d, 1) per grid vertex,
    s = metres along the nearest edge, d = metres in from the plate's edge. Vertices must be in
    grid order (row by row). Survives solidify, bevel, join and decimation."""
    nv, nu = len(grid) - 1, len(grid[0]) - 1
    su = [[0.0] * (nu + 1) for _ in range(nv + 1)]
    sv = [[0.0] * (nu + 1) for _ in range(nv + 1)]
    for i in range(nv + 1):
        for j in range(1, nu + 1):
            su[i][j] = su[i][j - 1] + (grid[i][j] - grid[i][j - 1]).length
    for j in range(nu + 1):
        for i in range(1, nv + 1):
            sv[i][j] = sv[i - 1][j] + (grid[i][j] - grid[i - 1][j]).length
    at = me.attributes.new('plate', 'FLOAT_VECTOR', 'POINT')
    k = 0
    for i in range(nv + 1):
        for j in range(nu + 1):
            dv = min(sv[i][j], sv[nv][j] - sv[i][j])
            du = 9.0 if closed_u else min(su[i][j], su[i][nu] - su[i][j])
            s = su[i][j] if dv <= du else sv[i][j]
            at.data[k].vector = (s, min(du, dv), 1.0)
            k += 1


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


# ── body-hugging plate ───────────────────────────────────────────────────────


def _profile(ctx, z, xlim):
    """The torso's outline at height z as (centre y, radius per 5-degree bin round it), arms cut
    off at |x| < xlim. Cached on ctx: plates, lames and rivets all measure the same body."""
    cache = ctx.__dict__.setdefault('_arm_prof', {})
    key = (round(z, 3), round(xlim, 3))
    if key in cache:
        return cache[key]
    band = 0.02
    pts = [v for v in ctx._v if abs(v.z - z) < band and abs(v.x) < xlim]
    if not pts:
        cache[key] = (0.0, [0.15] * 72)
        return cache[key]
    cy = (min(v.y for v in pts) + max(v.y for v in pts)) / 2
    N = 72
    r = [0.0] * N
    for v in pts:
        b = int((math.atan2(v.y - cy, v.x) % math.tau) / math.tau * N) % N
        r[b] = max(r[b], math.hypot(v.x, v.y - cy))
    known = [i for i in range(N) if r[i] > 0]
    for i in range(N):
        if r[i] == 0:
            lo = max((k for k in known if k < i), default=known[-1] - N)
            hi = min((k for k in known if k > i), default=known[0] + N)
            t = (i - lo) / (hi - lo)
            r[i] = r[lo % N] * (1 - t) + r[hi % N] * t
    for _ in range(2):
        r = [(r[i - 1] + 2 * r[i] + r[(i + 1) % N]) / 4 for i in range(N)]
    cache[key] = (cy, r)
    return cache[key]


def _body_pt(ctx, z, a, gap, xlim):
    """Point `gap` metres off the torso at height z, angle a (radians round Z from +X; front -Y)."""
    cy, r = _profile(ctx, z, xlim)
    N = len(r)
    f = (a % math.tau) / math.tau * N - 0.5
    i = math.floor(f); t = f - i
    rr = r[i % N] * (1 - t) + r[(i + 1) % N] * t + gap
    return Vector((math.cos(a) * rr, cy + math.sin(a) * rr, z))


def plate(ctx, mat, arc, zlo, zhi, gap, nodes=(0, 0.25, 0.42, 0.5, 0.58, 0.75, 1), keel=0.0, flare=0.0,
          nv=10, sub=3, thick=0.006, xlim=0.2, name='plate', bevel=0.0018, zs=None):
    """A plate that hugs the torso: `arc` = (a0, a1) degrees round it, zlo(u)/zhi(u) its lower and
    upper edge heights across it (u 0..1). Between `nodes` (u stations) each row is straight, so the
    plate breaks into flat facets (pec planes, side planes) with crisp creases; `keel` pushes the
    middle station out into a ridge. `flare` bells the lower edge out. `zs` measures the body at
    one height for every row (a skirt that hangs straight instead of following the legs). Returns (object, grid) with
    grid[row][col] the outer-surface points, row 0 at the lower edge."""
    a0, a1 = (math.radians(a) for a in arc)
    us = []
    for k in range(len(nodes) - 1):
        for q in range(sub):
            us.append(nodes[k] + (nodes[k + 1] - nodes[k]) * q / sub)
    us.append(nodes[-1])
    grid = []
    for i in range(nv + 1):
        v = i / nv
        g = gap + flare * (1 - v) ** 2
        P = []
        for u in nodes:
            z = zlo(u) + (zhi(u) - zlo(u)) * v
            a = a0 + (a1 - a0) * u
            p = _body_pt(ctx, z if zs is None else zs, a, g, xlim)
            p.z = z
            if keel and abs(u - 0.5) < 1e-6:
                p += Vector((math.cos(a), math.sin(a), 0)) * keel
            P.append(p)
        row = []
        for u in us:
            k = max(0, min(len(nodes) - 2, next(k for k in range(len(nodes) - 1) if u <= nodes[k + 1] + 1e-9)))
            t = (u - nodes[k]) / (nodes[k + 1] - nodes[k])
            row.append(P[k].lerp(P[k + 1], t))
        grid.append(row)
    bm = bmesh.new()
    vs = [[bm.verts.new(p) for p in r] for r in grid]
    for i in range(nv):
        for j in range(len(us) - 1):
            bm.faces.new((vs[i][j], vs[i][j + 1], vs[i + 1][j + 1], vs[i + 1][j]))
    bm.normal_update()
    for e in bm.edges:
        if e.is_manifold and e.calc_face_angle(0) > math.radians(9):
            e.smooth = False
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    _plate_attr(me, grid)
    o = link(bpy.data.objects.new(name, me))
    me.materials.append(mat)
    o = apply_mod(o, 'SOLIDIFY', thickness=thick, offset=-1)
    o = apply_mod(o, 'BEVEL', width=bevel, segments=2, limit_method='ANGLE', angle_limit=math.radians(8))
    for f in o.data.polygons:
        f.use_smooth = True
    return o, grid


def tube(pts, r, mat, closed=False, ring=6, name='rim'):
    """A rolled edge: a round tube along a polyline (parallel-transported frames, no twisting)."""
    pts = [Vector(p) for p in pts]
    n = len(pts)
    bm = bmesh.new()
    rows, nrm = [], None
    for i, p in enumerate(pts):
        a = pts[(i - 1) % n] if (closed or i > 0) else p
        b = pts[(i + 1) % n] if (closed or i < n - 1) else p
        t = (b - a).normalized()
        nrm = t.orthogonal().normalized() if nrm is None else (nrm - t * nrm.dot(t)).normalized()
        bi = t.cross(nrm)
        rows.append([bm.verts.new(p + (nrm * math.cos(math.tau * j / ring) + bi * math.sin(math.tau * j / ring)) * r) for j in range(ring)])
    for i in range(n if closed else n - 1):
        A, B = rows[i], rows[(i + 1) % n]
        for j in range(ring):
            bm.faces.new((A[j], A[(j + 1) % ring], B[(j + 1) % ring], B[j]))
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    o = link(bpy.data.objects.new(name, me)); me.materials.append(mat)
    for f in o.data.polygons:
        f.use_smooth = True
    return o


def _out(ctx, p, xlim=0.2):
    """Outward direction from the torso axis at point p (horizontal)."""
    cy, _ = _profile(ctx, p.z, xlim)
    d = Vector((p.x, p.y - cy, 0))
    return d.normalized() if d.length > 1e-6 else Vector((0, -1, 0))


def _rivet_at(ctx, p, mat, r=0.0042, xlim=0.2):
    return sphere(p + _out(ctx, p, xlim) * 0.0015, r, mat, segs=8, rings=5, name='rivet')


def _edge_loop(grid):
    """Outer boundary of a plate grid: bottom row, right side, top row back, left side down."""
    nv = len(grid) - 1
    return ([grid[0][j] for j in range(len(grid[0]))] + [grid[i][-1] for i in range(1, nv + 1)]
            + [grid[nv][j] for j in range(len(grid[0]) - 2, -1, -1)] + [grid[i][0] for i in range(nv - 1, 0, -1)])


def shell_rim(at, R, th, ph, mat, rot=(0, 0, 0), r=0.004, flare=0.0, t=0.0, step=8):
    """A rolled rim along a shell's edge at elevation ph (degrees) across th: pass the shell's
    flare and t=1 for its lower edge (t=0 for the upper)."""
    M = _frame(at, rot)
    n = max(2, int(abs(th[1] - th[0]) / step))
    pts = [M @ shell_point(R, math.radians(th[0] + (th[1] - th[0]) * i / n), math.radians(ph), flare, t) for i in range(n + 1)]
    return tube(pts, r, mat, closed=abs(th[1] - th[0]) >= 359, name='rim')


# ── gear pieces ──────────────────────────────────────────────────────────────


def g_pauldron(ctx, p):
    """Layered shoulder plates: a ridged cap with a raised outer crest, `lames` plates belling down
    over the arm (each flared, rolled at its hem, riveted), a bone fringe under the last one.
    p: sides, size (+ size_L/size_R), lames (3), fringe (bones), skull (side with a riveted skull),
    horns (side with a row of swept-back bone horns along the crest), crest (vertebrae), mat, trim
    (bone material key), rim (rolled-edge material key, default the plate's own iron)."""
    J = ctx.J
    out = []
    for side in p.get('sides', [p.get('side', 'L')]):
        sgn = 1 if side == 'L' else -1
        o_ = 0 if sgn > 0 else 180          # local angle that points out over the arm on this side
        sz = p.get('size', 1.0) * (p.get('size_' + side, 1.0)) * ctx.k
        m, bone_m = ctx.mat(p.get('mat', 'iron')), ctx.mat(p.get('trim', 'bone'))
        rim_m = ctx.mat(p.get('rim', p.get('mat', 'iron')))
        rv = ctx.mat(p.get('rivet', 'rivet'))
        sh = J['upper_arm.' + side]
        c = sh + Vector((sgn * 0.015, 0.0, 0.035)) * ctx.k
        tilt = (0, sgn * p.get('tilt', 38), 0)
        flat, lflare, dag = p.get('flat', 0.62), p.get('flare', 0.2), p.get('dag', 0.0)
        M = _frame(c, tilt)
        bone = p.get('bone', 'shoulder') + '.' + side   # rides the collarbone: the arm swings under it
        r0 = 0.085 * sz
        Rc = (r0, r0 * 1.12, r0 * flat)
        # cap: a sharp crest over the outside, rolled rim, rivets round it
        out.append((shell(c, Rc, (o_ - 200, o_ + 200), (8, 88), m, rot=tilt, nu=32, nv=9,
                          thick=0.006, ridge=0.012 * sz, name='pauldron_cap'), bone))
        out.append((tube([M @ shell_point(Rc, math.radians(o_ + a), math.radians(8)) for a in range(-160, 161, 8)],
                         0.0055 * sz, rim_m, name='rim'), bone))
        out += [(o, bone) for o in rivets(c, Rc, (o_ - 140, o_ + 140), 16, rv, rot=tilt, n=9, r=0.0042 * sz)]
        # a second, smaller plate laid over the crown of the cap (layered, its own rim and rivets)
        Ro = (r0 * 1.03, r0 * 1.15, r0 * (flat + 0.04))
        out.append((shell(c, Ro, (o_ - 200, o_ + 200), (46, 88), m, rot=tilt, nu=32, nv=5,
                          thick=0.004, ridge=0.014 * sz, name='pauldron_crown'), bone))
        out.append((shell_rim(c, Ro, (o_ - 180, o_ + 180), 46, rim_m, rot=tilt, r=0.0045 * sz), bone))
        out += [(o, bone) for o in rivets(c, Ro, (o_ - 150, o_ + 150), 52, rv, rot=tilt, n=8, r=0.0038 * sz)]
        # lames: each a little wider, belling out over the next, hem rolled and riveted
        prev = r0
        lames = p.get('lames', 3)
        for i in range(lames):
            rr = prev * 1.05 + 0.003
            lo = -8 - i * p.get('lame_step', 14)
            hi = lo + 22
            R = (rr, rr * 1.12, rr * 0.9)
            fl = lflare * (1 + 0.35 * i)
            dg = dag * (1 + 0.25 * i)
            out.append((shell(c, R, (o_ - 140, o_ + 140), (lo, hi), m, rot=tilt, nu=32, nv=4, flare=fl,
                              thick=0.004, ridge=0.007 * sz, name='pauldron_lame', dag=dg, teeth=4,
                              scallop=(5 if i == lames - 1 and not dag else 0)), bone))
            pts = []                 # the rolled rim follows the hem (and its points, when dagged)
            for a in range(-140, 141, 4 if dag else 7):
                u = (a + 140) / 280
                ph_ = math.radians(lo) - math.radians(dg) * (1 - abs(math.sin(u * math.pi * 4))) ** 2
                pts.append(M @ shell_point(R, math.radians(o_ + a), ph_, fl, 1.0))
            out.append((tube(pts, (0.0032 if dag else 0.0042) * sz, rim_m, name='rim'), bone))
            out += [(o, bone) for o in rivets(c, R, (o_ - 120, o_ + 120), hi - 5, rv, rot=tilt, n=6, r=0.0038 * sz)]
            prev = rr
        if p.get('studs', False):
            for i in range(9):
                a = math.radians(o_ - 110 + i * 220 / 8)
                q = shell_point((r0 * 1.02, r0 * 1.14, r0 * 0.87), a, math.radians(12))
                w = M @ q
                nrm = (M.to_3x3() @ q).normalized()
                tip = w + nrm * 0.03 * sz + Vector((0, 0, 0.012 * sz))
                out.append((_rod(w, tip, 0.008 * sz, bone_m, r2=0.0015, name='stud'), bone))
        # finger-bone fringe under the last lame
        n = p.get('fringe', 7)
        rg = random.Random(p.get('seed', 4) + sgn)
        for i in range(n):
            a = math.radians(o_ - 65 + i * 130 / max(1, n - 1))
            w = M @ shell_point((prev, prev * 1.12, prev * 0.9), a, math.radians(lo), fl, 1.0)
            L = rg.uniform(0.035, 0.06) * sz
            for kk in range(2):
                seg = cyl(w + Vector((0, 0, -L * (kk + 0.5) * 0.95)), 0.0055 * sz * (1 - 0.2 * kk), L * 0.9, bone_m, segs=7, bevel=0.002, name='fringe')
                out.append((seg, bone))
                out.append((sphere(w + Vector((0, 0, -L * (kk + 1) * 0.95)), 0.0068 * sz, bone_m, segs=8, rings=5, name='knuckle'), bone))
        # bone horns: a row along the crest, swept up and back, curling as they go (our own design)
        if p.get('horns') == side:
            for ph, L in ((36, 0.15), (54, 0.12), (71, 0.09)):
                q = shell_point(Rc, math.radians(o_), math.radians(ph))
                w = M @ (q * 1.02)
                d = ((M.to_3x3() @ q).normalized() * 0.6 + Vector((0, 0.25, 1.0))).normalized()
                pts = [w]
                for t in range(1, 6):
                    d = (d + Vector((0, 0.38, -0.05))).normalized()
                    pts.append(pts[-1] + d * L * sz / 5)
                for t in range(5):
                    r_a = 0.012 * sz * (1 - t / 5) * (L / 0.12) ** 0.5 + 0.0012
                    r_b = 0.012 * sz * (1 - (t + 1) / 5) * (L / 0.12) ** 0.5 + 0.0008
                    out.append((_rod(pts[t], pts[t + 1], r_a, bone_m, r2=r_b, segs=8, name='horn'), bone))
                out.append((torus(w, 0.014 * sz * (L / 0.12) ** 0.5, 0.0035 * sz, m, rot=tuple(math.degrees(x) for x in Vector((0, 0, 1)).rotation_difference((M.to_3x3() @ q).normalized()).to_euler()), segs=12, ring=5, name='horn_collar'), bone))
        # blade fins: flat iron blades rising off the crest, swept up and back, sharp at the tip
        for ph_a, ph_b, L, sweep in ((14, 40, 0.22, 0.12), (40, 62, 0.17, 0.25), (62, 82, 0.11, 0.4))[:p.get('fins', 0) if p.get('fin_side', side) == side else 0]:
            qa, qb = shell_point(Rc, math.radians(o_), math.radians(ph_a)), shell_point(Rc, math.radians(o_), math.radians(ph_b))
            wa, wb = M @ qa, M @ qb
            nrm = (M.to_3x3() @ ((qa + qb) / 2)).normalized()
            d = (nrm * 0.4 + Vector((0, sweep, 1.0))).normalized()
            tip = (wa + wb) / 2 + d * L * sz
            belly = wa.lerp(tip, 0.55) + Vector((0, -0.012 * sz, 0.0)) + nrm * 0.01 * sz
            bmf = bmesh.new()
            vs = [bmf.verts.new(x) for x in (wa, belly, tip, wb.lerp(tip, 0.5) + Vector((0, 0.008, 0)), wb)]
            bmf.faces.new(vs)
            mef = bpy.data.meshes.new('fin'); bmf.to_mesh(mef); bmf.free()
            of = link(bpy.data.objects.new('fin', mef)); mef.materials.append(ctx.mat(p.get('fin_mat', p.get('mat', 'iron'))))
            of = apply_mod(of, 'SOLIDIFY', thickness=0.007 * sz, offset=0)
            of = apply_mod(of, 'BEVEL', width=0.0015, segments=1)
            out.append((of, bone))
        # vertebra crest over the cap, front to back
        if p.get('crest', False):
            nv = p.get('crest_n', 6)
            for i in range(nv):
                a = math.radians(-60 + i * 120 / (nv - 1))
                q = Vector((0, r0 * 1.12 * math.sin(a) * 0.95, r0 * 0.85 * math.cos(a) * 0.98))
                w = M @ q
                sz_v = 0.024 * sz * (1.15 - 0.3 * abs(a))
                rot_v = (math.degrees(a) * -1, tilt[1] * 0.4, 0)
                out += [(o, bone) for o in vertebra(w, sz_v, bone_m, rot=rot_v)]
        if p.get('skull') == side:
            q = shell_point((r0, r0 * 1.12, r0 * 0.85), math.radians(o_), math.radians(30))
            w = M @ (q * 1.05)
            out += [(o, bone) for o in skull(w, 0.08 * sz, bone_m, rot=(0, -sgn * 20, sgn * 75), jaw_open=8)]
    return out


def g_cuirass(ctx, p):
    """Breastplate, belly lames, backplate and gorget, all measured off the torso so they hug it.

    The breastplate breaks into flat pec and side planes round a raised keel, with a dipped
    neckline, cut-away armholes and a point at the waist; two smaller pec plates lie over its top
    (layered plate). Below it `plates` articulated lames step down to the belt, each tucked under
    the one above, rolled on its lower edge and riveted. Leather side straps with iron buckles tie
    front to back. Every plate edge is a rolled rim; rivets run along them."""
    J, k = ctx.J, ctx.k
    m, rv = ctx.mat(p.get('mat', 'iron')), ctx.mat(p.get('rivet', 'rivet'))
    lm = ctx.mat(p.get('strap', 'leather'))
    out = []
    xl = 0.19 * k
    ctr = lambda u: abs(2 * u - 1)
    # breastplate
    zt = J['neck'].z - 0.07 * k
    zb = J['chest'].z - 0.11 * k
    hi = lambda u: zt - 0.035 * k * (1 - ctr(u)) ** 2 - 0.1 * k * ctr(u) ** 3
    lo = lambda u: zb - 0.035 * k * (1 - ctr(u)) ** 1.5
    bp, g = plate(ctx, m, (198, 342), lo, hi, 0.024, keel=0.014, nv=14, thick=0.006, xlim=xl, name='breastplate')
    out.append((bp, 'chest'))
    out.append((tube(_edge_loop(g), 0.0048, m, closed=True, name='rim'), 'chest'))
    out += [(_rivet_at(ctx, g[1][j], rv, xlim=xl), 'chest') for j in range(2, len(g[0]) - 2, 3)]
    out += [(_rivet_at(ctx, g[i][1], rv, xlim=xl), 'chest') for i in range(3, len(g) - 2, 3)]
    out += [(_rivet_at(ctx, g[i][-2], rv, xlim=xl), 'chest') for i in range(3, len(g) - 2, 3)]
    # pec plates layered over the top: one each side of the keel, their lower edges rolled and riveted
    for u0, u1 in ((0.07, 0.46), (0.54, 0.93)):
        mid = (u0 + u1) / 2
        plo = lambda u, u0=u0, u1=u1: J['chest'].z + 0.015 * k - 0.025 * k * math.sin(math.pi * (u - u0) / (u1 - u0))
        phi = lambda u, u0=u0, u1=u1: hi(u) - 0.004
        arc = (198 + 144 * u0, 198 + 144 * u1)
        pp, gg = plate(ctx, m, arc, lambda t: plo(u0 + (u1 - u0) * t), lambda t: phi(u0 + (u1 - u0) * t), 0.031,
                       nodes=(0, 0.3, 0.55, 0.8, 1), nv=6, sub=3, thick=0.004, xlim=xl, name='pec_plate')
        out.append((pp, 'chest'))
        out.append((tube(_edge_loop(gg), 0.0038, m, closed=True, name='rim'), 'chest'))
        out += [(_rivet_at(ctx, gg[1][j], rv, r=0.0036, xlim=xl), 'chest') for j in (1, 6, 11)]
    # belly lames: each tucked under the one above, lower edge belled out and rolled
    n = p.get('plates', 4)
    z0 = zb - 0.004
    z1 = J['hips'].z + 0.08 * k
    pitch = (z0 - z1) / n
    for i in range(n):
        fade = 1 - (i + 0.5) / n
        lhi = lambda u, i=i, fade=fade: z0 - i * pitch + 0.012 * k - 0.035 * k * (1 - ctr(u)) ** 1.5 * fade
        llo = lambda u, i=i, fade=fade: z0 - (i + 1) * pitch - 0.004 * k - 0.035 * k * (1 - ctr(u)) ** 1.5 * fade
        gap = 0.021 - 0.0024 * i
        bone = 'chest' if llo(0.5) > J['spine'].z + 0.06 else 'spine'
        lame, lg = plate(ctx, m, (196 + 2 * i, 344 - 2 * i), llo, lhi, gap, keel=0.008, flare=0.006, nv=4, sub=3,
                         thick=0.0035, xlim=xl, name='lame')
        out.append((lame, bone))
        out.append((tube(lg[0], 0.0042, m, name='rim'), bone))
        for u in (1, len(lg[0]) // 4, len(lg[0]) * 3 // 4, len(lg[0]) - 2):
            out.append((_rivet_at(ctx, lg[2][u], rv, r=0.0038, xlim=xl), bone))
    # backplate
    bhi = lambda u: J['neck'].z - 0.05 * k - 0.09 * k * ctr(u) ** 2
    blo = lambda u: J['spine'].z - 0.05 * k
    bk, bg = plate(ctx, m, (22, 158), blo, bhi, 0.022, nodes=(0, 0.3, 0.5, 0.7, 1), nv=10, thick=0.006, xlim=xl, name='backplate')
    out.append((bk, 'chest'))
    out.append((tube(_edge_loop(bg), 0.0048, m, closed=True, name='rim'), 'chest'))
    # side straps: leather from the breastplate's edge round the flank to the backplate, iron buckle
    for zz in (J['chest'].z - 0.06 * k, J['spine'].z + 0.04 * k):
        for arc in ((152, 208), (-28, 28)):
            st, sg = plate(ctx, lm, arc, lambda u, zz=zz: zz - 0.012, lambda u, zz=zz: zz + 0.012, 0.027,
                           nodes=(0, 0.5, 1), nv=1, sub=4, thick=0.003, xlim=xl, name='strap', bevel=0)
            bone = 'chest' if zz > J['spine'].z + 0.06 else 'spine'
            out.append((st, bone))
            c = sg[0][3].lerp(sg[1][3], 0.5)
            ob = _out(ctx, c, xl)
            out.append((box(c + ob * 0.004, (0.006, 0.02, 0.03), m, bevel=0.002,
                            rot=(0, 0, math.degrees(math.atan2(ob.y, ob.x))), name='buckle'), bone))
    # gorget: two lames round the neck, rolled at the top
    nz = J['neck'].z - 0.015
    for i in range(2):
        R = (0.085 * k + 0.008 * i, 0.075 * k + 0.008 * i, 0.05 * k)
        out.append((shell(Vector((0, J['neck'].y + 0.005, nz - 0.03 * i)), R, (0, 360), (-45, 20), m, nu=28, nv=5,
                          flare=0.25, thick=0.005, name='gorget'), 'chest'))
    return out


def g_fauld(ctx, p):
    """Plate skirt hanging from the belt over the hips: rows of lames that hang straight (measured
    at the belt, not the legs), belling out, each row riveted and rolled at its hem."""
    J, k = ctx.J, ctx.k
    m, rv = ctx.mat(p.get('mat', 'iron')), ctx.mat(p.get('rivet', 'rivet'))
    out = []
    zt = J['hips'].z + 0.035 * k
    zs = J['hips'].z + 0.01 * k
    for row in range(p.get('rows', 2)):
        top = zt - row * 0.062 * k
        hi = lambda u, top=top: top
        lo = lambda u, top=top: top - 0.08 * k + 0.012 * k * abs(2 * u - 1)
        f, g = plate(ctx, m, (200 - 4 * row, 340 + 4 * row), lo, hi, 0.034 + row * 0.01, nodes=(0, 0.2, 0.4, 0.6, 0.8, 1),
                     flare=0.022, nv=5, sub=3, thick=0.004, xlim=0.3, zs=zs, name='fauld')
        out.append((f, 'hips'))
        out.append((tube(g[0], 0.004, m, name='rim'), 'hips'))
        out += [(_rivet_at(ctx, g[4][j], rv, r=0.0038, xlim=0.3), 'hips') for j in range(1, len(g[0]) - 1, 3)]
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
                              rot=(0, 0, -sgn * 25), nu=16, nv=4, flare=0.15, thick=0.004, ridge=0.004, name='tasset'), 'thigh.' + side))
            out.append((shell_rim(c, R, (200, 340), -30, m, rot=(0, 0, -sgn * 25), r=0.0036, flare=0.15, t=1.0), 'thigh.' + side))
            out += [(o, 'thigh.' + side) for o in rivets(c, R, (215, 325), 15, ctx.mat(p.get('rivet', 'rivet')), rot=(0, 0, -sgn * 25), n=3, r=0.0036)]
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
        Rb = (r + 0.012, r + 0.012, L * 0.42)
        o = shell(c, Rb, (0, 360), (-60, 60), m, rot=rot, nu=20, nv=6, flare=-0.15, thick=0.005, name='bracer')
        out.append((o, 'forearm.' + side))
        for ph, t in ((-60, 1.0), (60, 0.0)):
            out.append((shell_rim(c, Rb, (0, 360), ph, m, rot=rot, r=0.0038, flare=-0.15, t=t), 'forearm.' + side))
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
        Rg = (r + 0.014, r + 0.016, L * 0.45)
        out.append((shell(c, Rg, (190, 350), (-55, 50), m, rot=rot, nu=18, nv=8, thick=0.005, ridge=0.006, name='greave'), 'shin.' + side))
        for ph in (-55, 50):
            out.append((shell_rim(c, Rg, (190, 350), ph, m, rot=rot, r=0.0038), 'shin.' + side))
        # articulated knee: a ridged cop, two lames stepping down onto the greave, one up the thigh
        kc = a + Vector((0, -0.01, 0.0))
        Rk = (0.055 * ctx.k, 0.05 * ctx.k, 0.05 * ctx.k)
        out.append((shell(kc, Rk, (190, 350), (-35, 70), m, nu=18, nv=6, thick=0.006, ridge=0.008, name='knee'), 'shin.' + side))
        out.append((shell_rim(kc, Rk, (190, 350), -35, m, r=0.0042), 'shin.' + side))
        out += [(o, 'shin.' + side) for o in rivets(kc, Rk, (215, 325), -22, ctx.mat(p.get('rivet', 'rivet')), n=2, r=0.0045)]
        for i, (dz, bone_) in enumerate(((-0.045, 'shin.'), (-0.08, 'shin.'), (0.05, 'thigh.'))):
            Rl = (Rk[0] * (1.02 - 0.04 * i), Rk[1] * (1.06 - 0.04 * i), 0.03 * ctx.k)
            lc = kc + Vector((0, 0.004, dz * ctx.k))
            out.append((shell(lc, Rl, (200, 340), (-30, 30), m, nu=16, nv=3, flare=0.12, thick=0.004, ridge=0.005, name='knee_lame'), bone_ + side))
            out.append((shell_rim(lc, Rl, (200, 340), -30, m, r=0.0034, flare=0.12, t=1.0), bone_ + side))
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
        out += [(o, bone) for o in vertebra(Vector((0, by + 0.032, z)), 0.03 * ctx.k * (1.1 - 0.3 * i / n), m, rot=(-90, 0, 0))]
    return out


def g_staff(ctx, p):
    """A tall staff: iron-shod black wood, a leather-bound grip where the hand holds it, a cage of
    ribs round the shaft under the head and, at the top, a bone hand clutching a green ember
    (p "head": "hand", the default) or the older skull in a bone cage ("skull")."""
    J = ctx.J
    m_w, m_i, m_b = ctx.mat(p.get('wood', 'wood')), ctx.mat(p.get('mat', 'iron')), ctx.mat(p.get('trim', 'bone'))
    m_l = ctx.mat(p.get('wrap', 'leather'))
    bone = p.get('bone', 'hand.R')
    h = J['hand.R'] + (J['hand_end.R'] - J['hand.R']) * 0.45
    L = p.get('length', 1.95) * ctx.k
    # planted (bone 'root'): built at the origin; place it at the posed hand (hero.py does)
    base = Vector((0, 0, 0)) if bone == 'root' else Vector((h.x - 0.05, h.y - 0.02, 0.0))
    top = base + Vector((0, 0, L))
    out = [(cyl((base + top) / 2, 0.016, L, m_w, r2=0.019, segs=10, bevel=0.0, name='staff'), bone)]
    out.append((cyl(base + Vector((0, 0, 0.05)), 0.019, 0.1, m_i, r2=0.012, segs=10, bevel=0.002, name='ferrule'), bone))
    for z in (0.1, 0.32, 0.75, 0.98):
        out.append((torus(base + Vector((0, 0, L * z)), 0.021, 0.006, m_i, segs=14, ring=6, name='band'), bone))
    # the grip: a leather wrap round the shaft where the hand holds it, iron collars at both ends
    gz = h.z
    for k in range(9):
        out.append((torus(base + Vector((0, 0, gz - 0.14 + k * 0.035)), 0.0205, 0.0055, m_l, rot=(14, 0, 0), segs=12, ring=5, name='wrap'), bone))
    for z in (gz - 0.17, gz + 0.18):
        out.append((torus(base + Vector((0, 0, z)), 0.022, 0.0065, m_i, segs=14, ring=6, name='band'), bone))
    if p.get('head', 'hand') == 'skull':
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
    axis = Vector((top.x, top.y, 0))
    # rib cage: three vertebrae up the back of the shaft, each with a pair of ribs bowing out round it
    rz = top.z - 0.2
    for i in range(3):
        z = rz + i * 0.055
        out += [(o, bone) for o in vertebra(axis + Vector((0, 0.024, z)), 0.028, m_b, rot=(-90, 0, 0))]
        for sg in (-1, 1):
            pts = []
            for t in range(9):
                a = math.radians(90 + sg * (20 + 150 * t / 8))
                r = 0.026 + 0.03 * math.sin(math.pi * t / 8) * (1 - 0.15 * i)
                pts.append(axis + Vector((math.cos(a) * r, math.sin(a) * r, z - 0.06 * math.sin(math.pi * t / 8))))
            for a_, b_ in zip(pts, pts[1:]):
                out.append((_rod(a_, b_, 0.0045, m_b, r2=0.0038, segs=6, name='rib'), bone))
    out.append((torus(top + Vector((0, 0, -0.005)), 0.024, 0.008, m_i, segs=14, ring=6, name='band'), bone))
    # the hand: a bony palm on the staff's end, four long fingers curling up and over the ember from
    # behind, a thumb closing from the front, an iron claw on each tip
    hsz = p.get('head_size', 1.0)
    ec = top + Vector((0, 0, 0.1 * hsz))
    out.append((sphere(top + Vector((0, 0, 0.028 * hsz)), 0.03 * hsz, m_b, scale=(1.0, 0.85, 1.0), segs=10, rings=7, name='palm'), bone))
    out.append((sphere(ec, 0.034 * hsz, ctx.mat(p.get('glow', 'glow')), segs=14, rings=10, name='ember'), bone))
    for i, (ang, ln) in enumerate(((-60, 0.95), (-20, 1.1), (20, 1.08), (60, 0.92), (180, 0.85))):
        a = math.radians(ang + 90)                       # 0 = straight back (+Y); the thumb is in front
        d = Vector((math.cos(a), math.sin(a), 0))
        r = 0.05 * ln * hsz
        pts = [top + Vector((0, 0, 0.03 * hsz)) + d * 0.024 * hsz]
        for t in range(1, 5):
            th = math.radians(-60 + 52 * t)              # sweep round the ember: below, out, up, over
            pts.append(ec + d * (r * math.cos(th)) + Vector((0, 0, r * math.sin(th))) - d * (0.006 * hsz * t if t > 2 else 0))
        for t, (a_, b_) in enumerate(zip(pts, pts[1:])):
            rr = 0.0078 * hsz ** 0.7 * (1 - 0.16 * t)
            out.append((_rod(a_, b_, rr, m_b, r2=rr * 0.85, segs=7, name='finger'), bone))
            out.append((sphere(b_, rr * 1.18, m_b, segs=8, rings=5, name='knuckle'), bone))
        tipd = (ec - pts[-1]).normalized()
        out.append((_rod(pts[-1], pts[-1] + tipd * 0.022 * hsz + Vector((0, 0, -0.006)), 0.0042 * hsz, m_i, r2=0.0006, segs=6, name='claw'), bone))
    return out


def g_war_belt(ctx, p):
    """A wide war belt: a deep leather band edged in iron, a big iron buckle plate (rolled rim,
    corner rivets), and things hanging from it: chains swagged across the hips, bone talismans and
    skull charms on cords. Rides the hips."""
    J, k = ctx.J, ctx.k
    m, mi, mb = ctx.mat(p.get('mat', 'leather')), ctx.mat(p.get('iron', 'iron')), ctx.mat(p.get('trim', 'bone'))
    rv = ctx.mat(p.get('rivet', 'rivet'))
    z = J['hips'].z + p.get('z', 0.06) * k
    W = p.get('width', 0.075) * k
    gap = p.get('gap', 0.03)
    out = []
    band, g = plate(ctx, m, (0, 360), lambda u: z - W / 2, lambda u: z + W / 2, gap,
                    nodes=tuple(i / 12 for i in range(13)), nv=3, sub=2, thick=0.008, xlim=0.3, name='war_belt')
    out.append((band, 'hips'))
    for row in (g[0], g[-1]):
        out.append((tube(row, 0.004 * k, mi, closed=True, name='belt_edge'), 'hips'))
    for j in range(0, len(g[0]) - 1, 2):
        out.append((_rivet_at(ctx, g[1][j], rv, r=0.0045, xlim=0.3), 'hips'))
    # buckle: a heavy iron plate on the front, a rolled rim, corner rivets
    front = _body_pt(ctx, z, -math.pi / 2, gap + 0.012, 0.3)
    bw, bh = 0.13 * k, W * 1.35
    out.append((box(front + Vector((0, -0.004, 0)), (bw, 0.014, bh), mi, bevel=0.005, name='buckle'), 'hips'))
    out.append((tube([front + Vector((x, -0.012, y)) for x, y in ((-bw / 2, -bh / 2), (bw / 2, -bh / 2), (bw / 2, bh / 2), (-bw / 2, bh / 2))],
                     0.006 * k, mi, closed=True, name='buckle_rim'), 'hips'))
    for sx in (-1, 1):
        for sz_ in (-1, 1):
            out.append((sphere(front + Vector((sx * bw * 0.38, -0.013, sz_ * bh * 0.34)), 0.0065, rv, segs=8, rings=5, name='rivet'), 'hips'))
    # chains swagged across each hip
    for sgn in (1, -1):
        a0, a1 = math.radians(-90 + sgn * 28), math.radians(-90 + sgn * 95)
        n = 15
        for i in range(n):
            t = i / (n - 1)
            a = a0 + (a1 - a0) * t
            pt = _body_pt(ctx, z - W / 2, a, gap + 0.02, 0.3) + Vector((0, 0, -0.08 * k * math.sin(math.pi * t)))
            out.append((torus(pt, 0.0085, 0.0026, mi, rot=(90 * (i % 2), 0, math.degrees(a) + 90), segs=10, ring=4, name='chain'), 'hips'))
    # talismans on cords: finger bones and small skull charms
    rg = random.Random(p.get('seed', 5))
    for i, ang in enumerate(p.get('talismans', [-60, -120, -38, -142])):
        a = math.radians(ang)
        top_ = _body_pt(ctx, z - W / 2, a, gap + 0.024, 0.3)
        Lc = rg.uniform(0.05, 0.1) * k
        bot = top_ + Vector((0, 0, -Lc))
        out.append((_rod(top_, bot, 0.0022, m, segs=5, name='cord'), 'hips'))
        if i % 2 == 0:
            for kk in range(2):
                c0 = bot + Vector((0.009 * (kk - 0.5), 0, -0.02))
                out.append((cyl(c0, 0.0055, 0.04, mb, segs=7, bevel=0.002, name='talisman'), 'hips'))
                out.append((sphere(c0 + Vector((0, 0, -0.022)), 0.0068, mb, segs=8, rings=5, name='knuckle'), 'hips'))
        else:
            out += [(o, 'hips') for o in skull(bot + Vector((0, -0.004, -0.022)), 0.045 * k, mb, jaw_open=6, name='charm')]
    return out


PIECES = {k[2:]: v for k, v in dict(globals()).items() if k.startswith('g_') and callable(v)}

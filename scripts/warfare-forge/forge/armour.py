"""Armour and bone-craft: the hard-surface kit for plate, pauldrons, skulls and vertebrae.

Everything here is built from a few primitives that read well at any size:

    shell(...)      a curved plate cut from an ellipsoid (pauldron lames, cuirass plates, bracers,
                    greaves, tassets, hood) with real thickness, bevelled so edges catch the light
    skull(...)      a sculpted skull from metaballs (cranium, brow, cheekbones, teeth row, jaw) with
                    carved-out eye sockets and nose; any size, facing -Y
    vertebra(...)   one vertebra (body, two wings, a spine); chain them along any curve

    band(...)       a ring lame round any axis (limb, ankle): flared hem, rolled rim, ridge, dags
    limb_lames(...) n overlapping ring lames down a limb segment (rerebrace, vambrace, ridged greave)
    cop(...)        an articulation cop (knee, elbow): stepped dome, rim, rivet and a fluted fan plate
    laminar(...)    a torso of narrow stacked bands that hug the body (laminar cuirass)

Gear pieces built from them (registered into gear.GEAR as usual, so any item spec can use them):
pauldron, cuirass ("style": "laminar"), arm_lames, fauld, bracer, greave ("bands", "knee": "cop"),
sabaton ("lames", "rims"), tasset, necro_helm, skull_boss, spine_ridge, staff; hood/robe/tabard live in cloth.py.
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


def _neck_z(ctx):
    """Height to hang neck pieces from (gorget, collar, sternum column, backplate top): the neck
    joint, but never closer than 4.5 cm (x body scale) under the chin. MakeHuman bodies put the neck
    joint anywhere from the collar notch to above the chin (an old, stooped veteran), so the chin is
    measured off the bare body (lowest front head vertex) when the context has one. Cached on ctx."""
    if '_neck_z' in ctx.__dict__:
        return ctx.__dict__['_neck_z']
    z = ctx.J['neck'].z
    ref, vreg = getattr(ctx, 'ref', None), getattr(ctx, 'vreg', None)
    if ref is not None and vreg is not None:
        hy = ctx.J['head'].y
        front = [v.co.z for v, r in zip(ref.data.vertices, vreg) if r == 'head' and abs(v.co.x) < 0.03 and v.co.y < hy - 0.02]
        if front:
            ctx.__dict__['_chin_z'] = min(front)
            z = min(z, min(front) - 0.045 * ctx.k)
    ctx.__dict__['_neck_z'] = z
    return z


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


def skull(at, size, mat, rot=(0, 0, 0), jaw_open=0.0, name='skull', res=None, sockets=1.0):
    """A sculpted skull, `size` = crown-to-chin height (m), facing -Y. sockets scales how deep and
    wide the eye orbits and nose are carved."""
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
        mb.ellipsoid(P(0.03 * x, -0.085 + 0.012 * (sockets - 1), 0.018), 0.022 * s * sockets, 0.02 * s * sockets ** 1.5, 0.02 * s * sockets, neg=True)
    mb.ellipsoid(P(0, -0.095, -0.012), 0.009 * s * sockets, 0.015 * s * sockets, 0.014 * s * sockets, neg=True)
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


# ── segmented kit: ring lames, cops and fans (any limb, any set) ─────────────


def _axis_frame(d, front=(0, -1, 0)):
    """(d, f, s): the axis d, the 'front' direction made square to it, and the side s = d x f."""
    d = Vector(d).normalized()
    f = Vector(front)
    f = f - d * f.dot(d)
    if f.length < 1e-4:
        f = Vector((1, 0, 0)) - d * d.x
    f.normalize()
    return d, f, d.cross(f)


def band(c, d, r, h, mat, arc=(-180, 180), front=(0, -1, 0), flare=0.0, taper=0.0, ridge=0.0, thick=0.004,
         nu=None, nv=3, rim=0.0034, rim_mat=None, dag=0.0, teeth=4, ovals=(1.0, 1.0), name='lame'):
    """A ring lame round an axis: centre c, axis d pointing to the hem (the lower, overlapping edge
    is at c + d*h/2), radius r, height h. arc = degrees round the axis from `front` (0 = front, 90 =
    the side d x front); a full turn closes the ring. flare bells the hem out, taper pulls the top
    in, ridge raises a crease down the middle of the arc, dag cuts the hem into `teeth` points
    (metres), ovals = (front, side) radius factors. Returns (objects, hem points): the plate, a
    rolled rim along the hem (when rim > 0)."""
    d, f, s = _axis_frame(d, front)
    a0, a1 = (math.radians(a) for a in arc)
    closed = abs(a1 - a0) >= math.radians(359)
    nu = nu or max(8, int(abs(arc[1] - arc[0]) / 12))
    cols = nu if closed else nu + 1
    grid = []
    for i in range(nv + 1):
        v = i / nv                       # 0 at the hem, 1 at the top
        row = []
        for j in range(cols):
            u = j / nu
            a = a0 + (a1 - a0) * u
            k = 1 + flare * (1 - v) ** 2 - taper * v
            rr = r * k + (ridge * max(0.0, 1 - abs(u - 0.5) * 6) if not closed else 0.0)
            out = f * math.cos(a) * ovals[0] + s * math.sin(a) * ovals[1]
            z = h * (0.5 - v)
            if dag and i == 0:
                z += dag * (1 - abs(math.sin(u * math.pi * teeth))) ** 2
            row.append(c + out * rr + d * z)
        grid.append(row)
    bm = bmesh.new()
    vs = [[bm.verts.new(p) for p in row] for row in grid]
    for i in range(nv):
        for j in range(nu):
            j2 = (j + 1) % cols
            bm.faces.new((vs[i][j], vs[i][j2], vs[i + 1][j2], vs[i + 1][j]))
    bm.normal_update()
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    _plate_attr(me, grid, closed_u=closed)
    o = link(bpy.data.objects.new(name, me)); me.materials.append(mat)
    # faces point away from the axis
    if sum((p.center - c - d * d.dot(p.center - c)).dot(p.normal) for p in me.polygons) < 0:
        me.flip_normals()
    o = apply_mod(o, 'SOLIDIFY', thickness=thick, offset=-1)
    o = apply_mod(o, 'BEVEL', width=0.0015, segments=2, limit_method='ANGLE', angle_limit=math.radians(40))
    for p in o.data.polygons:
        p.use_smooth = True
    objs = [o]
    if rim:
        objs.append(tube(grid[0], rim, rim_mat or mat, closed=closed, name='rim'))
    return objs, grid[0]


def limb_lames(ctx, a, b, t0, t1, n, mat, gap=0.012, arc=(-180, 180), front=(0, -1, 0), overlap=1.3,
               flare=0.12, ridge=0.0, rim=0.0032, rivet=None, rivet_n=0, thick=0.0035, grow=0.0, name='lame'):
    """`n` ring lames down a limb segment from joint a to joint b, between t0 and t1 along it, each
    measured off the limb (ctx.limb) and overlapping the next one down (top over bottom: a
    rerebrace, vambrace or greave in articulated bands). grow widens each lame further down."""
    A, B = ctx.J[a], ctx.J[b]
    d = (B - A).normalized()
    pitch = (t1 - t0) / n
    L = (B - A).length
    out = []
    for i in range(n):
        t = t0 + pitch * (i + 0.5)
        r, c, _ = ctx.limb(a, b, t)
        rr = r + gap + 0.0016 * (n - i) + grow * i
        objs, hem = band(c, d, rr, pitch * L * overlap, mat, arc=arc, front=front, flare=flare, ridge=ridge,
                         thick=thick, rim=rim, name=name)
        out += objs
        if rivet is not None and rivet_n:
            for j in range(rivet_n):
                q = hem[int((j + 0.5) / rivet_n * (len(hem) - 1))]
                out.append(sphere(q + (q - c - d * d.dot(q - c)).normalized() * 0.002 - d * pitch * L * 0.3, 0.0034, rivet, segs=8, rings=5, name='rivet'))
    return out


def cop(c, n, r, mat, rim_mat=None, depth=0.7, fan=0.0, fan_dir=None, rivet=None, ridge=0.006, name='cop'):
    """An articulation cop: a ridged dome of radius r at c bulging along n (knee, elbow), a rolled
    rim, a centre rivet, and (fan > 0) a fan plate of that radius standing off its side along
    fan_dir: the wing that guards the joint's outside."""
    n = Vector(n).normalized()
    rot = tuple(math.degrees(x) for x in Vector((0, 0, 1)).rotation_difference(n).to_euler())
    R = (r, r, r * depth)
    out = [shell(c, R, (0, 360), (12, 88), mat, rot=rot, nu=20, nv=6, thick=0.005, ridge=ridge, name=name)]
    out.append(shell_rim(c, R, (0, 360), 12, rim_mat or mat, rot=rot, r=0.0042, step=15))
    # a second, smaller dome stepped on the crown: two layers of plate read as forged
    R2 = (r * 0.62, r * 0.62, r * depth * 1.05)
    out.append(shell(c, R2, (0, 360), (52, 88), mat, rot=rot, nu=16, nv=3, thick=0.004, name=name))
    out.append(shell_rim(c, R2, (0, 360), 52, rim_mat or mat, rot=rot, r=0.0032, step=20))
    if rivet is not None:
        out.append(sphere(c + n * r * depth * 1.07, 0.0055, rivet, segs=8, rings=5, name='rivet'))
    if fan and fan_dir is not None:
        fd = Vector(fan_dir).normalized()
        fc = c + fd * r * 0.55 - n * r * 0.1
        frot = tuple(math.degrees(x) for x in Vector((0, 0, 1)).rotation_difference(fd).to_euler())
        Rf = (r * fan, r * fan * 1.15, r * 0.35)
        out.append(shell(fc, Rf, (0, 360), (25, 88), mat, rot=frot, nu=22, nv=5, thick=0.004, ridge=0.004,
                         scallop=6, name='fan'))
        out.append(shell_rim(fc, Rf, (0, 360), 25, rim_mat or mat, rot=frot, r=0.0034, step=12))
        for k in range(5):                               # radial flutes: light runs down each one
            a = math.radians(k * 72 + 36)
            p0 = shell_point(Rf, a, math.radians(78)); p1 = shell_point(Rf, a, math.radians(32))
            M = _frame(fc, frot)
            out.append(_rod(M @ (p0 * 1.04), M @ (p1 * 1.05), 0.0026, rim_mat or mat, r2=0.0018, segs=5, name='flute'))
    return out


def laminar(ctx, m, rv, zt, zb, n, arc=(194, 346), gap=0.022, step=0.0008, chevron=0.018, neck_dip=0.03,
            keel=0.006, overlap=1.35, rim=0.0036, xlim=0.19, bone_of=None, name='lame'):
    """A laminar torso: `n` narrow bands stacked from zt down to zb, each hugging the body at its
    height (so they follow the chest, nip in at the waist), the upper band lapping over the one
    below, hems rolled and dipping in a chevron at the centre, rivets at both ends and either side
    of the centre. Returns [(obj, bone)]."""
    k = ctx.k
    ctr = lambda u: abs(2 * u - 1)
    pitch = (zt - zb) / n
    out = []
    for i in range(n):
        top = zt - i * pitch
        dip = neck_dip * (1 - i / n) ** 3
        hi = lambda u, top=top, dip=dip: top + 0.005 * k - dip * (1 - ctr(u)) ** 2
        lo = lambda u, top=top, dip=dip: top - pitch * overlap - chevron * k * (1 - ctr(u)) ** 1.5 - dip * 0.5 * (1 - ctr(u)) ** 2
        bone = bone_of(lo(0.5)) if bone_of else 'chest'
        g_ = gap + step * (n - i)
        pl, g = plate(ctx, m, arc, lo, hi, g_, nodes=(0, 0.2, 0.38, 0.5, 0.62, 0.8, 1), keel=keel, flare=0.005,
                      nv=3, sub=3, thick=0.0035, xlim=xlim, name=name)
        out.append((pl, bone))
        out.append((tube(g[0], rim, m, name='rim'), bone))
        for j in (1, len(g[0]) // 2 - 2, len(g[0]) // 2 + 2, len(g[0]) - 2):
            out.append((_rivet_at(ctx, g[1][j], rv, r=0.0032, xlim=xlim), bone))
    return out


# ── gear pieces ──────────────────────────────────────────────────────────────


def g_pauldron(ctx, p):
    """Layered shoulder plates: a ridged cap with a raised outer crest, `lames` plates belling down
    over the arm (each flared, rolled at its hem, riveted), a bone fringe under the last one.
    p: sides, size (+ size_L/size_R), lames (3), fringe (bones), skull (side with a riveted skull),
    horns (side with a row of swept-back bone horns along the crest), fins/fin_side/fin_len/fin_splay
    (blade fins rising off the crest; fin_len scales their length, fin_splay leans them outward, fin_sweep
    scales how far they rake back, fin_edge a bright material key for a honed edge bead, fin_lean how far they follow the plate's
    outward normal, default 0.4), crown (material key of the top plate), skull_at ([round, up] degrees), skull_size, skull_mat,
    skull_sockets (orbit depth scale), crest (vertebrae), mat, trim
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
        out.append((shell(c, Ro, (o_ - 200, o_ + 200), (46, 88), ctx.mat(p.get('crown', p.get('mat', 'iron'))), rot=tilt, nu=32, nv=5,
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
            L *= p.get('fin_len', 1.0)
            sweep *= p.get('fin_sweep', 1.0)
            qa, qb = shell_point(Rc, math.radians(o_), math.radians(ph_a)), shell_point(Rc, math.radians(o_), math.radians(ph_b))
            wa, wb = M @ qa, M @ qb
            nrm = (M.to_3x3() @ ((qa + qb) / 2)).normalized()
            d = (nrm * p.get('fin_lean', 0.4) + Vector((sgn * p.get('fin_splay', 0.0), sweep, 1.0))).normalized()
            tip = (wa + wb) / 2 + d * L * sz
            belly = wa.lerp(tip, 0.55) + Vector((0, -0.012 * sz, 0.0)) + nrm * (0.01 + 0.03 * p.get('fin_splay', 0.0)) * sz
            bmf = bmesh.new()
            vs = [bmf.verts.new(x) for x in (wa, belly, tip, wb.lerp(tip, 0.5) + Vector((0, 0.008, 0)), wb)]
            bmf.faces.new(vs)
            mef = bpy.data.meshes.new('fin'); bmf.to_mesh(mef); bmf.free()
            of = link(bpy.data.objects.new('fin', mef)); mef.materials.append(ctx.mat(p.get('fin_mat', p.get('mat', 'iron'))))
            of = apply_mod(of, 'SOLIDIFY', thickness=0.007 * sz, offset=0)
            of = apply_mod(of, 'BEVEL', width=0.0015, segments=1)
            out.append((of, bone))
            if p.get('fin_edge'):     # a honed edge: a bright bead along the cutting side so the blade reads at night
                em = ctx.mat(p['fin_edge'])
                out.append((tube([wa, wa.lerp(belly, 0.5), belly, belly.lerp(tip, 0.5), tip], 0.0026 * sz, em, name='fin_edge'), bone))
                out.append((tube([tip, wb.lerp(tip, 0.5) + Vector((0, 0.008, 0)), wb], 0.0018 * sz, em, name='fin_edge'), bone))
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
            sth, sph = p.get('skull_at', (0, 30))     # (degrees round from the outside toward the front, up)
            q = shell_point((r0, r0 * 1.12, r0 * 0.85), math.radians(o_ - sgn * sth), math.radians(sph))
            w = M @ (q * 1.05)
            out += [(o, bone) for o in skull(w, p.get('skull_size', 0.08) * sz, ctx.mat(p.get('skull_mat', p.get('trim', 'bone'))),
                                              rot=(0, -sgn * 20, sgn * (75 - sth)), jaw_open=8, sockets=p.get('skull_sockets', 1.0))]
    return out


def _plate_front(ctx, p, m, rv, out, xl, ctr):
    """The cuirass front as a breastplate with layered pec plates and belly lames."""
    J, k = ctx.J, ctx.k
    # breastplate
    zt = _neck_z(ctx) - 0.07 * k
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


def _laminar_front(ctx, p, m, rv, out, xl):
    """The cuirass front as a laminar: `bands` narrow lames from the collarbones to the belt (see
    laminar()), with a riveted keel strap down the sternum over them (a strong vertical line)."""
    J, k = ctx.J, ctx.k
    zt = _neck_z(ctx) - 0.055 * k
    zb = J['hips'].z + 0.07 * k
    bone_of = lambda z: 'chest' if z > J['spine'].z + 0.06 else 'spine'
    out += laminar(ctx, m, rv, zt, zb, p.get('bands', 12), arc=tuple(p.get('arc', (194, 346))),
                   chevron=p.get('chevron', 0.018), xlim=xl, bone_of=bone_of)
    if p.get('keel_strap', True):
        sm = ctx.mat(p.get('keel_mat', p.get('mat', 'iron')))
        ks, kg = plate(ctx, sm, (262, 278), lambda u: zb + 0.02 * k, lambda u: zt - 0.01 * k, 0.034,
                       nodes=(0, 0.5, 1), keel=0.006, nv=16, sub=2, thick=0.005, xlim=xl, name='keel_strap')
        out.append((ks, 'chest'))
        out.append((tube(_edge_loop(kg), 0.0034, sm, closed=True, name='rim'), 'chest'))
        for i in range(1, len(kg) - 1, 2):
            out.append((_rivet_at(ctx, kg[i][2], rv, r=0.0042, xlim=xl), bone_of(kg[i][2].z)))


def _rib(ctx, pts, w0, w1, d0, mat, twist=14.0, chips=3, seed=0, xl=0.19, name='rib'):
    """A rib as one smooth bone bar swept along pts: a flattened oval section (half-height w, half-depth
    d, the flat side facing out from the body) tapering from w0 at the root to w1 at a rounded tip,
    turning `twist` degrees along its length, with `chips` small bites taken out of its edges."""
    P = [Vector(p) for p in pts]
    # resample twice as fine with a light smoothing pass so the bar curves, not kinks
    Q = []
    for i in range(len(P) - 1):
        Q += [P[i], P[i].lerp(P[i + 1], 0.5)]
    Q.append(P[-1])
    for _ in range(2):
        Q = [Q[0]] + [(Q[i - 1] + 2 * Q[i] + Q[i + 1]) / 4 for i in range(1, len(Q) - 1)] + [Q[-1]]
    n, ring = len(Q), 12
    rg = random.Random(seed)
    bites = {(rg.randrange(3, n - 3), rg.choice((2, 3, 8, 9))): rg.uniform(0.45, 0.7) for _ in range(chips)}
    bm = bmesh.new()
    rows = []
    for i, p in enumerate(Q):
        t = i / (n - 1)
        T = (Q[min(n - 1, i + 1)] - Q[max(0, i - 1)]).normalized()
        O = _out(ctx, p, xl)
        O = (O - T * O.dot(T)).normalized()
        B = T.cross(O).normalized()
        ang = math.radians(twist) * t
        O, B = O * math.cos(ang) + B * math.sin(ang), B * math.cos(ang) - O * math.sin(ang)
        w = w0 + (w1 - w0) * t ** 0.8
        d = d0 * (1 - 0.35 * t)
        if t > 0.9:                                  # round the tip off
            q = math.sqrt(max(0.0, 1 - ((t - 0.9) / 0.1) ** 2)) * 0.6 + 0.4
            w, d = w * q, d * q
        row = []
        for j in range(ring):
            a = math.tau * j / ring
            k_ = bites.get((i, j), 1.0)
            # a flattened oval, a touch fuller on the outer face
            off = O * (d * math.cos(a) * (1.15 if math.cos(a) > 0 else 0.85)) + B * (w * math.sin(a))
            row.append(bm.verts.new(p + off * k_))
        rows.append(row)
    for i in range(n - 1):
        A, Bn = rows[i], rows[i + 1]
        for j in range(ring):
            bm.faces.new((A[j], A[(j + 1) % ring], Bn[(j + 1) % ring], Bn[j]))
    tip = bm.verts.new(Q[-1] + (Q[-1] - Q[-2]).normalized() * w1 * 0.3)
    for j in range(ring):
        bm.faces.new((rows[-1][j], rows[-1][(j + 1) % ring], tip))
    bm.faces.new(list(reversed(rows[0])))
    bm.normal_update()
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    o = link(bpy.data.objects.new(name, me)); me.materials.append(mat)
    for f in o.data.polygons:
        f.use_smooth = True
    return [o]


def _bone_cage_front(ctx, p, m, rv, out, xl):
    """The cuirass front as a bone cage (our own design): a dark plate underlay, a heavy column of
    vertebrae down the sternum with their processes pointing out, `ribs` pairs of thick ribs curving
    round the torso and down at the flanks, each rib clasped to the column by an iron saddle and
    bound halfway out by an iron band, and two iron filigree plates over the upper chest with a round
    boss medallion near each shoulder. p: ribs (5), reach (degrees round the flank, 92), rib_r, column (vertebrae), column_size, bone (material key, default 'bone'),
    under (underlay material key), plate (filigree plate material key), plate_rim, plate_arc ([a0, a1] left plate,
    mirrored), plate_gap, seed, filigree (scroll material key), boss (boss material key)."""
    J, k = ctx.J, ctx.k
    bm_ = ctx.mat(p.get('bone', 'bone'))
    um = ctx.mat(p.get('under', p.get('mat', 'iron')))
    fm = ctx.mat(p.get('filigree', p.get('mat', 'iron')))
    bsm = ctx.mat(p.get('boss', p.get('mat', 'iron')))
    zt = _neck_z(ctx) - 0.05 * k
    zb = J['hips'].z + 0.07 * k
    bone_of = lambda z: 'chest' if z > J['spine'].z + 0.06 else 'spine'
    # underlay: the laminar, flat (no chevron), dark
    out += laminar(ctx, um, rv, zt, zb, p.get('bands', 7), arc=tuple(p.get('arc', (194, 346))),
                   chevron=0.004, keel=0.0, xlim=xl, bone_of=bone_of)
    # sternum column: vertebrae from the collar notch to the belly, the top two big (a vertebra gorget)
    nv = p.get('column', 9)
    zc0, zc1 = _neck_z(ctx) - 0.03 * k, J['spine'].z - 0.04 * k
    for i in range(nv):
        z = zc0 + (zc1 - zc0) * i / (nv - 1)
        sz = p.get('column_size', 0.06) * k * (1.25 if i < 2 else 1.0 - 0.25 * i / nv)
        c = _body_pt(ctx, z, math.radians(270), 0.044 + (0.01 if i < 2 else 0.0), xl)
        out += [(o, bone_of(z)) for o in vertebra(c, sz, bm_, rot=(-90, 0, 180))]
    # ribs
    nr = p.get('ribs', 5)
    zr0, zr1 = J['chest'].z - 0.02 * k, J['spine'].z - 0.01 * k
    rg = random.Random(p.get('seed', 11))
    for i in range(nr):
        z = zr0 + (zr1 - zr0) * i / max(1, nr - 1)
        reach = p.get('reach', 92) - 6 * i                      # how far round the flank (degrees from the centre)
        if i == 0:
            reach *= 0.72                                       # the top pair is short, tucked under the collarbones
        r0 = p.get('rib_r', 0.016) * k * (1 - 0.15 * i / nr)
        for sg in (-1, 1):
            rch = reach + rg.uniform(-7, 7)                     # never two ribs alike
            pts = []
            for j in range(13):
                t = j / 12
                a = math.radians(270 + sg * (9 + rch * t))
                zz = z + 0.012 * k * math.sin(t * math.pi * 0.6) - 0.07 * k * t ** 1.6 * (rch / 90)   # up off the spine, then down the flank
                pts.append(_body_pt(ctx, zz, a, 0.042 - 0.008 * t, xl))
            out += [(o, bone_of(z)) for o in _rib(ctx, pts, r0 * 1.05, r0 * 0.45, r0 * 0.5, bm_, twist=sg * rg.uniform(8, 20),
                                                  chips=rg.randint(1, 3), seed=rg.randrange(1 << 16), xl=xl)]
            # iron saddle clasping the rib to the column, two rivets
            q = pts[0]
            ob = _out(ctx, q, xl)
            out.append((box(q + ob * 0.006, (0.014 * k, 0.012 * k, 0.03 * k), m, bevel=0.002,
                            rot=(0, 0, math.degrees(math.atan2(ob.y, ob.x)) + 90), name='clasp'), bone_of(z)))
            for dz in (-0.009, 0.009):
                out.append((_rivet_at(ctx, q + ob * 0.012 + Vector((0, 0, dz * k)), rv, r=0.0032, xlim=xl), bone_of(z)))
            # iron band binding the rib halfway out
            w = pts[6]
            d = (pts[7] - pts[5]).normalized()
            out.append((torus(w, r0 * 1.05, 0.0028 * k, m, rot=tuple(math.degrees(x) for x in Vector((0, 0, 1)).rotation_difference(d).to_euler()),
                              segs=12, ring=5, name='rib_band'), bone_of(z)))
    # filigree plates over the upper chest, a boss medallion near each shoulder
    zf_hi = _neck_z(ctx) - 0.045 * k
    zf_lo = zr0 + 0.025 * k
    prim = ctx.mat(p.get('plate_rim', p.get('mat', 'iron')))
    fa = p.get('plate_arc', (214, 258))
    for arc, sg in ((tuple(fa), -1), ((540 - fa[1], 540 - fa[0]), 1)):
        pl, g = plate(ctx, ctx.mat(p.get('plate', p.get('mat', 'iron'))), arc, lambda u: zf_lo + 0.02 * k * (u if sg < 0 else 1 - u), lambda u: zf_hi - 0.02 * k * (1 - u if sg < 0 else u),
                      p.get('plate_gap', 0.046), nodes=(0, 0.5, 1), nv=4, sub=4, thick=0.005, xlim=xl, name='filigree_plate')
        out.append((pl, 'chest'))
        out.append((tube(_edge_loop(g), 0.0045, prim, closed=True, name='rim'), 'chest'))
        # scrolls: two spirals curling inward from the plate's centre, laid on its surface
        mid = g[2][len(g[0]) // 2]
        ob = _out(ctx, mid, xl)
        side = Vector((-ob.y, ob.x, 0))
        for turn in (1, -1):
            pts = []
            for j in range(22):
                t = j / 21
                ang = turn * t * math.tau * 1.15
                rr = 0.028 * k * (1 - 0.75 * t)
                pts.append(mid + side * (turn * 0.012 * k + math.cos(ang) * rr * 0.9) + Vector((0, 0, math.sin(ang) * rr * 0.75)) + ob * 0.006)
            out.append((tube(pts, 0.0024 * k, fm, ring=5, name='filigree'), 'chest'))
        # boss near the shoulder end of the plate
        bp = g[3][1 if sg < 0 else -2]
        ob = _out(ctx, bp, xl)
        rot = tuple(math.degrees(x) for x in Vector((0, 0, 1)).rotation_difference(ob).to_euler())
        out.append((torus(bp + ob * 0.008, 0.02 * k, 0.0045 * k, m, rot=rot, segs=16, ring=6, name='boss_ring'), 'chest'))
        out.append((sphere(bp + ob * 0.006, 0.016 * k, bsm, scale=(1, 1, 0.55), rot=rot, segs=14, rings=8, name='boss'), 'chest'))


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
    if p.get('style') == 'laminar':
        _laminar_front(ctx, p, m, rv, out, xl)
    elif p.get('style') == 'bone_cage':
        _bone_cage_front(ctx, p, m, rv, out, xl)
    else:
        _plate_front(ctx, p, m, rv, out, xl, ctr)
    # backplate
    bhi = lambda u: _neck_z(ctx) - 0.05 * k - 0.09 * k * ctr(u) ** 2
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
    nz = _neck_z(ctx) - 0.015
    for i in range(2):
        R = (0.085 * k + 0.008 * i, 0.075 * k + 0.008 * i, 0.05 * k)
        out.append((shell(Vector((0, J['neck'].y + 0.005, nz - 0.03 * i)), R, (0, 360), (-45, 20), m, nu=28, nv=5,
                          flare=0.25, thick=0.005, name='gorget'), 'chest'))
    if p.get('collar'):
        _collar(ctx, p['collar'], m, rv, out)
    return out


def _collar(ctx, c, m, rv, out):
    """A high standing collar: `lames` (2) flared plates rising round the back and sides of the neck
    to `height`, open at the front by `open` degrees, the top cut into `points` spikes `dag` degrees
    tall, every top edge rolled in `rim` (material key) and riveted at the foot. Cupped outward so it
    frames the head and catches rim light. Also: mat (material key, default the cuirass's), width
    (radius scale), flare (bells the top edge out, a coat collar), foot (lower edge angle, -52),
    thick, rim_r; reach (m x body scale: cap the top this far above the chin, so a stooped or short-
    necked body still shows its face)."""
    J, k = ctx.J, ctx.k
    rim_m = ctx.mat(c.get('rim', 'iron'))
    if c.get('mat'):
        m = ctx.mat(c['mat'])
    h, op, nl = c.get('height', 0.11) * k, c.get('open', 90), c.get('lames', 2)
    _neck_z(ctx)                                     # measures the chin as well
    if c.get('reach') and ctx.__dict__.get('_chin_z') is not None:   # top no higher than `reach` m above the chin
        h = min(h, (ctx.__dict__['_chin_z'] + c['reach'] * k - _neck_z(ctx)) / 0.95)
    wid = c.get('width', 1.0)
    th = (-90 + op / 2, 270 - op / 2)
    for i in range(nl):
        s = 1 + 0.07 * (nl - 1 - i)          # the outer lame sits lower and wider, the inner one rises above it
        R = (0.125 * k * s * wid, 0.118 * k * s * wid, h * 1.35)
        cz = _neck_z(ctx) + h * (0.95 - 0.28 * (nl - 1 - i))
        at = Vector((0, J['neck'].y + 0.012, cz))
        top = -4 - 3 * (nl - 1 - i)
        out.append((shell(at, R, th, (top, c.get('foot', -52)), m, nu=34, nv=6, thick=c.get('thick', 0.005), ridge=0.006 * k, flare=c.get('flare', 0.0),
                          dag=-c.get('dag', 9) * (1 - 0.35 * (nl - 1 - i)), teeth=c.get('points', 5), name='collar'), 'chest'))
        M = _frame(at, (0, 0, 0))
        dg, tt = c.get('dag', 9) * (1 - 0.35 * (nl - 1 - i)), c.get('points', 5)
        pts = []
        for j in range(61):
            u = j / 60
            a = math.radians(th[0] + (th[1] - th[0]) * u)
            ph_ = math.radians(top) + math.radians(dg) * (1 - abs(math.sin(u * math.pi * tt))) ** 2
            pts.append(M @ shell_point(R, a, ph_, c.get('flare', 0.0), 1.0))
        out.append((tube(pts, c.get('rim_r', 0.0034) * k, rim_m, name='rim'), 'chest'))
        out += [(o, 'chest') for o in rivets(at, R, (th[0] + 12, th[1] - 12), -46, rv, n=7, r=0.0036 * k)]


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


def g_arm_lames(ctx, p):
    """Segmented arms: a rerebrace of `rere` ring lames down the upper arm (under the pauldron), a
    couter (elbow cop with a fan plate guarding the outside), and a vambrace of `vamb` lames down
    the forearm, every lame rolled at its hem and riveted. p: rere (5), vamb (5), fan (1.0, 0 = no
    fan), gap (m off the arm), mat, rivet."""
    J = ctx.J
    m, rv = ctx.mat(p.get('mat', 'iron')), ctx.mat(p.get('rivet', 'rivet'))
    gap = p.get('gap', 0.01)
    out = []
    for side in 'LR':
        sgn = 1 if side == 'L' else -1
        ua, fa, hd = 'upper_arm.' + side, 'forearm.' + side, 'hand.' + side
        if p.get('rere', 5):
            out += [(o, ua) for o in limb_lames(ctx, ua, fa, p.get('rere_t0', 0.3), 0.86, p.get('rere', 5), m, gap=gap,
                                                flare=0.1, rivet=rv, rivet_n=3, name='rerebrace')]
        if p.get('vamb', 5):
            out += [(o, fa) for o in limb_lames(ctx, fa, hd, 0.14, 0.92, p.get('vamb', 5), m, gap=gap,
                                                flare=0.14, grow=0.0012, rivet=rv, rivet_n=3, name='vambrace')]
        # couter: the cop bulges out the back of the elbow, the fan stands off its outside
        el = J[fa]
        r, _, _ = ctx.limb(ua, fa, 0.97)
        back = Vector((0, 1, 0))
        outside = Vector((sgn, 0, 0.35))
        out += [(o, fa) for o in cop(el + back * r * 0.55, back + outside * 0.4, (r + gap) * 0.95, m,
                                     fan=p.get('fan', 1.0), fan_dir=outside, rivet=rv, depth=0.75, name='couter')]
    return out


def g_greave(ctx, p):
    """Shin plates with a knee cop. p: bands (0: n ring lames riveted over the shin plate, so the
    greave reads ridged and articulated instead of a plain tube), knee ("cop": a domed knee cop
    with a fan plate on the outside; default the older ridged shell), fan (fan size, 1.0)."""
    J = ctx.J
    m = ctx.mat(p.get('mat', 'iron'))
    rv = ctx.mat(p.get('rivet', 'rivet'))
    out = []
    for side in 'LR':
        sgn = 1 if side == 'L' else -1
        if p.get('bands'):
            out += [(o, 'shin.' + side) for o in limb_lames(ctx, 'shin.' + side, 'foot.' + side, 0.2, 0.8, p['bands'], m,
                                                            gap=0.022, arc=(-95, 95), flare=0.1, ridge=0.006, overlap=1.15,
                                                            rivet=rv, rivet_n=2, name='greave_band')]
        if p.get('knee') == 'cop':
            kc = J['shin.' + side] + Vector((0, -0.035 * ctx.k, 0.005))
            out += [(o, 'shin.' + side) for o in cop(kc, (0, -1, 0.15), p.get('knee_r', 0.052) * ctx.k, m, fan=p.get('fan', 1.0),
                                                     fan_dir=(sgn, -0.25, 0), rivet=rv, depth=0.85, name='knee')]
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
        if p.get('knee') != 'cop':
            out.append((shell(kc, Rk, (190, 350), (-35, 70), m, nu=18, nv=6, thick=0.006, ridge=0.008, name='knee'), 'shin.' + side))
            out.append((shell_rim(kc, Rk, (190, 350), -35, m, r=0.0042), 'shin.' + side))
            out += [(o, 'shin.' + side) for o in rivets(kc, Rk, (215, 325), -22, rv, n=2, r=0.0045)]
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
        n = p.get('lames', 4)
        for i in range(n):
            t = i / (n - 1)
            c = an.lerp(te, t * 0.85) + Vector((0, 0, 0.02 - 0.03 * t))
            w = 0.055 - 0.008 * t
            bone = 'foot.' + side if t < 0.6 else 'toe.' + side
            R = (w, 0.05, 0.05 - 0.015 * t)
            out.append((shell(c, R, (180, 360), (0, 70), m, nu=16, nv=5, flare=0.1, thick=0.005, ridge=0.003, name='sabaton'), bone))
            if p.get('rims', False):        # rolled hems: each lame's edge catches its own line of light
                out.append((shell_rim(c, R, (180, 360), 0, m, r=0.0034, flare=0.1, t=1.0, step=12), bone))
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
    z0, z1 = _neck_z(ctx) - 0.02, J['hips'].z + 0.05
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


def g_necro_helm(ctx, p):
    """A necromancer's half-helm (our own design): a close iron skull cap open at the face, a rolled
    brow band, a crown of jointed bone spikes standing round the brow (tallest over the forehead), a low
    vertebra crest over the crown, and a bone face guard (a nasal bar and two cheek plates hung
    from the brow) that leaves the eyes and the mouth and jaw clear.
    p: mat (iron key), trim (bone key), rim (rim key), cap (true), crown (bone spikes, 9; 0 drops it),
    crown_size, brow (brow band elevation, 30), crest (vertebrae over the top, 5; 0 drops it), guard (true), open (face opening, degrees)."""
    hc, hs = ctx.head_c, ctx.hs
    m, bm_ = ctx.mat(p.get('mat', 'iron')), ctx.mat(p.get('trim', 'bone'))
    rim_m, rv = ctx.mat(p.get('rim', p.get('mat', 'iron'))), ctx.mat(p.get('rivet', 'rivet'))
    out = []
    c = hc + Vector((0, 0.01 * hs, 0.0))
    R = (0.122 * hs, 0.133 * hs, 0.128 * hs)
    op = p.get('open', 120)
    brow = p.get('brow', 30)                     # elevation of the brow band (degrees)
    if p.get('cap', True):
        # dome over the crown, then the sides and back coming down to the nape, open at the face
        out.append((shell(c, R, (-180, 180), (brow, 88), m, nu=28, nv=6, thick=0.004, ridge=0.006 * hs, name='helm_dome'), 'head'))
        out.append((shell(c, R, (-90 + op / 2, 270 - op / 2), (-34, brow + 2), m, nu=26, nv=5, thick=0.004, flare=0.12, name='helm_sides'), 'head'))
        out.append((shell_rim(c, R, (-90 + op / 2, 270 - op / 2), -34, rim_m, r=0.0036 * hs, flare=0.12, t=1.0), 'head'))
        out.append((shell_rim(c, (R[0] * 1.03, R[1] * 1.03, R[2]), (-180, 180), brow, rim_m, r=0.006 * hs, step=10), 'head'))
        out += [(o, 'head') for o in rivets(c, (R[0] * 1.03, R[1] * 1.03, R[2]), (-180, 180), brow - 4, rv, n=12, r=0.0035 * hs)]
    # crown of vertebrae round the brow, tallest at the front
    n = p.get('crown', 9)
    for i in range(n):
        a = -90 + (i - (n - 1) / 2) * (300 / max(1, n))
        w = 1 - abs(a + 90) / 160
        q = shell_point((R[0] * 1.06, R[1] * 1.06, R[2]), math.radians(a), math.radians(brow + 4))
        L = p.get('crown_size', 0.045) * hs * (0.55 + 0.8 * w ** 1.5)
        base = c + q
        up = (q.normalized() * 0.35 + Vector((0, 0, 1))).normalized()
        mid = base + up * L * 0.55
        tip = mid + (up + Vector((0, 0, 0.6))).normalized() * L * 0.45
        r = 0.0085 * hs * (0.8 + 0.4 * w)
        out.append((sphere(base, r * 1.25, bm_, segs=8, rings=5, name='crown_knuckle'), 'head'))
        out.append((_rod(base, mid, r, bm_, r2=r * 0.72, segs=7, name='crown_spike'), 'head'))
        out.append((sphere(mid, r * 0.8, bm_, segs=7, rings=4, name='crown_knuckle'), 'head'))
        out.append((_rod(mid, tip, r * 0.72, bm_, r2=0.0008, segs=7, name='crown_spike'), 'head'))
    # vertebra crest over the crown, front to back
    nc = p.get('crest', 5)
    for i in range(nc):
        ph = math.radians(60 + i * 100 / max(1, nc - 1))
        q = Vector((0, -R[1] * math.cos(ph) * 1.0, R[2] * math.sin(ph))) * 1.02
        out += [(o, 'head') for o in vertebra(c + q, 0.03 * hs * (1 - 0.3 * i / max(1, nc)), bm_, rot=(-math.degrees(ph) + 90, 0, 0))]
    if p.get('guard', True):
        # nasal bar: a tapered bone bar from the brow down over the nose
        top = c + shell_point((R[0] * 1.05, R[1] * 1.08, R[2]), math.radians(-90), math.radians(brow))
        bot = c + Vector((0, -R[1] * 1.12, -0.03 * hs))
        out.append((_rod(top, bot, 0.012 * hs, bm_, r2=0.006 * hs, segs=8, name='nasal'), 'head'))
        out.append((sphere(bot, 0.007 * hs, bm_, segs=8, rings=5, name='nasal_tip'), 'head'))
        # cheek plates: bone shells over the cheekbones, hung from the brow band at the temples
        for sg in (-1, 1):
            a0 = -90 + sg * 38
            th = (min(a0, a0 + sg * 34), max(a0, a0 + sg * 34))
            out.append((shell(c, (R[0] * 1.04, R[1] * 1.04, R[2]), th, (-30, 4), bm_, nu=8, nv=5, thick=0.004,
                              ridge=0.004 * hs, dag=10, teeth=1, name='cheek_guard'), 'head'))
            out.append((shell_rim(c, (R[0] * 1.05, R[1] * 1.05, R[2]), th, 4, rim_m, r=0.0032 * hs, step=6), 'head'))
    return out


def g_crown(ctx, p):
    """A king's crown: a broad beaten-gold band round the brow, open at the top, with tall points
    (tallest in front) that end in a ball, a rolled rim, and a stone under every other point.
    p: mat (gold key), stone (gem key), points (9), size (point height, 0.09), brow (band elevation,
    26), tilt (degrees it has slipped to one side), bent (index of a point that is broken short, -1 = none)."""
    hc, hs = ctx.head_c, ctx.hs
    m, st = ctx.mat(p.get('mat', 'gold')), ctx.mat(p.get('stone', 'stone'))
    c = hc + Vector((0, 0.01 * hs, 0.012 * hs))
    R = (0.134 * hs, 0.146 * hs, 0.14 * hs)
    lo = p.get('brow', 26)
    M = _frame(c, (0, p.get('tilt', 0), 0))
    rot = (0, p.get('tilt', 0), 0)
    out = [(shell(c, R, (-180, 180), (lo, lo + 24), m, rot=rot, nu=36, nv=3, thick=0.007 * hs, flare=0.06, name='crown_band'), 'head')]
    out.append((shell_rim(c, (R[0] * 1.05, R[1] * 1.05, R[2]), (-180, 180), lo, m, rot=rot, r=0.0075 * hs, step=10), 'head'))
    n, bent = p.get('points', 9), p.get('bent', -1)
    top = math.radians(lo + 20)
    for i in range(n):
        a = -90 + i * 360 / n
        w = 0.5 + 0.5 * math.cos(math.radians(a + 90))          # 1 in front, 0 behind
        L = p.get('size', 0.09) * hs * (0.65 + 0.5 * w) * (0.4 if i == bent else 1)
        base = shell_point(R, math.radians(a), top)
        out_ = Vector((base.x, base.y, 0)).normalized()
        base += out_ * 0.004 * hs
        tip = base + (Vector((0, 0, 1)) + out_ * 0.22).normalized() * L
        # a flat, wide blade reads as a crown's point from above where a thin spike is lost
        spike = _rod(base, tip, 0.025 * hs, m, r2=0.004 * hs, segs=6, name='crown_point')
        out.append((spike, 'head'))
        spike.data.transform(M)
        if i != bent:
            out.append((sphere(M @ tip, 0.0125 * hs, m, segs=8, rings=5, name='crown_ball'), 'head'))
        if i % 2 == 0:
            q = shell_point((R[0] * 1.05, R[1] * 1.05, R[2]), math.radians(a), math.radians(lo + 10))
            out.append((sphere(M @ q, 0.017 * hs, st, segs=8, rings=5, name='crown_stone'), 'head'))
    return out


PIECES = {k[2:]: v for k, v in dict(globals()).items() if k.startswith('g_') and callable(v)}
